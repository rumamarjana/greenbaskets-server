import type { z } from "zod"

import { AppError } from "../../../lib/errors.ts"
import { requireRole } from "../../auth/services/role-authorization.ts"
import type { AuthenticatedUser } from "../../auth/types/auth.types.ts"
import {
  catalogStockRepository,
} from "../models/catalog-stock.model.ts"
import {
  cartRepository,
  type CartItemWrite,
  type CartRecord,
  type CartRepository,
} from "../models/cart.model.ts"
import type {
  CartQuote,
  CartQuoteLine,
  CatalogProduct,
  CatalogStockRepository,
} from "../types/cart.types.ts"
import type {
  addCartItemSchema,
  createCartSchema,
  updateCartItemSchema,
} from "../validation/cart.validation.ts"
import {
  assertNonNegativePrice,
  formatScaledDecimal,
  parseDecimalToScaled,
} from "./cart-money.ts"

export type CreateCartInput = z.infer<typeof createCartSchema>
export type AddCartItemInput = z.infer<typeof addCartItemSchema>
export type UpdateCartItemInput = z.infer<typeof updateCartItemSchema>

export type CartWithQuote = CartRecord & {
  subtotal: string
  quote: CartQuote
}

export type CartDependencies = {
  cartRepository?: CartRepository
  catalog?: CatalogStockRepository
}

const DEFAULT_CURRENCY = "BDT"
const MAX_CART_ITEMS = 100
const MAX_ITEM_QUANTITY = 1000

function resolveDependencies(deps: CartDependencies): {
  carts: CartRepository
  catalog: CatalogStockRepository
} {
  return {
    carts: deps.cartRepository ?? cartRepository,
    catalog: deps.catalog ?? catalogStockRepository,
  }
}

function requireCustomer(caller: AuthenticatedUser | null): AuthenticatedUser {
  requireRole(caller?.role ?? null, ["CUSTOMER"])
  if (!caller) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication required.")
  }
  return caller
}

async function assertPurchasable(
  productId: string,
  quantity: number,
  cartStoreId: string | null,
  cartCurrency: string | null,
  catalog: CatalogStockRepository,
): Promise<CatalogProduct> {
  const product = await catalog.findActiveProduct(productId)
  if (!product || product.status !== "active" || product.deletedAt !== null) {
    throw new AppError(
      404,
      "PRODUCT_NOT_FOUND",
      "Product not found or unavailable.",
    )
  }
  if (cartStoreId !== null && product.storeId !== cartStoreId) {
    throw new AppError(
      422,
      "CART_STORE_MISMATCH",
      "A cart can only contain products from a single store.",
    )
  }
  if (cartCurrency !== null && product.price.currency !== cartCurrency) {
    throw new AppError(
      422,
      "CURRENCY_MISMATCH",
      "Cart items must share the same currency.",
    )
  }
  assertNonNegativePrice(parseDecimalToScaled(product.price.amount))

  if (product.stock !== null) {
    if (product.stock <= 0) {
      throw new AppError(
        422,
        "OUT_OF_STOCK",
        "This product is currently out of stock.",
      )
    }
    if (quantity > product.stock) {
      throw new AppError(
        422,
        "INSUFFICIENT_STOCK",
        "Requested quantity exceeds available stock.",
      )
    }
  }

  return product
}

async function buildQuote(
  cart: CartRecord,
  catalog: CatalogStockRepository,
): Promise<CartWithQuote> {
  const lines: CartQuoteLine[] = []
  let subtotalScaled = 0n
  let hasChanges = false

  for (const item of cart.items) {
    const product = await catalog.findActiveProduct(item.productId)
    const isActive =
      product !== null &&
      product.status === "active" &&
      product.deletedAt === null
    const currentAmount = isActive && product ? product.price.amount : item.quotedUnitPrice
    const currentCurrency = isActive && product ? product.price.currency : cart.currency
    const currentPriceScaled = parseDecimalToScaled(currentAmount)
    assertNonNegativePrice(currentPriceScaled)
    const quotedPriceScaled = parseDecimalToScaled(item.quotedUnitPrice)
    const changed =
      currentPriceScaled !== quotedPriceScaled || currentCurrency !== cart.currency
    const available =
      isActive &&
      product !== null &&
      (product.stock === null || product.stock >= item.quantity)
    const lineTotalScaled = currentPriceScaled * BigInt(item.quantity)
    subtotalScaled += lineTotalScaled
    if (changed || !available) {
      hasChanges = true
    }

    lines.push({
      productId: item.productId,
      name: isActive && product ? product.name : "",
      unit: isActive && product ? product.unit : "",
      imageKey: isActive && product ? product.imageKey : null,
      quantity: item.quantity,
      quotedUnitPrice: {
        amount: formatScaledDecimal(quotedPriceScaled),
        currency: cart.currency,
      },
      currentUnitPrice: {
        amount: formatScaledDecimal(currentPriceScaled),
        currency: currentCurrency,
      },
      changed,
      available,
      lineTotal: {
        amount: formatScaledDecimal(lineTotalScaled),
        currency: currentCurrency,
      },
    })
  }

  const subtotal = formatScaledDecimal(subtotalScaled)
  const zeroFee = { amount: "0.00", currency: cart.currency }
  const quote: CartQuote = {
    currency: cart.currency,
    lines,
    subtotal: { amount: subtotal, currency: cart.currency },
    deliveryFee: zeroFee,
    tax: zeroFee,
    discount: zeroFee,
    total: { amount: subtotal, currency: cart.currency },
    hasChanges,
  }

  return { ...cart, subtotal, quote }
}

async function loadActiveCartOrThrow(
  customer: AuthenticatedUser,
  carts: CartRepository,
): Promise<CartRecord> {
  const cart = await carts.findActiveByUserId(customer.id)
  if (!cart) {
    throw new AppError(404, "CART_NOT_FOUND", "Active cart not found.")
  }
  return cart
}

async function saveItemsOrThrow(
  carts: CartRepository,
  cartId: string,
  items: CartItemWrite[],
  currency: string,
): Promise<CartRecord> {
  const updated = await carts.updateItems(cartId, items, currency)
  if (!updated) {
    throw new AppError(404, "CART_NOT_FOUND", "Active cart not found.")
  }
  return updated
}

export async function getCart(
  caller: AuthenticatedUser | null,
  deps: CartDependencies = {},
): Promise<CartWithQuote> {
  const customer = requireCustomer(caller)
  const { carts, catalog } = resolveDependencies(deps)
  const cart = await loadActiveCartOrThrow(customer, carts)
  return buildQuote(cart, catalog)
}

export async function getCartQuote(
  caller: AuthenticatedUser | null,
  deps: CartDependencies = {},
): Promise<CartQuote> {
  const cart = await getCart(caller, deps)
  return cart.quote
}

export async function createCart(
  caller: AuthenticatedUser | null,
  input: CreateCartInput,
  deps: CartDependencies = {},
): Promise<CartWithQuote> {
  const customer = requireCustomer(caller)
  const { carts, catalog } = resolveDependencies(deps)
  const existing = await carts.findActiveByUserId(customer.id)
  if (existing) {
    if (existing.storeId !== input.storeId) {
      throw new AppError(
        409,
        "CART_STORE_CONFLICT",
        "An active cart already exists for another store.",
      )
    }
    return buildQuote(existing, catalog)
  }

  const created = await carts.create({
    userId: customer.id,
    storeId: input.storeId,
    currency: DEFAULT_CURRENCY,
  })
  return buildQuote(created, catalog)
}

export async function addCartItem(
  caller: AuthenticatedUser | null,
  input: AddCartItemInput,
  deps: CartDependencies = {},
): Promise<CartWithQuote> {
  const customer = requireCustomer(caller)
  const { carts, catalog } = resolveDependencies(deps)
  const existingCart = await carts.findActiveByUserId(customer.id)
  const existingItem = existingCart?.items.find(
    (item) => item.productId === input.productId,
  )
  const quantity = (existingItem?.quantity ?? 0) + input.quantity
  if (quantity > MAX_ITEM_QUANTITY) {
    throw new AppError(
      422,
      "QUANTITY_LIMIT_EXCEEDED",
      "A cart line cannot exceed 1000 units.",
    )
  }

  const product = await assertPurchasable(
    input.productId,
    quantity,
    existingCart?.storeId ?? null,
    existingCart && existingCart.items.length > 0 ? existingCart.currency : null,
    catalog,
  )

  const cart =
    existingCart ??
    (await carts.create({
      userId: customer.id,
      storeId: product.storeId,
      currency: product.price.currency,
    }))

  const now = new Date().toISOString()
  const items: CartItemWrite[] = [...cart.items]
  const index = items.findIndex((item) => item.productId === input.productId)
  const nextItem: CartItemWrite = {
    productId: input.productId,
    quantity,
    addedAt: index >= 0 ? (items[index]?.addedAt ?? now) : now,
    quotedUnitPrice: product.price.amount,
    quotedAt: now,
  }
  if (index >= 0) {
    items[index] = nextItem
  } else {
    if (items.length >= MAX_CART_ITEMS) {
      throw new AppError(
        422,
        "CART_ITEM_LIMIT_REACHED",
        "A cart can hold at most 100 items.",
      )
    }
    items.push(nextItem)
  }

  const currency = items.length > 0 ? product.price.currency : cart.currency
  const updated = await saveItemsOrThrow(carts, cart.id, items, currency)
  return buildQuote(updated, catalog)
}

export async function updateCartItem(
  caller: AuthenticatedUser | null,
  productId: string,
  input: UpdateCartItemInput,
  deps: CartDependencies = {},
): Promise<CartWithQuote> {
  const customer = requireCustomer(caller)
  const { carts, catalog } = resolveDependencies(deps)
  const cart = await loadActiveCartOrThrow(customer, carts)
  const index = cart.items.findIndex((item) => item.productId === productId)
  if (index < 0) {
    throw new AppError(404, "CART_ITEM_NOT_FOUND", "Cart item not found.")
  }

  const product = await assertPurchasable(
    productId,
    input.quantity,
    cart.storeId,
    cart.currency,
    catalog,
  )
  const now = new Date().toISOString()
  const items: CartItemWrite[] = cart.items.map((item, position) =>
    position === index
      ? {
          ...item,
          quantity: input.quantity,
          quotedUnitPrice: product.price.amount,
          quotedAt: now,
        }
      : item,
  )

  const updated = await saveItemsOrThrow(carts, cart.id, items, cart.currency)
  return buildQuote(updated, catalog)
}

export async function removeCartItem(
  caller: AuthenticatedUser | null,
  productId: string,
  deps: CartDependencies = {},
): Promise<CartWithQuote> {
  const customer = requireCustomer(caller)
  const { carts, catalog } = resolveDependencies(deps)
  const cart = await loadActiveCartOrThrow(customer, carts)
  const items = cart.items.filter((item) => item.productId !== productId)
  if (items.length === cart.items.length) {
    throw new AppError(404, "CART_ITEM_NOT_FOUND", "Cart item not found.")
  }

  const updated = await saveItemsOrThrow(carts, cart.id, items, cart.currency)
  return buildQuote(updated, catalog)
}

export async function clearCart(
  caller: AuthenticatedUser | null,
  deps: CartDependencies = {},
): Promise<void> {
  const customer = requireCustomer(caller)
  const { carts } = resolveDependencies(deps)
  const cart = await carts.findActiveByUserId(customer.id)
  if (cart) {
    await carts.abandon(cart.id)
  }
}
