import { Router } from "express"

import { createOrderHandler } from "../controllers/order.controller.ts"

export const orderRouter = Router()

orderRouter.post("/", createOrderHandler)
