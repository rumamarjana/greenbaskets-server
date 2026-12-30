import { ObjectId, type Collection, type Document } from "mongodb"

import { db } from "../../../config/db.ts"
import { AppError } from "../../../lib/errors.ts"
import { requireRole } from "./role-authorization.ts"
import type { AuthenticatedUser } from "../types/auth.types.ts"
import { profileRepository as defaultProfileRepository } from "../models/profile.model.ts"
import type {
  ProfileRecord,
  ProfileRepository,
  ProfileRoleDetails,
  ProfileUpdateInput,
  UserProfile,
} from "../types/profile.types.ts"

type StoreDocument = Document & {
  _id: ObjectId | string
  ownerId: ObjectId | string
  name?: string
  status?: string
  deletedAt?: Date | string | null
}

type OrderCountDocument = Document & {
  userId: ObjectId | string
}

export type ProfileDependencies = {
  profileRepository?: ProfileRepository
  stores?: Pick<Collection<StoreDocument>, "find">
  orders?: Pick<Collection<OrderCountDocument>, "countDocuments">
}

function idVariants(id: ObjectId | string): Array<ObjectId | string> {
  const stringId = id instanceof ObjectId ? id.toHexString() : id
  return ObjectId.isValid(stringId)
    ? [stringId, new ObjectId(stringId)]
    : [stringId]
}

async function resolveRoleDetails(
  profile: ProfileRecord,
  deps: {
    stores: Pick<Collection<StoreDocument>, "find">
    orders: Pick<Collection<OrderCountDocument>, "countDocuments">
  },
): Promise<ProfileRoleDetails> {
  const userIds = idVariants(profile.id)

  if (profile.role === "ADMIN") {
    return {
      roleLabel: "Platform Administrator",
      dashboardPath: "/dashboard/admin",
      scope: "platform",
    }
  }

  if (profile.role === "STORE_MANAGER") {
    const assignedStoreId = profile.assignedStoreId
    const stores = assignedStoreId
      ? await deps.stores
          .find({
            _id: { $in: idVariants(assignedStoreId) },
            deletedAt: null,
          })
          .toArray()
      : await deps.stores
          .find({
            ownerId: { $in: userIds },
            deletedAt: null,
          })
          .toArray()
    const store = stores.length === 1 ? stores[0] : null
    return {
      roleLabel: "Store Manager",
      dashboardPath: "/dashboard/store-manager",
      store: store
        ? {
            id: String(store._id),
            name: store.name ?? "",
            status: store.status ?? "active",
          }
        : null,
    }
  }

  const totalOrders = await deps.orders.countDocuments({
    userId: { $in: userIds },
  })
  return {
    roleLabel: "Customer",
    dashboardPath: "/dashboard/customer",
    totalOrders,
  }
}

async function loadProfile(
  caller: AuthenticatedUser,
  deps: ProfileDependencies,
): Promise<UserProfile> {
  const repository = deps.profileRepository ?? defaultProfileRepository
  const profile = await repository.findById(caller.id)
  if (!profile) {
    throw new AppError(404, "PROFILE_NOT_FOUND", "User profile not found.")
  }
  const roleDetails = await resolveRoleDetails(profile, {
    stores: deps.stores ?? db.collection<StoreDocument>("stores"),
    orders: deps.orders ?? db.collection<OrderCountDocument>("orders"),
  })
  return { ...profile, roleDetails }
}

/** Returns the authenticated user's own profile with role-specific details. */
export async function getOwnProfile(
  caller: AuthenticatedUser | null,
  deps: ProfileDependencies = {},
): Promise<UserProfile> {
  requireRole(caller?.role ?? null, ["ADMIN", "CUSTOMER", "STORE_MANAGER"])
  if (!caller) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication required.")
  }
  return loadProfile(caller, deps)
}

/** Updates only the authenticated user's own safe profile fields. */
export async function updateOwnProfile(
  caller: AuthenticatedUser | null,
  input: ProfileUpdateInput,
  deps: ProfileDependencies = {},
): Promise<UserProfile> {
  requireRole(caller?.role ?? null, ["ADMIN", "CUSTOMER", "STORE_MANAGER"])
  if (!caller) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication required.")
  }

  const repository = deps.profileRepository ?? defaultProfileRepository
  try {
    if (input.email !== undefined) {
      const existing = await repository.findByEmail(input.email, caller.id)
      if (existing) {
        throw new AppError(
          409,
          "EMAIL_IN_USE",
          "This email address is already in use.",
        )
      }
    }

    const updated = await repository.update(caller.id, input)
    if (!updated) {
      throw new AppError(404, "PROFILE_NOT_FOUND", "User profile not found.")
    }
    return await loadProfile(caller, deps)
  } catch (error: unknown) {
    if (error instanceof AppError) {
      throw error
    }
    throw new AppError(
      500,
      "PROFILE_UPDATE_FAILED",
      "Unable to update your profile.",
    )
  }
}
