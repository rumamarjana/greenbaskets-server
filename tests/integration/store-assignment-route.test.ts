import assert from "node:assert/strict"
import test, { after, before } from "node:test"

import express from "express"

// Keep Better Auth's background index creation away from any configured database.
process.env.MONGODB_URI =
  "mongodb://127.0.0.1:27017/greenbasket_store_assignment_route_test?serverSelectionTimeoutMS=100"

const { disconnectFromMongoDB } = await import("../../src/config/db.ts")
const { errorHandler } = await import("../../src/lib/errors.ts")
const { authRouter } = await import("../../src/modules/auth/routes/auth.route.ts")

let baseUrl = ""
let server: ReturnType<ReturnType<typeof express>["listen"]>

before(async () => {
  const app = express()
  app.use(express.json({ limit: "1mb" }))
  app.use("/auth", authRouter)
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

test("GET /auth/stores requires authentication and rejects unexpected input", async () => {
  const unauthorized = await fetch(`${baseUrl}/auth/stores`)
  assert.equal(unauthorized.status, 401)
  assert.equal(
    ((await unauthorized.json()) as { error: { code: string } }).error.code,
    "UNAUTHORIZED",
  )

  const invalid = await fetch(`${baseUrl}/auth/stores?limit=5`)
  assert.equal(invalid.status, 400)
  assert.equal(
    ((await invalid.json()) as { error: { code: string } }).error.code,
    "VALIDATION_ERROR",
  )
})

test("PATCH /auth/users/:userId/store validates input before authorization", async () => {
  const unauthorized = await fetch(`${baseUrl}/auth/users/manager-1/store`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ storeId: "507f1f77bcf86cd799439011" }),
  })
  assert.equal(unauthorized.status, 401)
  assert.equal(
    ((await unauthorized.json()) as { error: { code: string } }).error.code,
    "UNAUTHORIZED",
  )

  const invalidStore = await fetch(`${baseUrl}/auth/users/manager-1/store`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ storeId: "not-an-object-id" }),
  })
  assert.equal(invalidStore.status, 400)
  assert.equal(
    ((await invalidStore.json()) as { error: { code: string } }).error.code,
    "VALIDATION_ERROR",
  )

  const untrustedFields = await fetch(`${baseUrl}/auth/users/manager-1/store`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      storeId: null,
      role: "ADMIN",
      isActive: false,
    }),
  })
  assert.equal(untrustedFields.status, 400)
})
