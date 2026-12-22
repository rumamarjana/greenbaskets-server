import { AppError } from "../../../lib/errors.ts"
import type { SessionRole } from "../types/auth.types.ts"

export function requireRole(
  role: SessionRole | null,
  allowedRoles: readonly SessionRole[],
): SessionRole {
  if (!role) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication required.")
  }

  if (!allowedRoles.includes(role)) {
    throw new AppError(
      403,
      "FORBIDDEN",
      "You do not have permission to access this resource.",
    )
  }

  return role
}
