import { ObjectId, type Collection, type Document } from "mongodb"

import { db } from "../../../config/db.ts"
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
  stockService,
  type StockAdjustmentRepository,
  type StockChange,
} from "../../product/services/stock.service.ts"
import {
  orderRepository as defaultOrderRepository,
  type OrderRepository,
} from "../models/order.model.ts"
import type {
  OrderItem,
  OrderRecord,
} from "../types/order.types.ts"
import type {
  CreateOrderInput,
  ManagerOrderStatus,
  UpdateOrderStatusInput,
} from "../validation/order.validation.ts"

type StoreLookupDocument = Document & {
  _id: ObjectId | string
  ownerId: ObjectId | string
  deletedAt?: Date | string | null
}

export type OrderDependencies = {
  orderRepository?: OrderRepository
  catalog?: CatalogStockRepository
  stock?: StockAdjustmentRepository
  stores?: Pick<Collection<StoreLookupDocument>, "find">
}

export type ManagerOrderDependencies = {
  orderRepository?: OrderRepository
  stock?: StockAdjustmentRepository
  stores?: Pick<Collection<StoreLookupDocument>, "find">
  assignedStoreId?: string | null
}

const ALLOWED_ORDER_STATUS_TRANSITIONS: Record<
  ManagerOrderStatus,
  readonly ManagerOrderStatus[]
> = {
  pending: ["processing", "cancelled"],
  processing: ["ready_for_delivery", "cancelled"],
  ready_for_delivery: ["delivered", "cancelled"],
  delivered: [],
  cancelled: [],
}

function requireCustomer(caller: AuthenticatedUser | null): AuthenticatedUser {
  requireRole(caller?.role ?? null, ["CUSTOMER"])
  if (!caller) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication required.")
  }
  return caller
}

function requireStoreManager(caller: AuthenticatedUser | null): AuthenticatedUser {
  requireRole(caller?.role ?? null, ["STORE_MANAGER"])
  if (!caller) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication required.")
  }
  return caller
}

function idVariants(id: ObjectId | string): Array<ObjectId | string> {
  const value = id instanceof ObjectId ? id.toHexString() : id
  return ObjectId.isValid(value)
    ? [value, new ObjectId(value)]
    : [value]
}

async function resolveManagerStoreId(
  managerId: string,
  stores: Pick<Collection<StoreLookupDocument>, "find">,
  assignedStoreId?: string | null,
): Promise<string> {
  if (assignedStoreId) {
    const explicit = await stores
      .find({ _id: { $in: idVariants(assignedStoreId) }, deletedAt: null })
      .toArray()
    const store = explicit[0]
    if (!store) {
      throw new AppError(
        403,
        "STORE_NOT_ASSIGNED",
        "No store is assigned to this manager.",
      )
    }
    return store._id instanceof ObjectId
      ? store._id.toHexString()
      : String(store._id)
  }

  const assigned = await stores
    .find({ ownerId: { $in: idVariants(managerId) }, deletedAt: null })
    .toArray()

  if (assigned.length > 1) {
    throw new AppError(
      409,
      "STORE_ASSIGNMENT_AMBIGUOUS",
      "Multiple stores are assigned to this manager; order access could not be determined.",
    )
  }
  const store = assigned[0]
  if (!store) {
    throw new AppError(
      403,
      "STORE_NOT_ASSIGNED",
      "No store is assigned to this manager.",
    )
  }
  return store._id instanceof ObjectId
    ? store._id.toHexString()
    : String(store._id)
}

function canonicalIdString(value: string): string {
  return /^[0-9a-fA-F]{24}$/.test(value) ? value.toLowerCase() : value
}

function assertOrderBelongsToStore(order: OrderRecord, storeId: string): void {
  const variants = new Set(
    idVariants(storeId).map((value) => canonicalIdString(String(value))),
  )
  if (!variants.has(canonicalIdString(order.storeId))) {
    throw new AppError(404, "ORDER_NOT_FOUND", "Order not found.")
  }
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
  if (
    storeId !== null &&
    canonicalIdString(product.storeId) !== canonicalIdString(storeId)
  ) {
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

    storeId = canonicalIdString(product.storeId)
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
  const stockChanges: StockChange[] = items.map((item) => ({
    productId: item.productId,
    storeId,
    quantity: item.quantity,
  }))

  // Authoritative, guarded deduction before persisting the order prevents overselling.
  await stockService.deductStock(stockChanges, { repository: deps.stock })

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
    stockDeducted: true,
    stockRestored: false,
    createdAt: now,
    updatedAt: now,
  }

  try {
    await orders.create(order)
  } catch (cause: unknown) {
    await stockService.restoreStock(stockChanges, { repository: deps.stock })
    throw cause
  }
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

/** Returns all orders belonging to the authenticated manager's assigned store. */
export async function getManagerOrders(
  caller: AuthenticatedUser | null,
  deps: ManagerOrderDependencies = {},
): Promise<OrderRecord[]> {
  const manager = requireStoreManager(caller)
  const orders = deps.orderRepository ?? defaultOrderRepository
  const stores =
    deps.stores ?? db.collection<StoreLookupDocument>("stores")
  const storeId = await resolveManagerStoreId(
    manager.id,
    stores,
    deps.assignedStoreId,
  )
  return orders.findByStoreId(storeId)
}

/** Returns a store order's full details only to its owning store's manager. */
export async function getManagerOrder(
  caller: AuthenticatedUser | null,
  orderId: string,
  deps: ManagerOrderDependencies = {},
): Promise<OrderRecord> {
  const manager = requireStoreManager(caller)
  const orders = deps.orderRepository ?? defaultOrderRepository
  const stores =
    deps.stores ?? db.collection<StoreLookupDocument>("stores")
  const storeId = await resolveManagerStoreId(
    manager.id,
    stores,
    deps.assignedStoreId,
  )

  const order = await orders.findById(orderId)
  if (!order) {
    throw new AppError(404, "ORDER_NOT_FOUND", "Order not found.")
  }
  assertOrderBelongsToStore(order, storeId)
  return order
}

/** Advances an order's status with ownership, transition, and payment checks. */
export async function updateManagerOrderStatus(
  caller: AuthenticatedUser | null,
  orderId: string,
  input: UpdateOrderStatusInput,
  deps: ManagerOrderDependencies = {},
): Promise<OrderRecord> {
  const manager = requireStoreManager(caller)
  const orders = deps.orderRepository ?? defaultOrderRepository
  const stores =
    deps.stores ?? db.collection<StoreLookupDocument>("stores")
  const storeId = await resolveManagerStoreId(
    manager.id,
    stores,
    deps.assignedStoreId,
  )

  const order = await orders.findById(orderId)
  if (!order) {
    throw new AppError(404, "ORDER_NOT_FOUND", "Order not found.")
  }
  assertOrderBelongsToStore(order, storeId)

  const currentStatus = (
    ALLOWED_ORDER_STATUS_TRANSITIONS[order.orderStatus as ManagerOrderStatus]
      ? order.orderStatus
      : "pending"
  ) as ManagerOrderStatus
  if (!ALLOWED_ORDER_STATUS_TRANSITIONS[currentStatus].includes(input.orderStatus)) {
    throw new AppError(
      409,
      "INVALID_STATUS_TRANSITION",
      `Cannot change order status from ${currentStatus} to ${input.orderStatus}.`,
    )
  }
  if (input.orderStatus === "delivered" && order.paymentStatus !== "paid") {
    throw new AppError(
      422,
      "PAYMENT_REQUIRED",
      "Only paid orders can be marked as delivered.",
    )
  }

  const previousStatus = order.orderStatus
  const restoringStock =
    input.orderStatus === "cancelled" &&
    order.stockDeducted === true &&
    order.stockRestored !== true
  const stockChanges: StockChange[] = restoringStock
    ? order.items.map((item) => ({
        productId: item.productId,
        storeId: order.storeId,
        quantity: item.quantity,
      }))
    : []

  const updated = await orders.updateOrderStatus(
    orderId,
    input.orderStatus,
    previousStatus,
    { restoreStock: restoringStock },
  )
  if (!updated) {
    throw new AppError(
      409,
      "INVALID_STATUS_TRANSITION",
      `Cannot change order status from ${currentStatus} to ${input.orderStatus}.`,
    )
  }

  if (restoringStock) {
    try {
      await stockService.restoreStock(stockChanges, { repository: deps.stock })
    } catch {
      // Roll back the conditional status/stockRestored guard so cancellation can be retried.
      await orders.updateOrderStatus(orderId, previousStatus, "cancelled", {
        clearStockRestored: true,
      })
      throw new AppError(
        500,
        "STOCK_RESTORE_FAILED",
        "Unable to restore stock for this cancellation.",
      )
    }
  }
  return updated
}
