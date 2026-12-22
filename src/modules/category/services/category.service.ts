import { AppError } from "../../../lib/errors.ts"
import { requireRole } from "../../auth/services/role-authorization.ts"
import type { AuthenticatedUser } from "../../auth/types/auth.types.ts"
import {
  categoryRepository,
  type CategoryFilter,
  type CategoryRecord,
  type CategoryRepository,
} from "../models/category.model.ts"
import type { z } from "zod"
import type {
  createCategorySchema,
  updateCategorySchema,
} from "../validation/category.validation.ts"

export type CreateCategoryInput = z.infer<typeof createCategorySchema>
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>

export type CategoryPaginator = {
  page: number
  limit: number
  parentId?: "root" | string
}

function requireAdmin(caller: AuthenticatedUser | null): void {
  requireRole(caller?.role ?? null, ["ADMIN"])
}

async function assertAvailableName(
  repository: CategoryRepository,
  name: string,
  excludeId?: string,
): Promise<void> {
  const existing = await repository.findByName(name, excludeId)
  if (existing) {
    throw new AppError(
      409,
      "DUPLICATE_CATEGORY_NAME",
      "A category with this name already exists.",
    )
  }
}

async function assertAvailableSlug(
  repository: CategoryRepository,
  slug: string,
  excludeId?: string,
): Promise<void> {
  const existing = await repository.findBySlug(slug, excludeId)
  if (existing) {
    throw new AppError(
      409,
      "DUPLICATE_CATEGORY_SLUG",
      "A category with this slug already exists.",
    )
  }
}

async function assertValidParent(
  repository: CategoryRepository,
  parentId: string | null | undefined,
  targetId?: string,
): Promise<void> {
  if (!parentId) {
    return
  }

  if (targetId && parentId === targetId) {
    throw new AppError(
      400,
      "CATEGORY_CYCLE",
      "A category cannot be its own parent.",
    )
  }

  let currentId: string | null = parentId
  const visited = new Set<string>()
  while (currentId) {
    if (targetId && currentId === targetId) {
      throw new AppError(
        400,
        "CATEGORY_CYCLE",
        "This parent assignment would create a cycle.",
      )
    }
    if (visited.has(currentId)) {
      break
    }
    visited.add(currentId)

    const parent = await repository.findById(currentId)
    if (!parent || !parent.isActive) {
      throw new AppError(
        400,
        "INVALID_PARENT_CATEGORY",
        "Parent category must be an existing active category.",
      )
    }
    currentId = parent.parentId
  }
}

type CategoryListResult = {
  data: CategoryRecord[]
  pagination: {
    page: number
    limit: number
    totalItems: number
    totalPages: number
    hasNext: boolean
    hasPrevious: boolean
  }
}

async function listCategories(
  options: CategoryPaginator & { isActive?: boolean },
  repository: CategoryRepository,
): Promise<CategoryListResult> {
  const filter: CategoryFilter = {
    page: options.page,
    limit: options.limit,
  }
  if (options.isActive !== undefined) {
    filter.isActive = options.isActive
  }
  if (options.parentId) {
    filter.parentId = options.parentId
  }

  const { items, total } = await repository.findMany(filter)
  const totalPages = Math.ceil(total / options.limit)

  return {
    data: items,
    pagination: {
      page: options.page,
      limit: options.limit,
      totalItems: total,
      totalPages,
      hasNext: options.page < totalPages,
      hasPrevious: options.page > 1,
    },
  }
}

export async function listActiveCategories(
  options: CategoryPaginator,
  repository: CategoryRepository = categoryRepository,
): Promise<CategoryListResult> {
  return listCategories({ ...options, isActive: true }, repository)
}

export async function listCategoriesForAdmin(
  caller: AuthenticatedUser | null,
  options: CategoryPaginator,
  repository: CategoryRepository = categoryRepository,
): Promise<CategoryListResult> {
  requireAdmin(caller)
  return listCategories(options, repository)
}

export async function getActiveCategory(
  categoryId: string,
  repository: CategoryRepository = categoryRepository,
): Promise<CategoryRecord> {
  const category = await repository.findById(categoryId)
  if (!category || !category.isActive) {
    throw new AppError(404, "CATEGORY_NOT_FOUND", "Category not found.")
  }
  return category
}

export async function createCategory(
  caller: AuthenticatedUser | null,
  input: CreateCategoryInput,
  repository: CategoryRepository = categoryRepository,
): Promise<CategoryRecord> {
  requireAdmin(caller)

  await assertAvailableName(repository, input.name)
  await assertAvailableSlug(repository, input.slug)
  await assertValidParent(repository, input.parentId)

  return repository.create({
    name: input.name,
    slug: input.slug,
    parentId: input.parentId ?? null,
    imageKey: input.imageKey ?? null,
    sortOrder: input.sortOrder ?? 0,
  })
}

export async function updateCategory(
  caller: AuthenticatedUser | null,
  categoryId: string,
  input: UpdateCategoryInput,
  repository: CategoryRepository = categoryRepository,
): Promise<CategoryRecord> {
  requireAdmin(caller)

  const existing = await repository.findById(categoryId)
  if (!existing) {
    throw new AppError(404, "CATEGORY_NOT_FOUND", "Category not found.")
  }

  if (input.name !== undefined) {
    await assertAvailableName(repository, input.name, categoryId)
  }
  if (input.slug !== undefined) {
    await assertAvailableSlug(repository, input.slug, categoryId)
  }
  if (input.parentId !== undefined) {
    await assertValidParent(repository, input.parentId, categoryId)
  }

  const updated = await repository.update(categoryId, input)
  if (!updated) {
    throw new AppError(404, "CATEGORY_NOT_FOUND", "Category not found.")
  }
  return updated
}

export async function deleteCategory(
  caller: AuthenticatedUser | null,
  categoryId: string,
  repository: CategoryRepository = categoryRepository,
): Promise<void> {
  requireAdmin(caller)

  const existing = await repository.findById(categoryId)
  if (!existing || !existing.isActive) {
    throw new AppError(404, "CATEGORY_NOT_FOUND", "Category not found.")
  }

  const deactivated = await repository.deactivate(categoryId)
  if (!deactivated) {
    throw new AppError(404, "CATEGORY_NOT_FOUND", "Category not found.")
  }
}
