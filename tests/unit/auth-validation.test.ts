import assert from "node:assert/strict"
import test from "node:test"

import {
  assignRoleBodySchema,
  dashboardQuerySchema,
  roleParamsSchema,
  statusBodySchema,
} from "../../src/modules/auth/validation/auth.validation.ts"

test("dashboardQuerySchema accepts an optional path and rejects invalid input", () => {
  assert.deepEqual(dashboardQuerySchema.parse({}), {})
  assert.deepEqual(
    dashboardQuerySchema.parse({ path: "/dashboard/admin" }),
    { path: "/dashboard/admin" },
  )
  assert.equal(dashboardQuerySchema.safeParse({ path: 123 }).success, false)
  assert.equal(dashboardQuerySchema.safeParse({ path: "x".repeat(201) }).success, false)
})

test("roleParamsSchema requires a bounded userId", () => {
  assert.deepEqual(roleParamsSchema.parse({ userId: "user-1" }), {
    userId: "user-1",
  })
  assert.equal(roleParamsSchema.safeParse({}).success, false)
  assert.equal(roleParamsSchema.safeParse({ userId: "" }).success, false)
})

test("assignRoleBodySchema only permits documented assignable roles", () => {
  for (const role of ["CUSTOMER", "STORE_MANAGER", "ADMIN"]) {
    assert.deepEqual(assignRoleBodySchema.parse({ role }), { role })
  }
  assert.equal(assignRoleBodySchema.safeParse({ role: "DELIVERY_PERSON" }).success, false)
  assert.equal(assignRoleBodySchema.safeParse({ role: "SUPER_ADMIN" }).success, false)
  assert.equal(assignRoleBodySchema.safeParse({}).success, false)
})

test("statusBodySchema requires a boolean isActive", () => {
  assert.deepEqual(statusBodySchema.parse({ isActive: true }), { isActive: true })
  assert.deepEqual(statusBodySchema.parse({ isActive: false }), { isActive: false })
  assert.equal(statusBodySchema.safeParse({ isActive: "false" }).success, false)
  assert.equal(statusBodySchema.safeParse({}).success, false)
})
