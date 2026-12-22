import { mongodbAdapter } from "better-auth/adapters/mongodb"

import { env } from "../../config/env.ts"
import { db } from "../../config/db.ts"
import { createAuth } from "./auth-options.ts"

export const auth = createAuth(mongodbAdapter(db), {
  baseURL: env.BETTER_AUTH_URL,
  secret: env.BETTER_AUTH_SECRET,
  trustedOrigins: [env.CLIENT_ORIGIN],
})
