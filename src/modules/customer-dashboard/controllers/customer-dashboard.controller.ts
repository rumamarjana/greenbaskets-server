import type { Request, Response } from "express"

import {
  getAuthenticatedUser,
  webHeadersFromExpress,
} from "../../../lib/session.ts"
import { parseOrThrow } from "../../../lib/validation.ts"
import { getCustomerOverview } from "../services/customer-dashboard.service.ts"
import {
  customerOverviewBodySchema,
  customerOverviewParamsSchema,
  customerOverviewQuerySchema,
} from "../validation/customer-dashboard.validation.ts"

export async function getCustomerOverviewHandler(
  req: Request,
  res: Response,
): Promise<void> {
  parseOrThrow(customerOverviewQuerySchema, req.query)
  parseOrThrow(customerOverviewParamsSchema, req.params)
  parseOrThrow(customerOverviewBodySchema, req.body ?? {})

  const caller = await getAuthenticatedUser(webHeadersFromExpress(req.headers))
  res.json({ data: await getCustomerOverview(caller) })
}
