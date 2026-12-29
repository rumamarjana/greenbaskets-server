import { Router } from "express"

import {
  createChatHistoryHandler,
  createGeneralChatHandler,
} from "./controllers/chat.controller.ts"
import type { ChatRouteDependencies } from "./types/chat.types.ts"

export function createChatRoute(
  dependencies: ChatRouteDependencies = {},
): Router {
  const router = Router()
  router.post("/general", createGeneralChatHandler(dependencies))
  router.get("/history", createChatHistoryHandler(dependencies))
  return router
}

export const chatRoute = createChatRoute()
