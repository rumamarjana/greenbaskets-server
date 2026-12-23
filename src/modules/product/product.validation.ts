import { ObjectId } from "mongodb"
import { z } from "zod"

export const productIdSchema = z.object({
  productId: z
    .string()
    .trim()
    .refine(
      (value) =>
        ObjectId.isValid(value) &&
        new ObjectId(value).toHexString().toLowerCase() === value.toLowerCase(),
      "Must be a valid ObjectId",
    ),
})

const productAmountSchema = z
    .string()
    .trim()
    .regex(/^\d+(?:\.\d{1,2})?$/, "Must be a valid amount with up to 2 decimals")

export const productUpdateSchema = z
    .object({
      name: z.string().trim().min(2).max(200),
      categoryId: z
        .string()
        .trim()
        .refine(
          (value) =>
            ObjectId.isValid(value) &&
            new ObjectId(value).toHexString().toLowerCase() === value.toLowerCase(),
          "Must be a valid ObjectId",
        ),
      description: z.string().trim().max(5000).nullable(),
      imageKey: z.string().trim().max(512),
      price: productAmountSchema,
      compareAtPrice: productAmountSchema.nullable(),
    })
    .strict()
    .superRefine((product, context) => {
      if (
        product.compareAtPrice !== null &&
        Number(product.compareAtPrice) <= Number(product.price)
      ) {
        context.addIssue({
          code: "custom",
          message: "Discount price must be greater than the product price.",
          path: ["compareAtPrice"],
        })
      }
    })

export const productCreateSchema = z
  .object({
    name: z.string().trim().min(2).max(200),
    categoryId: z
      .string()
      .trim()
      .refine(
        (value) =>
          ObjectId.isValid(value) &&
          new ObjectId(value).toHexString().toLowerCase() === value.toLowerCase(),
        "Must be a valid ObjectId",
      ),
    description: z.string().trim().min(1).max(5000),
    imageKey: z.string().trim().min(1).max(512),
    price: productAmountSchema,
    discountPercent: z.number().int().min(0).max(99),
    unit: z.enum(["piece", "kg", "g", "litre", "ml", "pack"]),
    stock: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  })
  .strict()
  .superRefine((product, context) => {
    if (product.discountPercent > 0 && Number(product.price) <= 0) {
      context.addIssue({
        code: "custom",
        message: "A discounted product must have a price greater than zero.",
        path: ["price"],
      })
    }
  })

export type ProductUpdateInput = z.infer<typeof productUpdateSchema>
export type ProductCreateInput = z.infer<typeof productCreateSchema>
