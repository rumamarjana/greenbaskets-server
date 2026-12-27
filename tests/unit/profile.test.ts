import assert from "node:assert/strict"
import test from "node:test"

import type { AuthenticatedUser } from "../../src/modules/auth/types/auth.types.ts"
import type {
  ProfileRecord,
  ProfileRepository,
  UserProfile,
} from "../../src/modules/auth/types/profile.types.ts"

process.env.MONGODB_URI =
  "mongodb://127.0.0.1:27017/greenbasket_profile_unit_test?serverSelectionTimeoutMS=100"

const { AppError } = await import("../../src/lib/errors.ts")
const { parseOrThrow } = await import("../../src/lib/validation.ts")
const { getOwnProfile, updateOwnProfile } = await import(
  "../../src/modules/auth/services/profile.service.ts"
)
const {
  emptyRequestSchema,
  updateOwnProfileSchema,
} = await import("../../src/modules/auth/validation/auth.validation.ts")

function makeRecord(overrides: Partial<ProfileRecord> = {}): ProfileRecord {
  return {
    id: "507f1f77bcf86cd799439001",
    name: "Alex Rivera",
    email: "alex@example.com",
    photoUrl: "https://example.com/alex.png",
    role: "CUSTOMER",
    isActive: true,
    createdAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  }
}

function stubRepository(record: ProfileRecord) {
  const updates: Array<Record<string, unknown>> = []
  const repository: ProfileRepository = {
    findById: async () => record,
    findByEmail: async () => null,
    update: async (_userId, fields) => {
      updates.push(fields)
      if (fields.name !== undefined) record.name = fields.name
      if (fields.email !== undefined) record.email = fields.email
      if (fields.photoUrl !== undefined) record.photoUrl = fields.photoUrl
      return record
    },
  }
  return { repository, updates }
}

const depsBase = {
  stores: {
    find: (() => ({ toArray: async () => [] })) as unknown as Parameters<
      typeof getOwnProfile
    >[1]["stores"],
  },
  orders: {
    countDocuments: (async () => 3) as unknown as Parameters<
      typeof getOwnProfile
    >[1]["orders"]["countDocuments"],
  },
}

function caller(role: AuthenticatedUser["role"]): AuthenticatedUser {
  return {
    id: "507f1f77bcf86cd799439001",
    name: "Alex Rivera",
    email: "alex@example.com",
    role,
  }
}

test("updateOwnProfileSchema validates safe fields and rejects authoritative fields", () => {
  assert.deepEqual(
    parseOrThrow(updateOwnProfileSchema, {
      name: " Alex Rivera ",
      email: "New@Example.com",
      photoUrl: "https://example.com/new.png",
    }),
    {
      name: "Alex Rivera",
      email: "new@example.com",
      photoUrl: "https://example.com/new.png",
    },
  )
  assert.deepEqual(
    parseOrThrow(updateOwnProfileSchema, { photoUrl: null }),
    { photoUrl: null },
  )
  assert.equal(
    updateOwnProfileSchema.safeParse({}).success,
    false,
  )
  assert.equal(
    updateOwnProfileSchema.safeParse({ role: "ADMIN" }).success,
    false,
  )
  assert.equal(
    updateOwnProfileSchema.safeParse({ isActive: false }).success,
    false,
  )
  assert.equal(
    updateOwnProfileSchema.safeParse({ photoUrl: "javascript:alert(1)" }).success,
    false,
  )
  assert.equal(emptyRequestSchema.safeParse({ anything: 1 }).success, false)
})

test("getOwnProfile enforces role authorization and returns role-specific details", async () => {
  const record = makeRecord()
  const { repository } = stubRepository(record)

  await assert.rejects(
    getOwnProfile(null, { profileRepository: repository, ...depsBase }),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 401 &&
      error.code === "UNAUTHORIZED",
  )
  await assert.rejects(
    getOwnProfile(caller("DELIVERY_PERSON"), {
      profileRepository: repository,
      ...depsBase,
    }),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 403 &&
      error.code === "FORBIDDEN",
  )

  const customer = await getOwnProfile(caller("CUSTOMER"), {
    profileRepository: repository,
    ...depsBase,
  })
  assert.deepEqual(customer.roleDetails, {
    roleLabel: "Customer",
    dashboardPath: "/dashboard/customer",
    totalOrders: 3,
  })

  const admin = await getOwnProfile(
    caller("ADMIN"),
    {
      profileRepository: stubRepository(makeRecord({ role: "ADMIN" }))
        .repository,
      ...depsBase,
    },
  )
  assert.deepEqual(admin.roleDetails, {
    roleLabel: "Platform Administrator",
    dashboardPath: "/dashboard/admin",
    scope: "platform",
  })

  const storesWithOne = {
    find: (() => ({
      toArray: async () => [
        { _id: "store-1", ownerId: record.id, name: "Green Valley", status: "active" },
      ],
    })) as unknown as Parameters<typeof getOwnProfile>[1]["stores"],
  }
  const manager = await getOwnProfile(caller("STORE_MANAGER"), {
    profileRepository: stubRepository(makeRecord({ role: "STORE_MANAGER" }))
      .repository,
    stores: storesWithOne,
    orders: depsBase.orders,
  })
  assert.deepEqual(manager.roleDetails, {
    roleLabel: "Store Manager",
    dashboardPath: "/dashboard/store-manager",
    store: { id: "store-1", name: "Green Valley", status: "active" },
  })
})

test("updateOwnProfile updates safe fields and guards email uniqueness", async () => {
  const record = makeRecord()
  const { repository, updates } = stubRepository(record)
  const deps = { profileRepository: repository, ...depsBase }

  const updated = await updateOwnProfile(
    caller("CUSTOMER"),
    { name: "Alex Green", email: "alex.green@example.com", photoUrl: null },
    deps,
  )
  assert.equal(updated.name, "Alex Green")
  assert.equal(updated.email, "alex.green@example.com")
  assert.equal(updated.photoUrl, null)
  assert.equal(updates.length, 1)

  const conflictRepo: ProfileRepository = {
    ...repository,
    findByEmail: async () => makeRecord({ id: "other-user" }),
  }
  await assert.rejects(
    updateOwnProfile(caller("CUSTOMER"), { email: "taken@example.com" }, {
      ...deps,
      profileRepository: conflictRepo,
    }),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 409 &&
      error.code === "EMAIL_IN_USE",
  )
})

test("updateOwnProfile wraps unexpected persistence failures", async () => {
  const repo: ProfileRepository = {
    findById: async () => makeRecord(),
    findByEmail: async () => null,
    update: async () => {
      throw new Error("secret database details")
    },
  }
  await assert.rejects(
    updateOwnProfile(caller("ADMIN"), { name: "New Name" }, {
      profileRepository: repo,
      ...depsBase,
    }),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 500 &&
      error.code === "PROFILE_UPDATE_FAILED" &&
      !error.message.includes("secret"),
  )
})
