import type { Request, Response } from "express"

import {
  getAuthenticatedUser,
  webHeadersFromExpress,
} from "../../../lib/session.ts"
import { parseOrThrow } from "../../../lib/validation.ts"
import { createOrder } from "../services/order.service.ts"
import { createOrderSchema } from "../validation/order.validation.ts"

export async function createOrderHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const input = parseOrThrow(createOrderSchema, req.body)
  const caller = await getAuthenticatedUser(webHeadersFromExpress(req.headers))
  res.status(201).json({ data: await createOrder(caller, input) })
}
