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

const booleanQuerySchema = z
  .enum(["true", "false"])
  .transform((value) => value === "true")

export const productListQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(200).optional(),
    search: z.string().trim().min(1).max(200).optional(),
    categoryId: productIdSchema.shape.productId.optional(),
    storeId: productIdSchema.shape.productId.optional(),
    minPrice: productAmountSchema.optional(),
    maxPrice: productAmountSchema.optional(),
    available: booleanQuerySchema.optional(),
    inStock: booleanQuerySchema.optional(),
    availability: z.enum(["in_stock", "out_of_stock"]).optional(),
    discounted: booleanQuerySchema.optional(),
    discount: booleanQuerySchema.optional(),
    sort: z.enum(["price", "price_asc", "-price", "price_desc"]).optional(),
    page: z.coerce.number().int().min(1).max(10000).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  })
  .strict()
  .superRefine((query, context) => {
    if (
      query.minPrice !== undefined &&
      query.maxPrice !== undefined &&
      Number(query.minPrice) > Number(query.maxPrice)
    ) {
      context.addIssue({
        code: "custom",
        message: "minPrice must not exceed maxPrice.",
        path: ["minPrice"],
      })
    }

    if (query.q && query.search && query.q !== query.search) {
      context.addIssue({
        code: "custom",
        message: "Conflicting search parameters.",
        path: ["q"],
      })
    }

    const availabilityValues = [
      ...(query.available !== undefined ? [query.available] : []),
      ...(query.inStock !== undefined ? [query.inStock] : []),
      ...(query.availability !== undefined
        ? [query.availability === "in_stock"]
        : []),
    ]
    if (new Set(availabilityValues).size > 1) {
      context.addIssue({
        code: "custom",
        message: "Conflicting availability filters.",
        path: ["available"],
      })
    }

    if (
      query.discounted !== undefined &&
      query.discount !== undefined &&
      query.discounted !== query.discount
    ) {
      context.addIssue({
        code: "custom",
        message: "Conflicting discount filters.",
        path: ["discounted"],
      })
    }
  })

export type ProductUpdateInput = z.infer<typeof productUpdateSchema>
export type ProductCreateInput = z.infer<typeof productCreateSchema>
export type ProductListQuery = z.infer<typeof productListQuerySchema>
