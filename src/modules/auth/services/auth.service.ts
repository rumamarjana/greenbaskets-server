import { AppError } from "../../../lib/errors.ts"
import {
  getAllowedRolesForDashboardPath,
  getCanonicalDashboardPath,
  type AuthenticatedUser,
  type SessionRole,
} from "../types/auth.types.ts"
import { requireRole } from "./role-authorization.ts"

export type DashboardAccess = {
  role: SessionRole
  dashboardPath: string
}

export function resolveDashboardAccess(
  user: AuthenticatedUser | null,
  requestedPath?: string,
): DashboardAccess {
  const role = requireRole(user?.role ?? null, [
    "ADMIN",
    "STORE_MANAGER",
    "CUSTOMER",
    "DELIVERY_PERSON",
  ])
  const dashboardPath = getCanonicalDashboardPath(role)

  if (requestedPath) {
    const allowedRoles = getAllowedRolesForDashboardPath(requestedPath)
    if (!allowedRoles) {
      throw new AppError(400, "INVALID_DASHBOARD_PATH", "Unknown dashboard path.")
    }
    requireRole(role, allowedRoles)
  }

  return { role, dashboardPath }
}
