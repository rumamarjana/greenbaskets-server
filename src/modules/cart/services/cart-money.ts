import { AppError } from "../../../lib/errors.ts"

const SCALE = 4
const FACTOR = 10n ** BigInt(SCALE)
const DECIMAL_PATTERN = /^([+-]?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/

/** Converts a decimal string (including Decimal128 output) to a fixed-point BigInt with 4 fractional digits. */
export function parseDecimalToScaled(value: string): bigint {
  const match = DECIMAL_PATTERN.exec(value.trim())
  if (!match) {
    throw new AppError(
      422,
      "INVALID_CATALOG_PRICE",
      "The catalog price for this product is not a valid decimal.",
    )
  }

  const [, sign, whole, fraction = "", exponentText = "0"] = match
  const exponent = Number(exponentText)
  if (!Number.isInteger(exponent) || Math.abs(exponent) > 100) {
    throw new AppError(
      422,
      "INVALID_CATALOG_PRICE",
      "The catalog price for this product is not a valid decimal.",
    )
  }

  const digits = `${whole}${fraction}`
  const decimalPlaces = fraction.length - exponent
  let scaled: bigint

  if (decimalPlaces <= SCALE) {
    scaled = BigInt(digits) * 10n ** BigInt(SCALE - decimalPlaces)
  } else {
    const divisor = 10n ** BigInt(decimalPlaces - SCALE)
    const number = BigInt(digits)
    const remainder = number % divisor
    scaled = number / divisor + (remainder * 2n >= divisor ? 1n : 0n)
  }

  return sign === "-" ? -scaled : scaled
}

/** Formats a fixed-point BigInt as a decimal string with 2-4 fractional digits. */
export function formatScaledDecimal(scaled: bigint): string {
  const negative = scaled < 0n
  const absolute = negative ? -scaled : scaled
  const whole = absolute / FACTOR
  const fraction = (absolute % FACTOR)
    .toString()
    .padStart(SCALE, "0")
    .replace(/0+$/, "")
    .padEnd(2, "0")
  return `${negative ? "-" : ""}${whole}.${fraction}`
}

export function assertNonNegativePrice(scaled: bigint): void {
  if (scaled < 0n) {
    throw new AppError(
      422,
      "INVALID_CATALOG_PRICE",
      "The catalog price for this product is invalid.",
    )
  }
}
