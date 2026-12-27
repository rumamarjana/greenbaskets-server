import type { Request, Response } from "express"

import {
  getAuthenticatedUser,
  webHeadersFromExpress,
} from "../../../lib/session.ts"
import { parseOrThrow } from "../../../lib/validation.ts"
import {
  createOrder,
  getCustomerOrders,
  getOrder,
} from "../services/order.service.ts"
import {
  createOrderSchema,
  orderParamsSchema,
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
