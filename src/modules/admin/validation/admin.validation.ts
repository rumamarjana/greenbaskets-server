import { z } from "zod"

/** The overview endpoint takes no external input. */
const emptyRequestSchema = z.object({}).strict()

export const adminOverviewQuerySchema = emptyRequestSchema
export const adminOverviewParamsSchema = emptyRequestSchema
export const adminOverviewBodySchema = emptyRequestSchema
