import { Router } from "express"

import {
  createOrderHandler,
  getOrderHandler,
} from "../controllers/order.controller.ts"

export const orderRouter = Router()

orderRouter.post("/", createOrderHandler)
orderRouter.get("/:orderId", getOrderHandler)
