import assert from "node:assert/strict"
import test from "node:test"

import { AppError } from "../../src/lib/errors.ts"
import paymentService from "../../src/modules/payment/payment.service.ts"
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
