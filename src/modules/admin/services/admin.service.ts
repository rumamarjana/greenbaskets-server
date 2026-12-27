import { AppError } from "../../../lib/errors.ts"
import { requireRole } from "../../auth/services/role-authorization.ts"
import type { AuthenticatedUser } from "../../auth/types/auth.types.ts"
import {
  adminOverviewRepository,
  type AdminOverviewRepository,
} from "../models/admin-overview.model.ts"
import type { AdminOverview } from "../types/admin.types.ts"

export type AdminServiceDependencies = {
  overviewRepository?: AdminOverviewRepository
}

/** Returns platform-wide dashboard metrics only to an authenticated ADMIN. */
export async function getAdminOverview(
  caller: AuthenticatedUser | null,
  deps: AdminServiceDependencies = {},
): Promise<AdminOverview> {
  requireRole(caller?.role ?? null, ["ADMIN"])

  try {
    return await (deps.overviewRepository ?? adminOverviewRepository).getOverview()
  } catch (error: unknown) {
    if (error instanceof AppError) {
      throw error
    }
    throw new AppError(
      500,
      "OVERVIEW_AGGREGATION_FAILED",
      "Unable to load the admin dashboard overview.",
    )
  }
}
