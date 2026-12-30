import { ObjectId } from "mongodb"
import { z } from "zod"

const objectIdSchema = z
  .string()
  .trim()
  .refine(
    (value) =>
      ObjectId.isValid(value) &&
      new ObjectId(value).toHexString().toLowerCase() === value.toLowerCase(),
    "Must be a valid ObjectId",
  )
  .transform((value) => value.toLowerCase())

const quantitySchema = z.number().int().min(1).max(1000)

export const productIdParamSchema = z.object({
  productId: objectIdSchema,
})

export const createCartSchema = z
  .object({
    storeId: objectIdSchema,
  })
  .strict()

export const addCartItemSchema = z
  .object({
    productId: objectIdSchema,
    quantity: quantitySchema,
  })
  .strict()

export const updateCartItemSchema = z
  .object({
    quantity: quantitySchema,
  })
  .strict()
