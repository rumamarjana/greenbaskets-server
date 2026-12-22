import { AppError } from "./errors.ts"

type ValidationSchema<T> = {
  safeParse: (
    input: unknown,
  ) => { success: true; data: T } | { success: false }
}

export function parseOrThrow<T>(
  schema: ValidationSchema<T>,
  input: unknown,
): T {
  const result = schema.safeParse(input)
  if (!result.success) {
    throw new AppError(400, "VALIDATION_ERROR", "Invalid request input.")
  }
  return result.data
}
