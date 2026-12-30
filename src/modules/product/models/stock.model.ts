import { ObjectId, type Collection, type Document } from "mongodb"

import { db } from "../../../config/db.ts"
import { AppError } from "../../../lib/errors.ts"

export type StockChange = {
  productId: string
  storeId?: string
  quantity: number
}

export type StockAdjustmentRepository = {
  deduct(items: readonly StockChange[]): Promise<void>
  restore(items: readonly StockChange[]): Promise<void>
}

export type StockCollections = {
  products: Pick<
    Collection<ProductStockDocument>,
    "findOne" | "findOneAndUpdate" | "updateOne"
  >
  inventory: Pick<
    Collection<InventoryDocument>,
    "findOne" | "findOneAndUpdate" | "updateOne"
  >
}

type InventoryDocument = Document & {
  _id: ObjectId
  productId: ObjectId | string
  storeId?: ObjectId | string
  available: number | string | { toNumber(): number }
}

type ProductStockDocument = Document & {
  _id: ObjectId
  stock?: number | string | null
}

const PRODUCT_COLLECTION = "products"
const INVENTORY_COLLECTION = "inventory"

function toObjectId(value: string): ObjectId | null {
  return /^[0-9a-fA-F]{24}$/.test(value) ? new ObjectId(value) : null
}

function idVariants(value: ObjectId | string): Array<ObjectId | string> {
  const stringValue = value instanceof ObjectId ? value.toHexString() : value
  const objectId = toObjectId(stringValue)
  return objectId ? [stringValue, objectId] : [stringValue]
}

function defaultCollections(): StockCollections {
  return {
    products: db.collection<ProductStockDocument>(PRODUCT_COLLECTION),
    inventory: db.collection<InventoryDocument>(INVENTORY_COLLECTION),
  }
}

async function findInventoryDocument(
  collections: StockCollections,
  change: StockChange,
): Promise<InventoryDocument | null> {
  const { inventory } = collections
  const productVariants = idVariants(change.productId)

  // Prefer the inventory record scoped to the order's store, then any record for the product.
  if (change.storeId) {
    const scoped = await inventory.findOne({
      productId: { $in: productVariants },
      storeId: { $in: idVariants(change.storeId) },
    })
    if (scoped) {
      return scoped
    }
  }
  return inventory.findOne({ productId: { $in: productVariants } })
}

async function assertStockError(
  collections: StockCollections,
  inventory: InventoryDocument | null,
  productId: ObjectId,
): Promise<never> {
  let currentStock: unknown = inventory?.available
  if (!inventory) {
    const product = await collections.products.findOne(
      { _id: productId },
      { projection: { stock: 1 } },
    )
    currentStock = product?.stock
  }
  const numeric =
    typeof currentStock === "number"
      ? currentStock
      : typeof currentStock === "string" && /^\d+$/.test(currentStock.trim())
        ? Number(currentStock.trim())
        : typeof currentStock === "object" &&
            currentStock !== null &&
            "toNumber" in currentStock &&
            typeof (currentStock as { toNumber: unknown }).toNumber === "function"
          ? (currentStock as { toNumber(): number }).toNumber()
          : null

  if (numeric !== null && numeric <= 0) {
    throw new AppError(
      422,
      "OUT_OF_STOCK",
      "A product in your order is out of stock.",
    )
  }
  throw new AppError(
    422,
    "INSUFFICIENT_STOCK",
    "Requested quantity exceeds available stock.",
  )
}

/**
 * Stock mutations use conditional atomic `$inc` updates with a `>= quantity`
 * guard so concurrent orders can never oversell or drive stock below zero.
 * Inventory (`inventory.available`) is authoritative; legacy products without
 * an inventory document fall back to `products.stock`.
 */
export function createStockAdjustmentRepository(
  collections: StockCollections = defaultCollections(),
): StockAdjustmentRepository {
  const repository: StockAdjustmentRepository = {
    async deduct(items: readonly StockChange[]): Promise<void> {
      const applied: StockChange[] = []

      try {
        for (const change of items) {
          const objectId = toObjectId(change.productId)
          if (
            !objectId ||
            !Number.isInteger(change.quantity) ||
            change.quantity <= 0
          ) {
            throw new AppError(
              422,
              "INVALID_STOCK_CHANGE",
              "Invalid product stock change.",
            )
          }

          const inventory = await findInventoryDocument(collections, change)
          const now = new Date()
          if (inventory) {
            const updated = await collections.inventory.findOneAndUpdate(
              {
                _id: inventory._id,
                available: { $gte: change.quantity },
              },
              {
                $inc: { available: -change.quantity },
                $set: { updatedAt: now },
              },
              { returnDocument: "after" },
            )
            if (updated) {
              applied.push(change)
              continue
            }
            await assertStockError(collections, inventory, objectId)
          }

          const productUpdated = await collections.products.findOneAndUpdate(
            { _id: objectId, stock: { $gte: change.quantity } },
            { $inc: { stock: -change.quantity }, $set: { updatedAt: now } },
            { returnDocument: "after" },
          )
          if (!productUpdated) {
            await assertStockError(collections, null, objectId)
          }
          applied.push(change)
        }
      } catch (error: unknown) {
        if (applied.length > 0) {
          // Compensate for earlier lines in this order; each restore is atomic.
          await repository.restore(applied)
        }
        throw error
      }
    },

    async restore(items: readonly StockChange[]): Promise<void> {
      const now = new Date()
      for (const change of items) {
        const objectId = toObjectId(change.productId)
        if (
          !objectId ||
          !Number.isInteger(change.quantity) ||
          change.quantity <= 0
        ) {
          throw new AppError(
            422,
            "INVALID_STOCK_CHANGE",
            "Invalid product stock change.",
          )
        }

        const inventory = await findInventoryDocument(collections, change)
        if (inventory) {
          await collections.inventory.updateOne(
            { _id: inventory._id },
            { $inc: { available: change.quantity }, $set: { updatedAt: now } },
          )
          continue
        }

        await collections.products.updateOne(
          { _id: objectId },
          { $inc: { stock: change.quantity }, $set: { updatedAt: now } },
        )
      }
    },
  }
  return repository
}

export const stockAdjustmentRepository: StockAdjustmentRepository =
  createStockAdjustmentRepository()
