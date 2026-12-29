import assert from "node:assert/strict"
import test, { after, before } from "node:test"

import express from "express"

import type {
  AuthenticatedUser,
} from "../../src/modules/auth/types/auth.types.ts"
import type {
  ChatHistoryMessage,
  ChatMessageRepository,
} from "../../src/modules/chat/types/chat.types.ts"

// Keep Better Auth's background index creation away from any configured database.
process.env.MONGODB_URI =
  "mongodb://127.0.0.1:27017/greenbasket_chat_route_test?serverSelectionTimeoutMS=100"
process.env.GEMINI_API_KEY ||= "test-gemini-key"
process.env.GEMINI_AI_MODEL ||= "test-gemini-model"

const { disconnectFromMongoDB } = await import("../../src/config/db.ts")
const { errorHandler } = await import("../../src/lib/errors.ts")
const { createChatRoute } = await import("../../src/modules/chat/chat-route.ts")

const userOne: AuthenticatedUser = {
  id: "user-1",
  name: "Fresh Shopper",
  email: "shopper@example.com",
  role: "CUSTOMER",
}
const userTwo: AuthenticatedUser = {
  id: "user-2",
  name: "Another Shopper",
  email: "another@example.com",
  role: "CUSTOMER",
}

type StoredMessage = ChatHistoryMessage & { userId: string }
const records: StoredMessage[] = []
let sequence = 1
let currentCaller: AuthenticatedUser | null = null
let failGemini = false
const receivedInputs: string[] = []

const repository: ChatMessageRepository = {
  async ensureIndexes() {},
  async createExchange(userId, userMessage, assistantMessage) {
    const userRecord: StoredMessage = {
      id: `msg-${sequence++}`,
      userId,
      role: "user",
      content: userMessage,
      createdAt: new Date().toISOString(),
    }
    const assistantRecord: StoredMessage = {
      id: `msg-${sequence++}`,
      userId,
      role: "assistant",
      content: assistantMessage,
      createdAt: new Date().toISOString(),
    }
    records.push(userRecord, assistantRecord)
    return [userRecord, assistantRecord]
  },
  async findByUser(userId, limit) {
    return records
      .filter((record) => record.userId === userId)
      .slice(-limit)
      .map(({ id, role, content, createdAt }) => ({
        id,
        role,
        content,
        createdAt,
      }))
  },
}

let baseUrl = ""
let server: ReturnType<ReturnType<typeof express>["listen"]>

before(async () => {
  const app = express()
  app.use(express.json({ limit: "1mb" }))
  app.use(
    "/chats",
    createChatRoute({
      getCaller: async () => currentCaller,
      createInteraction: async ({ input }) => {
        if (failGemini) {
          throw new Error("upstream credentials: secret")
        }
        receivedInputs.push(input)
        return { output_text: `Echo: ${input}` }
      },
      repository,
    }),
  )
  app.use(errorHandler)

  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      const address = server.address()
      assert.ok(address && typeof address !== "string")
      baseUrl = `http://127.0.0.1:${address.port}`
      resolve()
    })
  })
})

after(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()))
    server.closeAllConnections()
  })
  await disconnectFromMongoDB()
})

test("GET /chats/general is no longer supported", async () => {
  currentCaller = userOne
  const response = await fetch(`${baseUrl}/chats/general`)
  assert.equal(response.status, 404)
})

test("POST /chats/general requires authentication", async () => {
  currentCaller = null
  const response = await fetch(`${baseUrl}/chats/general`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: "Any organic carrots today?" }),
  })

  assert.equal(response.status, 401)
  assert.equal(
    ((await response.json()) as { error: { code: string } }).error.code,
    "UNAUTHORIZED",
  )
  assert.equal(receivedInputs.length, 0)
  assert.equal(records.length, 0)
})

test("POST /chats/general sends the request message to Gemini and returns the reply", async () => {
  currentCaller = userOne
  const response = await fetch(`${baseUrl}/chats/general`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: "Any organic carrots today?" }),
  })

  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), {
    message: "Echo: Any organic carrots today?",
  })
  assert.deepEqual(receivedInputs, ["Any organic carrots today?"])
})

test("POST /chats/general rejects missing, empty, or unexpected input", async () => {
  currentCaller = userOne
  for (const body of [
    {},
    { message: "" },
    { message: "   " },
    { message: 123 },
    { message: "hello", model: "other-model" },
    { message: "hello\u0000world" },
  ]) {
    const response = await fetch(`${baseUrl}/chats/general`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })

    assert.equal(response.status, 400)
    assert.equal(
      ((await response.json()) as { error: { code: string } }).error.code,
      "VALIDATION_ERROR",
    )
  }
})

test("POST /chats/general returns a stable error when Gemini fails and saves nothing", async () => {
  currentCaller = userOne
  failGemini = true
  const recordCountBefore = records.length

  try {
    const response = await fetch(`${baseUrl}/chats/general`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "hello" }),
    })

    assert.equal(response.status, 502)
    const body = await response.text()
    assert.ok(body.includes('"code":"AI_PROVIDER_ERROR"'))
    assert.ok(!body.includes("secret"))
    assert.equal(records.length, recordCountBefore)
  } finally {
    failGemini = false
  }
})

test("GET /chats/history requires authentication", async () => {
  currentCaller = null
  const response = await fetch(`${baseUrl}/chats/history`)
  assert.equal(response.status, 401)
  assert.equal(
    ((await response.json()) as { error: { code: string } }).error.code,
    "UNAUTHORIZED",
  )
})

test("GET /chats/history rejects unexpected query parameters and invalid limits", async () => {
  currentCaller = userOne
  for (const query of ["?userId=user-2", "?limit=0", "?limit=101"]) {
    const response = await fetch(`${baseUrl}/chats/history${query}`)
    assert.equal(response.status, 400)
    assert.equal(
      ((await response.json()) as { error: { code: string } }).error.code,
      "VALIDATION_ERROR",
    )
  }
})

test("GET /chats/history returns previous messages only for the authenticated user", async () => {
  currentCaller = userTwo
  const secondUserResponse = await fetch(`${baseUrl}/chats/general`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: "Private question" }),
  })
  assert.equal(secondUserResponse.status, 200)

  currentCaller = userOne
  const response = await fetch(`${baseUrl}/chats/history?limit=10`)
  assert.equal(response.status, 200)

  const payload = (await response.json()) as {
    data: Array<{ role: string; content: string; createdAt: string }>
  }
  assert.deepEqual(
    payload.data.map(({ role, content }) => ({ role, content })),
    [
      { role: "user", content: "Any organic carrots today?" },
      { role: "assistant", content: "Echo: Any organic carrots today?" },
    ],
  )
  for (const message of payload.data) {
    assert.equal(Number.isNaN(Date.parse(message.createdAt)), false)
  }

  currentCaller = userTwo
  const secondUserHistory = (await (
    await fetch(`${baseUrl}/chats/history`)
  ).json()) as {
    data: Array<{ role: string; content: string }>
  }
  assert.deepEqual(
    secondUserHistory.data.map(({ role, content }) => ({ role, content })),
    [
      { role: "user", content: "Private question" },
      { role: "assistant", content: "Echo: Private question" },
    ],
  )

  currentCaller = userOne
  const limited = (await (
    await fetch(`${baseUrl}/chats/history?limit=1`)
  ).json()) as { data: Array<{ role: string; content: string }> }
  assert.deepEqual(
    limited.data.map(({ role, content }) => ({ role, content })),
    [{ role: "assistant", content: "Echo: Any organic carrots today?" }],
  )
})

test("chat endpoints wrap persistence failures in stable errors", async () => {
  const failingRepository: ChatMessageRepository = {
    async ensureIndexes() {},
    async createExchange() {
      throw new Error("db credentials: secret")
    },
    async findByUser() {
      throw new Error("db credentials: secret")
    },
  }
  const failingApp = express()
  failingApp.use(express.json({ limit: "1mb" }))
  failingApp.use(
    "/chats",
    createChatRoute({
      getCaller: async () => userOne,
      createInteraction: async () => ({ output_text: "Fresh apples." }),
      repository: failingRepository,
    }),
  )
  failingApp.use(errorHandler)

  const failingServer = failingApp.listen(0, "127.0.0.1")
  await new Promise<void>((resolve) => failingServer.once("listening", resolve))
  const address = failingServer.address()
  assert.ok(address && typeof address !== "string")

  try {
    const postResponse = await fetch(
      `http://127.0.0.1:${address.port}/chats/general`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "hello" }),
      },
    )
    assert.equal(postResponse.status, 500)
    const postBody = await postResponse.text()
    assert.ok(postBody.includes('"code":"CHAT_PERSISTENCE_ERROR"'))
    assert.ok(!postBody.includes("secret"))

    const getResponse = await fetch(
      `http://127.0.0.1:${address.port}/chats/history`,
    )
    assert.equal(getResponse.status, 500)
    const getBody = await getResponse.text()
    assert.ok(getBody.includes('"code":"CHAT_HISTORY_ERROR"'))
    assert.ok(!getBody.includes("secret"))
  } finally {
    await new Promise<void>((resolve, reject) => {
      failingServer.close((error) => (error ? reject(error) : resolve()))
      failingServer.closeAllConnections()
    })
  }
})
