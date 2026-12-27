import { AppError } from "../../../lib/errors.ts"
import { requireRole } from "../../auth/services/role-authorization.ts"
import type { AuthenticatedUser } from "../../auth/types/auth.types.ts"
import {
  customerOverviewRepository,
  type CustomerOverviewRepository,
} from "../models/customer-dashboard.model.ts"
import type { CustomerOverview } from "../types/customer-dashboard.types.ts"

export type CustomerDashboardDependencies = {
  overviewRepository?: CustomerOverviewRepository
}

/** Returns customer-scoped dashboard analytics derived from the session userId. */
export async function getCustomerOverview(
  caller: AuthenticatedUser | null,
  deps: CustomerDashboardDependencies = {},
): Promise<CustomerOverview> {
  requireRole(caller?.role ?? null, ["CUSTOMER"])
  if (!caller) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication required.")
  }

  try {
    return await (deps.overviewRepository ?? customerOverviewRepository).getOverview(
      caller.id,
    )
  } catch (error: unknown) {
    if (error instanceof AppError) {
      throw error
    }
    throw new AppError(
      500,
      "CUSTOMER_OVERVIEW_AGGREGATION_FAILED",
      "Unable to load the customer dashboard overview.",
    )
  }
}
