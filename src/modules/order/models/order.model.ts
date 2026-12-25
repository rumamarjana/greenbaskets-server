import { Decimal128, ObjectId, type Collection, type Document } from "mongodb"

import { db } from "../../../config/db.ts"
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
    createdAt: new Date(order.createdAt),
    updatedAt: new Date(order.updatedAt),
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
}
