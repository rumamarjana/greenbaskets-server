import { Router } from "express"

import { getStoreOverviewHandler } from "../controllers/store-dashboard.controller.ts"

export const storeDashboardRouter = Router()

storeDashboardRouter.get("/overview", getStoreOverviewHandler)
