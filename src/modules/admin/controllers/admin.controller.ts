import type { Request, Response } from "express"

import {
  getAuthenticatedUser,
  webHeadersFromExpress,
} from "../../../lib/session.ts"
import { parseOrThrow } from "../../../lib/validation.ts"
import {
  getAdminOverview,
  getAdminTransactions,
} from "../services/admin.service.ts"
import {
  adminOverviewBodySchema,
  adminOverviewParamsSchema,
  adminOverviewQuerySchema,
  adminTransactionsBodySchema,
  adminTransactionsParamsSchema,
  adminTransactionsQuerySchema,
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

export async function getAdminTransactionsHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const query = parseOrThrow(adminTransactionsQuerySchema, req.query)
  parseOrThrow(adminTransactionsParamsSchema, req.params)
  parseOrThrow(adminTransactionsBodySchema, req.body ?? {})

  const caller = await getAuthenticatedUser(webHeadersFromExpress(req.headers))
  res.json({ data: await getAdminTransactions(caller, query) })
}
