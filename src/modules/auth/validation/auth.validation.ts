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

export const assignStoreBodySchema = z
  .object({
    storeId: z
      .string()
      .regex(/^[0-9a-fA-F]{24}$/)
      .nullable(),
  })
  .strict()

const photoUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine((value) => {
    try {
      const url = new URL(value)
      return url.protocol === "http:" || url.protocol === "https:"
    } catch {
      return false
    }
  }, "Photo URL must be a valid HTTP or HTTPS URL")

/** Only safe, self-owned profile fields are accepted; role and status are never client input. */
export const updateOwnProfileSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    email: z
      .email()
      .trim()
      .max(254)
      .transform((value) => value.toLowerCase())
      .optional(),
    photoUrl: photoUrlSchema.nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one profile field must be provided.",
  })

export const emptyRequestSchema = z.object({}).strict()
export type UpdateOwnProfileInput = z.infer<typeof updateOwnProfileSchema>
