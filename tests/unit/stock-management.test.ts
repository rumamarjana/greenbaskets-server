import assert from "node:assert/strict"
import test from "node:test"

import { ObjectId, type Document } from "mongodb"

import { AppError } from "../../src/lib/errors.ts"
import type { AuthenticatedUser } from "../../src/modules/auth/types/auth.types.ts"
import type {
  CatalogProduct,
  CatalogStockRepository,
} from "../../src/modules/cart/types/cart.types.ts"
import type {
  OrderRepository,
} from "../../src/modules/order/models/order.model.ts"
import {
  createOrder,
  markOrderPaid,
  updateManagerOrderStatus,
} from "../../src/modules/order/services/order.service.ts"
import type { OrderRecord } from "../../src/modules/order/types/order.types.ts"
import { createOrderSchema } from "../../src/modules/order/validation/order.validation.ts"
import {
  createStockAdjustmentRepository,
  type StockChange,
} from "../../src/modules/product/models/stock.model.ts"

const STORE_ID = new ObjectId().toHexString()
const APPLE_ID = new ObjectId().toHexString()
const TOMATO_ID = new ObjectId().toHexString()

const customer: AuthenticatedUser = {
  id: "customer-1",
  name: "Shopper",
  email: "shopper@example.com",
  role: "CUSTOMER",
}
const manager: AuthenticatedUser = {
  id: "manager-1",
  name: "Manager",
  email: "manager@example.com",
  role: "STORE_MANAGER",
}

type StockDocument = {
  _id: ObjectId
  productId?: ObjectId
  storeId?: ObjectId
  available?: number
  stock?: number
}

function matches(document: StockDocument, filter: Record<string, unknown>): boolean {
  return Object.entries(filter).every(([key, expected]) => {
    const value = (document as unknown as Record<string, unknown>)[key]
    if (
      expected &&
      typeof expected === "object" &&
      "$in" in expected &&
      Array.isArray(expected.$in)
    ) {
      return expected.$in.some((candidate: unknown) =>
        candidate instanceof ObjectId
          ? value instanceof ObjectId && candidate.equals(value)
          : String(candidate) === String(value),
      )
    }
    if (
      expected &&
      typeof expected === "object" &&
      "$gte" in expected &&
      typeof expected.$gte === "number"
    ) {
      return typeof value === "number" && value >= expected.$gte
    }
    if (expected && typeof expected === "object" && "$ne" in expected) {
      return value !== expected.$ne
    }
    if (expected instanceof ObjectId) {
      return value instanceof ObjectId && expected.equals(value)
    }
    return value === expected
  })
}

function createStubCollection(documents: StockDocument[]) {
  const updates: Array<{ filter: Document; update: Document }> = []
  const collection = {
    documents,
    updates,
    async findOne(filter: Document) {
      return documents.find((doc) => matches(doc, filter)) ?? null
    },
    async findOneAndUpdate(
      filter: Document,
      update: Document,
      options?: Document,
    ) {
      updates.push({ filter, update })
      const index = documents.findIndex((doc) => matches(doc, filter))
      if (index < 0) return null
      const target = documents[index]!
      for (const [field, amount] of Object.entries(
        (update.$inc ?? {}) as Record<string, number>,
      )) {
        ;(target as unknown as Record<string, number>)[field] =
          ((target as unknown as Record<string, number>)[field] ?? 0) + amount
      }
      return options?.returnDocument === "after" ? target : documents[index - 1] ?? null
    },
    async updateOne(filter: Document, update: Document) {
      updates.push({ filter, update })
      const target = documents.find((doc) => matches(doc, filter))
      if (!target) return { matchedCount: 0 }
      for (const [field, amount] of Object.entries(
        (update.$inc ?? {}) as Record<string, number>,
      )) {
        ;(target as unknown as Record<string, number>)[field] =
          ((target as unknown as Record<string, number>)[field] ?? 0) + amount
      }
      return { matchedCount: 1 }
    },
  }
  return collection as unknown as Parameters<
    typeof createStockAdjustmentRepository
  >[0]["inventory"] & {
    documents: StockDocument[]
    updates: Array<{ filter: Document; update: Document }>
  }
}

function makeProduct(id: string, stock: number): CatalogProduct {
  return {
    id,
    storeId: STORE_ID,
    name: "Fresh Produce",
    unit: "kg",
    imageKey: null,
    status: "active",
    deletedAt: null,
    price: { amount: "100.00", currency: "BDT" },
    stock,
  }
}

function makeDeliveryDetails() {
  return {
    address: { line1: "12 Green Road", city: "Dhaka", postalCode: "1207", country: "BD" },
    contact: { name: "Shopper", phone: "+8801712345678" },
  }
}

function makeInput(productId: string, quantity: number) {
  return createOrderSchema.parse({
    items: [{ productId, quantity }],
    deliveryDetails: makeDeliveryDetails(),
  })
}

function makeOrder(overrides: Partial<OrderRecord> = {}): OrderRecord {
  return {
    id: new ObjectId().toHexString(),
    userId: customer.id,
    customer: { userId: customer.id, name: customer.name, email: customer.email },
    storeId: STORE_ID,
    items: [
      {
        productId: APPLE_ID,
        name: "Apples",
        unit: "kg",
        imageKey: null,
        quantity: 2,
        unitPrice: { amount: "100.00", currency: "BDT" },
        lineTotal: { amount: "200.00", currency: "BDT" },
      },
    ],
    pricing: {
      subtotal: { amount: "200.00", currency: "BDT" },
      total: { amount: "200.00", currency: "BDT" },
      currency: "BDT",
    },
    deliveryDetails: makeDeliveryDetails(),
    orderStatus: "pending",
    paymentStatus: "unpaid",
    stockDeducted: true,
    stockRestored: false,
    createdAt: "2026-12-20T10:00:00.000Z",
    updatedAt: "2026-12-20T10:00:00.000Z",
    ...overrides,
  }
}

function makeStoresStub() {
  return {
    find: () => ({
      toArray: async () => [
        { _id: new ObjectId(STORE_ID), ownerId: manager.id, deletedAt: null },
      ],
    }),
  } as unknown as NonNullable<
    Parameters<typeof updateManagerOrderStatus>[2]["stores"]
  >
}

function createMemoryOrders(initial: OrderRecord[] = []): OrderRepository & {
  records: OrderRecord[]
  failCreate: boolean
  failStatusUpdate: boolean
} {
  const repository = {
    records: initial,
    failCreate: false,
    failStatusUpdate: false,
    async ensureIndexes() {},
    async create(order: OrderRecord) {
      if (repository.failCreate) throw new Error(" persistence failed")
      repository.records.push(order)
      return order
    },
    async findById(orderId: string) {
      return repository.records.find((order) => order.id === orderId) ?? null
    },
    async findByUserId(userId: string) {
      return repository.records.filter((order) => order.userId === userId)
    },
    async findByStoreId(storeId: string) {
      return repository.records.filter((order) => order.storeId === storeId)
    },
    async updatePaymentStatus(orderId: string, status: OrderRecord["paymentStatus"]) {
      const target = repository.records.find((order) => order.id === orderId)
      if (!target || target.paymentStatus === status) return false
      target.paymentStatus = status
      return true
    },
    async updateOrderStatus(
      orderId: string,
      status: OrderRecord["orderStatus"],
      expectedStatus?: OrderRecord["orderStatus"],
      options?: { restoreStock?: boolean; clearStockRestored?: boolean },
    ) {
      if (repository.failStatusUpdate) return null
      const target = repository.records.find((order) => order.id === orderId)
      if (
        !target ||
        (expectedStatus !== undefined && target.orderStatus !== expectedStatus) ||
        (options?.restoreStock && target.stockRestored === true)
      ) {
        return null
      }
      target.orderStatus = status
      if (options?.restoreStock) target.stockRestored = true
      if (options?.clearStockRestored) target.stockRestored = false
      target.updatedAt = new Date().toISOString()
      return target
    },
  }
  return repository
}

test("stock repository uses guarded atomic decrements, prevents negatives, and compensates failures", async () => {
  const inventoryDocs: StockDocument[] = [
    { _id: new ObjectId(), productId: new ObjectId(APPLE_ID), available: 5 },
  ]
  const productDocs: StockDocument[] = [
    { _id: new ObjectId(TOMATO_ID), stock: 1 },
  ]
  const inventory = createStubCollection(inventoryDocs)
  const products = createStubCollection(productDocs)
  const repository = createStockAdjustmentRepository({
    inventory: inventory as never,
    products: products as never,
  })

  // Second line fails; first line must be restored.
  await assert.rejects(
    () =>
      repository.deduct([
        { productId: APPLE_ID, quantity: 3 },
        { productId: TOMATO_ID, quantity: 2 },
      ]),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 422 &&
      error.code === "INSUFFICIENT_STOCK",
  )
  assert.equal(inventoryDocs[0]?.available, 5)
  assert.equal(productDocs[0]?.stock, 1)

  // Guarded updates include $gte checks and $inc deltas.
  assert.ok(
    inventory.updates.some(
      (entry) =>
        (entry.filter.available as Document).$gte === 3 &&
        (entry.update.$inc as Document).available === -3,
    ),
  )
  assert.ok(
    products.updates.some(
      (entry) =>
        (entry.filter.stock as Document).$gte === 2 &&
        (entry.update.$inc as Document).stock === -2,
    ),
  )

  // Exhausting stock then adding one more never drives stock below zero.
  await repository.deduct([{ productId: APPLE_ID, quantity: 5 }])
  assert.equal(inventoryDocs[0]?.available, 0)
  await assert.rejects(
    () => repository.deduct([{ productId: APPLE_ID, quantity: 1 }]),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 422 &&
      error.code === "OUT_OF_STOCK",
  )
  assert.equal(inventoryDocs[0]?.available, 0)

  await repository.restore([
    { productId: APPLE_ID, quantity: 2 },
    { productId: TOMATO_ID, quantity: 1 },
  ])
  assert.equal(inventoryDocs[0]?.available, 2)
  assert.equal(productDocs[0]?.stock, 2)
})

test("createOrder deducts stock atomically, rejects overselling, and rolls back on persistence failure", async () => {
  const productDocs: StockDocument[] = [
    { _id: new ObjectId(APPLE_ID), stock: 3 },
  ]
  const products = createStubCollection(productDocs)
  const stock = createStockAdjustmentRepository({
    inventory: createStubCollection([]) as never,
    products: products as never,
  })
  const catalog: CatalogStockRepository = {
    async findActiveProduct(productId) {
      return productId === APPLE_ID ? makeProduct(APPLE_ID, productDocs[0]?.stock ?? 0) : null
    },
  }
  const orders = createMemoryOrders()

  const created = await createOrder(customer, makeInput(APPLE_ID, 2), {
    orderRepository: orders,
    catalog,
    stock,
  })
  assert.equal(created.stockDeducted, true)
  assert.equal(created.stockRestored, false)
  assert.equal(productDocs[0]?.stock, 1)

  await assert.rejects(
    () => createOrder(customer, makeInput(APPLE_ID, 2), { orderRepository: orders, catalog, stock }),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 422 &&
      error.code === "INSUFFICIENT_STOCK",
  )
  assert.equal(productDocs[0]?.stock, 1)
  assert.equal(orders.records.length, 1)

  orders.failCreate = true
  await assert.rejects(
    () => createOrder(customer, makeInput(APPLE_ID, 1), { orderRepository: orders, catalog, stock }),
    (error: unknown) => error instanceof Error,
  )
  assert.equal(productDocs[0]?.stock, 1)
})

test("eligible cancellations restore stock once; ineligible or failed restorations do not leak stock", async () => {
  // Stock already reflects the 2 units deducted for `order`.
  const productDocs: StockDocument[] = [
    { _id: new ObjectId(APPLE_ID), stock: 8 },
  ]
  const products = createStubCollection(productDocs)
  const stock = createStockAdjustmentRepository({
    inventory: createStubCollection([]) as never,
    products: products as never,
  })
  const order = makeOrder()
  const orders = createMemoryOrders([order])
  const deps = {
    orderRepository: orders,
    stock,
    stores: makeStoresStub(),
    assignedStoreId: STORE_ID,
  }

  // Non-cancellation transition does not restore stock.
  await updateManagerOrderStatus(manager, order.id, { orderStatus: "processing" }, deps)
  assert.equal(productDocs[0]?.stock, 8)

  const paid = await markOrderPaid(order.id, "200.00", { orderRepository: orders })
  assert.equal(paid, true)
  assert.equal(productDocs[0]?.stock, 8)

  const cancelled = await updateManagerOrderStatus(
    manager,
    order.id,
    { orderStatus: "cancelled" },
    deps,
  )
  assert.equal(cancelled.orderStatus, "cancelled")
  assert.equal(cancelled.stockRestored, true)
  assert.equal(productDocs[0]?.stock, 10)

  // Repeated/concurrent cancellation is blocked by the order-level guard.
  await assert.rejects(
    () => updateManagerOrderStatus(manager, order.id, { orderStatus: "cancelled" }, deps),
    (error: unknown) =>
      error instanceof AppError && error.code === "INVALID_STATUS_TRANSITION",
  )
  assert.equal(productDocs[0]?.stock, 10)

  // Legacy orders that never deducted stock do not restore on cancellation.
  const legacy = makeOrder({ stockDeducted: false, orderStatus: "pending" })
  orders.records.push(legacy)
  await updateManagerOrderStatus(manager, legacy.id, { orderStatus: "cancelled" }, deps)
  assert.equal(productDocs[0]?.stock, 10)
})

test("restore failure rolls back the cancellation guard so it can be retried", async () => {
  const order = makeOrder()
  const orders = createMemoryOrders([order])
  let failRestore = true
  const restoreCalls: StockChange[][] = []
  const stock = {
    async deduct() {},
    async restore(items: readonly StockChange[]) {
      restoreCalls.push([...items])
      if (failRestore) throw new Error("stock write failed")
    },
  }

  await assert.rejects(
    () =>
      updateManagerOrderStatus(
        manager,
        order.id,
        { orderStatus: "cancelled" },
        {
          orderRepository: orders,
          stock,
          stores: makeStoresStub(),
          assignedStoreId: STORE_ID,
        },
      ),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 500 &&
      error.code === "STOCK_RESTORE_FAILED",
  )
  assert.equal(order.orderStatus, "pending")
  assert.equal(order.stockRestored, false)

  failRestore = false
  const retried = await updateManagerOrderStatus(
    manager,
    order.id,
    { orderStatus: "cancelled" },
    {
      orderRepository: orders,
      stock,
      stores: makeStoresStub(),
      assignedStoreId: STORE_ID,
    },
  )
  assert.equal(retried.orderStatus, "cancelled")
  assert.equal(retried.stockRestored, true)
  assert.equal(restoreCalls.length, 2)
})
