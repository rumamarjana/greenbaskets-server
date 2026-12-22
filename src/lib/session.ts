import type { IncomingHttpHeaders } from "node:http"

import { AppError } from "./errors.ts"
import { auth } from "../modules/auth/auth.ts"
import {
  normalizeSessionRole,
  type AuthenticatedUser,
} from "../modules/auth/types/auth.types.ts"

export function webHeadersFromExpress(headers: IncomingHttpHeaders): Headers {
  const result = new Headers()
  for (const [key, value] of Object.entries(headers)) {
    if (typeof value === "string") {
      result.set(key, value)
    } else if (Array.isArray(value)) {
      result.set(key, value.join(key.toLowerCase() === "cookie" ? "; " : ", "))
    }
  }
  return result
}

export async function getAuthenticatedUser(
  headers: Headers,
): Promise<AuthenticatedUser | null> {
  const result = await auth.api.getSession({ headers })
  if (!result?.user) {
    return null
  }

  const user = result.user as typeof result.user & { isActive?: boolean }
  if (user.isActive === false) {
    throw new AppError(
      403,
      "ACCOUNT_INACTIVE",
      "This account has been deactivated.",
    )
  }

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: normalizeSessionRole(user.role),
  }
}
