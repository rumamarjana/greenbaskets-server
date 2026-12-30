import { z } from "zod"

import { TRANSACTION_STATUS_FILTERS } from "../types/admin-transactions.types.ts"

/** The overview endpoint takes no external input. */
const emptyRequestSchema = z.object({}).strict()

export const adminOverviewQuerySchema = emptyRequestSchema
export const adminOverviewParamsSchema = emptyRequestSchema
export const adminOverviewBodySchema = emptyRequestSchema

export const adminTransactionsQuerySchema = z
  .object({
    q: z.string().trim().max(100).optional(),
    search: z.string().trim().max(100).optional(),
    status: z.enum(["all", ...TRANSACTION_STATUS_FILTERS]).optional(),
    page: z.coerce.number().int().min(1).max(10000).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  })
  .strict()
  .transform((query) => ({
    q: query.q ?? query.search,
    status:
      query.status && query.status !== "all" ? query.status : undefined,
    page: query.page ?? 1,
    limit: query.limit ?? 10,
  }))

export const adminTransactionsParamsSchema = emptyRequestSchema
export const adminTransactionsBodySchema = emptyRequestSchema
