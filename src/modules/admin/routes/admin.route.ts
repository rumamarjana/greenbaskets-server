import { Router } from "express"

import { getAdminOverviewHandler } from "../controllers/admin.controller.ts"

export const adminRouter = Router()

adminRouter.get(["/overview", "/dashboard/overview"], getAdminOverviewHandler)
