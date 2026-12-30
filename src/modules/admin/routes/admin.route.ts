import { Router } from "express"

import {
  getAdminOverviewHandler,
  getAdminTransactionsHandler,
} from "../controllers/admin.controller.ts"

export const adminRouter = Router()

adminRouter.get(["/overview", "/dashboard/overview"], getAdminOverviewHandler)
adminRouter.get("/transactions", getAdminTransactionsHandler)
