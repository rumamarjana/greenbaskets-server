import { ObjectId } from "mongodb"
import { z } from "zod"

const trimmedText = (min: number, max: number) =>
  z.string().trim().min(min).max(max)

export const objectIdSchema = z
  .string()
  .trim()
  .refine(
    (value) =>
      ObjectId.isValid(value) &&
      new ObjectId(value).toHexString().toLowerCase() === value.toLowerCase(),
    "Must be a valid ObjectId",
  )

const postalCodeSchema = trimmedText(3, 20).regex(
  /^[A-Za-z0-9][A-Za-z0-9 -]*[A-Za-z0-9]$/,
  "Postal code may contain letters, numbers, spaces, and hyphens.",
)

const phoneSchema = trimmedText(7, 20)
  .regex(
    /^\+?[0-9\s()-]+$/,
    "Phone may contain digits, spaces, parentheses, hyphens, and an optional leading +.",
  )
  .refine(
    (value) => {
      const digits = value.replace(/\D/g, "")
      return digits.length >= 7 && digits.length <= 15
    },
    "Enter a valid phone number (7 to 15 digits).",
  )

export const orderAddressSchema = z
  .object({
    line1: trimmedText(3, 200),
    line2: trimmedText(1, 200).optional(),
    city: trimmedText(2, 100),
    region: trimmedText(1, 100).optional(),
    postalCode: postalCodeSchema,
    country: trimmedText(2, 2)
      .regex(/^[A-Za-z]{2}$/, "Country must be a two-letter ISO code.")
      .transform((value) => value.toUpperCase()),
  })
  .strict()

export const orderContactSchema = z
  .object({
    name: trimmedText(2, 100),
    phone: phoneSchema,
    email: z.string().trim().email().max(254).optional(),
  })
  .strict()

export const orderDeliveryDetailsSchema = z
  .object({
    address: orderAddressSchema,
    contact: orderContactSchema,
    instructions: trimmedText(1, 500).optional(),
  })
  .strict()

export const orderItemInputSchema = z
  .object({
    productId: objectIdSchema,
    quantity: z.number().int().min(1).max(1000),
  })
  .strict()

/** Prices, statuses, customer identity and totals are never accepted from clients. */
export const createOrderSchema = z
  .object({
    items: z.array(orderItemInputSchema).min(1).max(100),
    deliveryDetails: orderDeliveryDetailsSchema,
  })
  .strict()

export const orderParamsSchema = z
  .object({ orderId: objectIdSchema })
  .strict()

/** Statuses a store manager may transition an order to, matching the dashboard design. */
export const MANAGER_ORDER_STATUSES = [
  "pending",
  "processing",
  "ready_for_delivery",
  "delivered",
  "cancelled",
] as const
export type ManagerOrderStatus = (typeof MANAGER_ORDER_STATUSES)[number]

export const updateOrderStatusSchema = z
  .object({ orderStatus: z.enum(MANAGER_ORDER_STATUSES) })
  .strict()

export const managerQuerySchema = z.object({}).strict()

export type CreateOrderInput = z.infer<typeof createOrderSchema>
export type UpdateOrderStatusInput = z.infer<typeof updateOrderStatusSchema>
