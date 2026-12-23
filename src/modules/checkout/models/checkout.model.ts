import { randomBytes } from "node:crypto"

import { Decimal128, ObjectId, type Collection, type Document } from "mongodb"

import { db } from "../../../config/db.ts"
import type {
  CheckoutFulfillment,
  CheckoutOrder,
  CheckoutOrderItem,
  CheckoutOrderPricing,
  IdempotencyRecord,
} from "../types/checkout.types.ts"

export type CheckoutRepository = {
  ensureIndexes(): Promise<void>
  createOrder(order: CheckoutOrder): Promise<CheckoutOrder>
  findOrderById(orderId: string): Promise<CheckoutOrder | null>
  findIdempotency(
    userId: string,
    key: string,
  ): Promise<IdempotencyRecord | null>
  saveIdempotency(record: IdempotencyRecord): Promise<void>
}

type OrderDocument = Document & {
  _id: ObjectId
  orderNumber: string
  userId: string
  storeId: ObjectId | string
  status: CheckoutOrder["status"]
  paymentMethod: CheckoutOrder["paymentMethod"]
  paymentStatus: CheckoutOrder["paymentStatus"]
  items: Array<{
    productId: ObjectId | string
    name: string
    unit: string
    imageKey: string | null
    quantity: number
    unitPrice: Decimal128 | string
    lineTotal: Decimal128 | string
  }>
  pricing: {
    subtotal: Decimal128 | string
    deliveryFee: Decimal128 | string
    tax: Decimal128 | string
    discount: Decimal128 | string
    total: Decimal128 | string
    currency: string
  }
  fulfillment: CheckoutFulfillment
  confirmPriceChanges: boolean
  placedAt: Date | string
  createdAt: Date | string
  updatedAt: Date | string
}

type IdempotencyDocument = Document & {
  _id?: ObjectId
  userId: string
  scope: "checkout"
  key: string
  requestHash: string
  orderId: ObjectId | string
  createdAt: Date | string
}

const ORDER_COLLECTION = "orders"
const IDEMPOTENCY_COLLECTION = "idempotencyKeys"

function toObjectId(value: string): ObjectId | null {
  return ObjectId.isValid(value) ? new ObjectId(value) : null
}

function toIdString(value: unknown): string {
  if (value instanceof ObjectId) {
    return value.toHexString()
  }
  return typeof value === "string" ? value : String(value ?? "")
}

function toDecimalString(value: unknown): string {
  if (value instanceof Decimal128) {
    return value.toString()
  }
  return typeof value === "string" || typeof value === "number"
    ? String(value)
    : "0.00"
}

function toIso(value: unknown): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString()
  }
  return typeof value === "string" ? value : new Date(0).toISOString()
}

function toOrderRecord(document: OrderDocument): CheckoutOrder {
  const items: CheckoutOrderItem[] = (document.items ?? []).map((item) => ({
    productId: toIdString(item.productId),
    name: item.name,
    unit: item.unit,
    imageKey: typeof item.imageKey === "string" ? item.imageKey : null,
    quantity: item.quantity,
    unitPrice: {
      amount: toDecimalString(item.unitPrice),
      currency: document.pricing.currency,
    },
    lineTotal: {
      amount: toDecimalString(item.lineTotal),
      currency: document.pricing.currency,
    },
  }))

  const pricing: CheckoutOrderPricing = {
    subtotal: {
      amount: toDecimalString(document.pricing.subtotal),
      currency: document.pricing.currency,
    },
    deliveryFee: {
      amount: toDecimalString(document.pricing.deliveryFee),
      currency: document.pricing.currency,
    },
    tax: {
      amount: toDecimalString(document.pricing.tax),
      currency: document.pricing.currency,
    },
    discount: {
      amount: toDecimalString(document.pricing.discount),
      currency: document.pricing.currency,
    },
    total: {
      amount: toDecimalString(document.pricing.total),
      currency: document.pricing.currency,
    },
    currency: document.pricing.currency,
  }

  return {
    id: toIdString(document._id),
    orderNumber: document.orderNumber,
    userId: toIdString(document.userId),
    storeId: toIdString(document.storeId),
    status: document.status,
    paymentMethod: document.paymentMethod,
    paymentStatus: document.paymentStatus,
    items,
    pricing,
    fulfillment: document.fulfillment,
    confirmPriceChanges: document.confirmPriceChanges === true,
    placedAt: toIso(document.placedAt),
    createdAt: toIso(document.createdAt),
    updatedAt: toIso(document.updatedAt),
  }
}

function toOrderDocument(order: CheckoutOrder): OrderDocument {
  const id = toObjectId(order.id) ?? new ObjectId()
  const storeId = toObjectId(order.storeId) ?? order.storeId
  const currency = order.pricing.currency

  return {
    _id: id,
    orderNumber: order.orderNumber,
    userId: order.userId,
    storeId,
    status: order.status,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    items: order.items.map((item) => ({
      productId: toObjectId(item.productId) ?? item.productId,
      name: item.name,
      unit: item.unit,
      imageKey: item.imageKey,
      quantity: item.quantity,
      unitPrice: Decimal128.fromString(item.unitPrice.amount),
      lineTotal: Decimal128.fromString(item.lineTotal.amount),
    })),
    pricing: {
      subtotal: Decimal128.fromString(order.pricing.subtotal.amount),
      deliveryFee: Decimal128.fromString(order.pricing.deliveryFee.amount),
      tax: Decimal128.fromString(order.pricing.tax.amount),
      discount: Decimal128.fromString(order.pricing.discount.amount),
      total: Decimal128.fromString(order.pricing.total.amount),
      currency,
    },
    fulfillment: order.fulfillment,
    confirmPriceChanges: order.confirmPriceChanges,
    placedAt: new Date(order.placedAt),
    createdAt: new Date(order.createdAt),
    updatedAt: new Date(order.updatedAt),
  }
}

function getOrders(): Collection<OrderDocument> {
  return db.collection<OrderDocument>(ORDER_COLLECTION)
}

function getIdempotencyKeys(): Collection<IdempotencyDocument> {
  return db.collection<IdempotencyDocument>(IDEMPOTENCY_COLLECTION)
}

export function createOrderNumber(now = new Date()): string {
  const date = now.toISOString().slice(0, 10).replace(/-/g, "")
  return `GB-${date}-${randomBytes(3).toString("hex").toUpperCase()}`
}

export const checkoutRepository: CheckoutRepository = {
  async ensureIndexes(): Promise<void> {
    await Promise.all([
      getOrders().createIndex({ orderNumber: 1 }, { unique: true }),
      getOrders().createIndex({ userId: 1, placedAt: -1 }),
      getIdempotencyKeys().createIndex(
        { userId: 1, scope: 1, key: 1 },
        { unique: true },
      ),
    ])
  },

  async createOrder(order: CheckoutOrder): Promise<CheckoutOrder> {
    const document = toOrderDocument(order)
    await getOrders().insertOne(document)
    return order
  },

  async findOrderById(orderId: string): Promise<CheckoutOrder | null> {
    const objectId = toObjectId(orderId)
    if (!objectId) return null
    const document = await getOrders().findOne({ _id: objectId })
    return document ? toOrderRecord(document) : null
  },

  async findIdempotency(
    userId: string,
    key: string,
  ): Promise<IdempotencyRecord | null> {
    const document = await getIdempotencyKeys().findOne({
      userId,
      scope: "checkout",
      key,
    })
    if (!document) return null
    return {
      userId: document.userId,
      scope: "checkout",
      key: document.key,
      requestHash: document.requestHash,
      orderId: toIdString(document.orderId),
      createdAt: toIso(document.createdAt),
    }
  },

  async saveIdempotency(record: IdempotencyRecord): Promise<void> {
    await getIdempotencyKeys().updateOne(
      { userId: record.userId, scope: "checkout", key: record.key },
      {
        $setOnInsert: {
          userId: record.userId,
          scope: "checkout",
          key: record.key,
          requestHash: record.requestHash,
          orderId: toObjectId(record.orderId) ?? record.orderId,
          createdAt: new Date(record.createdAt),
        },
      },
      { upsert: true },
    )
  },
}
