import {
  Decimal128,
  ObjectId,
  type Collection,
  type Document,
  type Filter,
} from "mongodb"

import { db } from "../../../config/db.ts"
import type { CartStatus } from "../types/cart.types.ts"

export interface CartItemDocument {
  productId: ObjectId
  quantity: number
  addedAt: Date
  quotedUnitPrice: Decimal128
  quotedAt: Date
}

export interface CartDocument extends Document {
  _id: ObjectId
  userId: string
  storeId: ObjectId
  currency: string
  items: CartItemDocument[]
  status: CartStatus
  expiresAt?: Date | null
  createdAt: Date
  updatedAt: Date
}

export type CartItemRecord = {
  productId: string
  quantity: number
  addedAt: string
  quotedUnitPrice: string
  quotedAt: string
}

export type CartRecord = {
  id: string
  userId: string
  storeId: string
  currency: string
  items: CartItemRecord[]
  status: CartStatus
  createdAt: string
  updatedAt: string
}

export type CartItemWrite = CartItemRecord

export type CartCreateData = {
  userId: string
  storeId: string
  currency: string
}

export type CartRepository = {
  ensureIndexes(): Promise<void>
  findActiveByUserId(userId: string): Promise<CartRecord | null>
  create(data: CartCreateData): Promise<CartRecord>
  updateItems(
    cartId: string,
    items: CartItemWrite[],
    currency: string,
    expectedUpdatedAt?: string,
  ): Promise<CartRecord | null>
  abandon(cartId: string): Promise<void>
  convert(cartId: string): Promise<boolean>
}

const COLLECTION = "carts"
const MAX_CART_ITEMS = 100

function toObjectId(value: string): ObjectId | null {
  return ObjectId.isValid(value) ? new ObjectId(value) : null
}

function toIdString(value: unknown): string {
  if (value instanceof ObjectId) {
    return value.toHexString()
  }
  return typeof value === "string" ? value : String(value ?? "")
}

function toIsoTimestamp(value: unknown, fallback: Date): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString()
  }
  if (typeof value === "string" || typeof value === "number") {
    const parsed = new Date(value)
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString()
    }
  }
  return fallback.toISOString()
}

function toDecimalString(value: unknown): string {
  if (value instanceof Decimal128) {
    return value.toString()
  }
  if (typeof value === "string" || typeof value === "number") {
    return String(value)
  }
  return "0"
}

function toItemRecord(item: CartItemDocument): CartItemRecord {
  return {
    productId: toIdString(item.productId),
    quantity: item.quantity,
    addedAt: toIsoTimestamp(item.addedAt, new Date(0)),
    quotedUnitPrice: toDecimalString(item.quotedUnitPrice),
    quotedAt: toIsoTimestamp(item.quotedAt, new Date(0)),
  }
}

export function toRecord(document: CartDocument): CartRecord {
  const fallbackTimestamp =
    document._id instanceof ObjectId
      ? document._id.getTimestamp()
      : new Date(0)
  const createdAt = toIsoTimestamp(document.createdAt, fallbackTimestamp)
  const updatedAt = toIsoTimestamp(document.updatedAt, new Date(createdAt))

  return {
    id: toIdString(document._id),
    userId: toIdString(document.userId),
    storeId: toIdString(document.storeId),
    currency: document.currency,
    items: Array.isArray(document.items) ? document.items.map(toItemRecord) : [],
    status: document.status ?? "active",
    createdAt,
    updatedAt,
  }
}

function toItemDocument(item: CartItemWrite): CartItemDocument {
  const productId = toObjectId(item.productId)
  if (!productId) {
    throw new Error("Invalid product ID in cart item.")
  }
  return {
    productId,
    quantity: item.quantity,
    addedAt: new Date(item.addedAt),
    quotedUnitPrice: Decimal128.fromString(item.quotedUnitPrice),
    quotedAt: new Date(item.quotedAt),
  }
}

function getCollection(): Collection<CartDocument> {
  return db.collection<CartDocument>(COLLECTION)
}

export const cartRepository: CartRepository = {
  async ensureIndexes(): Promise<void> {
    const collection = getCollection()
    await Promise.all([
      collection.createIndex(
        { userId: 1 },
        { unique: true, partialFilterExpression: { status: "active" } },
      ),
      collection.createIndex({ storeId: 1 }),
      collection.createIndex({ updatedAt: 1 }),
    ])
  },

  async findActiveByUserId(userId: string): Promise<CartRecord | null> {
    const document = await getCollection().findOne({
      userId,
      status: "active",
    })
    return document ? toRecord(document) : null
  },

  async create(data: CartCreateData): Promise<CartRecord> {
    const storeId = toObjectId(data.storeId)
    if (!storeId) {
      throw new Error("Invalid store ID for cart creation.")
    }
    const now = new Date()
    const document: CartDocument = {
      _id: new ObjectId(),
      userId: data.userId,
      storeId,
      currency: data.currency,
      items: [],
      status: "active",
      createdAt: now,
      updatedAt: now,
    }
    await getCollection().insertOne(document)
    return toRecord(document)
  },

  async updateItems(
    cartId: string,
    items: CartItemWrite[],
    currency: string,
    expectedUpdatedAt?: string,
  ): Promise<CartRecord | null> {
    const objectId = toObjectId(cartId)
    if (!objectId || items.length > MAX_CART_ITEMS) {
      return null
    }
    const filter: Filter<CartDocument> = { _id: objectId, status: "active" }
    if (expectedUpdatedAt !== undefined) {
      const expectedDate = new Date(expectedUpdatedAt)
      if (Number.isNaN(expectedDate.getTime())) {
        return null
      }
      filter.updatedAt = expectedDate
    }
    const updated = await getCollection().findOneAndUpdate(
      filter,
      {
        $set: {
          items: items.map(toItemDocument),
          currency,
          updatedAt: new Date(),
        },
      },
      { returnDocument: "after" },
    )
    return updated ? toRecord(updated) : null
  },

  async abandon(cartId: string): Promise<void> {
    const objectId = toObjectId(cartId)
    if (!objectId) {
      return
    }
    await getCollection().updateOne(
      { _id: objectId, status: "active" },
      {
        $set: {
          status: "abandoned",
          items: [],
          updatedAt: new Date(),
        },
      },
    )
  },

  async convert(cartId: string): Promise<boolean> {
    const objectId = toObjectId(cartId)
    if (!objectId) {
      return false
    }
    const updated = await getCollection().findOneAndUpdate(
      { _id: objectId, status: "active" },
      {
        $set: {
          status: "converted",
          items: [],
          updatedAt: new Date(),
        },
      },
      { returnDocument: "after" },
    )
    return updated !== null
  },
}
