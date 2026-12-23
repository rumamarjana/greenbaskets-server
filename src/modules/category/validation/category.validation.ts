import { z } from "zod"

import { ObjectId } from "mongodb"

const objectIdSchema = z
  .string()
  .trim()
  .refine((value) => ObjectId.isValid(value) && new ObjectId(value).toHexString().toLowerCase() === value.toLowerCase(), "Must be a valid ObjectId")

const nameSchema = z.string().trim().min(2).max(80)
const slugSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers, and hyphens")
function isSafeImageReference(value: string): boolean {
  if (/^https?:\/\//i.test(value)) {
    try {
      const url = new URL(value)
      return url.protocol === "http:" || url.protocol === "https:"
    } catch {
      return false
    }
  }
  return (
    !/[\s<>"']/.test(value) &&
    !value.startsWith("//") &&
    !value.includes("..") &&
    /^\/?[A-Za-z0-9._/-]+$/.test(value)
  )
}

const imageKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(512)
  .refine(isSafeImageReference, "Use a valid http(s) image URL, root-relative path, or storage key")
  .nullable()
const sortOrderSchema = z.number().int().min(0).max(100000)

export const categoryIdSchema = z.object({
  categoryId: objectIdSchema,
})

export const listCategoriesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  parentId: z.union([z.literal("root"), objectIdSchema]).optional(),
  includeInactive: z
    .enum(["true", "false"])
    .optional()
    .transform((value) => value === "true"),
})

export const createCategorySchema = z
  .object({
    name: nameSchema,
    slug: slugSchema,
    parentId: objectIdSchema.nullable().optional().default(null),
    imageKey: imageKeySchema.optional().default(null),
    sortOrder: sortOrderSchema.optional().default(0),
  })
  .strict()

export const updateCategorySchema = z
  .object({
    name: nameSchema.optional(),
    slug: slugSchema.optional(),
    parentId: objectIdSchema.nullable().optional(),
    imageKey: imageKeySchema.optional(),
    sortOrder: sortOrderSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: "At least one field must be provided.",
  })
