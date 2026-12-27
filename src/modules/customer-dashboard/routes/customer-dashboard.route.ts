import { Router } from "express"

import { getCustomerOverviewHandler } from "../controllers/customer-dashboard.controller.ts"

export const customerDashboardRouter = Router()

customerDashboardRouter.get("/overview", getCustomerOverviewHandler)
