import cors, { type CorsOptions } from "cors"

import { ALLOWED_CLIENT_ORIGINS } from "../config/env.ts"
import { AppError } from "../lib/errors.ts"

const allowedOrigins = new Set<string>(ALLOWED_CLIENT_ORIGINS)

const corsOptions: CorsOptions = {
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.has(origin)) {
      callback(null, true)
      return
    }

    callback(
      new AppError(
        403,
        "CORS_ORIGIN_NOT_ALLOWED",
        "Origin is not allowed by CORS.",
      ),
    )
  },
  credentials: true,
  methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  preflightContinue: false,
  optionsSuccessStatus: 204,
}

export const corsMiddleware = cors(corsOptions)
