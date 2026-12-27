import { Router } from "express"

import {
  createOrderHandler,
  getCustomerOrdersHandler,
  getOrderHandler,
} from "../controllers/order.controller.ts"
// import { orderRepository } from "../models/order.model.ts"

export const orderRouter = Router()


orderRouter.post("/", createOrderHandler)
orderRouter.get("/", getCustomerOrdersHandler)
orderRouter.get("/:orderId", getOrderHandler)


