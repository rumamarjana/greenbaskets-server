import { z } from "zod"

/** Customer identity is resolved from the session; the endpoint takes no input. */
const emptyRequestSchema = z.object({}).strict()

export const customerOverviewQuerySchema = emptyRequestSchema
export const customerOverviewParamsSchema = emptyRequestSchema
export const customerOverviewBodySchema = emptyRequestSchema
