import assert from "node:assert/strict"
import test from "node:test"

import { AppError } from "../../src/lib/errors.ts"
import { resolveDashboardAccess } from "../../src/modules/auth/services/auth.service.ts"
import { requireRole } from "../../src/modules/auth/services/role-authorization.ts"
import {
  assignUserRole,
  listStoreManagers,
  listUsers,
  setStoreManagerActive,
} from "../../src/modules/auth/services/user-role.service.ts"
import {
  getAllowedRolesForDashboardPath,
  getCanonicalDashboardPath,
  normalizeSessionRole,
  type AuthenticatedUser,
  type UserRole,
  type UserRoleRecord,
  type UserRoleRepository,
} from "../../src/modules/auth/types/auth.types.ts"

const admin: AuthenticatedUser = {
  id: "admin-1",
  name: "Admin",
  email: "admin@example.com",
  role: "ADMIN",
}
const storeManager: AuthenticatedUser = {
  id: "manager-1",
  name: "Manager",
  email: "manager@example.com",
  role: "STORE_MANAGER",
}
const customer: AuthenticatedUser = {
  id: "customer-1",
  name: "Customer",
  email: "customer@example.com",
  role: "CUSTOMER",
}

function createMemoryRepository(): UserRoleRepository & { records: UserRoleRecord[]; revokedSessions: string[] } {
  const records: UserRoleRecord[] = [
    {
      id: "user-1",
      name: "Alice",
      email: "alice@example.com",
      role: "CUSTOMER",
      isActive: true,
      createdAt: "2026-01-01T00:00:00.000Z",
    },
    {
      id: "user-2",
      name: "Bob",
      email: "bob@example.com",
      role: "STORE_MANAGER",
      isActive: true,
      createdAt: "2026-01-02T00:00:00.000Z",
    },
    {
      id: "user-3",
      name: "Cara",
      email: "cara@example.com",
      role: "STORE_MANAGER",
      isActive: false,
      createdAt: "2026-01-03T00:00:00.000Z",
    },
  ]
  const revokedSessions: string[] = []

  return {
    records,
    revokedSessions,
    async listUsers() {
      return records.map((record) => ({ ...record }))
    },
    async listStoreManagers() {
      return records
        .filter((record) => record.role === "STORE_MANAGER")
        .map((record) => ({ ...record }))
    },
    async findUserById(userId) {
      return records.find((record) => record.id === userId) ?? null
    },
    async updateUserRole(userId, role) {
      const target = records.find((record) => record.id === userId)
      if (!target) return null
      target.role = role
      return { ...target }
    },
    async setStoreManagerActive(userId, isActive) {
      const target = records.find(
        (record) => record.id === userId && record.role === "STORE_MANAGER",
      )
      if (!target) return null
      target.isActive = isActive
      if (!isActive) revokedSessions.push(userId)
      return { ...target }
    },
  }
}

test("normalizeSessionRole maps supported role spellings", () => {
  assert.equal(normalizeSessionRole("ADMIN"), "ADMIN")
  assert.equal(normalizeSessionRole("admin"), "ADMIN")
  assert.equal(normalizeSessionRole("STORE_MANAGER"), "STORE_MANAGER")
  assert.equal(normalizeSessionRole("storeManager"), "STORE_MANAGER")
  assert.equal(normalizeSessionRole("CUSTOMER"), "CUSTOMER")
  assert.equal(normalizeSessionRole("customer"), "CUSTOMER")
  assert.equal(normalizeSessionRole("DELIVERY_PERSON"), "DELIVERY_PERSON")
  assert.equal(normalizeSessionRole("UNKNOWN"), null)
  assert.equal(normalizeSessionRole(null), null)
})

test("canonical dashboard paths match the role mapping", () => {
  assert.equal(getCanonicalDashboardPath("ADMIN"), "/dashboard/admin")
  assert.equal(getCanonicalDashboardPath("STORE_MANAGER"), "/dashboard/store-manager")
  assert.equal(getCanonicalDashboardPath("CUSTOMER"), "/dashboard/customer")
  assert.equal(getCanonicalDashboardPath("DELIVERY_PERSON"), "/dashboard/customer")
})

test("dashboard path authorization resolves base and nested routes", () => {
  assert.deepEqual(getAllowedRolesForDashboardPath("/dashboard/admin"), ["ADMIN"])
  assert.deepEqual(getAllowedRolesForDashboardPath("/dashboard/admin/store-managers"), ["ADMIN"])
  assert.deepEqual(getAllowedRolesForDashboardPath("/dashboard/store-manager/my-store"), ["STORE_MANAGER"])
  assert.deepEqual(getAllowedRolesForDashboardPath("/customer/my-orders"), [
    "CUSTOMER",
    "DELIVERY_PERSON",
  ])
  assert.equal(getAllowedRolesForDashboardPath("/unknown"), null)
})

test("requireRole enforces authentication and authorization", () => {
  assert.equal(requireRole("ADMIN", ["ADMIN"]), "ADMIN")
  assert.throws(
    () => requireRole(null, ["ADMIN"]),
    (error: unknown) => error instanceof AppError && error.status === 401 && error.code === "UNAUTHORIZED",
  )
  assert.throws(
    () => requireRole("CUSTOMER", ["ADMIN"]),
    (error: unknown) => error instanceof AppError && error.status === 403 && error.code === "FORBIDDEN",
  )
})

test("resolveDashboardAccess derives the path from the session and blocks mismatches", () => {
  assert.deepEqual(resolveDashboardAccess(admin), {
    role: "ADMIN",
    dashboardPath: "/dashboard/admin",
  })
  assert.deepEqual(resolveDashboardAccess(storeManager, "/dashboard/store-manager"), {
    role: "STORE_MANAGER",
    dashboardPath: "/dashboard/store-manager",
  })
  assert.throws(
    () => resolveDashboardAccess(customer, "/dashboard/admin"),
    (error: unknown) => error instanceof AppError && error.status === 403,
  )
  assert.throws(
    () => resolveDashboardAccess(null),
    (error: unknown) => error instanceof AppError && error.status === 401,
  )
  assert.throws(
    () => resolveDashboardAccess(customer, "/not-a-dashboard"),
    (error: unknown) => error instanceof AppError && error.status === 400,
  )
})

test("listUsers is restricted to admins", async () => {
  const repository = createMemoryRepository()
  const users = await listUsers(admin, repository)
  assert.equal(users.length, 3)
  await assert.rejects(
    () => listUsers(customer, repository),
    (error: unknown) => error instanceof AppError && error.status === 403,
  )
  await assert.rejects(
    () => listUsers(null, repository),
    (error: unknown) => error instanceof AppError && error.status === 401,
  )
})

test("assignUserRole is admin-only and updates existing users", async () => {
  const repository = createMemoryRepository()
  const updated = await assignUserRole(admin, "user-1", "STORE_MANAGER", repository)
  assert.equal(updated.role, "STORE_MANAGER")
  assert.equal(repository.records[0]?.role, "STORE_MANAGER")

  await assert.rejects(
    () => assignUserRole(storeManager, "user-2", "ADMIN", repository),
    (error: unknown) => error instanceof AppError && error.status === 403,
  )
  await assert.rejects(
    () => assignUserRole(admin, "missing-user", "ADMIN" as UserRole, repository),
    (error: unknown) => error instanceof AppError && error.status === 404,
  )
})

test("listStoreManagers returns only store managers and requires admin", async () => {
  const repository = createMemoryRepository()
  const managers = await listStoreManagers(admin, repository)
  assert.equal(managers.length, 2)
  assert.equal(
    managers.every((manager) => manager.role === "STORE_MANAGER"),
    true,
  )
  await assert.rejects(
    () => listStoreManagers(storeManager, repository),
    (error: unknown) => error instanceof AppError && error.status === 403,
  )
})

test("setStoreManagerActive is admin-only and rejects invalid targets", async () => {
  const repository = createMemoryRepository()

  const deactivated = await setStoreManagerActive(admin, "user-2", false, repository)
  assert.equal(deactivated.isActive, false)
  assert.deepEqual(repository.revokedSessions, ["user-2"])

  const reactivated = await setStoreManagerActive(admin, "user-2", true, repository)
  assert.equal(reactivated.isActive, true)

  await assert.rejects(
    () => setStoreManagerActive(admin, "user-1", false, repository),
    (error: unknown) => error instanceof AppError && error.status === 400 && error.code === "INVALID_TARGET",
  )
  await assert.rejects(
    () => setStoreManagerActive(admin, "user-2", true, repository),
    (error: unknown) => error instanceof AppError && error.status === 409,
  )
  await assert.rejects(
    () => setStoreManagerActive(customer, "user-2", false, repository),
    (error: unknown) => error instanceof AppError && error.status === 403,
  )
  await assert.rejects(
    () => setStoreManagerActive(admin, "missing-user", false, repository),
    (error: unknown) => error instanceof AppError && error.status === 404,
  )
})
