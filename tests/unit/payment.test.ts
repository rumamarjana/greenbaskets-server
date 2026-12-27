import assert from "node:assert/strict"
import test from "node:test"

import { Decimal128 } from "mongodb"

import { AppError } from "../../src/lib/errors.ts"
import type { AuthenticatedUser } from "../../src/modules/auth/types/auth.types.ts"
import { orderRepository } from "../../src/modules/order/models/order.model.ts"
import paymentService from "../../src/modules/payment/payment.service.ts"
import { paymentsCollection } from "../../src/modules/payment/payment.model.ts"
import type { OrderRecord } from "../../src/modules/order/types/order.types.ts"

const ORDER_ID = "676a12345678901234567899"
const PRODUCT_ID = "676a12345678901234567892"

function makeOrder(overrides: Partial<OrderRecord> = {}): OrderRecord {
  return {
    id: ORDER_ID,
    userId: "customer-1",
    customer: {
      userId: "customer-1",
      name: "Fresh Shopper",
      email: "shopper@example.com",
    },
    storeId: "676a12345678901234567890",
    items: [
      {
        productId: PRODUCT_ID,
        name: "Apples",
        unit: "kg",
        imageKey: null,
        quantity: 2,
        unitPrice: { amount: "12.50", currency: "BDT" },
        lineTotal: { amount: "25.00", currency: "BDT" },
      },
      {
        productId: PRODUCT_ID,
        name: "Milk",
        unit: "L",
        imageKey: null,
        quantity: 3,
        unitPrice: { amount: "10.25", currency: "BDT" },
        lineTotal: { amount: "30.75", currency: "BDT" },
      },
    ],
    pricing: {
      subtotal: { amount: "55.75", currency: "BDT" },
      total: { amount: "999.00", currency: "BDT" },
      currency: "BDT",
    },
    deliveryDetails: {
      address: {
        line1: "12 Green Road",
        city: "Dhaka",
        postalCode: "1207",
        country: "BD",
      },
      contact: { name: "Fresh Shopper", phone: "+8801712345678" },
    },
    orderStatus: "pending",
    paymentStatus: "unpaid",
    createdAt: "2026-12-26T00:00:00.000Z",
    updatedAt: "2026-12-26T00:00:00.000Z",
    ...overrides,
  }
}

test("calculateOrderTotal sums unitPrice x quantity from persisted order items", () => {
  assert.equal(paymentService.calculateOrderTotal(makeOrder()), "55.75")
})

test("calculateOrderTotal rejects invalid item prices", () => {
  const order = makeOrder()
  order.items[0].unitPrice.amount = "not-a-price"
  assert.throws(
    () => paymentService.calculateOrderTotal(order),
    (error: unknown) =>
      error instanceof AppError && error.code === "INVALID_CATALOG_PRICE",
  )
})

test("createTransactionId returns a distinct UUID on every call", () => {
  const uuidPattern =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
  const ids = new Set(
    Array.from({ length: 100 }, () => paymentService.createTransactionId()),
  )
  assert.equal(ids.size, 100)
  for (const id of ids) {
    assert.match(id, uuidPattern)
  }
})

function stubPaymentPersistence(order: OrderRecord) {
  const originalFindById = orderRepository.findById
  const originalUpdatePaymentStatus = orderRepository.updatePaymentStatus
  const originalUpdateOne = paymentsCollection.updateOne
  const inserted: { filter: Record<string, unknown>; setOnInsert: Record<string, unknown> }[] = []

  orderRepository.findById = async () => order
  orderRepository.updatePaymentStatus = async (_orderId, status) => {
    order.paymentStatus = status
    return true
  }
  paymentsCollection.updateOne = (async (
    filter: Record<string, unknown>,
    update: { $setOnInsert: Record<string, unknown> },
  ) => {
    inserted.push({ filter, setOnInsert: update.$setOnInsert })
    return { upsertedCount: 1 }
  }) as unknown as typeof paymentsCollection.updateOne

  return {
    inserted,
    restore() {
      orderRepository.findById = originalFindById
      orderRepository.updatePaymentStatus = originalUpdatePaymentStatus
      paymentsCollection.updateOne = originalUpdateOne
    },
  }
}

test("confirmPayment marks the order paid and inserts a succeeded payment record", async () => {
  const order = makeOrder()
  order.pricing.total.amount = "55.75"
  const stub = stubPaymentPersistence(order)
  try {
    const confirmed = await paymentService.confirmPayment({
      orderId: ORDER_ID,
      tranId: "TRAN-1",
      valId: "VAL-1",
      amount: "55.75",
      currency: "BDT",
    })

    assert.equal(confirmed, true)
    assert.equal(order.paymentStatus, "paid")
    assert.equal(stub.inserted.length, 1)
    assert.deepEqual(stub.inserted[0].filter, { _id: "TRAN-1" })
    assert.equal(stub.inserted[0].setOnInsert.orderId, ORDER_ID)
    assert.equal(stub.inserted[0].setOnInsert.status, "succeeded")
    assert.equal(stub.inserted[0].setOnInsert.currency, "BDT")
    assert.equal(
      (stub.inserted[0].setOnInsert.amount as Decimal128).toString(),
      "55.75",
    )
  } finally {
    stub.restore()
  }
})

test("confirmPayment does not insert a payment record when the amount mismatches", async () => {
  const order = makeOrder()
  const stub = stubPaymentPersistence(order)
  try {
    const confirmed = await paymentService.confirmPayment({
      orderId: ORDER_ID,
      tranId: "TRAN-1",
      valId: "VAL-1",
      amount: "1.00",
      currency: "BDT",
    })

    assert.equal(confirmed, false)
    assert.equal(order.paymentStatus, "unpaid")
    assert.equal(stub.inserted.length, 0)
  } finally {
    stub.restore()
  }
})

test("loadAllPayments requires the ADMIN role and does not query for other callers", async () => {
  const originalFind = paymentsCollection.find
  let findCalls = 0
  paymentsCollection.find = (() => {
    findCalls += 1
    return { toArray: async () => [] }
  }) as unknown as typeof paymentsCollection.find

  const admin: AuthenticatedUser = {
    id: "admin-1",
    name: "Platform Admin",
    email: "admin@example.com",
    role: "ADMIN",
  }

  try {
    await assert.rejects(
      paymentService.loadAllPayments(null),
      (error: unknown) =>
        error instanceof AppError &&
        error.status === 401 &&
        error.code === "UNAUTHORIZED",
    )
    for (const role of ["CUSTOMER", "STORE_MANAGER", "DELIVERY_PERSON"] as const) {
      await assert.rejects(
        paymentService.loadAllPayments({ ...admin, role }),
        (error: unknown) =>
          error instanceof AppError &&
          error.status === 403 &&
          error.code === "FORBIDDEN",
      )
    }
    assert.equal(findCalls, 0)

    assert.deepEqual(await paymentService.loadAllPayments(admin), [])
    assert.equal(findCalls, 1)
  } finally {
    paymentsCollection.find = originalFind
  }
})
