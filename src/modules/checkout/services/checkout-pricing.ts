import {
  formatScaledDecimal,
  parseDecimalToScaled,
} from "../../cart/services/cart-money.ts"
import type { CheckoutMoney } from "../types/checkout.types.ts"

type DeliveryRule = {
  fee: string
  freeThreshold: string
}

const DELIVERY_RULES: Record<string, DeliveryRule> = {
  BDT: { fee: "40.00", freeThreshold: "1000.00" },
  USD: { fee: "2.99", freeThreshold: "50.00" },
}

const DEFAULT_DELIVERY_RULE: DeliveryRule = {
  fee: "40.00",
  freeThreshold: "1000.00",
}

/** Server-authoritative delivery rule for the cart currency. */
export function getDeliveryRule(currency: string): DeliveryRule {
  return DELIVERY_RULES[currency.toUpperCase()] ?? DEFAULT_DELIVERY_RULE
}

export type CheckoutTotals = {
  subtotal: string
  deliveryFee: string
  tax: string
  discount: string
  total: string
  freeDeliveryThreshold: string
}

/** Computes all checkout totals from the authoritative scaled subtotal. */
export function calculateCheckoutTotals(
  subtotalScaled: bigint,
  currency: string,
): CheckoutTotals {
  const rule = getDeliveryRule(currency)
  const feeScaled = parseDecimalToScaled(rule.fee)
  const thresholdScaled = parseDecimalToScaled(rule.freeThreshold)
  const deliveryFeeScaled = subtotalScaled >= thresholdScaled ? 0n : feeScaled
  const totalScaled = subtotalScaled + deliveryFeeScaled

  return {
    subtotal: formatScaledDecimal(subtotalScaled),
    deliveryFee: formatScaledDecimal(deliveryFeeScaled),
    tax: "0.00",
    discount: "0.00",
    total: formatScaledDecimal(totalScaled),
    freeDeliveryThreshold: formatScaledDecimal(thresholdScaled),
  }
}

export function checkoutMoney(amount: string, currency: string): CheckoutMoney {
  return { amount, currency }
}
