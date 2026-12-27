import assert from "node:assert/strict"
import test, { after, before } from "node:test"

import express from "express"

// Keep Better Auth's background index creation away from any configured database.
process.env.MONGODB_URI =
  "mongodb://127.0.0.1:27017/greenbasket_manager_order_route_test?serverSelectionTimeoutMS=100"

const { disconnectFromMongoDB } = await import("../../src/config/db.ts")
const { errorHandler } = await import("../../src/lib/errors.ts")
const { orderRouter } = await import("../../src/modules/order/routes/order.route.ts")

let baseUrl = ""
let server: ReturnType<ReturnType<typeof express>["listen"]>
const orderId = "507f1f77bcf86cd799439011"

before(async () => {
  const app = express()
  app.use(express.json({ limit: "1mb" }))
  app.use("/orders", orderRouter)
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

test("GET /orders/manager requires authentication", async () => {
  const response = await fetch(`${baseUrl}/orders/manager`)
  assert.equal(response.status, 401)
  assert.equal(
    ((await response.json()) as { error: { code: string } }).error.code,
    "UNAUTHORIZED",
  )
})

test("GET /orders/manager/:orderId validates the orderId before auth", async () => {
  const response = await fetch(`${baseUrl}/orders/manager/not-an-id`)
  assert.equal(response.status, 400)
  assert.equal(
    ((await response.json()) as { error: { code: string } }).error.code,
    "VALIDATION_ERROR",
  )

  const unauthorized = await fetch(`${baseUrl}/orders/manager/${orderId}`)
  assert.equal(unauthorized.status, 401)
})

test("PATCH /orders/manager/:orderId/status validates the status body", async () => {
  const response = await fetch(`${baseUrl}/orders/manager/${orderId}/status`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ orderStatus: "delivered", paymentStatus: "paid" }),
  })
  assert.equal(response.status, 400)
  assert.equal(
    ((await response.json()) as { error: { code: string } }).error.code,
    "VALIDATION_ERROR",
  )

  const unauthorized = await fetch(`${baseUrl}/orders/manager/${orderId}/status`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ orderStatus: "processing" }),
  })
  assert.equal(unauthorized.status, 401)
})
