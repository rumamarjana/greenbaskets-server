import type { Request, Response } from "express"

import {
  getAuthenticatedUser,
  webHeadersFromExpress,
} from "../../../lib/session.ts"
import { parseOrThrow } from "../../../lib/validation.ts"
import { getManagerAssignedStoreId } from "../../auth/services/store-assignment.service.ts"
import { getStoreOverview } from "../services/store-dashboard.service.ts"
import {
  storeOverviewBodySchema,
  storeOverviewParamsSchema,
  storeOverviewQuerySchema,
} from "../validation/store-dashboard.validation.ts"

export async function getStoreOverviewHandler(
  req: Request,
  res: Response,
): Promise<void> {
  parseOrThrow(storeOverviewQuerySchema, req.query)
  parseOrThrow(storeOverviewParamsSchema, req.params)
  parseOrThrow(storeOverviewBodySchema, req.body ?? {})

  const caller = await getAuthenticatedUser(webHeadersFromExpress(req.headers))
  const assignedStoreId = caller
    ? await getManagerAssignedStoreId(caller.id)
    : null
  res.json({ data: await getStoreOverview(caller, { assignedStoreId }) })
}
