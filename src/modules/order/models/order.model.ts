import {
  Decimal128,
  ObjectId,
  type Collection,
  type Document,
  type Filter,
} from "mongodb"

import { db } from "../../../config/db.ts"
import {
  formatScaledDecimal,
  parseDecimalToScaled,
} from "../../cart/services/cart-money.ts"
import type {
  OrderDeliveryDetails,
  OrderCustomer,
  OrderPaymentStatus,
  OrderRecord,
  OrderStatus,
} from "../types/order.types.ts"

export type OrderRepository = {
  ensureIndexes(): Promise<void>
  create(order: OrderRecord): Promise<OrderRecord>
  findById(orderId: string): Promise<OrderRecord | null>
  findByUserId(userId: string): Promise<OrderRecord[]>
  findByStoreId(storeId: string): Promise<OrderRecord[]>
  updatePaymentStatus(orderId: string, status: OrderPaymentStatus): Promise<boolean>
  updateOrderStatus(
    orderId: string,
    status: OrderStatus,
    expectedStatus?: OrderStatus,
    options?: { restoreStock?: boolean; clearStockRestored?: boolean },
  ): Promise<OrderRecord | null>
}

type OrderItemDocument = {
  productId: ObjectId
  name: string
  unit: string
  imageKey: string | null
  quantity: number
  unitPrice: Decimal128
  lineTotal: Decimal128
}

type OrderDocument = Document & {
  _id: ObjectId
  userId: string
  customer: OrderCustomer
  storeId: ObjectId
  items: OrderItemDocument[]
  pricing: {
    subtotal: Decimal128
    total: Decimal128
    currency: string
  }
  deliveryDetails: OrderDeliveryDetails
  orderStatus: OrderStatus
  paymentStatus: OrderPaymentStatus
  stockDeducted?: boolean
  stockRestored?: boolean
  createdAt: Date
  updatedAt: Date
}

const ORDER_COLLECTION = "orders"

function toObjectId(value: string, field: string): ObjectId {
  if (!ObjectId.isValid(value)) {
    throw new Error(`Invalid ${field} for order creation.`)
  }
  return new ObjectId(value)
}

function toOrderDocument(order: OrderRecord): OrderDocument {
  return {
    _id: toObjectId(order.id, "order ID"),
    userId: order.userId,
    customer: order.customer,
    storeId: toObjectId(order.storeId, "store ID"),
    items: order.items.map((item) => ({
      productId: toObjectId(item.productId, "product ID"),
      name: item.name,
      unit: item.unit,
      imageKey: item.imageKey,
      quantity: item.quantity,
      unitPrice: Decimal128.fromString(item.unitPrice.amount),
      lineTotal: Decimal128.fromString(item.lineTotal.amount),
    })),
    pricing: {
      subtotal: Decimal128.fromString(order.pricing.subtotal.amount),
      total: Decimal128.fromString(order.pricing.total.amount),
      currency: order.pricing.currency,
    },
    deliveryDetails: order.deliveryDetails,
    orderStatus: order.orderStatus,
    paymentStatus: order.paymentStatus,
    ...(order.stockDeducted !== undefined
      ? { stockDeducted: order.stockDeducted }
      : {}),
    ...(order.stockRestored !== undefined
      ? { stockRestored: order.stockRestored }
      : {}),
    createdAt: new Date(order.createdAt),
    updatedAt: new Date(order.updatedAt),
  }
}

function decimalToString(value: Decimal128 | string | number): string {
  return formatScaledDecimal(parseDecimalToScaled(String(value)))
}

function toIdString(value: unknown): string {
  if (value instanceof ObjectId) {
    return value.toHexString()
  }
  return typeof value === "string" ? value : String(value ?? "")
}

function toOrderRecord(document: OrderDocument): OrderRecord {
  return {
    id: toIdString(document._id),
    userId: document.userId,
    customer: document.customer,
    storeId: toIdString(document.storeId),
    items: document.items.map((item) => ({
      productId: toIdString(item.productId),
      name: item.name,
      unit: item.unit,
      imageKey: item.imageKey,
      quantity: item.quantity,
      unitPrice: {
        amount: decimalToString(item.unitPrice),
        currency: document.pricing.currency,
      },
      lineTotal: {
        amount: decimalToString(item.lineTotal),
        currency: document.pricing.currency,
      },
    })),
    pricing: {
      subtotal: {
        amount: decimalToString(document.pricing.subtotal),
        currency: document.pricing.currency,
      },
      total: {
        amount: decimalToString(document.pricing.total),
        currency: document.pricing.currency,
      },
      currency: document.pricing.currency,
    },
    deliveryDetails: document.deliveryDetails,
    orderStatus: document.orderStatus,
    paymentStatus: document.paymentStatus,
    ...(document.stockDeducted !== undefined
      ? { stockDeducted: document.stockDeducted }
      : {}),
    ...(document.stockRestored !== undefined
      ? { stockRestored: document.stockRestored }
      : {}),
    createdAt:
      document.createdAt instanceof Date
        ? document.createdAt.toISOString()
        : String(document.createdAt),
    updatedAt:
      document.updatedAt instanceof Date
        ? document.updatedAt.toISOString()
        : String(document.updatedAt),
  }
}

function getOrders(): Collection<OrderDocument> {
  return db.collection<OrderDocument>(ORDER_COLLECTION)
}

export const orderRepository: OrderRepository = {
  async ensureIndexes(): Promise<void> {
    await Promise.all([
      getOrders().createIndex({ userId: 1, createdAt: -1 }),
      getOrders().createIndex({ storeId: 1, orderStatus: 1, createdAt: -1 }),
    ])
  },

  async create(order: OrderRecord): Promise<OrderRecord> {
    await getOrders().insertOne(toOrderDocument(order))
    return order
  },

  async findById(orderId: string): Promise<OrderRecord | null> {
    const document = await getOrders().findOne({
      _id: toObjectId(orderId, "order ID"),
    })
    return document ? toOrderRecord(document) : null
  },

  async findByUserId(userId: string): Promise<OrderRecord[]> {
    const documents = await getOrders()
      .find({ userId })
      .sort({ createdAt: -1 })
      .toArray()
    return documents.map(toOrderRecord)
  },

  async findByStoreId(storeId: string): Promise<OrderRecord[]> {
    const storeIds = ObjectId.isValid(storeId)
      ? [new ObjectId(storeId), storeId]
      : [storeId]
    const filter: Filter<OrderDocument> = {
      storeId: { $in: storeIds } as unknown as ObjectId[],
    }
    const documents = await getOrders()
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .toArray()
    return documents.map(toOrderRecord)
  },

  async updatePaymentStatus(
    orderId: string,
    status: OrderPaymentStatus,
  ): Promise<boolean> {
    const result = await getOrders().updateOne(
      { _id: toObjectId(orderId, "order ID"), paymentStatus: { $ne: status } },
      { $set: { paymentStatus: status, updatedAt: new Date() } },
    )
    return result.matchedCount === 1
  },

  async updateOrderStatus(
    orderId: string,
    status: OrderStatus,
    expectedStatus?: OrderStatus,
    options?: { restoreStock?: boolean; clearStockRestored?: boolean },
  ): Promise<OrderRecord | null> {
    const filter: Filter<OrderDocument> = {
      _id: toObjectId(orderId, "order ID"),
    }
    if (expectedStatus !== undefined) {
      filter.orderStatus = expectedStatus
    }
    if (options?.restoreStock) {
      filter.stockRestored = { $ne: true }
    }
    const update: Document = {
      orderStatus: status,
      updatedAt: new Date(),
    }
    if (options?.restoreStock) {
      update.stockRestored = true
    }
    if (options?.clearStockRestored) {
      update.stockRestored = false
    }
    const document = await getOrders().findOneAndUpdate(
      filter,
      { $set: update },
      { returnDocument: "after" },
    )
    return document ? toOrderRecord(document) : null
  },
}
