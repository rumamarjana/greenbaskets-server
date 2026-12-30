import { ObjectId, type Collection, type Document } from "mongodb"

import { db } from "../../../config/db.ts"
import { userRoles } from "../types/auth.types.ts"
import type {
  ManagerAssignmentRecord,
  StoreAssignmentRecord,
  StoreAssignmentRepository,
  StoreOption,
} from "../types/store-assignment.types.ts"

type UserAssignmentDocument = Document & {
  _id: ObjectId | string
  name?: string
  role?: string
  isActive?: boolean
  assignedStoreId?: ObjectId | string | null
}

type StoreDocument = Document & {
  _id: ObjectId | string
  ownerId?: ObjectId | string | null
  name?: string
  status?: string | null
  deletedAt?: Date | string | null
}

const USER_COLLECTION = "user"
const STORE_COLLECTION = "stores"

function idVariants(id: ObjectId | string): Array<ObjectId | string> {
  const stringId = id instanceof ObjectId ? id.toHexString() : id
  return ObjectId.isValid(stringId)
    ? [stringId, new ObjectId(stringId)]
    : [stringId]
}

function toReference(id: ObjectId | string): ObjectId | string {
  const stringId = id instanceof ObjectId ? id.toHexString() : id
  return ObjectId.isValid(stringId) ? new ObjectId(stringId) : stringId
}

function idString(value: ObjectId | string | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null
  }
  return value instanceof ObjectId ? value.toHexString() : String(value)
}

function sameId(
  left: ObjectId | string | null | undefined,
  right: ObjectId | string | null | undefined,
): boolean {
  const leftVariants = left ? idVariants(left).map(String) : []
  const rightVariants = right ? idVariants(right).map(String) : []
  return (
    leftVariants.length > 0 &&
    rightVariants.length > 0 &&
    leftVariants.some((value) => rightVariants.includes(value))
  )
}

function toManagerRecord(document: UserAssignmentDocument): ManagerAssignmentRecord {
  const role = userRoles.includes(document.role as ManagerAssignmentRecord["role"])
    ? (document.role as ManagerAssignmentRecord["role"])
    : "CUSTOMER"

  return {
    id: String(document._id),
    name: document.name ?? "",
    role,
    isActive: document.isActive !== false,
    assignedStoreId: idString(document.assignedStoreId),
  }
}

function toStoreRecord(document: StoreDocument): StoreAssignmentRecord {
  return {
    id: String(document._id),
    name: document.name ?? "",
    status: typeof document.status === "string" ? document.status : null,
    ownerId: idString(document.ownerId),
  }
}

function getUsers(): Collection<UserAssignmentDocument> {
  return db.collection<UserAssignmentDocument>(USER_COLLECTION)
}

function getStores(): Collection<StoreDocument> {
  return db.collection<StoreDocument>(STORE_COLLECTION)
}

export const storeAssignmentRepository: StoreAssignmentRepository = {
  async findUser(userId: string): Promise<ManagerAssignmentRecord | null> {
    const document = await getUsers().findOne({
      _id: { $in: idVariants(userId) },
    })
    return document ? toManagerRecord(document) : null
  },

  async findStore(storeId: string): Promise<StoreAssignmentRecord | null> {
    const document = await getStores().findOne({
      _id: { $in: idVariants(storeId) },
      deletedAt: null,
    })
    return document ? toStoreRecord(document) : null
  },

  async listStores(): Promise<StoreOption[]> {
    const documents = await getStores()
      .find({ deletedAt: null }, { projection: { name: 1, status: 1 } })
      .sort({ name: 1 })
      .toArray()
    return documents.map((document) => ({
      id: String(document._id),
      name: document.name ?? "",
      status: typeof document.status === "string" ? document.status : null,
    }))
  },

  async listManagers(): Promise<ManagerAssignmentRecord[]> {
    const documents = await getUsers()
      .find({ role: "STORE_MANAGER" })
      .toArray()
    return documents.map(toManagerRecord)
  },

  async setUserAssignedStoreId(
    userId: string,
    storeId: ObjectId | string | null,
  ): Promise<void> {
    const update: Document =
      storeId === null
        ? { $unset: { assignedStoreId: "" } }
        : { $set: { assignedStoreId: toReference(storeId) } }
    await getUsers().updateOne({ _id: { $in: idVariants(userId) } }, update)
  },

  async setStoreOwner(
    storeId: ObjectId | string,
    ownerId: ObjectId | string | null,
  ): Promise<void> {
    const update: Document =
      ownerId === null
        ? { $unset: { ownerId: "" } }
        : { $set: { ownerId: toReference(ownerId) } }
    await getStores().updateOne({ _id: { $in: idVariants(storeId) } }, update)
  },

  async clearStoresOwnedBy(
    userId: string,
    keepStoreId?: ObjectId | string | null,
  ): Promise<void> {
    const filter: Document = { ownerId: { $in: idVariants(userId) } }
    if (keepStoreId !== undefined && keepStoreId !== null) {
      filter._id = { $nin: idVariants(keepStoreId) }
    }
    await getStores().updateMany(filter, { $unset: { ownerId: "" } })
  },
}

export { sameId }
