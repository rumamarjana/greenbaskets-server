import { Router } from "express"

import {
  createOrderHandler,
  getCustomerOrdersHandler,
  getManagerOrderHandler,
  getManagerOrdersHandler,
  getOrderHandler,
  updateManagerOrderStatusHandler,
} from "../controllers/order.controller.ts"
// import { orderRepository } from "../models/order.model.ts"

export const orderRouter = Router()


orderRouter.post("/", createOrderHandler)
orderRouter.get("/", getCustomerOrdersHandler)
orderRouter.get("/manager", getManagerOrdersHandler)
orderRouter.get("/manager/:orderId", getManagerOrderHandler)
orderRouter.patch("/manager/:orderId/status", updateManagerOrderStatusHandler)
orderRouter.get("/:orderId", getOrderHandler)


