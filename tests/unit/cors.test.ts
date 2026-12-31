import assert from "node:assert/strict"
import test, { after, before } from "node:test"

import express from "express"

process.env.MONGODB_URI ??= "mongodb://127.0.0.1:27017/greenbasket_cors_test"
process.env.BETTER_AUTH_SECRET ??= "cors-test-secret-at-least-32-characters-long"
process.env.GEMINI_API_KEY ??= "cors-test-gemini-key"
process.env.GEMINI_AI_MODEL ??= "gemini-2.5-flash"

const { corsMiddleware } = await import("../../src/middleware/cors.ts")
const { errorHandler } = await import("../../src/lib/errors.ts")

let baseUrl = ""
let server: ReturnType<ReturnType<typeof express>["listen"]>

before(async () => {
  const app = express()
  app.use(corsMiddleware)
  app.get("/api/v1/products", (_req, res) => {
    res.json({ data: [] })
  })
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
})

for (const origin of [
  "http://localhost:3000",
  "https://greenbaskets-client.vercel.app",
]) {
  test(`OPTIONS preflight succeeds for ${origin}`, async () => {
    const response = await fetch(`${baseUrl}/api/v1/products`, {
      method: "OPTIONS",
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "content-type",
      },
    })

    assert.equal(response.status, 204)
    assert.equal(response.headers.get("access-control-allow-origin"), origin)
    assert.equal(response.headers.get("access-control-allow-credentials"), "true")
    assert.match(
      response.headers.get("access-control-allow-methods") ?? "",
      /\bGET\b/,
    )
    assert.match(
      response.headers.get("access-control-allow-headers") ?? "",
      /content-type/i,
    )
  })

  test(`GET /api/v1/products allows credentialed requests from ${origin}`, async () => {
    const response = await fetch(`${baseUrl}/api/v1/products`, {
      headers: { Origin: origin },
    })

    assert.equal(response.status, 200)
    assert.equal(response.headers.get("access-control-allow-origin"), origin)
    assert.equal(response.headers.get("access-control-allow-credentials"), "true")
    assert.deepEqual(await response.json(), { data: [] })
  })
}

test("OPTIONS preflight rejects an untrusted origin without reaching routes", async () => {
  const response = await fetch(`${baseUrl}/api/v1/products`, {
    method: "OPTIONS",
    headers: {
      Origin: "https://evil.example.com",
      "Access-Control-Request-Method": "GET",
    },
  })

  assert.equal(response.status, 403)
  assert.equal(response.headers.get("access-control-allow-origin"), null)
  assert.equal(
    ((await response.json()) as { error: { code: string } }).error.code,
    "CORS_ORIGIN_NOT_ALLOWED",
  )
})

test("GET from an untrusted origin is blocked", async () => {
  const response = await fetch(`${baseUrl}/api/v1/products`, {
    headers: { Origin: "https://evil.example.com" },
  })

  assert.equal(response.status, 403)
  assert.equal(response.headers.get("access-control-allow-origin"), null)
})

test("requests without an Origin header are allowed without CORS headers", async () => {
  const response = await fetch(`${baseUrl}/api/v1/products`)

  assert.equal(response.status, 200)
  assert.equal(response.headers.get("access-control-allow-origin"), null)
})
