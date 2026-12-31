import { betterAuth, type BetterAuthOptions } from "better-auth"
import { APIError, getSessionFromCtx } from "better-auth/api"
import { z } from "zod"

import { userRoles } from "./types/auth.types.ts"

type AuthDatabase = NonNullable<BetterAuthOptions["database"]>
type AuthRuntimeOptions = Pick<BetterAuthOptions, "baseURL" | "secret" | "trustedOrigins">

export { userRoles }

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
  const isHttpsBaseUrl =
    typeof runtime.baseURL === "string" && runtime.baseURL.startsWith("https://")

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
    advanced: {
      // Production frontend and API are on different cross-site origins
      // (*.vercel.app is a public suffix), so session cookies need SameSite=None
      // and Secure. Better Auth's trustedOrigins/origin checks protect against CSRF.
      defaultCookieAttributes: isHttpsBaseUrl
        ? { sameSite: "none", secure: true }
        : { sameSite: "lax" },
    },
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
          input: true,
          validator: {
            input: userRoleSchema,
            output: userRoleSchema,
          },
        },
        isActive: {
          type: "boolean",
          required: true,
          defaultValue: true,
          input: false,
        },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user, context) => {
            const parsed = userRoleSchema.safeParse(user.role)
            if (!parsed.success) {
              throw new APIError("BAD_REQUEST", {
                message: "Select a valid role: CUSTOMER, STORE_MANAGER, or ADMIN.",
              })
            }

            if (parsed.data === "ADMIN") {
              const session = context
                ? await getSessionFromCtx(context, { disableCookieCache: true })
                : null
              const caller = session?.user as
                | { role?: string; isActive?: boolean }
                | undefined

              if (
                !session ||
                caller?.role !== "ADMIN" ||
                caller.isActive === false
              ) {
                throw new APIError("FORBIDDEN", {
                  message:
                    "Admin accounts can only be created by an authorized admin.",
                })
              }
            }

            return { data: { ...user, role: parsed.data, isActive: true } }
          },
        },
      },
      session: {
        create: {
          before: async (session, context) => {
            const user = await context?.context.internalAdapter.findUserById(
              session.userId,
            )
            if (user && (user as { isActive?: boolean }).isActive === false) {
              throw new APIError("FORBIDDEN", {
                message: "This account is inactive.",
              })
            }
          },
        },
      },
    },
  })
}
