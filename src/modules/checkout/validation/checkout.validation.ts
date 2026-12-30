import { z } from "zod"

const trimmedText = (min: number, max: number) =>
  z.string().trim().min(min).max(max)

const postalCodeSchema = trimmedText(3, 20)
  .regex(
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

export const checkoutAddressSchema = z
  .object({
    line1: trimmedText(3, 200),
    line2: trimmedText(1, 200).optional(),
    city: trimmedText(2, 100),
    region: trimmedText(1, 100).optional(),
    postalCode: postalCodeSchema,
    country: trimmedText(2, 2)
      .transform((value) => value.toUpperCase())
      .pipe(
        z.string().regex(/^[A-Z]{2}$/, "Country must be a two-letter ISO code."),
      ),
  })
  .strict()

export const checkoutContactSchema = z
  .object({
    name: trimmedText(2, 100),
    phone: phoneSchema,
    email: z.string().trim().email().max(254).optional(),
  })
  .strict()

export const checkoutBodySchema = z
  .object({
    deliveryAddress: checkoutAddressSchema,
    contact: checkoutContactSchema,
    instructions: trimmedText(1, 500).optional(),
    paymentMethod: z.enum(["COD", "ONLINE"]),
    confirmPriceChanges: z.boolean(),
  })
  .strict()

export const checkoutHeadersSchema = z
  .object({
    "idempotency-key": z
      .string()
      .trim()
      .regex(
        /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-4[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/,
        "Idempotency-Key must be a UUID v4.",
      ),
  })
  .strict()

export type CheckoutInput = z.infer<typeof checkoutBodySchema>
