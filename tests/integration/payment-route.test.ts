import assert from "node:assert/strict"
import test, { after, before } from "node:test"

import express from "express"

// Keep Better Auth's background index creation away from any configured database.
process.env.MONGODB_URI =
  "mongodb://127.0.0.1:27017/greenbasket_payment_route_test?serverSelectionTimeoutMS=100"

const { disconnectFromMongoDB } = await import("../../src/config/db.ts")
const { env } = await import("../../src/config/env.ts")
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

const validBody = {
  orderId: "676a12345678901234567899",
  items: [{ productId: "676a12345678901234567892", quantity: 2 }],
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

async function postInit(body: unknown) {
  const response = await fetch(`${baseUrl}/payments/init`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  })
  return {
    status: response.status,
    body: (await response.json()) as { error?: { code: string } },
  }
}

test("POST /payments/init validates the body and rejects client-supplied authoritative fields", async () => {
  const missing = await postInit({})
  assert.equal(missing.status, 400)
  assert.equal(missing.body.error?.code, "VALIDATION_ERROR")

  const forbidden = await postInit({ ...validBody, total: "1.00", paymentStatus: "paid" })
  assert.equal(forbidden.status, 400)
  assert.equal(forbidden.body.error?.code, "VALIDATION_ERROR")
})

test("POST /payments/init requires authentication", async () => {
  const result = await postInit(validBody)

  assert.equal(result.status, 401)
  assert.equal(result.body.error?.code, "UNAUTHORIZED")
})

test("POST /payments/success redirects to the validated client origin", async () => {
  const response = await fetch(`${baseUrl}/payments/success`, {
    method: "POST",
    redirect: "manual",
  })

  assert.equal(response.status, 302)
  assert.equal(
    response.headers.get("location"),
    `${env.CLIENT_ORIGIN}/payments/success`,
  )
})
