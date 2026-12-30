import type { ObjectId } from "mongodb"

import type { UserRole } from "./auth.types.ts"

export type StoreOption = {
  id: string
  name: string
  status: string | null
}

export type StoreAssignmentRecord = {
  id: string
  name: string
  status: string | null
  ownerId: string | null
}

export type ManagerAssignmentRecord = {
  id: string
  name: string
  role: UserRole
  isActive: boolean
  assignedStoreId: string | null
}

export type ManagerStoreAssignment = {
  userId: string
  name: string
  assignedStoreId: string | null
  assignedStoreName: string | null
}

export type StoreAssignmentRepository = {
  findUser(userId: string): Promise<ManagerAssignmentRecord | null>
  findStore(storeId: string): Promise<StoreAssignmentRecord | null>
  listStores(): Promise<StoreOption[]>
  listManagers(): Promise<ManagerAssignmentRecord[]>
  setUserAssignedStoreId(
    userId: string,
    storeId: ObjectId | string | null,
  ): Promise<void>
  setStoreOwner(
    storeId: ObjectId | string,
    ownerId: ObjectId | string | null,
  ): Promise<void>
  clearStoresOwnedBy(
    userId: string,
    keepStoreId?: ObjectId | string | null,
  ): Promise<void>
}
