import { z } from "zod"

const chatMessageSchema = z
  .string()
  .trim()
  .min(1, "Message is required.")
  .max(4000)
  .refine(
    (value) => !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value),
    "Message contains unsupported control characters.",
  )

export const generalChatBodySchema = z
  .object({
    message: chatMessageSchema,
  })
  .strict()

export const chatHistoryQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict()
