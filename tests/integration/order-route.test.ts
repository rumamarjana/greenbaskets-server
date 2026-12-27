import assert from "node:assert/strict"
import test, { after, before } from "node:test"

import express from "express"
import { ObjectId } from "mongodb"

// Keep Better Auth's background index creation away from any configured database.
process.env.MONGODB_URI =
  "mongodb://127.0.0.1:27017/greenbasket_order_route_test?serverSelectionTimeoutMS=100"

const { disconnectFromMongoDB } = await import("../../src/config/db.ts")
const { errorHandler } = await import("../../src/lib/errors.ts")
const { orderRouter } = await import(
  "../../src/modules/order/routes/order.route.ts"
)

let baseUrl = ""
let server: ReturnType<ReturnType<typeof express>["listen"]>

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

const validBody = {
  items: [{ productId: new ObjectId().toHexString(), quantity: 2 }],
  deliveryDetails: {
    address: {
      line1: "12 Green Road",
      city: "Dhaka",
      postalCode: "1207",
      country: "BD",
    },
    contact: {
      name: "Fresh Shopper",
      phone: "+8801712345678",
    },
  },
}

async function postOrder(body: unknown) {
  const response = await fetch(`${baseUrl}/orders`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })
  return {
    status: response.status,
    body: (await response.json()) as {
      error?: { code: string; message: string }
    },
  }
}

test("POST /orders rejects client-supplied authoritative fields with VALIDATION_ERROR", async () => {
  const result = await postOrder({
    ...validBody,
    orderStatus: "paid",
    paymentStatus: "paid",
  })

  assert.equal(result.status, 400)
  assert.equal(result.body.error?.code, "VALIDATION_ERROR")
})

test("POST /orders requires authentication", async () => {
  const result = await postOrder(validBody)

  assert.equal(result.status, 401)
  assert.equal(result.body.error?.code, "UNAUTHORIZED")
})

test("GET /orders requires authentication", async () => {
  const response = await fetch(`${baseUrl}/orders`)
  assert.equal(response.status, 401)
  assert.equal(
    ((await response.json()) as { error: { code: string } }).error.code,
    "UNAUTHORIZED",
  )
})

test("GET /orders/:orderId requires authentication and validates the orderId", async () => {
  const unauthorized = await fetch(`${baseUrl}/orders/${new ObjectId().toHexString()}`)
  assert.equal(unauthorized.status, 401)
  assert.equal(
    ((await unauthorized.json()) as { error: { code: string } }).error.code,
    "UNAUTHORIZED",
  )

  const invalid = await fetch(`${baseUrl}/orders/not-an-id`)
  assert.equal(invalid.status, 400)
  assert.equal(
    ((await invalid.json()) as { error: { code: string } }).error.code,
    "VALIDATION_ERROR",
  )
})
