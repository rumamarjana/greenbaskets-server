import { z } from "zod"

/** Store identity is resolved from the session; the endpoint takes no input. */
const emptyRequestSchema = z.object({}).strict()

export const storeOverviewQuerySchema = emptyRequestSchema
export const storeOverviewParamsSchema = emptyRequestSchema
export const storeOverviewBodySchema = emptyRequestSchema
