import assert from "node:assert/strict"
import test, { after, before } from "node:test"

import express from "express"

import type { OrderRecord } from "../../src/modules/order/types/order.types.ts"

// Keep Better Auth's background index creation away from any configured database.
process.env.MONGODB_URI =
  "mongodb://127.0.0.1:27017/greenbasket_payment_route_test?serverSelectionTimeoutMS=100"

const { disconnectFromMongoDB } = await import("../../src/config/db.ts")
const { env } = await import("../../src/config/env.ts")
const { errorHandler } = await import("../../src/lib/errors.ts")
const { orderRepository } = await import(
  "../../src/modules/order/models/order.model.ts"
)
const { paymentsCollection } = await import(
  "../../src/modules/payment/payment.model.ts"
)
const SSLCommerzPayment = (await import("sslcommerz-lts")).default
const { paymentRouter } = await import("../../src/modules/payment/payment.route.ts")

let baseUrl = ""
let server: ReturnType<ReturnType<typeof express>["listen"]>

before(async () => {
  const app = express()
  app.use(express.json({ limit: "1mb" }))
  app.use(express.urlencoded({ extended: false }))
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

function stubPaymentValidation(validationResult: unknown, orderAmount: string) {
  const originalValidate = SSLCommerzPayment.prototype.validate
  const originalFindById = orderRepository.findById
  const originalUpdatePaymentStatus = orderRepository.updatePaymentStatus
  const originalUpdateOne = paymentsCollection.updateOne
  const updates: string[] = []
  const insertedPayments: Record<string, unknown>[] = []
  let validateCalls = 0
  let paymentStatus = "unpaid"

  SSLCommerzPayment.prototype.validate = async () => {
    validateCalls += 1
    return validationResult
  }
  orderRepository.findById = async () =>
    ({
      pricing: { total: { amount: orderAmount } },
      get paymentStatus() {
        return paymentStatus
      },
    }) as OrderRecord
  orderRepository.updatePaymentStatus = async (_orderId: string, status: string) => {
    if (paymentStatus === status) return false
    paymentStatus = status
    updates.push(status)
    return true
  }
  paymentsCollection.updateOne = (async (
    filter: Record<string, unknown>,
    update: { $setOnInsert: Record<string, unknown> },
  ) => {
    insertedPayments.push({ ...filter, ...update.$setOnInsert })
    return { upsertedCount: 1 }
  }) as unknown as typeof paymentsCollection.updateOne

  return {
    updates,
    insertedPayments,
    get validateCalls() {
      return validateCalls
    },
    restore() {
      SSLCommerzPayment.prototype.validate = originalValidate
      orderRepository.findById = originalFindById
      orderRepository.updatePaymentStatus = originalUpdatePaymentStatus
      paymentsCollection.updateOne = originalUpdateOne
    },
  }
}

async function postSuccess(body: unknown, orderId = validBody.orderId) {
  return fetch(`${baseUrl}/payments/success?orderId=${orderId}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    redirect: "manual",
  })
}

test("POST /payments/success validates payment, updates order status, and redirects to client success", async () => {
  const stub = stubPaymentValidation(
    { status: "VALIDATED", tran_id: "TRAN-1", amount: "55.75" },
    "55.75",
  )
  try {
    const response = await postSuccess({ val_id: "VAL-1", tran_id: "TRAN-1" })
    assert.equal(response.status, 302)
    assert.equal(
      response.headers.get("location"),
      `${env.CLIENT_ORIGIN}/payments/success?orderId=${validBody.orderId}`,
    )
    assert.deepEqual(stub.updates, ["paid"])
    assert.equal(stub.insertedPayments.length, 1)
    assert.equal(stub.insertedPayments[0].status, "succeeded")
  } finally {
    stub.restore()
  }
})

test("POST /payments/success redirects to client failure without updating order when validation fails", async () => {
  const stub = stubPaymentValidation(
    { status: "FAILED", tran_id: "TRAN-1", amount: "55.75" },
    "55.75",
  )
  try {
    const response = await postSuccess({ val_id: "VAL-1", tran_id: "TRAN-1" })
    assert.equal(response.status, 302)
    assert.equal(
      response.headers.get("location"),
      `${env.CLIENT_ORIGIN}/payments/failure?orderId=${validBody.orderId}`,
    )
    assert.deepEqual(stub.updates, [])
  } finally {
    stub.restore()
  }
})

test("POST /payments/success redirects to client failure for invalid callback input", async () => {
  const response = await postSuccess({})
  assert.equal(response.status, 302)
  assert.equal(
    response.headers.get("location"),
    `${env.CLIENT_ORIGIN}/payments/failure`,
  )
})

async function postIpn(body: Record<string, string>) {
  return fetch(`${baseUrl}/payments/ipn?orderId=${validBody.orderId}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
  })
}

test("POST /payments/ipn verifies with SSLCommerz, updates order status, and ignores duplicate callbacks", async () => {
  const stub = stubPaymentValidation(
    { status: "VALIDATED", tran_id: "TRAN-1", amount: "55.75" },
    "55.75",
  )
  try {
    const ipnData = {
      val_id: "VAL-1",
      tran_id: "TRAN-1",
      amount: "55.75",
      currency: "BDT",
      status: "VALIDATED",
    }

    const first = await postIpn(ipnData)
    assert.equal(first.status, 200)
    assert.deepEqual(await first.json(), { success: true })
    assert.deepEqual(stub.updates, ["paid"])
    assert.equal(stub.insertedPayments.length, 1)
    assert.equal(stub.insertedPayments[0].orderId, validBody.orderId)
    assert.equal(stub.insertedPayments[0].status, "succeeded")

    const duplicate = await postIpn(ipnData)
    assert.equal(duplicate.status, 200)
    assert.deepEqual(await duplicate.json(), { success: true, duplicate: true })
    assert.equal(stub.validateCalls, 1)
    assert.deepEqual(stub.updates, ["paid"])
    assert.equal(stub.insertedPayments.length, 1)
  } finally {
    stub.restore()
  }
})

test("POST /payments/ipn does not update order status when verification fails", async () => {
  const stub = stubPaymentValidation(
    { status: "FAILED", tran_id: "TRAN-1", amount: "55.75" },
    "55.75",
  )
  try {
    const response = await postIpn({
      val_id: "VAL-1",
      tran_id: "TRAN-1",
      amount: "55.75",
      currency: "BDT",
      status: "FAILED",
    })
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { success: false })
    assert.deepEqual(stub.updates, [])
    assert.equal(stub.insertedPayments.length, 0)
  } finally {
    stub.restore()
  }
})

test("POST /payments/ipn rejects invalid IPN data", async () => {
  const response = await postIpn({ val_id: "VAL-1" })
  assert.equal(response.status, 400)
  assert.equal(
    ((await response.json()) as { error: { code: string } }).error.code,
    "VALIDATION_ERROR",
  )
})

test("GET /payments requires authentication", async () => {
  const response = await fetch(`${baseUrl}/payments`)
  assert.equal(response.status, 401)
  assert.equal(
    ((await response.json()) as { error: { code: string } }).error.code,
    "UNAUTHORIZED",
  )
})
