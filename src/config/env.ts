import "dotenv/config"
import { z } from "zod"

const originSchema = z.url().refine(
  (value) => {
    try {
      const url = new URL(value)
      return (
        (url.protocol === "http:" || url.protocol === "https:") &&
        url.origin === value
      )
    } catch {
      return false
    }
  },
  "Origin must be an exact http(s) origin without path, query, or trailing slash",
)

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(5000),
  CLIENT_ORIGIN: originSchema.default("https://greenbaskets-client.vercel.app"),
  CLIENT_ORIGINS: z
    .string()
    .optional()
    .transform((value) =>
      value
        ? value
            .split(",")
            .map((origin) => origin.trim())
            .filter(Boolean)
        : [],
    )
    .pipe(z.array(originSchema)),
  BETTER_AUTH_URL: z.url().default("https://server-marjana.vercel.app"),
  BETTER_AUTH_SECRET: z
    .string()
    .min(32, "BETTER_AUTH_SECRET must be at least 32 characters")
    .refine(
      (value) => !value.startsWith("replace-me-"),
      "Replace the example BETTER_AUTH_SECRET with a private random secret",
    ),
  MONGODB_URI: z
    .string()
    .min(1, "MONGODB_URI is required")
    .refine(
      (value) => value.startsWith("mongodb://") || value.startsWith("mongodb+srv://"),
      "MONGODB_URI must use mongodb:// or mongodb+srv://",
    ),
  DB_NAME: z.string().min(1).default("greenbasketDB"),
  SSLCOMMERZ_STORE_ID: z.string().optional(),
  SSLCOMMERZ_STORE_PASS: z.string().optional(),
  SSLCOMMERZ_STORE_IS_LIVE: z.string().optional(),

  GEMINI_API_KEY: z.string().min(1, "GEMINI_API_KEY is required"),
  GEMINI_AI_MODEL: z.string().min(1, "GEMINI_AI_MODEL is required"),
})

const result = envSchema.safeParse(process.env)

if (!result.success) {
  const issues = result.error.issues
    .map(({ path, message }) => `${path.join(".")}: ${message}`)
    .join("; ")

  throw new Error(`Invalid server environment: ${issues}`)
}

export const env = result.data

const defaultClientOrigins = [
  "http://localhost:3000",
  "https://greenbaskets-client.vercel.app",
] as const

export const ALLOWED_CLIENT_ORIGINS: readonly string[] = [
  ...new Set([...defaultClientOrigins, env.CLIENT_ORIGIN, ...env.CLIENT_ORIGINS]),
]
