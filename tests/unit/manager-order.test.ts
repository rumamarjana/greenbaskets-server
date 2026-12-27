import assert from "node:assert/strict"
import test from "node:test"

import { ObjectId, type Document } from "mongodb"

import type { AuthenticatedUser } from "../../src/modules/auth/types/auth.types.ts"
import type { OrderRepository } from "../../src/modules/order/models/order.model.ts"
import {
  getManagerOrder,
  getManagerOrders,
  updateManagerOrderStatus,
} from "../../src/modules/order/services/order.service.ts"
import type { OrderRecord } from "../../src/modules/order/types/order.types.ts"
import {
  managerQuerySchema,
  updateOrderStatusSchema,
} from "../../src/modules/order/validation/order.validation.ts"

const STORE_ID = new ObjectId().toHexString()
const OTHER_STORE_ID = new ObjectId().toHexString()
const ORDER_ID = new ObjectId().toHexString()
const OTHER_ORDER_ID = new ObjectId().toHexString()

const manager: AuthenticatedUser = {
  id: "manager-1",
  name: "Store Manager",
  email: "manager@example.com",
  role: "STORE_MANAGER",
}

function makeOrder(overrides: Partial<OrderRecord> = {}): OrderRecord {
  return {
    id: ORDER_ID,
    userId: "customer-1",
    customer: {
      userId: "customer-1",
      name: "Happy Shopper",
      email: "shopper@example.com",
    },
    storeId: STORE_ID,
    items: [
      {
        productId: new ObjectId().toHexString(),
        name: "Apples",
        unit: "kg",
        imageKey: null,
        quantity: 2,
        unitPrice: { amount: "10.00", currency: "BDT" },
        lineTotal: { amount: "20.00", currency: "BDT" },
      },
    ],
    pricing: {
      subtotal: { amount: "20.00", currency: "BDT" },
      total: { amount: "20.00", currency: "BDT" },
      currency: "BDT",
    },
    deliveryDetails: {
      address: {
        line1: "12 Green Road",
        city: "Dhaka",
        postalCode: "1207",
        country: "BD",
      },
      contact: { name: "Happy Shopper", phone: "+8801712345678" },
    },
    orderStatus: "pending",
    paymentStatus: "paid",
    createdAt: "2026-12-27T10:00:00.000Z",
    updatedAt: "2026-12-27T10:00:00.000Z",
    ...overrides,
  }
}

function stubStores(docs: Document[]) {
  return {
    find: (() => ({ toArray: async () => docs })) as unknown as {
      find: NonNullable<Parameters<typeof getManagerOrders>[1]["stores"]>["find"]
    },
  }
}

function stubOrders(order: OrderRecord) {
  const updates: Array<{ orderId: string; status: string }> = []
  const repository: OrderRepository = {
    ensureIndexes: async () => {},
    create: async (created) => created,
    findById: async (orderId) => (orderId === order.id ? order : null),
    findByUserId: async () => [order],
    findByStoreId: async (storeId) =>
      storeId === order.storeId ? [order] : [],
    updatePaymentStatus: async () => false,
    updateOrderStatus: async (orderId, status) => {
      updates.push({ orderId, status })
      order.orderStatus = status
      return order
    },
  }
  return { repository, updates }
}

const assignedStores = () =>
  stubStores([
    { _id: new ObjectId(STORE_ID), ownerId: "manager-1", deletedAt: null },
  ])

test("manager order validation schemas reject untrusted authoritative fields", () => {
  assert.deepEqual(managerQuerySchema.safeParse({}).success, true)
  assert.equal(managerQuerySchema.safeParse({ storeId: STORE_ID }).success, false)
  assert.deepEqual(
    updateOrderStatusSchema.safeParse({ orderStatus: "processing" }).data,
    { orderStatus: "processing" },
  )
  assert.equal(
    updateOrderStatusSchema.safeParse({
      orderStatus: "delivered",
      paymentStatus: "paid",
    }).success,
    false,
  )
  assert.equal(
    updateOrderStatusSchema.safeParse({ orderStatus: "invalid" }).success,
    false,
  )
})

test("getManagerOrders enforces STORE_MANAGER and store assignment", async () => {
  const order = makeOrder()
  const { repository } = stubOrders(order)
  const deps = { orderRepository: repository, stores: assignedStores() }

  await assert.rejects(
    getManagerOrders(null, deps),
    (error: unknown) =>
      error instanceof Error && "code" in error && error.code === "UNAUTHORIZED",
  )
  await assert.rejects(
    getManagerOrders({ ...manager, role: "CUSTOMER" }, deps),
    (error: unknown) =>
      error instanceof Error && "code" in error && error.code === "FORBIDDEN",
  )
  await assert.rejects(
    getManagerOrders(manager, {
      orderRepository: repository,
      stores: stubStores([]),
    }),
    (error: unknown) =>
      error instanceof Error && error.code === "STORE_NOT_ASSIGNED",
  )
  await assert.rejects(
    getManagerOrders(manager, {
      orderRepository: repository,
      stores: stubStores([
        { _id: new ObjectId(), ownerId: "manager-1" },
        { _id: new ObjectId(), ownerId: "manager-1" },
      ]),
    }),
    (error: unknown) =>
      error instanceof Error && error.code === "STORE_ASSIGNMENT_AMBIGUOUS",
  )

  assert.equal((await getManagerOrders(manager, deps)).length, 1)
})

test("getManagerOrder enforces store ownership without leaking other stores' orders", async () => {
  const order = makeOrder()
  const { repository } = stubOrders(order)
  const deps = { orderRepository: repository, stores: assignedStores() }

  const loaded = await getManagerOrder(manager, ORDER_ID, deps)
  assert.equal(loaded.id, ORDER_ID)

  await assert.rejects(
    getManagerOrder(manager, OTHER_ORDER_ID, deps),
    (error: unknown) =>
      error instanceof Error &&
      error.code === "ORDER_NOT_FOUND" &&
      "status" in error &&
      error.status === 404,
  )
})

test("updateManagerOrderStatus enforces ownership, transitions, and payment authority", async () => {
  const order = makeOrder()
  const { repository, updates } = stubOrders(order)
  const deps = { orderRepository: repository, stores: assignedStores() }

  const updated = await updateManagerOrderStatus(
    manager,
    ORDER_ID,
    { orderStatus: "processing" },
    deps,
  )
  assert.equal(updated.orderStatus, "processing")
  assert.deepEqual(updates, [{ orderId: ORDER_ID, status: "processing" }])

  await assert.rejects(
    updateManagerOrderStatus(
      manager,
      ORDER_ID,
      { orderStatus: "pending" },
      deps,
    ),
    (error: unknown) =>
      error instanceof Error && error.code === "INVALID_STATUS_TRANSITION",
  )

  const unpaid = makeOrder({ paymentStatus: "unpaid", orderStatus: "ready_for_delivery" })
  const unpaidStub = stubOrders(unpaid)
  await assert.rejects(
    updateManagerOrderStatus(
      manager,
      ORDER_ID,
      { orderStatus: "delivered" },
      { orderRepository: unpaidStub.repository, stores: assignedStores() },
    ),
    (error: unknown) =>
      error instanceof Error &&
      error.code === "PAYMENT_REQUIRED" &&
      "status" in error &&
      error.status === 422,
  )

  const otherStore = makeOrder({ storeId: OTHER_STORE_ID })
  const otherStub = stubOrders(otherStore)
  await assert.rejects(
    updateManagerOrderStatus(
      manager,
      ORDER_ID,
      { orderStatus: "processing" },
      { orderRepository: otherStub.repository, stores: assignedStores() },
    ),
    (error: unknown) =>
      error instanceof Error &&
      error.code === "ORDER_NOT_FOUND" &&
      "status" in error &&
      error.status === 404,
  )
  assert.equal(otherStub.updates.length, 0)
})
