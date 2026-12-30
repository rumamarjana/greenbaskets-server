import { AppError } from "../../../lib/errors.ts"
import {
  sameId,
  storeAssignmentRepository,
} from "../models/store-assignment.model.ts"
import type { AuthenticatedUser } from "../types/auth.types.ts"
import type {
  ManagerStoreAssignment,
  StoreAssignmentRepository,
  StoreOption,
} from "../types/store-assignment.types.ts"
import { requireRole } from "./role-authorization.ts"

export type StoreAssignmentDependencies = {
  repository?: StoreAssignmentRepository
}

/** Lists stores an ADMIN may assign to Store Managers. */
export async function listAssignableStores(
  caller: AuthenticatedUser | null,
  deps: StoreAssignmentDependencies = {},
): Promise<StoreOption[]> {
  requireRole(caller?.role ?? null, ["ADMIN"])

  return (deps.repository ?? storeAssignmentRepository).listStores()
}

/** Returns the explicit store assignment saved on a manager's user record, if any. */
export async function getManagerAssignedStoreId(
  managerId: string,
  deps: StoreAssignmentDependencies = {},
): Promise<string | null> {
  const user = await (deps.repository ?? storeAssignmentRepository).findUser(
    managerId,
  )
  return user?.assignedStoreId ?? null
}

/**
 * Assigns or changes a Store Manager's store. Both the manager's user record
 * (`assignedStoreId`) and the store's `ownerId` are updated so every existing
 * store-scoped service resolves the same authoritative assignment.
 */
export async function assignManagerStore(
  caller: AuthenticatedUser | null,
  userId: string,
  storeId: string | null,
  deps: StoreAssignmentDependencies = {},
): Promise<ManagerStoreAssignment> {
  requireRole(caller?.role ?? null, ["ADMIN"])

  const repository = deps.repository ?? storeAssignmentRepository
  const target = await repository.findUser(userId)
  if (!target) {
    throw new AppError(404, "USER_NOT_FOUND", "User not found.")
  }
  if (target.role !== "STORE_MANAGER") {
    throw new AppError(
      400,
      "INVALID_TARGET",
      "Only Store Manager accounts can be assigned a store.",
    )
  }

  const store = storeId === null ? null : await repository.findStore(storeId)
  if (storeId !== null && !store) {
    throw new AppError(404, "STORE_NOT_FOUND", "Store not found.")
  }

  if (store) {
    const managers = await repository.listManagers()
    const conflict = managers.find(
      (manager) =>
        manager.id !== target.id &&
        (sameId(manager.assignedStoreId, store.id) ||
          (!manager.assignedStoreId && sameId(store.ownerId, manager.id))),
    )
    if (conflict) {
      throw new AppError(
        409,
        "STORE_ALREADY_ASSIGNED",
        `${conflict.name || "Another Store Manager"} is already assigned to this store.`,
      )
    }
  }

  await repository.clearStoresOwnedBy(target.id, store?.id ?? null)
  await repository.setUserAssignedStoreId(target.id, store?.id ?? null)
  if (store) {
    await repository.setStoreOwner(store.id, target.id)
  }

  return {
    userId: target.id,
    name: target.name,
    assignedStoreId: store?.id ?? null,
    assignedStoreName: store?.name ?? null,
  }
}
