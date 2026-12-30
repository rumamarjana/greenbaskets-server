import { ObjectId, type Collection, type Document } from "mongodb"

import { db } from "../../../config/db.ts"
import { AppError } from "../../../lib/errors.ts"
import {
  userRoles,
  type UserRole,
} from "../types/auth.types.ts"
import type {
  ProfileRecord,
  ProfileRepository,
  ProfileUpdateInput,
} from "../types/profile.types.ts"

type UserDocument = Document & {
  _id: ObjectId | string
  name?: string
  email?: string
  photoUrl?: string | null
  role?: string
  isActive?: boolean
  createdAt?: Date | string
  assignedStoreId?: ObjectId | string | null
}

const USER_COLLECTION = "user"

function idVariants(id: ObjectId | string): Array<ObjectId | string> {
  const stringId = id instanceof ObjectId ? id.toHexString() : id
  return ObjectId.isValid(stringId)
    ? [stringId, new ObjectId(stringId)]
    : [stringId]
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function toRecord(document: UserDocument): ProfileRecord {
  const role: UserRole = userRoles.includes(document.role as UserRole)
    ? (document.role as UserRole)
    : "CUSTOMER"

  return {
    id: String(document._id),
    name: document.name ?? "",
    email: document.email ?? "",
    photoUrl:
      typeof document.photoUrl === "string" && document.photoUrl.length > 0
        ? document.photoUrl
        : null,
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

function getUsers(): Collection<UserDocument> {
  return db.collection<UserDocument>(USER_COLLECTION)
}

export const profileRepository: ProfileRepository = {
  async findById(userId: string): Promise<ProfileRecord | null> {
    const document = await getUsers().findOne({
      _id: { $in: idVariants(userId) },
    })
    return document ? toRecord(document) : null
  },

  async findByEmail(
    email: string,
    excludeUserId?: string,
  ): Promise<ProfileRecord | null> {
    const filter: Document = {
      email: { $regex: `^${escapeRegex(email.trim())}$`, $options: "i" },
    }
    if (excludeUserId) {
      filter._id = { $nin: idVariants(excludeUserId) }
    }
    const document = await getUsers().findOne(filter)
    return document ? toRecord(document) : null
  },

  async update(
    userId: string,
    fields: ProfileUpdateInput,
  ): Promise<ProfileRecord | null> {
    const set: Document = {}
    if (fields.name !== undefined) set.name = fields.name
    if (fields.email !== undefined) set.email = fields.email.toLowerCase()
    if (fields.photoUrl !== undefined) {
      set.photoUrl = fields.photoUrl && fields.photoUrl.length > 0
        ? fields.photoUrl
        : null
    }
    if (Object.keys(set).length === 0) {
      throw new AppError(400, "VALIDATION_ERROR", "No profile fields to update.")
    }

    const document = await getUsers().findOneAndUpdate(
      { _id: { $in: idVariants(userId) } },
      { $set: set },
      { returnDocument: "after" },
    )
    return document ? toRecord(document) : null
  },
}
