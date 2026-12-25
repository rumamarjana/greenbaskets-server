import assert from "node:assert/strict"
import test, { after, before } from "node:test"

import express from "express"

// Keep Better Auth's background index creation away from any configured database.
process.env.MONGODB_URI =
  "mongodb://127.0.0.1:27017/greenbasket_payment_route_test?serverSelectionTimeoutMS=100"

const { disconnectFromMongoDB } = await import("../../src/config/db.ts")
const { errorHandler } = await import("../../src/lib/errors.ts")
const { paymentRouter } = await import("../../src/modules/payment/payment.route.ts")

let baseUrl = ""
let server: ReturnType<ReturnType<typeof express>["listen"]>

before(async () => {
  const app = express()
  app.use(express.json({ limit: "1mb" }))
  app.use("/payments", paymentRouter)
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

test("GET /payments/init requires a valid orderId and authentication", async () => {
  const invalid = await fetch(`${baseUrl}/payments/init`)
  assert.equal(invalid.status, 400)
  assert.equal(
    ((await invalid.json()) as { error: { code: string } }).error.code,
    "VALIDATION_ERROR",
  )

  const unauthorized = await fetch(
    `${baseUrl}/payments/init?orderId=676a12345678901234567899`,
  )
  assert.equal(unauthorized.status, 401)
  assert.equal(
    ((await unauthorized.json()) as { error: { code: string } }).error.code,
    "UNAUTHORIZED",
  )
})
