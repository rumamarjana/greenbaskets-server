import assert from "node:assert/strict"
import test from "node:test"

import { ObjectId } from "mongodb"

import { AppError } from "../../src/lib/errors.ts"
import {
  type CategoryCreateData,
  type CategoryFilter,
  type CategoryRecord,
  type CategoryRepository,
  type CategoryUpdateData,
} from "../../src/modules/category/models/category.model.ts"
import {
  createCategory,
  deleteCategory,
  getActiveCategory,
  listActiveCategories,
  listCategoriesForAdmin,
  updateCategory,
} from "../../src/modules/category/services/category.service.ts"
import {
  categoryIdSchema,
  createCategorySchema,
  listCategoriesQuerySchema,
  updateCategorySchema,
} from "../../src/modules/category/validation/category.validation.ts"
import type { AuthenticatedUser } from "../../src/modules/auth/types/auth.types.ts"

const admin: AuthenticatedUser = {
  id: "admin-1",
  name: "Admin",
  email: "admin@example.com",
  role: "ADMIN",
}
const manager: AuthenticatedUser = {
  id: "manager-1",
  name: "Manager",
  email: "manager@example.com",
  role: "STORE_MANAGER",
}

function createMemoryRepository(): CategoryRepository & {
  records: CategoryRecord[]
} {
  const records: CategoryRecord[] = []

  return {
    records,
    async ensureIndexes() {},
    async findMany(filter: CategoryFilter) {
      let items = records.filter((record) =>
        filter.isActive === undefined
          ? true
          : record.isActive === filter.isActive,
      )
      if (filter.parentId === "root") {
        items = items.filter((record) => record.parentId === null)
      } else if (filter.parentId) {
        items = items.filter((record) => record.parentId === filter.parentId)
      }
      const page = filter.page ?? 1
      const limit = filter.limit ?? 20
      return {
        items: items.slice((page - 1) * limit, page * limit),
        total: items.length,
      }
    },
    async findById(id) {
      return records.find((record) => record.id === id) ?? null
    },
    async findByName(name, excludeId) {
      return (
        records.find(
          (record) =>
            record.name.toLowerCase() === name.trim().toLowerCase() &&
            record.id !== excludeId,
        ) ?? null
      )
    },
    async findBySlug(slug, excludeId) {
      return (
        records.find((record) => record.slug === slug && record.id !== excludeId) ??
        null
      )
    },
    async create(data: CategoryCreateData) {
      const now = new Date().toISOString()
      const record: CategoryRecord = {
        id: new ObjectId().toHexString(),
        name: data.name,
        slug: data.slug,
        parentId: data.parentId,
        imageKey: data.imageKey,
        sortOrder: data.sortOrder,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      }
      records.push(record)
      return { ...record }
    },
    async update(id, data: CategoryUpdateData) {
      const target = records.find((record) => record.id === id)
      if (!target) return null
      Object.assign(target, data, { updatedAt: new Date().toISOString() })
      return { ...target }
    },
    async deactivate(id) {
      const target = records.find((record) => record.id === id)
      if (!target) return null
      target.isActive = false
      target.updatedAt = new Date().toISOString()
      return { ...target }
    },
  }
}

test("createCategory requires ADMIN and validates duplicates and parents", async () => {
  const repository = createMemoryRepository()
  const input = createCategorySchema.parse({
    name: "Fresh Produce",
    slug: "fresh-produce",
    sortOrder: 10,
  })

  await assert.rejects(
    () => createCategory(null, input, repository),
    (error: unknown) => error instanceof AppError && error.status === 401,
  )
  await assert.rejects(
    () => createCategory(manager, input, repository),
    (error: unknown) => error instanceof AppError && error.status === 403,
  )

  const created = await createCategory(admin, input, repository)
  assert.equal(created.name, "Fresh Produce")
  assert.equal(created.slug, "fresh-produce")
  assert.equal(created.isActive, true)
  assert.equal(created.parentId, null)
  assert.equal(created.sortOrder, 10)

  await assert.rejects(
    () =>
      createCategory(
        admin,
        createCategorySchema.parse({
          name: "fresh produce",
          slug: "fresh-produce-2",
        }),
        repository,
      ),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 409 &&
      error.code === "DUPLICATE_CATEGORY_NAME",
  )
  await assert.rejects(
    () =>
      createCategory(
        admin,
        createCategorySchema.parse({
          name: "Organic Fruits",
          slug: "fresh-produce",
        }),
        repository,
      ),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 409 &&
      error.code === "DUPLICATE_CATEGORY_SLUG",
  )
  await assert.rejects(
    () =>
      createCategory(
        admin,
        createCategorySchema.parse({
          name: "Organic Fruits",
          slug: "organic-fruits",
          parentId: new ObjectId().toHexString(),
        }),
        repository,
      ),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 400 &&
      error.code === "INVALID_PARENT_CATEGORY",
  )
})

test("listActiveCategories and getActiveCategory expose only active categories", async () => {
  const repository = createMemoryRepository()
  const parent = await createCategory(
    admin,
    createCategorySchema.parse({ name: "Fresh Produce", slug: "fresh-produce" }),
    repository,
  )
  await createCategory(
    admin,
    createCategorySchema.parse({
      name: "Dairy & Eggs",
      slug: "dairy-and-eggs",
      parentId: parent.id,
      sortOrder: 20,
    }),
    repository,
  )
  const inactive = await createCategory(
    admin,
    createCategorySchema.parse({ name: "Old Category", slug: "old-category" }),
    repository,
  )
  await deleteCategory(admin, inactive.id, repository)

  const list = await listActiveCategories({ page: 1, limit: 20 }, repository)
  assert.equal(list.data.length, 2)
  assert.equal(list.pagination.totalItems, 2)
  assert.equal(list.pagination.totalPages, 1)
  assert.equal(list.pagination.hasNext, false)
  assert.equal(list.pagination.hasPrevious, false)
  assert.equal(list.data.every((item) => item.isActive), true)

  const roots = await listActiveCategories(
    { page: 1, limit: 20, parentId: "root" },
    repository,
  )
  assert.equal(roots.data.length, 1)
  assert.equal(roots.data[0]?.id, parent.id)

  const children = await listActiveCategories(
    { page: 1, limit: 20, parentId: parent.id },
    repository,
  )
  assert.equal(children.data.length, 1)
  assert.equal(children.data[0]?.slug, "dairy-and-eggs")

  const adminList = await listCategoriesForAdmin(
    admin,
    { page: 1, limit: 20 },
    repository,
  )
  assert.equal(adminList.data.length, 3)
  await assert.rejects(
    () => listCategoriesForAdmin(manager, { page: 1, limit: 20 }, repository),
    (error: unknown) => error instanceof AppError && error.status === 403,
  )

  assert.equal((await getActiveCategory(parent.id, repository)).id, parent.id)
  await assert.rejects(
    () => getActiveCategory(inactive.id, repository),
    (error: unknown) => error instanceof AppError && error.status === 404,
  )
})

test("updateCategory enforces admin, duplicate checks, and cycle prevention", async () => {
  const repository = createMemoryRepository()
  const parent = await createCategory(
    admin,
    createCategorySchema.parse({ name: "Fresh Produce", slug: "fresh-produce" }),
    repository,
  )
  const child = await createCategory(
    admin,
    createCategorySchema.parse({
      name: "Dairy & Eggs",
      slug: "dairy-and-eggs",
      parentId: parent.id,
    }),
    repository,
  )

  await assert.rejects(
    () => updateCategory(manager, parent.id, { name: "Produce" }, repository),
    (error: unknown) => error instanceof AppError && error.status === 403,
  )
  await assert.rejects(
    () =>
      updateCategory(admin, parent.id, { name: "Dairy & Eggs" }, repository),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 409 &&
      error.code === "DUPLICATE_CATEGORY_NAME",
  )
  await assert.rejects(
    () => updateCategory(admin, parent.id, { parentId: parent.id }, repository),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 400 &&
      error.code === "CATEGORY_CYCLE",
  )
  await assert.rejects(
    () => updateCategory(admin, parent.id, { parentId: child.id }, repository),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 400 &&
      error.code === "CATEGORY_CYCLE",
  )

  const updated = await updateCategory(
    admin,
    child.id,
    { name: "Dairy & Eggs", sortOrder: 5, isActive: false },
    repository,
  )
  assert.equal(updated.sortOrder, 5)
  assert.equal(updated.isActive, false)
})

test("deleteCategory deactivates for admins only", async () => {
  const repository = createMemoryRepository()
  const category = await createCategory(
    admin,
    createCategorySchema.parse({ name: "Bakery", slug: "bakery" }),
    repository,
  )

  await assert.rejects(
    () => deleteCategory(manager, category.id, repository),
    (error: unknown) => error instanceof AppError && error.status === 403,
  )
  await deleteCategory(admin, category.id, repository)
  assert.equal(repository.records[0]?.isActive, false)
  await assert.rejects(
    () => deleteCategory(admin, category.id, repository),
    (error: unknown) => error instanceof AppError && error.status === 404,
  )
})

test("category validation schemas reject malformed input", () => {
  assert.equal(createCategorySchema.safeParse({ name: "A", slug: "a" }).success, false)
  assert.equal(
    createCategorySchema.safeParse({ name: "Fresh Produce", slug: "Fresh Produce" })
      .success,
    false,
  )
  assert.equal(
    createCategorySchema.safeParse({ name: "Fresh Produce", slug: "fresh-produce", sortOrder: -1 })
      .success,
    false,
  )
  assert.equal(updateCategorySchema.safeParse({}).success, false)
  assert.equal(
    categoryIdSchema.safeParse({ categoryId: "not-an-object-id" }).success,
    false,
  )
  assert.equal(
    listCategoriesQuerySchema.safeParse({ limit: "500" }).success,
    false,
  )
  assert.deepEqual(listCategoriesQuerySchema.parse({}), {
    page: 1,
    limit: 20,
    includeInactive: false,
  })
  assert.equal(
    listCategoriesQuerySchema.parse({ includeInactive: "true" }).includeInactive,
    true,
  )
})
