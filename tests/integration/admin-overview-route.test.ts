import assert from "node:assert/strict"
import test, { after, before } from "node:test"

import express from "express"

// Keep Better Auth's background index creation away from any configured database.
process.env.MONGODB_URI =
  "mongodb://127.0.0.1:27017/greenbasket_admin_overview_route_test?serverSelectionTimeoutMS=100"

const { disconnectFromMongoDB } = await import("../../src/config/db.ts")
const { errorHandler } = await import("../../src/lib/errors.ts")
const { adminRouter } = await import(
  "../../src/modules/admin/routes/admin.route.ts"
)

let baseUrl = ""
let server: ReturnType<ReturnType<typeof express>["listen"]>

before(async () => {
  const app = express()
  app.use(express.json({ limit: "1mb" }))
  app.use("/admin", adminRouter)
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

test("GET /admin/overview requires authentication", async () => {
  const response = await fetch(`${baseUrl}/admin/overview`)
  assert.equal(response.status, 401)
  assert.equal(
    ((await response.json()) as { error: { code: string } }).error.code,
    "UNAUTHORIZED",
  )
})

test("GET /admin/dashboard/overview alias also requires authentication", async () => {
  const response = await fetch(`${baseUrl}/admin/dashboard/overview`)
  assert.equal(response.status, 401)
  assert.equal(
    ((await response.json()) as { error: { code: string } }).error.code,
    "UNAUTHORIZED",
  )
})

test("GET /admin/overview rejects unexpected query parameters", async () => {
  const response = await fetch(`${baseUrl}/admin/overview?limit=5`)
  assert.equal(response.status, 400)
  assert.equal(
    ((await response.json()) as { error: { code: string } }).error.code,
    "VALIDATION_ERROR",
  )
})
