import { Decimal128, ObjectId, type Collection, type Document } from "mongodb"

import { db } from "../../../config/db.ts"
import type { CatalogProduct, CatalogStockRepository } from "../types/cart.types.ts"

type CatalogPriceDocument = {
  amount: Decimal128 | string | number
  currency: string
}

type CatalogProductDocument = Document & {
  _id: ObjectId
  storeId: ObjectId | string
  name: string
  unit?: string
  imageKeys?: string[]
  status?: string
  deletedAt?: Date | string | null
  price?: CatalogPriceDocument
  stock?: number | string | null
}

type InventoryDocument = Document & {
  _id: ObjectId
  productId: ObjectId
  storeId?: ObjectId | string
  available: number | bigint | string | { toNumber(): number }
}

const PRODUCT_COLLECTION = "products"
const INVENTORY_COLLECTION = "inventory"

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
  if (typeof value === "string" || typeof value === "number") {
    return String(value)
  }
  return "0"
}

function toStockCount(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : null
  }
  if (typeof value === "bigint") {
    return Number(value >= 0n ? value : 0n)
  }
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    return Number(value.trim())
  }
  if (
    typeof value === "object" &&
    value !== null &&
    "toNumber" in value &&
    typeof (value as { toNumber: unknown }).toNumber === "function"
  ) {
    const parsed = (value as { toNumber(): number }).toNumber()
    return Number.isFinite(parsed) ? Math.max(0, Math.trunc(parsed)) : null
  }
  return null
}

function toDeletedAt(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString()
  }
  if (typeof value === "string") {
    return value
  }
  return null
}

function getProductCollection(): Collection<CatalogProductDocument> {
  return db.collection<CatalogProductDocument>(PRODUCT_COLLECTION)
}

function getInventoryCollection(): Collection<InventoryDocument> {
  return db.collection<InventoryDocument>(INVENTORY_COLLECTION)
}

export const catalogStockRepository: CatalogStockRepository = {
  async findActiveProduct(productId: string): Promise<CatalogProduct | null> {
    const objectId = toObjectId(productId)
    if (!objectId) {
      return null
    }

    const product = await getProductCollection().findOne({ _id: objectId })
    if (!product) {
      return null
    }

    const inventory = await getInventoryCollection().findOne({
      productId: objectId,
    })
    const trackedStock =
      toStockCount(inventory?.available) ?? toStockCount(product.stock)

    return {
      id: toIdString(product._id),
      storeId: toIdString(product.storeId),
      name: product.name,
      unit: typeof product.unit === "string" ? product.unit : "",
      imageKey:
        Array.isArray(product.imageKeys) &&
        typeof product.imageKeys[0] === "string"
          ? product.imageKeys[0]
          : null,
      status: product.status ?? "draft",
      deletedAt: toDeletedAt(product.deletedAt),
      price: {
        amount: toDecimalString(product.price?.amount),
        currency: product.price?.currency ?? "BDT",
      },
      stock: trackedStock,
    }
  },
}
