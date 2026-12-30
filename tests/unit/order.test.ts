import assert from "node:assert/strict"
import test from "node:test"

import { ObjectId } from "mongodb"

import { AppError } from "../../src/lib/errors.ts"
import { parseOrThrow } from "../../src/lib/validation.ts"
import type { AuthenticatedUser } from "../../src/modules/auth/types/auth.types.ts"
import type {
  CatalogProduct,
  CatalogStockRepository,
} from "../../src/modules/cart/types/cart.types.ts"
import type {
  StockAdjustmentRepository,
  StockChange,
} from "../../src/modules/product/services/stock.service.ts"
import type { OrderRepository } from "../../src/modules/order/models/order.model.ts"
import {
  createOrder,
  getCustomerOrders,
  getOrder,
  markOrderPaid,
} from "../../src/modules/order/services/order.service.ts"
import type {
  OrderPaymentStatus,
  OrderRecord,
} from "../../src/modules/order/types/order.types.ts"
import {
  createOrderSchema,
  orderParamsSchema,
} from "../../src/modules/order/validation/order.validation.ts"

const STORE_ID = new ObjectId().toHexString()
const OTHER_STORE_ID = new ObjectId().toHexString()
const APPLE_ID = new ObjectId().toHexString()
const TOMATO_ID = new ObjectId().toHexString()
const USD_PRODUCT_ID = new ObjectId().toHexString()

const customer: AuthenticatedUser = {
  id: "customer-1",
  name: "Fresh Shopper",
  email: "shopper@example.com",
  role: "CUSTOMER",
}
const manager: AuthenticatedUser = {
  id: "manager-1",
  name: "Store Manager",
  email: "manager@example.com",
  role: "STORE_MANAGER",
}

function makeProduct(overrides: Partial<CatalogProduct> = {}): CatalogProduct {
  return {
    id: APPLE_ID,
    storeId: STORE_ID,
    name: "Fresh Organic Apples",
    unit: "kg",
    imageKey: "products/apples/apple-1.jpg",
    status: "active",
    deletedAt: null,
    price: { amount: "250.00", currency: "BDT" },
    stock: 10,
    ...overrides,
  }
}

function makeDeliveryDetails() {
  return {
    address: {
      line1: "12 Green Road",
      city: "Dhaka",
      postalCode: "1207",
      country: "bd",
    },
    contact: {
      name: "Fresh Shopper",
      phone: "+8801712345678",
      email: "shopper@example.com",
    },
    instructions: "Leave at the door",
  }
}

function makeInput(overrides: Record<string, unknown> = {}) {
  return parseOrThrow(createOrderSchema, {
    items: [{ productId: APPLE_ID, quantity: 2 }],
    deliveryDetails: makeDeliveryDetails(),
    ...overrides,
  })
}

function createMemoryOrderRepository(): OrderRepository & {
  records: OrderRecord[]
} {
  const records: OrderRecord[] = []
  return {
    records,
    async ensureIndexes() {},
    async create(order: OrderRecord) {
      records.push(order)
      return order
    },
    async findById(orderId: string) {
      return records.find((order) => order.id === orderId) ?? null
    },
    async findByUserId(userId: string) {
      return records.filter((order) => order.userId === userId)
    },
    async updatePaymentStatus(orderId: string, status: OrderPaymentStatus) {
      const order = records.find((record) => record.id === orderId)
      if (!order || order.paymentStatus === status) return false
      order.paymentStatus = status
      return true
    },
  }
}

function createMemoryCatalog(products: CatalogProduct[]): CatalogStockRepository {
  return {
    async findActiveProduct(productId: string) {
      return products.find((product) => product.id === productId) ?? null
    },
  }
}

function createMemoryStock(products: CatalogProduct[]): StockAdjustmentRepository {
  const stock = new Map(products.map((product) => [product.id, product.stock]))
  return {
    async deduct(items: readonly StockChange[]) {
      const applied: StockChange[] = []
      try {
        for (const change of items) {
          const available = stock.get(change.productId) ?? 0
          if (available < change.quantity) {
            throw new AppError(
              422,
              "INSUFFICIENT_STOCK",
              "Requested quantity exceeds available stock.",
            )
          }
          stock.set(change.productId, available - change.quantity)
          applied.push(change)
        }
      } catch (cause: unknown) {
        for (const change of applied) {
          stock.set(
            change.productId,
            (stock.get(change.productId) ?? 0) + change.quantity,
          )
        }
        throw cause
      }
    },
    async restore(items: readonly StockChange[]) {
      for (const change of items) {
        stock.set(
          change.productId,
          (stock.get(change.productId) ?? 0) + change.quantity,
        )
      }
    },
  }
}

function setup(products: CatalogProduct[] = [makeProduct()]) {
  const orders = createMemoryOrderRepository()
  const catalog = createMemoryCatalog(products)
  return {
    deps: {
      orderRepository: orders,
      catalog,
      stock: createMemoryStock(products),
    },
    orders,
  }
}

function expectAppError(
  error: unknown,
  status: number,
  code: string,
): void {
  assert.ok(
    error instanceof AppError &&
      error.status === status &&
      error.code === code,
    `Expected AppError(${status}, ${code}), got ${String(error)}`,
  )
}

test("createOrder saves customer, product snapshots, authoritative prices, delivery details and fixed statuses", async () => {
  const { deps, orders } = setup([
    makeProduct(),
    makeProduct({
      id: TOMATO_ID,
      name: "Farm Tomatoes",
      unit: "kg",
      imageKey: null,
      price: { amount: "120.50", currency: "BDT" },
      stock: 5,
    }),
  ])

  const input = makeInput({
    items: [
      { productId: APPLE_ID, quantity: 2 },
      { productId: TOMATO_ID, quantity: 3 },
    ],
  })
  const saved = await createOrder(customer, input, deps)

  assert.equal(orders.records.length, 1)
  assert.equal(orders.records[0], saved)
  assert.equal(saved.userId, customer.id)
  assert.deepEqual(saved.customer, {
    userId: customer.id,
    name: customer.name,
    email: customer.email,
  })
  assert.equal(saved.storeId, STORE_ID)
  assert.equal(saved.orderStatus, "pending")
  assert.equal(saved.paymentStatus, "unpaid")
  assert.equal(saved.deliveryDetails.address.country, "BD")
  assert.equal(saved.deliveryDetails.contact.phone, "+8801712345678")
  assert.equal(saved.deliveryDetails.instructions, "Leave at the door")
  assert.deepEqual(saved.items, [
    {
      productId: APPLE_ID,
      name: "Fresh Organic Apples",
      unit: "kg",
      imageKey: "products/apples/apple-1.jpg",
      quantity: 2,
      unitPrice: { amount: "250.00", currency: "BDT" },
      lineTotal: { amount: "500.00", currency: "BDT" },
    },
    {
      productId: TOMATO_ID,
      name: "Farm Tomatoes",
      unit: "kg",
      imageKey: null,
      quantity: 3,
      unitPrice: { amount: "120.50", currency: "BDT" },
      lineTotal: { amount: "361.50", currency: "BDT" },
    },
  ])
  assert.deepEqual(saved.pricing, {
    subtotal: { amount: "861.50", currency: "BDT" },
    total: { amount: "861.50", currency: "BDT" },
    currency: "BDT",
  })
  assert.equal(saved.createdAt, saved.updatedAt)
})

test("createOrder rejects unauthenticated and non-customer callers", async () => {
  const { deps, orders } = setup()

  await assert.rejects(
    createOrder(null, makeInput(), deps),
    (error: unknown) => {
      expectAppError(error, 401, "UNAUTHORIZED")
      return true
    },
  )
  await assert.rejects(
    createOrder(manager, makeInput(), deps),
    (error: unknown) => {
      expectAppError(error, 403, "FORBIDDEN")
      return true
    },
  )
  assert.equal(orders.records.length, 0)
})

test("order validation rejects client-supplied prices, statuses, customer identity and totals", () => {
  assert.equal(createOrderSchema.safeParse(makeInput()).success, true)

  const forbiddenFields = [
    { orderStatus: "paid" },
    { paymentStatus: "paid" },
    { price: 1 },
    { total: { amount: "1.00", currency: "BDT" } },
    { userId: "customer-2" },
    { customer: { userId: "customer-2" } },
    { status: "shipped" },
  ]

  for (const field of forbiddenFields) {
    const body = {
      items: [{ productId: APPLE_ID, quantity: 1, ...field }],
      deliveryDetails: makeDeliveryDetails(),
    }
    assert.equal(
      createOrderSchema.safeParse(body).success,
      false,
      `Expected rejection for item field ${JSON.stringify(field)}`,
    )
    assert.equal(
      createOrderSchema.safeParse({ ...body, ...field }).success,
      false,
      `Expected rejection for root field ${JSON.stringify(field)}`,
    )
  }

  assert.equal(
    createOrderSchema.safeParse({
      items: [{ productId: APPLE_ID, quantity: 0 }],
      deliveryDetails: makeDeliveryDetails(),
    }).success,
    false,
  )
  assert.equal(
    createOrderSchema.safeParse({
      items: [],
      deliveryDetails: makeDeliveryDetails(),
    }).success,
    false,
  )
  assert.equal(
    createOrderSchema.safeParse({
      items: [{ productId: "not-an-id", quantity: 1 }],
      deliveryDetails: makeDeliveryDetails(),
    }).success,
    false,
  )
  assert.equal(
    createOrderSchema.safeParse({
      items: [{ productId: APPLE_ID, quantity: 1 }],
      deliveryDetails: {
        ...makeDeliveryDetails(),
        contact: { name: "Fresh Shopper", phone: "123" },
      },
    }).success,
    false,
  )
})

test("createOrder rejects unavailable products and insufficient stock", async () => {
  const { deps, orders } = setup([
    makeProduct({ status: "draft" }),
    makeProduct({ id: TOMATO_ID, stock: 2 }),
  ])

  await assert.rejects(
    createOrder(customer, makeInput({ items: [{ productId: APPLE_ID, quantity: 1 }] }), deps),
    (error: unknown) => {
      expectAppError(error, 404, "PRODUCT_NOT_FOUND")
      return true
    },
  )
  await assert.rejects(
    createOrder(customer, makeInput({ items: [{ productId: TOMATO_ID, quantity: 3 }] }), deps),
    (error: unknown) => {
      expectAppError(error, 422, "INSUFFICIENT_STOCK")
      return true
    },
  )
  assert.equal(orders.records.length, 0)
})

test("createOrder enforces single-store and single-currency order items", async () => {
  const { deps, orders } = setup([
    makeProduct(),
    makeProduct({ id: TOMATO_ID, storeId: OTHER_STORE_ID }),
    makeProduct({
      id: USD_PRODUCT_ID,
      price: { amount: "5.00", currency: "USD" },
    }),
  ])

  await assert.rejects(
    createOrder(
      customer,
      makeInput({
        items: [
          { productId: APPLE_ID, quantity: 1 },
          { productId: TOMATO_ID, quantity: 1 },
        ],
      }),
      deps,
    ),
    (error: unknown) => {
      expectAppError(error, 422, "ORDER_STORE_MISMATCH")
      return true
    },
  )
  await assert.rejects(
    createOrder(
      customer,
      makeInput({
        items: [
          { productId: APPLE_ID, quantity: 1 },
          { productId: USD_PRODUCT_ID, quantity: 1 },
        ],
      }),
      deps,
    ),
    (error: unknown) => {
      expectAppError(error, 422, "CURRENCY_MISMATCH")
      return true
    },
  )
  assert.equal(orders.records.length, 0)
})

test("createOrder derives prices from the catalog and rejects invalid catalog prices", async () => {
  const { deps } = setup([
    makeProduct({ price: { amount: "-10.00", currency: "BDT" } }),
  ])

  await assert.rejects(
    createOrder(customer, makeInput(), deps),
    (error: unknown) => {
      expectAppError(error, 422, "INVALID_CATALOG_PRICE")
      return true
    },
  )
})

test("getOrder returns the persisted order to its owning customer", async () => {
  const { deps } = setup()
  const created = await createOrder(customer, makeInput(), deps)
  const loaded = await getOrder(customer, created.id, deps)

  assert.deepEqual(loaded, created)
})

test("getOrder enforces authentication, role, ownership, and existence", async () => {
  const { deps } = setup()
  const created = await createOrder(customer, makeInput(), deps)
  const otherCustomer = { ...customer, id: "customer-2" }

  await assert.rejects(
    getOrder(null, created.id, deps),
    (error: unknown) => {
      expectAppError(error, 401, "UNAUTHORIZED")
      return true
    },
  )
  await assert.rejects(
    getOrder(manager, created.id, deps),
    (error: unknown) => {
      expectAppError(error, 403, "FORBIDDEN")
      return true
    },
  )
  await assert.rejects(
    getOrder(otherCustomer, created.id, deps),
    (error: unknown) => {
      expectAppError(error, 403, "FORBIDDEN")
      return true
    },
  )
  await assert.rejects(
    getOrder(customer, new ObjectId().toHexString(), deps),
    (error: unknown) => {
      expectAppError(error, 404, "ORDER_NOT_FOUND")
      return true
    },
  )
})

test("getCustomerOrders returns only the authenticated customer's orders", async () => {
  const { deps } = setup()
  const created = await createOrder(customer, makeInput(), deps)
  const otherCustomer: AuthenticatedUser = {
    ...customer,
    id: "customer-2",
  }
  await createOrder(otherCustomer, makeInput(), deps)

  const orders = await getCustomerOrders(customer, deps)
  assert.equal(orders.length, 1)
  assert.equal(orders[0]?.id, created.id)
  assert.equal(orders[0]?.userId, customer.id)
})

test("getCustomerOrders requires an authenticated customer", async () => {
  const { deps } = setup()
  await assert.rejects(
    getCustomerOrders(null, deps),
    (error: unknown) => {
      expectAppError(error, 401, "UNAUTHORIZED")
      return true
    },
  )
  await assert.rejects(
    getCustomerOrders(manager, deps),
    (error: unknown) => {
      expectAppError(error, 403, "FORBIDDEN")
      return true
    },
  )
})

test("markOrderPaid updates payment status when the validated amount matches the order total", async () => {
  const { deps, orders } = setup()
  const created = await createOrder(customer, makeInput(), deps)

  assert.equal(await markOrderPaid(created.id, "500.00", deps), true)
  assert.equal(orders.records[0].paymentStatus, "paid")
  assert.equal(await markOrderPaid(created.id, "500.00", deps), false)
})

test("markOrderPaid rejects mismatched amounts and unknown orders", async () => {
  const { deps, orders } = setup()
  const created = await createOrder(customer, makeInput(), deps)

  assert.equal(await markOrderPaid(created.id, "1.00", deps), false)
  assert.equal(await markOrderPaid(new ObjectId().toHexString(), "500.00", deps), false)
  assert.equal(orders.records[0].paymentStatus, "unpaid")
})

test("orderParamsSchema accepts only valid ObjectId params", () => {
  assert.equal(
    orderParamsSchema.safeParse({ orderId: new ObjectId().toHexString() }).success,
    true,
  )
  assert.equal(orderParamsSchema.safeParse({ orderId: "not-an-id" }).success, false)
  assert.equal(
    orderParamsSchema.safeParse({ orderId: new ObjectId().toHexString(), extra: 1 })
      .success,
    false,
  )
})
