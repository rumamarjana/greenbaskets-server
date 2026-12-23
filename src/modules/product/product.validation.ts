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
