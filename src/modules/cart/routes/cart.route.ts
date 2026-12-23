import { Router } from "express"

import {
  addCartItemHandler,
  clearCartHandler,
  createCartHandler,
  getCartHandler,
  getCartQuoteHandler,
  removeCartItemHandler,
  updateCartItemHandler,
} from "../controllers/cart.controller.ts"

export const cartRouter = Router()

cartRouter.get("/", getCartHandler)
cartRouter.get("/quote", getCartQuoteHandler)
cartRouter.post("/", createCartHandler)
cartRouter.delete("/", clearCartHandler)
cartRouter.post("/items", addCartItemHandler)
cartRouter.patch("/items/:productId", updateCartItemHandler)
cartRouter.delete("/items/:productId", removeCartItemHandler)
