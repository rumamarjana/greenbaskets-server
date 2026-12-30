import assert from "node:assert/strict"
import test from "node:test"

import { ObjectId } from "mongodb"

import { AppError } from "../../src/lib/errors.ts"
import type { AuthenticatedUser } from "../../src/modules/auth/types/auth.types.ts"
import {
  formatScaledDecimal,
  parseDecimalToScaled,
} from "../../src/modules/cart/services/cart-money.ts"
import {
  addCartItem,
  clearCart,
  createCart,
  getCart,
  getCartQuote,
  removeCartItem,
  updateCartItem,
  type CartDependencies,
} from "../../src/modules/cart/services/cart.service.ts"
import type {
  CartRecord,
  CartRepository,
} from "../../src/modules/cart/models/cart.model.ts"
import type {
  CatalogProduct,
  CatalogStockRepository,
} from "../../src/modules/cart/types/cart.types.ts"
import {
  addCartItemSchema,
  createCartSchema,
  productIdParamSchema,
  updateCartItemSchema,
} from "../../src/modules/cart/validation/cart.validation.ts"

const STORE_ID = new ObjectId().toHexString()
const OTHER_STORE_ID = new ObjectId().toHexString()
const APPLE_ID = new ObjectId().toHexString()
const TOMATO_ID = new ObjectId().toHexString()
const RICE_ID = new ObjectId().toHexString()

const customer: AuthenticatedUser = {
  id: "customer-1",
  name: "Customer",
  email: "customer@example.com",
  role: "CUSTOMER",
}
const otherCustomer: AuthenticatedUser = {
  id: "customer-2",
  name: "Other Customer",
  email: "other@example.com",
  role: "CUSTOMER",
}
const admin: AuthenticatedUser = {
  id: "admin-1",
  name: "Admin",
  email: "admin@example.com",
  role: "ADMIN",
}
const manager: AuthenticatedUser = {
  id: "manager-1",
  name: "Manager",
  email: "manager@example.com",
  role: "STORE_MANAGER",
}
const deliveryPerson: AuthenticatedUser = {
  id: "delivery-1",
  name: "Courier",
  email: "courier@example.com",
  role: "DELIVERY_PERSON",
}

function makeProduct(overrides: Partial<CatalogProduct> = {}): CatalogProduct {
  return {
    id: new ObjectId().toHexString(),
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

function createMemoryCartRepository(): CartRepository & {
  records: CartRecord[]
} {
  const records: CartRecord[] = []

  return {
    records,
    async ensureIndexes() {},
    async findActiveByUserId(userId: string) {
      const found = records.find(
        (record) => record.userId === userId && record.status === "active",
      )
      return found ? { ...found, items: found.items.map((i) => ({ ...i })) } : null
    },
    async create(data) {
      const now = new Date().toISOString()
      const record: CartRecord = {
        id: new ObjectId().toHexString(),
        userId: data.userId,
        storeId: data.storeId,
        currency: data.currency,
        items: [],
        status: "active",
        createdAt: now,
        updatedAt: now,
      }
      records.push(record)
      return { ...record, items: [] }
    },
    async updateItems(cartId, items, currency) {
      const target = records.find(
        (record) => record.id === cartId && record.status === "active",
      )
      if (!target) return null
      target.items = items.map((item) => ({ ...item }))
      target.currency = currency
      target.updatedAt = new Date().toISOString()
      return { ...target, items: target.items.map((i) => ({ ...i })) }
    },
    async abandon(cartId) {
      const target = records.find(
        (record) => record.id === cartId && record.status === "active",
      )
      if (!target) return
      target.status = "abandoned"
      target.items = []
      target.updatedAt = new Date().toISOString()
    },
    async convert(cartId) {
      const target = records.find(
        (record) => record.id === cartId && record.status === "active",
      )
      if (!target) return false
      target.status = "converted"
      target.items = []
      target.updatedAt = new Date().toISOString()
      return true
    },
  }
}

function createMemoryCatalog(
  products: CatalogProduct[],
): CatalogStockRepository & { products: CatalogProduct[] } {
  return {
    products,
    async findActiveProduct(productId: string) {
      return products.find((product) => product.id === productId) ?? null
    },
  }
}

function createDeps(products: CatalogProduct[]): {
  deps: CartDependencies
  carts: CartRepository & { records: CartRecord[] }
  catalog: CatalogStockRepository & { products: CatalogProduct[] }
} {
  const carts = createMemoryCartRepository()
  const catalog = createMemoryCatalog(products)
  return { deps: { cartRepository: carts, catalog }, carts, catalog }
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

test("cart validation schemas reject invalid input and untrusted authoritative fields", () => {
  assert.deepEqual(createCartSchema.parse({ storeId: STORE_ID }), {
    storeId: STORE_ID,
  })
  assert.deepEqual(
    addCartItemSchema.parse({ productId: APPLE_ID, quantity: 2 }),
    { productId: APPLE_ID, quantity: 2 },
  )
  assert.deepEqual(updateCartItemSchema.parse({ quantity: 3 }), { quantity: 3 })
  assert.deepEqual(productIdParamSchema.parse({ productId: TOMATO_ID }), {
    productId: TOMATO_ID,
  })

  assert.equal(createCartSchema.safeParse({}).success, false)
  assert.equal(
    createCartSchema.safeParse({ storeId: "not-an-object-id" }).success,
    false,
  )
  assert.equal(
    addCartItemSchema.safeParse({ productId: APPLE_ID, quantity: 0 }).success,
    false,
  )
  assert.equal(
    addCartItemSchema.safeParse({ productId: APPLE_ID, quantity: 1.5 }).success,
    false,
  )
  assert.equal(
    addCartItemSchema.safeParse({ productId: APPLE_ID, quantity: 1001 }).success,
    false,
  )
  assert.equal(productIdParamSchema.safeParse({ productId: "abc" }).success, false)

  for (const schema of [createCartSchema, addCartItemSchema, updateCartItemSchema]) {
    assert.equal(
      schema.safeParse({
        storeId: STORE_ID,
        productId: APPLE_ID,
        quantity: 1,
        price: "0.01",
        unitPrice: "0.01",
        stock: 999,
        subtotal: "0.00",
        userId: "attacker",
        currency: "USD",
      }).success,
      false,
    )
  }
})

test("cart endpoints require an authenticated customer", async () => {
  const apple = makeProduct({ id: APPLE_ID })
  const { deps } = createDeps([apple])

  for (const caller of [null, admin, manager, deliveryPerson]) {
    const expectedStatus = caller === null ? 401 : 403
    await assert.rejects(
      () => getCart(caller, deps),
      (error: unknown) =>
        error instanceof AppError && error.status === expectedStatus,
    )
    await assert.rejects(
      () => createCart(caller, { storeId: STORE_ID }, deps),
      (error: unknown) =>
        error instanceof AppError && error.status === expectedStatus,
    )
    await assert.rejects(
      () => addCartItem(caller, { productId: APPLE_ID, quantity: 1 }, deps),
      (error: unknown) =>
        error instanceof AppError && error.status === expectedStatus,
    )
    await assert.rejects(
      () => clearCart(caller, deps),
      (error: unknown) =>
        error instanceof AppError && error.status === expectedStatus,
    )
  }
})

test("add, update, and remove items compute server-authoritative subtotals", async () => {
  const apple = makeProduct({ id: APPLE_ID, price: { amount: "250.00", currency: "BDT" } })
  const tomato = makeProduct({
    id: TOMATO_ID,
    name: "Fresh Red Tomatoes",
    price: { amount: "60.00", currency: "BDT" },
  })
  const { deps } = createDeps([apple, tomato])

  const afterApple = await addCartItem(
    customer,
    { productId: APPLE_ID, quantity: 2 },
    deps,
  )
  assert.equal(afterApple.userId, customer.id)
  assert.equal(afterApple.storeId, STORE_ID)
  assert.equal(afterApple.currency, "BDT")
  assert.equal(afterApple.items.length, 1)
  assert.equal(afterApple.items[0]?.quotedUnitPrice, "250.00")
  assert.equal(afterApple.subtotal, "500.00")
  assert.equal(afterApple.quote.subtotal.amount, "500.00")
  assert.equal(afterApple.quote.total.amount, "500.00")
  assert.equal(afterApple.quote.hasChanges, false)
  assert.equal(afterApple.quote.lines[0]?.imageKey, "products/apples/apple-1.jpg")
  assert.equal(afterApple.quote.lines[0]?.unit, "kg")

  const afterTomato = await addCartItem(
    customer,
    { productId: TOMATO_ID, quantity: 1 },
    deps,
  )
  assert.equal(afterTomato.items.length, 2)
  assert.equal(afterTomato.subtotal, "560.00")

  const afterAppleIncrement = await addCartItem(
    customer,
    { productId: APPLE_ID, quantity: 1 },
    deps,
  )
  assert.equal(afterAppleIncrement.items.length, 2)
  assert.equal(afterAppleIncrement.items[0]?.quantity, 3)
  assert.equal(afterAppleIncrement.subtotal, "810.00")

  const updated = await updateCartItem(
    customer,
    APPLE_ID,
    { quantity: 4 },
    deps,
  )
  assert.equal(updated.items[0]?.quantity, 4)
  assert.equal(updated.subtotal, "1060.00")
  assert.equal(updated.quote.lines[0]?.lineTotal.amount, "1000.00")

  await assert.rejects(
    () => updateCartItem(customer, RICE_ID, { quantity: 1 }, deps),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 404 &&
      error.code === "CART_ITEM_NOT_FOUND",
  )

  const afterRemove = await removeCartItem(customer, TOMATO_ID, deps)
  assert.equal(afterRemove.items.length, 1)
  assert.equal(afterRemove.subtotal, "1000.00")

  await assert.rejects(
    () => removeCartItem(customer, TOMATO_ID, deps),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 404 &&
      error.code === "CART_ITEM_NOT_FOUND",
  )

  const fetched = await getCart(customer, deps)
  assert.equal(fetched.subtotal, "1000.00")
  const quote = await getCartQuote(customer, deps)
  assert.equal(quote.subtotal.amount, "1000.00")
})

test("stock and availability are enforced from trusted server-side state", async () => {
  const limited = makeProduct({ id: APPLE_ID, stock: 5 })
  const outOfStock = makeProduct({
    id: TOMATO_ID,
    stock: 0,
  })
  const draft = makeProduct({
    id: RICE_ID,
    status: "draft",
  })
  const { deps } = createDeps([limited, outOfStock, draft])

  await assert.rejects(
    () => addCartItem(customer, { productId: APPLE_ID, quantity: 6 }, deps),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 422 &&
      error.code === "INSUFFICIENT_STOCK",
  )
  await assert.rejects(
    () => addCartItem(customer, { productId: TOMATO_ID, quantity: 1 }, deps),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 422 &&
      error.code === "OUT_OF_STOCK",
  )
  await assert.rejects(
    () => addCartItem(customer, { productId: RICE_ID, quantity: 1 }, deps),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 404 &&
      error.code === "PRODUCT_NOT_FOUND",
  )

  await addCartItem(customer, { productId: APPLE_ID, quantity: 3 }, deps)
  await assert.rejects(
    () => addCartItem(customer, { productId: APPLE_ID, quantity: 3 }, deps),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 422 &&
      error.code === "INSUFFICIENT_STOCK",
  )
  await assert.rejects(
    () => updateCartItem(customer, APPLE_ID, { quantity: 6 }, deps),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 422 &&
      error.code === "INSUFFICIENT_STOCK",
  )

  const updatedStock = await updateCartItem(
    customer,
    APPLE_ID,
    { quantity: 5 },
    deps,
  )
  assert.equal(updatedStock.subtotal, "1250.00")

  const archivedProduct = deps.catalog?.products.find((p) => p.id === APPLE_ID)
  if (archivedProduct) archivedProduct.stock = 2
  const cartWithDrift = await getCart(customer, deps)
  assert.equal(cartWithDrift.quote.hasChanges, true)
  assert.equal(cartWithDrift.quote.lines[0]?.available, false)
})

test("cart is scoped to one customer, one store, and one currency", async () => {
  const apple = makeProduct({ id: APPLE_ID })
  const otherStoreProduct = makeProduct({
    id: TOMATO_ID,
    storeId: OTHER_STORE_ID,
  })
  const usdProduct = makeProduct({
    id: RICE_ID,
    price: { amount: "4.99", currency: "USD" },
  })
  const { deps } = createDeps([apple, otherStoreProduct, usdProduct])

  await addCartItem(customer, { productId: APPLE_ID, quantity: 1 }, deps)

  await assert.rejects(
    () => addCartItem(customer, { productId: TOMATO_ID, quantity: 1 }, deps),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 422 &&
      error.code === "CART_STORE_MISMATCH",
  )
  await assert.rejects(
    () => addCartItem(customer, { productId: RICE_ID, quantity: 1 }, deps),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 422 &&
      error.code === "CURRENCY_MISMATCH",
  )
  await assert.rejects(
    () => createCart(customer, { storeId: OTHER_STORE_ID }, deps),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 409 &&
      error.code === "CART_STORE_CONFLICT",
  )

  const selected = await createCart(customer, { storeId: STORE_ID }, deps)
  assert.equal(selected.items.length, 1)

  for (const operation of [
    () => getCart(otherCustomer, deps),
    () => updateCartItem(otherCustomer, APPLE_ID, { quantity: 2 }, deps),
    () => removeCartItem(otherCustomer, APPLE_ID, deps),
  ]) {
    await assert.rejects(
      operation,
      (error: unknown) =>
        error instanceof AppError &&
        error.status === 404 &&
        error.code === "CART_NOT_FOUND",
    )
  }

  const otherUsersCart = await addCartItem(
    otherCustomer,
    { productId: APPLE_ID, quantity: 1 },
    deps,
  )
  assert.notEqual(otherUsersCart.id, selected.id)
  assert.equal(otherUsersCart.userId, otherCustomer.id)
  assert.equal(otherUsersCart.subtotal, "250.00")
  assert.equal((await getCart(customer, deps)).subtotal, "250.00")
  assert.equal((await getCart(otherCustomer, deps)).id, otherUsersCart.id)

  const selectedOther = await createCart(
    otherCustomer,
    { storeId: STORE_ID },
    deps,
  )
  assert.equal(selectedOther.id, otherUsersCart.id)
})

test("quote re-reads catalog prices and flags unavailable lines", async () => {
  const apple = makeProduct({ id: APPLE_ID, price: { amount: "250.00", currency: "BDT" } })
  const tomato = makeProduct({ id: TOMATO_ID, price: { amount: "60.00", currency: "BDT" } })
  const { deps, catalog } = createDeps([apple, tomato])

  await addCartItem(customer, { productId: APPLE_ID, quantity: 2 }, deps)
  await addCartItem(customer, { productId: TOMATO_ID, quantity: 1 }, deps)

  const appleProduct = catalog.products.find((p) => p.id === APPLE_ID)
  if (appleProduct) appleProduct.price.amount = "275.50"
  const tomatoProduct = catalog.products.find((p) => p.id === TOMATO_ID)
  if (tomatoProduct) tomatoProduct.status = "archived"

  const cart = await getCart(customer, deps)
  assert.equal(cart.subtotal, "611.00")
  assert.equal(cart.quote.hasChanges, true)
  assert.equal(cart.quote.lines[0]?.changed, true)
  assert.equal(cart.quote.lines[0]?.currentUnitPrice.amount, "275.50")
  assert.equal(cart.quote.lines[0]?.lineTotal.amount, "551.00")
  assert.equal(cart.quote.lines[1]?.available, false)
  assert.equal(cart.quote.lines[1]?.currentUnitPrice.amount, "60.00")
})

test("clearCart abandons the active cart and allows a new one", async () => {
  const apple = makeProduct({ id: APPLE_ID })
  const { deps, carts } = createDeps([apple])

  await addCartItem(customer, { productId: APPLE_ID, quantity: 1 }, deps)
  await clearCart(customer, deps)

  assert.equal(carts.records[0]?.status, "abandoned")
  assert.equal(carts.records[0]?.items.length, 0)
  await assert.rejects(
    () => getCart(customer, deps),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 404 &&
      error.code === "CART_NOT_FOUND",
  )

  await clearCart(customer, deps)
  const fresh = await addCartItem(
    customer,
    { productId: APPLE_ID, quantity: 1 },
    deps,
  )
  assert.equal(fresh.subtotal, "250.00")
  assert.equal(carts.records.length, 2)
})

test("decimal money helpers handle Decimal128 exponent format and rounding", () => {
  assert.equal(formatScaledDecimal(parseDecimalToScaled("250.00") * 4n), "1000.00")
  assert.equal(formatScaledDecimal(parseDecimalToScaled("1.2345") * 3n), "3.7035")
  assert.equal(formatScaledDecimal(parseDecimalToScaled("1E+2")), "100.00")
  assert.equal(formatScaledDecimal(parseDecimalToScaled("2.5e-2")), "0.025")
  assert.throws(
    () => parseDecimalToScaled("not-a-number"),
    (error: unknown) =>
      error instanceof AppError && error.code === "INVALID_CATALOG_PRICE",
  )
})

test("addCartItem normalizes ObjectId casing and merges duplicate stored lines", async () => {
  const apple = makeProduct({ id: APPLE_ID, stock: 5 })
  const { deps, carts } = createDeps([apple])
  const now = new Date().toISOString()
  const created = await carts.create({
    userId: customer.id,
    storeId: STORE_ID,
    currency: "BDT",
  })
  await carts.updateItems(
    created.id,
    [
      {
        productId: APPLE_ID,
        quantity: 2,
        addedAt: now,
        quotedUnitPrice: "250.00",
        quotedAt: now,
      },
      {
        productId: APPLE_ID.toUpperCase(),
        quantity: 1,
        addedAt: now,
        quotedUnitPrice: "250.00",
        quotedAt: now,
      },
    ],
    "BDT",
  )

  // Combined quantity (3 + 3) exceeds stock (5) and must be rejected.
  await assert.rejects(
    () => addCartItem(customer, { productId: APPLE_ID, quantity: 3 }, deps),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 422 &&
      error.code === "INSUFFICIENT_STOCK",
  )

  const merged = await addCartItem(
    customer,
    { productId: APPLE_ID.toUpperCase(), quantity: 1 },
    deps,
  )
  assert.equal(merged.items.length, 1)
  assert.equal(merged.items[0]?.quantity, 4)
  assert.equal(merged.items[0]?.productId, APPLE_ID)
  assert.equal(merged.quote.lines.length, 1)
  assert.equal(merged.subtotal, "1000.00")
  assert.equal(merged.quote.hasChanges, false)
  assert.equal(
    merged.quote.lines.reduce((total, line) => total + line.quantity, 0),
    4,
  )

  const updated = await updateCartItem(
    customer,
    APPLE_ID.toUpperCase(),
    { quantity: 5 },
    deps,
  )
  assert.equal(updated.items.length, 1)
  assert.equal(updated.subtotal, "1250.00")

  const removed = await removeCartItem(customer, APPLE_ID.toUpperCase(), deps)
  assert.equal(removed.items.length, 0)
  assert.equal(removed.subtotal, "0.00")
})

function createConflictCartRepository(): CartRepository & {
  records: CartRecord[]
} {
  const records: CartRecord[] = []
  let clock = Date.now()
  const nextTimestamp = () => new Date(++clock).toISOString()
  const clone = (record: CartRecord): CartRecord => ({
    ...record,
    items: record.items.map((item) => ({ ...item })),
  })

  return {
    records,
    async ensureIndexes() {},
    async findActiveByUserId(userId) {
      const found = records.find(
        (record) => record.userId === userId && record.status === "active",
      )
      return found ? clone(found) : null
    },
    async create(data) {
      if (
        records.some(
          (record) => record.userId === data.userId && record.status === "active",
        )
      ) {
        throw Object.assign(new Error("Duplicate active cart"), { code: 11000 })
      }
      const now = nextTimestamp()
      const record: CartRecord = {
        id: new ObjectId().toHexString(),
        userId: data.userId,
        storeId: data.storeId,
        currency: data.currency,
        items: [],
        status: "active",
        createdAt: now,
        updatedAt: now,
      }
      records.push(record)
      return clone(record)
    },
    async updateItems(cartId, items, currency, expectedUpdatedAt) {
      const target = records.find(
        (record) => record.id === cartId && record.status === "active",
      )
      if (!target) return null
      if (
        expectedUpdatedAt !== undefined &&
        target.updatedAt !== expectedUpdatedAt
      ) {
        return null
      }
      target.items = items.map((item) => ({ ...item }))
      target.currency = currency
      target.updatedAt = nextTimestamp()
      return clone(target)
    },
    async abandon(cartId) {
      const target = records.find((record) => record.id === cartId)
      if (!target) return
      target.status = "abandoned"
      target.items = []
      target.updatedAt = nextTimestamp()
    },
    async convert(cartId) {
      const target = records.find(
        (record) => record.id === cartId && record.status === "active",
      )
      if (!target) return false
      target.status = "converted"
      target.items = []
      target.updatedAt = nextTimestamp()
      return true
    },
  }
}

test("concurrent addCartItem requests do not lose quantities or create duplicate lines", async () => {
  const apple = makeProduct({ id: APPLE_ID, stock: 10 })
  const carts = createConflictCartRepository()
  let catalogReads = 0
  const catalog: CatalogStockRepository = {
    async findActiveProduct(productId) {
      if (++catalogReads === 1) {
        await new Promise((resolve) => setTimeout(resolve, 20))
      }
      return productId === apple.id ? apple : null
    },
  }
  const deps: CartDependencies = { cartRepository: carts, catalog }

  const [first, second] = await Promise.all([
    addCartItem(customer, { productId: APPLE_ID, quantity: 1 }, deps),
    addCartItem(customer, { productId: APPLE_ID, quantity: 1 }, deps),
  ])

  assert.equal(first.items.length, 1)
  assert.equal(second.items.length, 1)
  assert.equal(carts.records.length, 1)
  assert.equal(carts.records[0]?.items.length, 1)
  assert.equal(carts.records[0]?.items[0]?.quantity, 2)
  const finalCart = await getCart(customer, deps)
  assert.equal(finalCart.items.length, 1)
  assert.equal(finalCart.subtotal, "500.00")
  assert.equal(
    finalCart.quote.lines.reduce((total, line) => total + line.quantity, 0),
    2,
  )
})

test("addCartItem retries when another writer updates the cart mid-request", async () => {
  const apple = makeProduct({ id: APPLE_ID, stock: 10 })
  const carts = createConflictCartRepository()
  const catalog = createMemoryCatalog([apple])
  const seeded = await addCartItem(
    customer,
    { productId: APPLE_ID, quantity: 1 },
    { cartRepository: carts, catalog },
  )
  assert.equal(seeded.items[0]?.quantity, 1)

  let intercepted = false
  const racingRepository: CartRepository = {
    ...carts,
    async findActiveByUserId(userId) {
      const found = await carts.findActiveByUserId(userId)
      if (found && !intercepted) {
        intercepted = true
        // Simulate a concurrent writer committing before the in-flight save.
        await carts.updateItems(
          found.id,
          [
            {
              ...found.items[0]!,
              quantity: 2,
            },
          ],
          found.currency,
          found.updatedAt,
        )
      }
      return found
    },
  }

  const result = await addCartItem(
    customer,
    { productId: APPLE_ID, quantity: 1 },
    { cartRepository: racingRepository, catalog },
  )
  assert.equal(result.items.length, 1)
  assert.equal(result.items[0]?.quantity, 3)
  assert.equal(result.subtotal, "750.00")
})

test("cart validation normalizes ObjectId casing", () => {
  assert.deepEqual(
    addCartItemSchema.parse({ productId: APPLE_ID.toUpperCase(), quantity: 2 }),
    { productId: APPLE_ID, quantity: 2 },
  )
  assert.deepEqual(
    productIdParamSchema.parse({ productId: TOMATO_ID.toUpperCase() }),
    { productId: TOMATO_ID },
  )
})
