import { ObjectId } from "mongodb"

import { AppError } from "../../../lib/errors.ts"
import { requireRole } from "../../auth/services/role-authorization.ts"
import type { AuthenticatedUser } from "../../auth/types/auth.types.ts"
import {
  catalogStockRepository as defaultCatalogRepository,
} from "../../cart/models/catalog-stock.model.ts"
import {
  assertNonNegativePrice,
  formatScaledDecimal,
  parseDecimalToScaled,
} from "../../cart/services/cart-money.ts"
import type {
  CatalogProduct,
  CatalogStockRepository,
} from "../../cart/types/cart.types.ts"
import {
  orderRepository as defaultOrderRepository,
  type OrderRepository,
} from "../models/order.model.ts"
import type {
  OrderItem,
  OrderRecord,
} from "../types/order.types.ts"
import type { CreateOrderInput } from "../validation/order.validation.ts"

export type OrderDependencies = {
  orderRepository?: OrderRepository
  catalog?: CatalogStockRepository
}

function requireCustomer(caller: AuthenticatedUser | null): AuthenticatedUser {
  requireRole(caller?.role ?? null, ["CUSTOMER"])
  if (!caller) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication required.")
  }
  return caller
}

function resolveDependencies(deps: OrderDependencies): {
  orders: OrderRepository
  catalog: CatalogStockRepository
} {
  return {
    orders: deps.orderRepository ?? defaultOrderRepository,
    catalog: deps.catalog ?? defaultCatalogRepository,
  }
}

function assertPurchasable(
  item: { productId: string; quantity: number },
  product: CatalogProduct | null,
  storeId: string | null,
  currency: string | null,
): bigint {
  if (
    !product ||
    product.status !== "active" ||
    product.deletedAt !== null
  ) {
    throw new AppError(
      404,
      "PRODUCT_NOT_FOUND",
      "Product not found or unavailable.",
    )
  }
  if (storeId !== null && product.storeId !== storeId) {
    throw new AppError(
      422,
      "ORDER_STORE_MISMATCH",
      "An order can only contain products from a single store.",
    )
  }
  if (currency !== null && product.price.currency !== currency) {
    throw new AppError(
      422,
      "CURRENCY_MISMATCH",
      "Order items must share the same currency.",
    )
  }

  const unitPriceScaled = parseDecimalToScaled(product.price.amount)
  assertNonNegativePrice(unitPriceScaled)

  if (product.stock !== null) {
    if (product.stock <= 0) {
      throw new AppError(
        422,
        "OUT_OF_STOCK",
        "A product in your order is out of stock.",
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

/**
 * Persists a customer order using server-authoritative catalog prices and
 * session-derived identity. Statuses are fixed at creation; no payment gateway
 * is involved.
 */
export async function createOrder(
  caller: AuthenticatedUser | null,
  input: CreateOrderInput,
  deps: OrderDependencies = {},
): Promise<OrderRecord> {
  const customer = requireCustomer(caller)
  const { orders, catalog } = resolveDependencies(deps)

  const items: OrderItem[] = []
  let subtotalScaled = 0n
  let storeId: string | null = null
  let currency: string | null = null

  for (const item of input.items) {
    const product = await catalog.findActiveProduct(item.productId)
    const unitPriceScaled = assertPurchasable(
      item,
      product,
      storeId,
      currency,
    )
    if (!product) continue

    storeId = product.storeId
    currency = product.price.currency
    const lineTotalScaled = unitPriceScaled * BigInt(item.quantity)
    subtotalScaled += lineTotalScaled

    items.push({
      productId: item.productId,
      name: product.name,
      unit: product.unit,
      imageKey: product.imageKey,
      quantity: item.quantity,
      unitPrice: {
        amount: formatScaledDecimal(unitPriceScaled),
        currency,
      },
      lineTotal: {
        amount: formatScaledDecimal(lineTotalScaled),
        currency,
      },
    })
  }

  if (!storeId || !currency) {
    throw new AppError(422, "EMPTY_ORDER", "Order must contain available items.")
  }

  const now = new Date().toISOString()
  const subtotal = formatScaledDecimal(subtotalScaled)
  const order: OrderRecord = {
    id: new ObjectId().toHexString(),
    userId: customer.id,
    customer: {
      userId: customer.id,
      name: customer.name,
      email: customer.email,
    },
    storeId,
    items,
    pricing: {
      subtotal: { amount: subtotal, currency },
      total: { amount: subtotal, currency },
      currency,
    },
    deliveryDetails: input.deliveryDetails,
    orderStatus: "pending",
    paymentStatus: "unpaid",
    createdAt: now,
    updatedAt: now,
  }

  await orders.create(order)
  return order
}

/** Returns all orders belonging to the authenticated customer. */
export async function getCustomerOrders(
  caller: AuthenticatedUser | null,
  deps: OrderDependencies = {},
): Promise<OrderRecord[]> {
  const customer = requireCustomer(caller)
  const { orders } = resolveDependencies(deps)
  return orders.findByUserId(customer.id)
}

/** Returns an order only to the authenticated customer who owns it. */
export async function getOrder(
  caller: AuthenticatedUser | null,
  orderId: string,
  deps: OrderDependencies = {},
): Promise<OrderRecord> {
  const customer = requireCustomer(caller)
  const { orders } = resolveDependencies(deps)
  const order = await orders.findById(orderId)
  if (!order) {
    throw new AppError(404, "ORDER_NOT_FOUND", "Order not found.")
  }
  if (order.userId !== customer.id) {
    throw new AppError(
      403,
      "FORBIDDEN",
      "You do not have access to this order.",
    )
  }
  return order
}

/**
 * Marks an order paid after server-side gateway validation confirms the
 * validated amount matches the authoritative stored order total.
 */
export async function markOrderPaid(
  orderId: string,
  paidAmount: string,
  deps: OrderDependencies = {},
): Promise<boolean> {
  const { orders } = resolveDependencies(deps)
  const order = await orders.findById(orderId)
  if (
    !order ||
    order.paymentStatus === "paid" ||
    formatScaledDecimal(parseDecimalToScaled(paidAmount)) !==
      order.pricing.total.amount
  ) {
    return false
  }
  return orders.updatePaymentStatus(orderId, "paid")
}

/** Idempotency guard for gateway callbacks: true once an order is already paid. */
export async function isOrderPaid(
  orderId: string,
  deps: OrderDependencies = {},
): Promise<boolean> {
  const { orders } = resolveDependencies(deps)
  const order = await orders.findById(orderId)
  return order?.paymentStatus === "paid"
}
