import { ObjectId, type Collection, type Document } from "mongodb"

import { db } from "../../../config/db.ts"
import { AppError } from "../../../lib/errors.ts"

export interface CategoryDocument extends Document {
  _id: ObjectId
  name: string
  slug: string
  parentId?: ObjectId | null
  imageKey?: string | null
  imageUrl?: string | null
  sortOrder?: number
  isActive?: boolean
  createdAt?: Date | string | null
  updatedAt?: Date | string | null
}

export type CategoryRecord = {
  id: string
  name: string
  slug: string
  parentId: string | null
  imageKey: string | null
  sortOrder: number
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export type CategoryCreateData = {
  name: string
  slug: string
  parentId: string | null
  imageKey: string | null
  sortOrder: number
}

export type CategoryUpdateData = Partial<CategoryCreateData> & {
  isActive?: boolean
}

export type CategoryFilter = {
  isActive?: boolean
  parentId?: "root" | string | null
  page?: number
  limit?: number
}

export type CategoryRepository = {
  ensureIndexes(): Promise<void>
  findMany(filter: CategoryFilter): Promise<{ items: CategoryRecord[]; total: number }>
  findById(id: string): Promise<CategoryRecord | null>
  findByName(name: string, excludeId?: string): Promise<CategoryRecord | null>
  findBySlug(slug: string, excludeId?: string): Promise<CategoryRecord | null>
  create(data: CategoryCreateData): Promise<CategoryRecord>
  update(id: string, data: CategoryUpdateData): Promise<CategoryRecord | null>
  deactivate(id: string): Promise<CategoryRecord | null>
}

const COLLECTION = "categories"

function toObjectId(value: string): ObjectId | null {
  return ObjectId.isValid(value) ? new ObjectId(value) : null
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function toIdString(value: unknown): string | null {
  if (value instanceof ObjectId) {
    return value.toHexString()
  }
  return typeof value === "string" ? value : null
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

export function toRecord(document: CategoryDocument): CategoryRecord {
  const fallbackTimestamp =
    document._id instanceof ObjectId
      ? document._id.getTimestamp()
      : new Date(0)
  const createdAt = toIsoTimestamp(document.createdAt, fallbackTimestamp)
  const updatedAt = toIsoTimestamp(document.updatedAt, new Date(createdAt))

  return {
    id: toIdString(document._id) ?? "",
    name: document.name,
    slug: document.slug,
    parentId: toIdString(document.parentId),
    imageKey: document.imageKey ?? document.imageUrl ?? null,
    sortOrder: typeof document.sortOrder === "number" ? document.sortOrder : 0,
    isActive: document.isActive !== false,
    createdAt,
    updatedAt,
  }
}

function mapDuplicateKeyError(error: unknown): never {
  const keyPattern =
    typeof error === "object" && error !== null && "keyPattern" in error
      ? (error as { keyPattern?: Record<string, unknown> }).keyPattern
      : undefined

  if (keyPattern && "slug" in keyPattern) {
    throw new AppError(
      409,
      "DUPLICATE_CATEGORY_SLUG",
      "A category with this slug already exists.",
    )
  }
  throw new AppError(
    409,
    "DUPLICATE_CATEGORY_NAME",
    "A category with this name already exists.",
  )
}

async function withDuplicateHandling<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation()
  } catch (error: unknown) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? (error as { code?: unknown }).code
        : undefined
    if (code === 11000) {
      mapDuplicateKeyError(error)
    }
    throw error
  }
}

function getCollection(): Collection<CategoryDocument> {
  return db.collection<CategoryDocument>(COLLECTION)
}

export const categoryRepository: CategoryRepository = {
  async ensureIndexes(): Promise<void> {
    const collection = getCollection()
    await Promise.all([
      collection.createIndex(
        { name: 1 },
        { unique: true, collation: { locale: "en", strength: 2 } },
      ),
      collection.createIndex({ slug: 1 }, { unique: true }),
      collection.createIndex({ parentId: 1 }),
      collection.createIndex({ sortOrder: 1 }),
    ])
  },

  async findMany(filter: CategoryFilter): Promise<{ items: CategoryRecord[]; total: number }> {
    const query: Record<string, unknown> = {}
    if (filter.isActive !== undefined) {
      query.isActive = filter.isActive
    }
    if (filter.parentId === "root") {
      query.parentId = null
    } else if (filter.parentId) {
      query.parentId = toObjectId(filter.parentId) ?? filter.parentId
    }

    const page = filter.page ?? 1
    const limit = filter.limit ?? 20
    const collection = getCollection()
    const [documents, total] = await Promise.all([
      collection
        .find(query)
        .sort({ sortOrder: 1, name: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .toArray(),
      collection.countDocuments(query),
    ])

    return { items: documents.map(toRecord), total }
  },

  async findById(id: string): Promise<CategoryRecord | null> {
    const objectId = toObjectId(id)
    if (!objectId) {
      return null
    }
    const document = await getCollection().findOne({ _id: objectId })
    return document ? toRecord(document) : null
  },

  async findByName(name: string, excludeId?: string): Promise<CategoryRecord | null> {
    const query: Record<string, unknown> = {
      name: { $regex: `^${escapeRegExp(name.trim())}$`, $options: "i" },
    }
    if (excludeId) {
      const objectId = toObjectId(excludeId)
      if (objectId) {
        query._id = { $ne: objectId }
      }
    }
    const document = await getCollection().findOne(query)
    return document ? toRecord(document) : null
  },

  async findBySlug(slug: string, excludeId?: string): Promise<CategoryRecord | null> {
    const query: Record<string, unknown> = { slug }
    if (excludeId) {
      const objectId = toObjectId(excludeId)
      if (objectId) {
        query._id = { $ne: objectId }
      }
    }
    const document = await getCollection().findOne(query)
    return document ? toRecord(document) : null
  },

  async create(data: CategoryCreateData): Promise<CategoryRecord> {
    const now = new Date()
    const document: CategoryDocument = {
      _id: new ObjectId(),
      name: data.name,
      slug: data.slug,
      parentId: data.parentId ? new ObjectId(data.parentId) : null,
      imageKey: data.imageKey,
      sortOrder: data.sortOrder,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    }
    await withDuplicateHandling(() => getCollection().insertOne(document))
    return toRecord(document)
  },

  async update(
    id: string,
    data: CategoryUpdateData,
  ): Promise<CategoryRecord | null> {
    const objectId = toObjectId(id)
    if (!objectId) {
      return null
    }

    const set: Record<string, unknown> = { updatedAt: new Date() }
    if (data.name !== undefined) set.name = data.name
    if (data.slug !== undefined) set.slug = data.slug
    if (data.parentId !== undefined) {
      set.parentId = data.parentId ? new ObjectId(data.parentId) : null
    }
    if (data.imageKey !== undefined) set.imageKey = data.imageKey
    if (data.sortOrder !== undefined) set.sortOrder = data.sortOrder
    if (data.isActive !== undefined) set.isActive = data.isActive

    const updated = await withDuplicateHandling(() =>
      getCollection().findOneAndUpdate(
        { _id: objectId },
        { $set: set },
        { returnDocument: "after" },
      ),
    )
    return updated ? toRecord(updated) : null
  },

  async deactivate(id: string): Promise<CategoryRecord | null> {
    const objectId = toObjectId(id)
    if (!objectId) {
      return null
    }
    const updated = await getCollection().findOneAndUpdate(
      { _id: objectId },
      { $set: { isActive: false, updatedAt: new Date() } },
      { returnDocument: "after" },
    )
    return updated ? toRecord(updated) : null
  },
}
