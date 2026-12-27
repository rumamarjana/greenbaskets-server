import { Router } from "express"

import {
  getDashboardAccess,
  getOwnProfileHandler,
  getStoreManagers,
  getUsers,
  updateOwnProfileHandler,
  updateStoreManagerStatus,
  updateUserRole,
} from "../controllers/auth.controller.ts"

export const authRouter = Router()

authRouter.get("/me", getOwnProfileHandler)
authRouter.patch("/me", updateOwnProfileHandler)
authRouter.get("/dashboard", getDashboardAccess)
authRouter.get("/users", getUsers)
authRouter.get("/store-managers", getStoreManagers)
authRouter.patch("/users/:userId/role", updateUserRole)
authRouter.patch("/users/:userId/status", updateStoreManagerStatus)
