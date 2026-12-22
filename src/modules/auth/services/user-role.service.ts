import { AppError } from "../../../lib/errors.ts"
import { userRoleRepository } from "../models/user-role.model.ts"
import {
  userRoles,
  type AuthenticatedUser,
  type UserRole,
  type UserRoleRecord,
  type UserRoleRepository,
} from "../types/auth.types.ts"
import { requireRole } from "./role-authorization.ts"

export async function listUsers(
  caller: AuthenticatedUser | null,
  repository: UserRoleRepository = userRoleRepository,
): Promise<UserRoleRecord[]> {
  requireRole(caller?.role ?? null, ["ADMIN"])
  return repository.listUsers()
}

export async function listStoreManagers(
  caller: AuthenticatedUser | null,
  repository: UserRoleRepository = userRoleRepository,
): Promise<UserRoleRecord[]> {
  requireRole(caller?.role ?? null, ["ADMIN"])
  return repository.listStoreManagers()
}

export async function assignUserRole(
  caller: AuthenticatedUser | null,
  userId: string,
  role: UserRole,
  repository: UserRoleRepository = userRoleRepository,
): Promise<UserRoleRecord> {
  requireRole(caller?.role ?? null, ["ADMIN"])

  if (!userRoles.includes(role)) {
    throw new AppError(400, "INVALID_ROLE", "Unsupported role.")
  }

  const existing = await repository.findUserById(userId)
  if (!existing) {
    throw new AppError(404, "USER_NOT_FOUND", "User not found.")
  }

  if (existing.isActive === false && role !== existing.role) {
    throw new AppError(
      400,
      "INACTIVE_USER",
      "Activate this account before changing its role.",
    )
  }

  const updated = await repository.updateUserRole(userId, role)
  if (!updated) {
    throw new AppError(404, "USER_NOT_FOUND", "User not found.")
  }

  return updated
}

export async function setStoreManagerActive(
  caller: AuthenticatedUser | null,
  userId: string,
  isActive: boolean,
  repository: UserRoleRepository = userRoleRepository,
): Promise<UserRoleRecord> {
  requireRole(caller?.role ?? null, ["ADMIN"])

  const existing = await repository.findUserById(userId)
  if (!existing) {
    throw new AppError(404, "USER_NOT_FOUND", "User not found.")
  }
  if (existing.role !== "STORE_MANAGER") {
    throw new AppError(
      400,
      "INVALID_TARGET",
      "Only Store Manager accounts can be activated or deactivated here.",
    )
  }
  if (existing.isActive === isActive) {
    throw new AppError(
      409,
      "STATUS_UNCHANGED",
      `Store Manager is already ${isActive ? "active" : "inactive"}.`,
    )
  }

  const updated = await repository.setStoreManagerActive(userId, isActive)
  if (!updated) {
    throw new AppError(404, "USER_NOT_FOUND", "User not found.")
  }

  return updated
}
