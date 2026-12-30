import { ObjectId, type Collection, type Document } from "mongodb"

import { db } from "../../../config/db.ts"
import {
  userRoles,
  type UserRole,
  type UserRoleRecord,
  type UserRoleRepository,
} from "../types/auth.types.ts"

type UserDocument = Document & {
  _id: ObjectId | string
  name?: string
  email?: string
  role?: string
  isActive?: boolean
  createdAt?: Date | string
  assignedStoreId?: ObjectId | string | null
}

const USER_COLLECTION = "user"
const SESSION_COLLECTION = "session"

function resolveUserIdFilter(userId: string): ObjectId | string {
  return ObjectId.isValid(userId) ? new ObjectId(userId) : userId
}

function toRecord(document: UserDocument): UserRoleRecord {
  const role = userRoles.includes(document.role as UserRole)
    ? (document.role as UserRole)
    : "CUSTOMER"

  return {
    id: String(document._id),
    name: document.name ?? "",
    email: document.email ?? "",
    role,
    isActive: document.isActive !== false,
    createdAt:
      document.createdAt instanceof Date
        ? document.createdAt.toISOString()
        : typeof document.createdAt === "string"
          ? document.createdAt
          : "",
    assignedStoreId:
      document.assignedStoreId === null || document.assignedStoreId === undefined
        ? null
        : String(document.assignedStoreId),
  }
}

function getCollection(): Collection<UserDocument> {
  return db.collection<UserDocument>(USER_COLLECTION)
}

const PROJECTION = {
  name: 1,
  email: 1,
  role: 1,
  isActive: 1,
  createdAt: 1,
  assignedStoreId: 1,
}

export const userRoleRepository: UserRoleRepository = {
  async listUsers(): Promise<UserRoleRecord[]> {
    const documents = await getCollection()
      .find({}, { projection: PROJECTION })
      .sort({ createdAt: -1 })
      .toArray()
    return documents.map(toRecord)
  },

  async listStoreManagers(): Promise<UserRoleRecord[]> {
    const documents = await getCollection()
      .find({ role: "STORE_MANAGER" }, { projection: PROJECTION })
      .sort({ createdAt: -1 })
      .toArray()
    return documents.map(toRecord)
  },

  async findUserById(userId: string): Promise<UserRoleRecord | null> {
    const document = await getCollection().findOne(
      { _id: resolveUserIdFilter(userId) },
      { projection: PROJECTION },
    )
    return document ? toRecord(document) : null
  },

  async updateUserRole(
    userId: string,
    role: UserRole,
  ): Promise<UserRoleRecord | null> {
    const result = await getCollection().findOneAndUpdate(
      { _id: resolveUserIdFilter(userId) },
      { $set: { role } },
      { returnDocument: "after", projection: PROJECTION },
    )
    return result ? toRecord(result) : null
  },

  async setStoreManagerActive(
    userId: string,
    isActive: boolean,
  ): Promise<UserRoleRecord | null> {
    const result = await getCollection().findOneAndUpdate(
      { _id: resolveUserIdFilter(userId), role: "STORE_MANAGER" },
      { $set: { isActive } },
      { returnDocument: "after", projection: PROJECTION },
    )
    if (!result) {
      return null
    }

    if (!isActive) {
      await db.collection(SESSION_COLLECTION).deleteMany({ userId })
    }

    return toRecord(result)
  },
}
