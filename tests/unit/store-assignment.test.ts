import assert from "node:assert/strict"
import test from "node:test"

import { ObjectId } from "mongodb"

import { AppError } from "../../src/lib/errors.ts"
import { parseOrThrow } from "../../src/lib/validation.ts"
import { assignRoleBodySchema, assignStoreBodySchema } from "../../src/modules/auth/validation/auth.validation.ts"
import type { AuthenticatedUser } from "../../src/modules/auth/types/auth.types.ts"
import type {
  ManagerAssignmentRecord,
  ManagerStoreAssignment,
  StoreAssignmentRecord,
  StoreAssignmentRepository,
  StoreOption,
} from "../../src/modules/auth/types/store-assignment.types.ts"
import {
  assignManagerStore,
  getManagerAssignedStoreId,
  listAssignableStores,
} from "../../src/modules/auth/services/store-assignment.service.ts"
import { getManagerOrders } from "../../src/modules/order/services/order.service.ts"
import type { OrderRepository } from "../../src/modules/order/models/order.model.ts"
import type { OrderRecord } from "../../src/modules/order/types/order.types.ts"

const admin: AuthenticatedUser = {
  id: "admin-1",
  name: "Admin",
  email: "admin@example.com",
  role: "ADMIN",
}
const manager: AuthenticatedUser = {
  id: "manager-1",
  name: "Manager One",
  email: "manager1@example.com",
  role: "STORE_MANAGER",
}
const customer: AuthenticatedUser = {
  id: "customer-1",
  name: "Customer",
  email: "customer@example.com",
  role: "CUSTOMER",
}

const STORE_A = new ObjectId().toHexString()
const STORE_B = new ObjectId().toHexString()

function createMemoryRepository(): StoreAssignmentRepository & {
  users: ManagerAssignmentRecord[]
  stores: StoreAssignmentRecord[]
  writes: string[]
} {
  const users: ManagerAssignmentRecord[] = [
    {
      id: "manager-1",
      name: "Manager One",
      role: "STORE_MANAGER",
      isActive: true,
      assignedStoreId: null,
    },
    {
      id: "manager-2",
      name: "Manager Two",
      role: "STORE_MANAGER",
      isActive: true,
      assignedStoreId: STORE_B,
    },
    {
      id: "customer-1",
      name: "Customer",
      role: "CUSTOMER",
      isActive: true,
      assignedStoreId: null,
    },
  ]
  const stores: StoreAssignmentRecord[] = [
    { id: STORE_A, name: "Fresh Mart", status: "active", ownerId: "manager-1" },
    { id: STORE_B, name: "Daily Grocery", status: "active", ownerId: "manager-2" },
    { id: new ObjectId().toHexString(), name: "Green Shop", status: "active", ownerId: null },
  ]
  const writes: string[] = []

  const same = (a: string | null | undefined, b: string | null | undefined) =>
    Boolean(a && b && String(a) === String(b))

  return {
    users,
    stores,
    writes,
    async findUser(userId) {
      return users.find((user) => user.id === userId) ?? null
    },
    async findStore(storeId) {
      return stores.find((store) => store.id === storeId) ?? null
    },
    async listStores(): Promise<StoreOption[]> {
      return stores.map(({ id, name, status }) => ({ id, name, status }))
    },
    async listManagers() {
      return users.filter((user) => user.role === "STORE_MANAGER")
    },
    async setUserAssignedStoreId(userId, storeId) {
      const user = users.find((entry) => entry.id === userId)
      if (user) {
        user.assignedStoreId = storeId === null ? null : String(storeId)
      }
      writes.push(`user:${userId}:${String(storeId)}`)
    },
    async setStoreOwner(storeId, ownerId) {
      const store = stores.find((entry) => entry.id === String(storeId))
      if (store) {
        store.ownerId = ownerId === null ? null : String(ownerId)
      }
      writes.push(`store:${String(storeId)}:${String(ownerId)}`)
    },
    async clearStoresOwnedBy(userId, keepStoreId) {
      for (const store of stores) {
        if (
          same(store.ownerId, userId) &&
          !same(store.id, keepStoreId === null || keepStoreId === undefined ? null : String(keepStoreId))
        ) {
          store.ownerId = null
          writes.push(`store:${store.id}:clear`)
        }
      }
    },
  }
}

test("assignStoreBodySchema accepts only a valid ObjectId or null", () => {
  assert.deepEqual(parseOrThrow(assignStoreBodySchema, { storeId: STORE_A }), {
    storeId: STORE_A,
  })
  assert.deepEqual(parseOrThrow(assignStoreBodySchema, { storeId: null }), {
    storeId: null,
  })
  assert.equal(assignStoreBodySchema.safeParse({ storeId: "not-an-id" }).success, false)
  assert.equal(assignStoreBodySchema.safeParse({ storeId: STORE_A, role: "ADMIN" }).success, false)
  assert.equal(assignRoleBodySchema.safeParse({ role: "STORE_MANAGER" }).success, true)
})

test("listAssignableStores is restricted to admins", async () => {
  const repository = createMemoryRepository()
  const stores = await listAssignableStores(admin, { repository })
  assert.equal(stores.length, 3)
  assert.deepEqual(
    stores.map((store) => store.name),
    ["Fresh Mart", "Daily Grocery", "Green Shop"],
  )

  await assert.rejects(
    () => listAssignableStores(customer, { repository }),
    (error: unknown) => error instanceof AppError && error.status === 403,
  )
  await assert.rejects(
    () => listAssignableStores(null, { repository }),
    (error: unknown) => error instanceof AppError && error.status === 401,
  )
})

test("assignManagerStore persists assignedStoreId and syncs store ownership", async () => {
  const repository = createMemoryRepository()
  const freeStore = repository.stores[2]!

  const initial = await getManagerAssignedStoreId("manager-1", { repository })
  assert.equal(initial, null)

  const assigned: ManagerStoreAssignment = await assignManagerStore(
    admin,
    "manager-1",
    freeStore.id,
    { repository },
  )
  assert.equal(assigned.assignedStoreId, freeStore.id)
  assert.equal(assigned.assignedStoreName, "Green Shop")
  assert.equal(repository.users[0]?.assignedStoreId, freeStore.id)
  assert.equal(repository.stores[0]?.ownerId, null)
  assert.equal(repository.stores[2]?.ownerId, "manager-1")
  assert.equal(await getManagerAssignedStoreId("manager-1", { repository }), freeStore.id)

  const changed = await assignManagerStore(admin, "manager-1", STORE_A, {
    repository,
  })
  assert.equal(changed.assignedStoreId, STORE_A)
  assert.equal(repository.users[0]?.assignedStoreId, STORE_A)
  assert.equal(repository.stores[0]?.ownerId, "manager-1")
  assert.equal(repository.stores[2]?.ownerId, null)

  const unassigned = await assignManagerStore(admin, "manager-1", null, {
    repository,
  })
  assert.equal(unassigned.assignedStoreId, null)
  assert.equal(repository.users[0]?.assignedStoreId, null)
  assert.equal(repository.stores[0]?.ownerId, null)
})

test("assignManagerStore enforces admin role, target role, store existence, and conflicts", async () => {
  const repository = createMemoryRepository()

  await assert.rejects(
    () => assignManagerStore(manager, "manager-1", STORE_A, { repository }),
    (error: unknown) => error instanceof AppError && error.status === 403,
  )
  await assert.rejects(
    () => assignManagerStore(null, "manager-1", STORE_A, { repository }),
    (error: unknown) => error instanceof AppError && error.status === 401,
  )
  await assert.rejects(
    () => assignManagerStore(admin, "customer-1", STORE_A, { repository }),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 400 &&
      error.code === "INVALID_TARGET",
  )
  await assert.rejects(
    () => assignManagerStore(admin, "missing-user", STORE_A, { repository }),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 404 &&
      error.code === "USER_NOT_FOUND",
  )
  await assert.rejects(
    () => assignManagerStore(admin, "manager-1", new ObjectId().toHexString(), { repository }),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 404 &&
      error.code === "STORE_NOT_FOUND",
  )
  await assert.rejects(
    () => assignManagerStore(admin, "manager-1", STORE_B, { repository }),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 409 &&
      error.code === "STORE_ALREADY_ASSIGNED",
  )

  assert.equal(repository.users[0]?.assignedStoreId, null)
  assert.equal(repository.stores[0]?.ownerId, "manager-1")
})

test("assignedStoreId from the user record authoritatively scopes manager order reads", async () => {
  const order: OrderRecord = {
    id: "order-1",
    storeId: STORE_B,
    userId: "customer-1",
    orderStatus: "pending",
    paymentStatus: "unpaid",
    items: [],
    pricing: { total: "100.00", currency: "BDT" },
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  } as unknown as OrderRecord
  const orderRepository: OrderRepository = {
    ensureIndexes: async () => {},
    create: async (created) => created,
    findById: async (orderId) => (orderId === order.id ? order : null),
    findByUserId: async () => [order],
    findByStoreId: async (storeId) => (storeId === STORE_B ? [order] : []),
    updatePaymentStatus: async () => false,
    updateOrderStatus: async () => order,
  }
  const stores = {
    find: (filter: Record<string, unknown>) => ({
      toArray: async () => {
        const assigned = (filter._id as { $in: string[] } | undefined)?.$in
        if (assigned) {
          return [{ _id: new ObjectId(STORE_B), ownerId: "manager-1", deletedAt: null }]
        }
        return [{ _id: new ObjectId(STORE_A), ownerId: "manager-1", deletedAt: null }]
      },
    }),
  } as unknown as Parameters<typeof getManagerOrders>[1]["stores"]

  const orders = await getManagerOrders(manager, {
    orderRepository,
    stores,
    assignedStoreId: STORE_B,
  })
  assert.equal(orders.length, 1)
  assert.equal(orders[0]?.storeId, STORE_B)
})
