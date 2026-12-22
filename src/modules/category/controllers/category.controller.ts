import type { Request, Response } from "express"

import {
  getAuthenticatedUser,
  webHeadersFromExpress,
} from "../../../lib/session.ts"
import { parseOrThrow } from "../../../lib/validation.ts"
import {
  createCategory,
  deleteCategory,
  getActiveCategory,
  listActiveCategories,
  listCategoriesForAdmin,
  updateCategory,
} from "../services/category.service.ts"
import {
  categoryIdSchema,
  createCategorySchema,
  listCategoriesQuerySchema,
  updateCategorySchema,
} from "../validation/category.validation.ts"

export async function listCategories(
  req: Request,
  res: Response,
): Promise<void> {
  const { includeInactive, ...query } = parseOrThrow(
    listCategoriesQuerySchema,
    req.query,
  )
  if (includeInactive) {
    const caller = await getAuthenticatedUser(webHeadersFromExpress(req.headers))
    res.json(await listCategoriesForAdmin(caller, query))
    return
  }
  res.json(await listActiveCategories(query))
}

export async function getCategory(req: Request, res: Response): Promise<void> {
  const { categoryId } = parseOrThrow(categoryIdSchema, req.params)
  res.json({ data: await getActiveCategory(categoryId) })
}

export async function createCategoryHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const input = parseOrThrow(createCategorySchema, req.body)
  const caller = await getAuthenticatedUser(webHeadersFromExpress(req.headers))
  const category = await createCategory(caller, input)
  res.status(201).json({ data: category })
}

export async function updateCategoryHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const { categoryId } = parseOrThrow(categoryIdSchema, req.params)
  const input = parseOrThrow(updateCategorySchema, req.body)
  const caller = await getAuthenticatedUser(webHeadersFromExpress(req.headers))
  const category = await updateCategory(caller, categoryId, input)
  res.json({ data: category })
}

export async function deleteCategoryHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const { categoryId } = parseOrThrow(categoryIdSchema, req.params)
  const caller = await getAuthenticatedUser(webHeadersFromExpress(req.headers))
  await deleteCategory(caller, categoryId)
  res.status(204).send()
}
