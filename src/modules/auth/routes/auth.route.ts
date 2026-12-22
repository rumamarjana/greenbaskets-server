import { Router } from "express"

import {
  getDashboardAccess,
  getStoreManagers,
  getUsers,
  updateStoreManagerStatus,
  updateUserRole,
} from "../controllers/auth.controller.ts"

export const authRouter = Router()

authRouter.get("/dashboard", getDashboardAccess)
authRouter.get("/users", getUsers)
authRouter.get("/store-managers", getStoreManagers)
authRouter.patch("/users/:userId/role", updateUserRole)
authRouter.patch("/users/:userId/status", updateStoreManagerStatus)
