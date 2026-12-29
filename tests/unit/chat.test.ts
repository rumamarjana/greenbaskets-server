import assert from "node:assert/strict"
import test from "node:test"

import type { ChatHistoryMessage, ChatMessageRepository } from "../../src/modules/chat/types/chat.types.ts"

process.env.GEMINI_API_KEY ||= "test-gemini-key"
process.env.GEMINI_AI_MODEL ||= "test-gemini-model"

const { ObjectId } = await import("mongodb")
const { AppError } = await import("../../src/lib/errors.ts")
const { toRecord } = await import(
  "../../src/modules/chat/models/chat-message.model.ts"
)
const {
  generateGeneralChatReply,
  getGeneralChatHistory,
  sendGeneralChatMessage,
} = await import("../../src/modules/chat/services/chat.service.ts")
const {
  chatHistoryQuerySchema,
  generalChatBodySchema,
} = await import("../../src/modules/chat/validation/chat.validation.ts")

type StoredMessage = ChatHistoryMessage & { userId: string }

const caller = {
  id: "user-1",
  name: "Fresh Shopper",
  email: "shopper@example.com",
  role: "CUSTOMER" as const,
}

function memoryRepository() {
  const records: StoredMessage[] = []
  let sequence = 1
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
  return { records, repository }
}

test("generalChatBodySchema accepts trimmed messages and rejects invalid input", () => {
  assert.deepEqual(
    generalChatBodySchema.parse({ message: "  What apples are fresh?  " }),
    { message: "What apples are fresh?" },
  )
  assert.equal(generalChatBodySchema.safeParse({}).success, false)
  assert.equal(generalChatBodySchema.safeParse({ message: "   " }).success, false)
  assert.equal(generalChatBodySchema.safeParse({ message: 42 }).success, false)
  assert.equal(
    generalChatBodySchema.safeParse({ message: "x".repeat(4001) }).success,
    false,
  )
  assert.equal(
    generalChatBodySchema.safeParse({ message: "hi", model: "other" }).success,
    false,
  )
  assert.equal(
    generalChatBodySchema.safeParse({ message: "hello\u0000world" }).success,
    false,
  )
  assert.equal(
    generalChatBodySchema.safeParse({ message: "Line one\nLine two" }).success,
    true,
  )
})

test("chatHistoryQuerySchema bounds limit and rejects unexpected parameters", () => {
  assert.deepEqual(chatHistoryQuerySchema.parse({}), { limit: 50 })
  assert.deepEqual(chatHistoryQuerySchema.parse({ limit: "10" }), { limit: 10 })
  assert.equal(chatHistoryQuerySchema.safeParse({ limit: 0 }).success, false)
  assert.equal(chatHistoryQuerySchema.safeParse({ limit: 101 }).success, false)
  assert.equal(chatHistoryQuerySchema.safeParse({ userId: "user-2" }).success, false)
})

test("generateGeneralChatReply forwards the user's message and configured model to Gemini", async () => {
  const calls: Array<{ model: string; input: string }> = []
  const reply = await generateGeneralChatReply(
    "What is in season today?",
    async (params) => {
      calls.push(params)
      return { output_text: "  Fresh mangoes and spinach.  " }
    },
  )

  assert.equal(reply, "Fresh mangoes and spinach.")
  assert.deepEqual(calls, [
    { model: "test-gemini-model", input: "What is in season today?" },
  ])
})

test("generateGeneralChatReply wraps Gemini failures without leaking details", async () => {
  await assert.rejects(
    generateGeneralChatReply("hello", async () => {
      throw new Error("secret API key leaked in provider error")
    }),
    (error: unknown) => {
      assert.ok(error instanceof AppError)
      assert.equal(error.status, 502)
      assert.equal(error.code, "AI_PROVIDER_ERROR")
      assert.ok(!error.message.includes("secret"))
      return true
    },
  )
})

test("generateGeneralChatReply rejects empty Gemini responses", async () => {
  await assert.rejects(
    generateGeneralChatReply("hello", async () => ({ output_text: "   " })),
    (error: unknown) => {
      assert.ok(error instanceof AppError)
      assert.equal(error.status, 502)
      assert.equal(error.code, "AI_PROVIDER_ERROR")
      return true
    },
  )
})

test("generateGeneralChatReply rejects malformed Gemini output", async () => {
  for (const output of [undefined, null, 42, {}]) {
    await assert.rejects(
      generateGeneralChatReply("hello", async () => ({
        output_text: output as string | undefined,
      })),
      (error: unknown) => {
        assert.ok(error instanceof AppError)
        assert.equal(error.status, 502)
        assert.equal(error.code, "AI_PROVIDER_ERROR")
        return true
      },
    )
  }
})

test("sendGeneralChatMessage requires an authenticated caller before calling Gemini", async () => {
  const { records, repository } = memoryRepository()
  let providerCalls = 0
  await assert.rejects(
    sendGeneralChatMessage(null, "hello", {
      createInteraction: async () => {
        providerCalls++
        return { output_text: "unexpected" }
      },
      repository,
    }),
    (error: unknown) => {
      assert.ok(error instanceof AppError)
      assert.equal(error.status, 401)
      assert.equal(error.code, "UNAUTHORIZED")
      return true
    },
  )
  assert.equal(providerCalls, 0)
  assert.equal(records.length, 0)
})

test("sendGeneralChatMessage persists user and assistant messages with timestamps", async () => {
  const { records, repository } = memoryRepository()
  const reply = await sendGeneralChatMessage(caller, "Any organic carrots?", {
    createInteraction: async ({ input }) => ({ output_text: `Reply to ${input}` }),
    repository,
  })

  assert.equal(reply, "Reply to Any organic carrots?")
  assert.equal(records.length, 2)
  assert.deepEqual(
    records.map(({ userId, role, content }) => ({ userId, role, content })),
    [
      { userId: "user-1", role: "user", content: "Any organic carrots?" },
      {
        userId: "user-1",
        role: "assistant",
        content: "Reply to Any organic carrots?",
      },
    ],
  )
  for (const record of records) {
    assert.equal(Number.isNaN(Date.parse(record.createdAt)), false)
  }
})

test("sendGeneralChatMessage does not persist when Gemini fails", async () => {
  const { records, repository } = memoryRepository()
  await assert.rejects(
    sendGeneralChatMessage(caller, "hello", {
      createInteraction: async () => {
        throw new Error("provider outage")
      },
      repository,
    }),
    (error: unknown) => {
      assert.ok(error instanceof AppError)
      assert.equal(error.status, 502)
      return true
    },
  )
  assert.equal(records.length, 0)
})

test("sendGeneralChatMessage wraps persistence failures without leaking details", async () => {
  const repository: ChatMessageRepository = {
    async ensureIndexes() {},
    async createExchange() {
      throw new Error("db credentials: secret")
    },
    async findByUser() {
      return []
    },
  }
  await assert.rejects(
    sendGeneralChatMessage(caller, "hello", {
      createInteraction: async () => ({ output_text: "Fresh apples." }),
      repository,
    }),
    (error: unknown) => {
      assert.ok(error instanceof AppError)
      assert.equal(error.status, 500)
      assert.equal(error.code, "CHAT_PERSISTENCE_ERROR")
      assert.ok(!error.message.includes("secret"))
      return true
    },
  )
})

test("getGeneralChatHistory requires an authenticated caller", async () => {
  const { repository } = memoryRepository()
  await assert.rejects(
    getGeneralChatHistory(null, 50, repository),
    (error: unknown) => {
      assert.ok(error instanceof AppError)
      assert.equal(error.status, 401)
      assert.equal(error.code, "UNAUTHORIZED")
      return true
    },
  )
})

test("getGeneralChatHistory scopes results to the caller and respects the limit", async () => {
  const { repository } = memoryRepository()
  await repository.createExchange("user-1", "First", "First reply")
  await repository.createExchange("user-2", "Private", "Private reply")
  await repository.createExchange("user-1", "Second", "Second reply")

  const history = await getGeneralChatHistory(caller, 2, repository)
  assert.deepEqual(
    history.map(({ role, content }) => ({ role, content })),
    [
      { role: "user", content: "Second" },
      { role: "assistant", content: "Second reply" },
    ],
  )
  assert.ok(!history.some((message) => message.content.includes("Private")))
})

test("toRecord normalizes chat message timestamps and fields", () => {
  const id = new ObjectId()
  const createdAt = new Date("2026-12-29T10:15:00.000Z")
  assert.deepEqual(
    toRecord({
      _id: id,
      userId: "user-1",
      role: "user",
      content: "What is fresh today?",
      createdAt,
    }),
    {
      id: id.toHexString(),
      role: "user",
      content: "What is fresh today?",
      createdAt: "2026-12-29T10:15:00.000Z",
    },
  )

  const stringTimestamp = toRecord({
    _id: id,
    userId: "user-1",
    role: "assistant",
    content: "Fresh apples.",
    createdAt: "2026-12-29T10:16:00.000Z",
  })
  assert.equal(stringTimestamp.createdAt, "2026-12-29T10:16:00.000Z")

  const fallback = toRecord({
    _id: id,
    userId: "user-1",
    role: "assistant",
    content: "Fresh apples.",
    createdAt: "not-a-date",
  })
  assert.equal(fallback.createdAt, id.getTimestamp().toISOString())
})

test("getGeneralChatHistory wraps repository failures without leaking details", async () => {
  const repository: ChatMessageRepository = {
    async ensureIndexes() {},
    async createExchange() {
      return []
    },
    async findByUser() {
      throw new Error("db connection string: secret")
    },
  }
  await assert.rejects(
    getGeneralChatHistory(caller, 10, repository),
    (error: unknown) => {
      assert.ok(error instanceof AppError)
      assert.equal(error.status, 500)
      assert.equal(error.code, "CHAT_HISTORY_ERROR")
      assert.ok(!error.message.includes("secret"))
      return true
    },
  )
})
