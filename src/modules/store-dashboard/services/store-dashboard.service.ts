import { ObjectId, type Collection, type Document } from "mongodb"

import { db } from "../../../config/db.ts"
import { AppError } from "../../../lib/errors.ts"
import { requireRole } from "../../auth/services/role-authorization.ts"
import type { AuthenticatedUser } from "../../auth/types/auth.types.ts"
import {
  mapStoreOverviewDocument,
  storeOverviewRepository,
  type StoreOverviewRepository,
} from "../models/store-dashboard.model.ts"
import type { StoreOverview } from "../types/store-dashboard.types.ts"

type StoreLookupDocument = Document & {
  _id: ObjectId | string
  ownerId: ObjectId | string
  name?: string
  deletedAt?: Date | string | null
}

export type StoreDashboardDependencies = {
  overviewRepository?: StoreOverviewRepository
  stores?: Pick<Collection<StoreLookupDocument>, "find">
  assignedStoreId?: string | null
}

function idVariants(id: ObjectId | string): Array<ObjectId | string> {
  const stringId = id instanceof ObjectId ? id.toHexString() : id
  return ObjectId.isValid(stringId)
    ? [stringId, new ObjectId(stringId)]
    : [stringId]
}

function storeIdString(id: ObjectId | string): string {
  return id instanceof ObjectId ? id.toHexString() : String(id)
}

async function resolveAssignedStore(
  managerId: string,
  stores: Pick<Collection<StoreLookupDocument>, "find">,
  assignedStoreId?: string | null,
): Promise<{ id: string; name: string | null } | null> {
  if (assignedStoreId) {
    const assigned = await stores
      .find({ _id: { $in: idVariants(assignedStoreId) }, deletedAt: null })
      .toArray()
    const store = assigned[0]
    return store
      ? {
          id: storeIdString(store._id),
          name: typeof store.name === "string" ? store.name : null,
        }
      : null
  }

  const assigned = await stores
    .find({ ownerId: { $in: idVariants(managerId) }, deletedAt: null })
    .toArray()

  if (assigned.length > 1) {
    throw new AppError(
      409,
      "STORE_ASSIGNMENT_AMBIGUOUS",
      "Multiple stores are assigned to this manager; dashboard data could not be determined.",
    )
  }

  const store = assigned[0]
  if (!store) {
    return null
  }

  return {
    id: storeIdString(store._id),
    name: typeof store.name === "string" ? store.name : null,
  }
}

/** Returns store-scoped analytics only to an authenticated STORE_MANAGER. */
export async function getStoreOverview(
  caller: AuthenticatedUser | null,
  deps: StoreDashboardDependencies = {},
): Promise<StoreOverview> {
  requireRole(caller?.role ?? null, ["STORE_MANAGER"])
  if (!caller) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication required.")
  }

  const stores = deps.stores ?? db.collection<StoreLookupDocument>("stores")
  const overviewRepository = deps.overviewRepository ?? storeOverviewRepository

  try {
    const assignedStore = await resolveAssignedStore(
      caller.id,
      stores,
      deps.assignedStoreId,
    )
    if (!assignedStore) {
      return mapStoreOverviewDocument(undefined, null, null)
    }
    return await overviewRepository.getOverview(assignedStore.id, assignedStore.name)
  } catch (error: unknown) {
    if (error instanceof AppError) {
      throw error
    }
    throw new AppError(
      500,
      "STORE_OVERVIEW_AGGREGATION_FAILED",
      "Unable to load the store dashboard overview.",
    )
  }
}
