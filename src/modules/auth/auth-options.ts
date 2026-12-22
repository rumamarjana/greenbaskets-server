import { betterAuth, type BetterAuthOptions } from "better-auth"
import { z } from "zod"

type AuthDatabase = NonNullable<BetterAuthOptions["database"]>
type AuthRuntimeOptions = Pick<BetterAuthOptions, "baseURL" | "secret" | "trustedOrigins">

export const userRoles = ["CUSTOMER", "STORE_MANAGER", "ADMIN"] as const

const photoUrlSchema = z
  .string()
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
const userRoleSchema = z.enum(userRoles)

export function createAuth(database: AuthDatabase, runtime: AuthRuntimeOptions) {
  return betterAuth({
    appName: "GreenBasket",
    baseURL: runtime.baseURL,
    basePath: "/api/auth",
    database,
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
    },
    secret: runtime.secret,
    trustedOrigins: runtime.trustedOrigins,
    user: {
      additionalFields: {
        photoUrl: {
          type: "string",
          required: false,
          input: true,
          validator: {
            input: photoUrlSchema,
          },
        },
        role: {
          type: "string",
          required: true,
          defaultValue: "CUSTOMER",
          input: false,
          validator: {
            output: userRoleSchema,
          },
        },
      },
    },
  })
}
