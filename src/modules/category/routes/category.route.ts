import { Router } from "express"

import {
  createCategoryHandler,
  deleteCategoryHandler,
  getCategory,
  listCategories,
  updateCategoryHandler,
} from "../controllers/category.controller.ts"

export const categoryRouter = Router()

categoryRouter.get("/", listCategories)
categoryRouter.get("/:categoryId", getCategory)
categoryRouter.post("/", createCategoryHandler)
categoryRouter.patch("/:categoryId", updateCategoryHandler)
categoryRouter.delete("/:categoryId", deleteCategoryHandler)
