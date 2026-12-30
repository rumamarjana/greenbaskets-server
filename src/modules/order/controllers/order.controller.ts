import type { Request, Response } from "express"

import {
  getAuthenticatedUser,
  webHeadersFromExpress,
} from "../../../lib/session.ts"
import { parseOrThrow } from "../../../lib/validation.ts"
import { getManagerAssignedStoreId } from "../../auth/services/store-assignment.service.ts"
import {
  createOrder,
  getCustomerOrders,
  getManagerOrder,
  getManagerOrders,
  getOrder,
  updateManagerOrderStatus,
} from "../services/order.service.ts"
import {
  createOrderSchema,
  managerQuerySchema,
  orderParamsSchema,
  updateOrderStatusSchema,
} from "../validation/order.validation.ts"

export async function createOrderHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const input = parseOrThrow(createOrderSchema, req.body)
  const caller = await getAuthenticatedUser(webHeadersFromExpress(req.headers))
  res.status(201).json({ data: await createOrder(caller, input) })
}

export async function getCustomerOrdersHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const caller = await getAuthenticatedUser(webHeadersFromExpress(req.headers))
  res.json({ data: await getCustomerOrders(caller) })
}

export async function getOrderHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const params = parseOrThrow(orderParamsSchema, req.params)
  const caller = await getAuthenticatedUser(webHeadersFromExpress(req.headers))
  res.json({ data: await getOrder(caller, params.orderId) })
}

export async function getManagerOrdersHandler(
  req: Request,
  res: Response,
): Promise<void> {
  parseOrThrow(managerQuerySchema, req.query)
  const caller = await getAuthenticatedUser(webHeadersFromExpress(req.headers))
  const assignedStoreId = caller
    ? await getManagerAssignedStoreId(caller.id)
    : null
  res.json({ data: await getManagerOrders(caller, { assignedStoreId }) })
}

export async function getManagerOrderHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const params = parseOrThrow(orderParamsSchema, req.params)
  parseOrThrow(managerQuerySchema, req.query)
  const caller = await getAuthenticatedUser(webHeadersFromExpress(req.headers))
  const assignedStoreId = caller
    ? await getManagerAssignedStoreId(caller.id)
    : null
  res.json({
    data: await getManagerOrder(caller, params.orderId, { assignedStoreId }),
  })
}

export async function updateManagerOrderStatusHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const params = parseOrThrow(orderParamsSchema, req.params)
  const input = parseOrThrow(updateOrderStatusSchema, req.body)
  parseOrThrow(managerQuerySchema, req.query)
  const caller = await getAuthenticatedUser(webHeadersFromExpress(req.headers))
  const assignedStoreId = caller
    ? await getManagerAssignedStoreId(caller.id)
    : null
  res.json({
    data: await updateManagerOrderStatus(caller, params.orderId, input, {
      assignedStoreId,
    }),
  })
}
