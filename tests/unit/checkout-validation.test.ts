import assert from "node:assert/strict"
import test from "node:test"

import { checkoutAddressSchema } from "../../src/modules/checkout/validation/checkout.validation.ts"

test("checkout address normalizes lowercase ISO country codes", () => {
  const result = checkoutAddressSchema.safeParse({
    line1: "12 Green Road",
    city: "Dhaka",
    postalCode: "1207",
    country: "bd",
  })

  assert.equal(result.success, true)
  if (result.success) {
    assert.equal(result.data.country, "BD")
  }
})

test("checkout address rejects invalid country codes", () => {
  const result = checkoutAddressSchema.safeParse({
    line1: "12 Green Road",
    city: "Dhaka",
    postalCode: "1207",
    country: "b1",
  })

  assert.equal(result.success, false)
})
