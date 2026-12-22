import { z } from "zod"

import { userRoles } from "../types/auth.types.ts"

export const dashboardQuerySchema = z.object({
  path: z.string().min(1).max(200).optional(),
})

export const roleParamsSchema = z.object({
  userId: z.string().min(1).max(128),
})

export const assignRoleBodySchema = z.object({
  role: z.enum(userRoles),
})

export const statusBodySchema = z.object({
  isActive: z.boolean(),
})
