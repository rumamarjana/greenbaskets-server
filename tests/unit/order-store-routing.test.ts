import assert from "node:assert/strict"
import test from "node:test"

import { ObjectId, type Document } from "mongodb"

import { AppError } from "../../src/lib/errors.ts"
import { parseOrThrow } from "../../src/lib/validation.ts"
import type { AuthenticatedUser } from "../../src/modules/auth/types/auth.types.ts"
import type {
  CatalogProduct,
  CatalogStockRepository,
} from "../../src/modules/cart/types/cart.types.ts"
import type { StockAdjustmentRepository } from "../../src/modules/product/services/stock.service.ts"
import type { OrderRepository } from "../../src/modules/order/models/order.model.ts"
import {
  createOrder,
  getManagerOrder,
  getManagerOrders,
  updateManagerOrderStatus,
} from "../../src/modules/order/services/order.service.ts"
import type { OrderRecord } from "../../src/modules/order/types/order.types.ts"
import { createOrderSchema } from "../../src/modules/order/validation/order.validation.ts"

const STORE_A = new ObjectId().toHexString()
const STORE_B = new ObjectId().toHexString()
const APPLE_ID = new ObjectId().toHexString()
const MILK_ID = new ObjectId().toHexString()

const customer: AuthenticatedUser = {
  id: "customer-1",
  name: "Shopper",
  email: "shopper@example.com",
  role: "CUSTOMER",
}
const managerA: AuthenticatedUser = {
  id: "manager-a",
  name: "Manager A",
  email: "manager-a@example.com",
  role: "STORE_MANAGER",
}
const managerB: AuthenticatedUser = {
  id: "manager-b",
  name: "Manager B",
  email: "manager-b@example.com",
  role: "STORE_MANAGER",
}

function makeProduct(
  id: string,
  storeId: string,
  name: string,
): CatalogProduct {
  return {
    id,
    storeId,
    name,
    unit: "kg",
    imageKey: null,
    status: "active",
    deletedAt: null,
    price: { amount: "100.00", currency: "BDT" },
    stock: 20,
  }
}

function makeDeliveryDetails() {
  return {
    address: {
      line1: "12 Green Road",
      city: "Dhaka",
      postalCode: "1207",
      country: "BD",
    },
    contact: { name: "Shopper", phone: "+8801712345678" },
  }
}

function createMemoryOrderRepository(): OrderRepository & {
  records: OrderRecord[]
} {
  const records: OrderRecord[] = []
  const sameStore = (left: string, right: string): boolean => {
    const variants = (value: string) =>
      ObjectId.isValid(value)
        ? [value.toLowerCase(), new ObjectId(value).toHexString()]
        : [value]
    return variants(left).some((candidate) => variants(right).includes(candidate))
  }

  return {
    records,
    async ensureIndexes() {},
    async create(order) {
      records.push(order)
      return order
    },
    async findById(orderId) {
      return records.find((record) => record.id === orderId) ?? null
    },
    async findByUserId(userId) {
      return records.filter((record) => record.userId === userId)
    },
    async findByStoreId(storeId) {
      return records.filter((record) => sameStore(record.storeId, storeId))
    },
    async updatePaymentStatus(orderId, status) {
      const target = records.find((record) => record.id === orderId)
      if (!target || target.paymentStatus === status) return false
      target.paymentStatus = status
      return true
    },
    async updateOrderStatus(orderId, status) {
      const target = records.find((record) => record.id === orderId)
      if (!target) return null
      target.orderStatus = status
      target.updatedAt = new Date().toISOString()
      return target
    },
  }
}

const memoryStock: StockAdjustmentRepository = {
  async deduct() {},
  async restore() {},
}

function createStoresStub() {
  const documents: Document[] = [
    { _id: new ObjectId(STORE_A), ownerId: managerA.id, deletedAt: null },
    { _id: new ObjectId(STORE_B), ownerId: managerB.id, deletedAt: null },
  ]
  return {
    documents,
    find: (filter: Record<string, unknown>) => ({
      toArray: async () => {
        const assigned = (filter._id as { $in: unknown[] } | undefined)?.$in
        if (assigned) {
          return documents.filter((doc) =>
            assigned.some((candidate) =>
              candidate instanceof ObjectId
                ? candidate.equals(doc._id as ObjectId)
                : String(candidate) === String(doc._id),
            ),
          )
        }
        const owners = (filter.ownerId as { $in: unknown[] } | undefined)?.$in
        return documents.filter((doc) =>
          owners?.includes(doc.ownerId as string),
        )
      },
    }),
  } as unknown as NonNullable<
    Parameters<typeof getManagerOrders>[1]["stores"]
  > & { documents: Document[] }
}

test("customer orders route to their product's store manager only", async () => {
  const apple = makeProduct(APPLE_ID, STORE_A, "Apples")
  const milk = makeProduct(MILK_ID, STORE_B, "Milk")
  const catalog: CatalogStockRepository = {
    async findActiveProduct(productId) {
      return [apple, milk].find((product) => product.id === productId) ?? null
    },
  }
  const orders = createMemoryOrderRepository()
  const stores = createStoresStub()
  const deps = { orderRepository: orders, catalog, stock: memoryStock }

  const orderA = await createOrder(
    customer,
    parseOrThrow(createOrderSchema, {
      items: [{ productId: APPLE_ID, quantity: 2 }],
      deliveryDetails: makeDeliveryDetails(),
    }),
    deps,
  )
  const orderB = await createOrder(
    customer,
    parseOrThrow(createOrderSchema, {
      items: [{ productId: MILK_ID, quantity: 3 }],
      deliveryDetails: makeDeliveryDetails(),
    }),
    deps,
  )

  assert.equal(orderA.storeId, STORE_A)
  assert.equal(orderB.storeId, STORE_B)

  const managerADeps = { orderRepository: orders, stores, assignedStoreId: STORE_A }
  const managerBDeps = { orderRepository: orders, stores, assignedStoreId: STORE_B }

  assert.deepEqual(
    (await getManagerOrders(managerA, managerADeps)).map((order) => order.id),
    [orderA.id],
  )
  assert.deepEqual(
    (await getManagerOrders(managerB, managerBDeps)).map((order) => order.id),
    [orderB.id],
  )

  assert.equal((await getManagerOrder(managerA, orderA.id, managerADeps)).id, orderA.id)
  assert.equal((await getManagerOrder(managerB, orderB.id, managerBDeps)).id, orderB.id)

  for (const [manager, depsForManager, foreignOrder] of [
    [managerA, managerADeps, orderB],
    [managerB, managerBDeps, orderA],
  ] as const) {
    await assert.rejects(
      () => getManagerOrder(manager, foreignOrder.id, depsForManager),
      (error: unknown) =>
        error instanceof AppError &&
        error.status === 404 &&
        error.code === "ORDER_NOT_FOUND",
    )
    await assert.rejects(
      () =>
        updateManagerOrderStatus(
          manager,
          foreignOrder.id,
          { orderStatus: "processing" },
          depsForManager,
        ),
      (error: unknown) =>
        error instanceof AppError &&
        error.status === 404 &&
        error.code === "ORDER_NOT_FOUND",
    )
  }

  const updated = await updateManagerOrderStatus(
    managerA,
    orderA.id,
    { orderStatus: "processing" },
    managerADeps,
  )
  assert.equal(updated.orderStatus, "processing")
  assert.equal(orderB.orderStatus, "pending")

  // Reassigning the store immediately changes which orders the manager sees.
  stores.documents[0]!.ownerId = managerB.id
  stores.documents[1]!.ownerId = managerA.id
  assert.deepEqual(
    (await getManagerOrders(managerA, {
      orderRepository: orders,
      stores,
      assignedStoreId: STORE_B,
    })).map((order) => order.id),
    [orderB.id],
  )
})

test("createOrder rejects orders spanning products from different stores", async () => {
  const apple = makeProduct(APPLE_ID, STORE_A, "Apples")
  const milk = makeProduct(MILK_ID, STORE_B, "Milk")
  const catalog: CatalogStockRepository = {
    async findActiveProduct(productId) {
      return [apple, milk].find((product) => product.id === productId) ?? null
    },
  }
  const orders = createMemoryOrderRepository()

  await assert.rejects(
    () =>
      createOrder(
        customer,
        parseOrThrow(createOrderSchema, {
          items: [
            { productId: APPLE_ID, quantity: 1 },
            { productId: MILK_ID, quantity: 1 },
          ],
          deliveryDetails: makeDeliveryDetails(),
        }),
        { orderRepository: orders, catalog, stock: memoryStock },
      ),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 422 &&
      error.code === "ORDER_STORE_MISMATCH",
  )
  assert.equal(orders.records.length, 0)
})
