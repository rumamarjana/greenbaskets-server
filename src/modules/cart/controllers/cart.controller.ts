import type { Request, Response } from "express"

import {
  getAuthenticatedUser,
  webHeadersFromExpress,
} from "../../../lib/session.ts"
import { parseOrThrow } from "../../../lib/validation.ts"
import {
  addCartItem,
  clearCart,
  createCart,
  getCart,
  getCartQuote,
  removeCartItem,
  updateCartItem,
} from "../services/cart.service.ts"
import {
  addCartItemSchema,
  createCartSchema,
  productIdParamSchema,
  updateCartItemSchema,
} from "../validation/cart.validation.ts"

function callerFromRequest(req: Request) {
  return getAuthenticatedUser(webHeadersFromExpress(req.headers))
}

export async function getCartHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const caller = await callerFromRequest(req)
  res.json({ data: await getCart(caller) })
}

export async function getCartQuoteHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const caller = await callerFromRequest(req)
  res.json({ data: await getCartQuote(caller) })
}

export async function createCartHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const input = parseOrThrow(createCartSchema, req.body)
  const caller = await callerFromRequest(req)
  res.status(201).json({ data: await createCart(caller, input) })
}

export async function addCartItemHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const input = parseOrThrow(addCartItemSchema, req.body)
  const caller = await callerFromRequest(req)
  res.json({ data: await addCartItem(caller, input) })
}

export async function updateCartItemHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const { productId } = parseOrThrow(productIdParamSchema, req.params)
  const input = parseOrThrow(updateCartItemSchema, req.body)
  const caller = await callerFromRequest(req)
  res.json({ data: await updateCartItem(caller, productId, input) })
}

export async function removeCartItemHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const { productId } = parseOrThrow(productIdParamSchema, req.params)
  const caller = await callerFromRequest(req)
  res.json({ data: await removeCartItem(caller, productId) })
}

export async function clearCartHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const caller = await callerFromRequest(req)
  await clearCart(caller)
  res.status(204).send()
}
