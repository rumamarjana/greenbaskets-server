import type { Request, Response } from "express"

import {
  getAuthenticatedUser,
  webHeadersFromExpress,
} from "../../../lib/session.ts"
import { parseOrThrow } from "../../../lib/validation.ts"
import { getAdminOverview } from "../services/admin.service.ts"
import {
  adminOverviewBodySchema,
  adminOverviewParamsSchema,
  adminOverviewQuerySchema,
} from "../validation/admin.validation.ts"

export async function getAdminOverviewHandler(
  req: Request,
  res: Response,
): Promise<void> {
  parseOrThrow(adminOverviewQuerySchema, req.query)
  parseOrThrow(adminOverviewParamsSchema, req.params)
  parseOrThrow(adminOverviewBodySchema, req.body ?? {})

  const caller = await getAuthenticatedUser(webHeadersFromExpress(req.headers))
  res.json({ data: await getAdminOverview(caller) })
}
