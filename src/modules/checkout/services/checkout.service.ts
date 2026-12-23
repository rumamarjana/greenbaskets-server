import { createHash } from "node:crypto"

import { ObjectId } from "mongodb"

import { AppError } from "../../../lib/errors.ts"
import { requireRole } from "../../auth/services/role-authorization.ts"
import type { AuthenticatedUser } from "../../auth/types/auth.types.ts"
import {
  cartRepository as defaultCartRepository,
  type CartRepository,
} from "../../cart/models/cart.model.ts"
import { catalogStockRepository as defaultCatalogRepository } from "../../cart/models/catalog-stock.model.ts"
import {
  assertNonNegativePrice,
  formatScaledDecimal,
  parseDecimalToScaled,
} from "../../cart/services/cart-money.ts"
import {
  getCart,
  type CartDependencies,
} from "../../cart/services/cart.service.ts"
import type {
  CatalogProduct,
  CatalogStockRepository,
} from "../../cart/types/cart.types.ts"
import {
  checkoutRepository,
  createOrderNumber,
  type CheckoutRepository,
} from "../models/checkout.model.ts"
import type {
  CheckoutOrder,
  CheckoutOrderItem,
  CheckoutPaymentStatus,
  CheckoutQuote,
} from "../types/checkout.types.ts"
import type { CheckoutInput } from "../validation/checkout.validation.ts"
import {
  calculateCheckoutTotals,
  checkoutMoney,
} from "./checkout-pricing.ts"

export type CheckoutDependencies = CartDependencies & {
  checkoutRepository?: CheckoutRepository
}

function requireCustomer(caller: AuthenticatedUser | null): AuthenticatedUser {
  requireRole(caller?.role ?? null, ["CUSTOMER"])
  if (!caller) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication required.")
  }
  return caller
}

function resolveDependencies(deps: CheckoutDependencies): {
  carts: CartRepository
  catalog: CatalogStockRepository
  checkout: CheckoutRepository
} {
  return {
    carts: deps.cartRepository ?? getDefaultCartRepository(),
    catalog: deps.catalog ?? getDefaultCatalogRepository(),
    checkout: deps.checkoutRepository ?? checkoutRepository,
  }
}

// Imported lazily to keep module imports explicit and avoid loading MongoDB
// repositories during pure pricing/validation checks.
function getDefaultCartRepository(): CartRepository {
  return defaultCartRepository
}

function getDefaultCatalogRepository(): CatalogStockRepository {
  return defaultCatalogRepository
}

import { cartRepository as defaultCartRepository } from "../../cart/models/cart.model.ts"
import { catalogStockRepository as defaultCatalogRepository } from "../../cart/models/catalog-stock.model.ts"

function assertPurchasable(
  item: { productId: string; quantity: number },
  cartStoreId: string,
  cartCurrency: string,
  product: CatalogProduct | null,
): bigint {
  if (
    !product ||
    product.status !== "active" ||
    product.deletedAt !== null
  ) {
    throw new AppError(
      422,
      "PRODUCT_UNAVAILABLE",
      "A product in your cart is no longer available.",
    )
  }
  if (product.storeId !== cartStoreId) {
    throw new AppError(
      422,
      "CART_STORE_MISMATCH",
      "A cart can only contain products from a single store.",
    )
  }
  if (product.price.currency !== cartCurrency) {
    throw new AppError(
      422,
      "CURRENCY_MISMATCH",
      "Cart items must share the same currency.",
    )
  }
  const unitPriceScaled = parseDecimalToScaled(product.price.amount)
  assertNonNegativePrice(unitPriceScaled)

  if (product.stock !== null) {
    if (product.stock <= 0) {
      throw new AppError(
        422,
        "OUT_OF_STOCK",
        "A product in your cart is out of stock.",
      )
    }
    if (item.quantity > product.stock) {
      throw new AppError(
        422,
        "INSUFFICIENT_STOCK",
        "Requested quantity exceeds available stock.",
      )
    }
  }

  return unitPriceScaled
}

function hashCheckoutRequest(userId: string, input: CheckoutInput): string {
  return createHash("sha256")
    .update(JSON.stringify({ userId, input }))
    .digest("hex")
}

/** Re-quotes the active cart with authoritative delivery charges before checkout. */
export async function getCheckoutQuote(
  caller: AuthenticatedUser | null,
  deps: CheckoutDependencies = {},
): Promise<CheckoutQuote> {
  const cart = await getCart(caller, {
    cartRepository: deps.cartRepository,
    catalog: deps.catalog,
  })
  const totals = calculateCheckoutTotals(
    parseDecimalToScaled(cart.subtotal),
    cart.currency,
  )

  return {
    currency: cart.currency,
    lines: cart.quote.lines,
    hasChanges: cart.quote.hasChanges,
    ...totals,
  }
}

/** Creates an order from the caller's active cart using server-authoritative pricing. */
export async function createCheckout(
  caller: AuthenticatedUser | null,
  input: CheckoutInput,
  idempotencyKey: string,
  deps: CheckoutDependencies = {},
): Promise<CheckoutOrder> {
  const customer = requireCustomer(caller)
  const { carts, catalog, checkout } = resolveDependencies(deps)
  const requestHash = hashCheckoutRequest(customer.id, input)

  const existing = await checkout.findIdempotency(customer.id, idempotencyKey)
  if (existing) {
    if (existing.requestHash !== requestHash) {
      throw new AppError(
        409,
        "IDEMPOTENCY_CONFLICT",
        "This Idempotency-Key was already used for a different checkout request.",
      )
    }
    const replayed = await checkout.findOrderById(existing.orderId)
    if (replayed && replayed.userId === customer.id) {
      return replayed
    }
    throw new AppError(
      409,
      "IDEMPOTENCY_CONFLICT",
      "A checkout with this Idempotency-Key is already in progress.",
    )
  }

  const cart = await getCart(customer, { cartRepository: carts, catalog })
  if (cart.items.length === 0) {
    throw new AppError(422, "EMPTY_CART", "Your cart is empty.")
  }
  if (cart.quote.hasChanges && !input.confirmPriceChanges) {
    throw new AppError(
      422,
      "PRICE_CHANGE_CONFIRMATION_REQUIRED",
      "Prices or stock changed since you last viewed your cart. Review the updated totals and confirm before placing the order.",
    )
  }

  const items: CheckoutOrderItem[] = []
  let subtotalScaled = 0n
  for (const item of cart.items) {
    const product = await catalog.findActiveProduct(item.productId)
    const unitPriceScaled = assertPurchasable(
      item,
      cart.storeId,
      cart.currency,
      product,
    )
    if (!product) continue
    const lineTotalScaled = unitPriceScaled * BigInt(item.quantity)
    subtotalScaled += lineTotalScaled
    items.push({
      productId: item.productId,
      name: product.name,
      unit: product.unit,
      imageKey: product.imageKey,
      quantity: item.quantity,
      unitPrice: checkoutMoney(
        formatScaledDecimal(unitPriceScaled),
        cart.currency,
      ),
      lineTotal: checkoutMoney(
        formatScaledDecimal(lineTotalScaled),
        cart.currency,
      ),
    })
  }

  const totals = calculateCheckoutTotals(subtotalScaled, cart.currency)
  const now = new Date().toISOString()
  const paymentStatus: CheckoutPaymentStatus =
    input.paymentMethod === "COD" ? "DUE_ON_DELIVERY" : "AWAITING_GATEWAY"

  const fulfillment: CheckoutOrder["fulfillment"] = {
    deliveryAddress: input.deliveryAddress,
    contact: input.contact,
    ...(input.instructions ? { instructions: input.instructions } : {}),
  }

  const order: CheckoutOrder = {
    id: new ObjectId().toHexString(),
    orderNumber: createOrderNumber(),
    userId: customer.id,
    storeId: cart.storeId,
    status: input.paymentMethod === "COD" ? "PLACED" : "AWAITING_PAYMENT",
    paymentMethod: input.paymentMethod,
    paymentStatus,
    items,
    pricing: {
      subtotal: checkoutMoney(totals.subtotal, cart.currency),
      deliveryFee: checkoutMoney(totals.deliveryFee, cart.currency),
      tax: checkoutMoney(totals.tax, cart.currency),
      discount: checkoutMoney(totals.discount, cart.currency),
      total: checkoutMoney(totals.total, cart.currency),
      currency: cart.currency,
    },
    fulfillment,
    confirmPriceChanges: input.confirmPriceChanges,
    placedAt: now,
    createdAt: now,
    updatedAt: now,
  }

  await checkout.createOrder(order)
  await checkout.saveIdempotency({
    userId: customer.id,
    scope: "checkout",
    key: idempotencyKey,
    requestHash,
    orderId: order.id,
    createdAt: now,
  })
  await carts.convert(cart.id)

  return order
}

export { randomUUID }
