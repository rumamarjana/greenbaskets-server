import type { Request, Response } from "express"

import {
  getAuthenticatedUser,
  webHeadersFromExpress,
} from "../../../lib/session.ts"
import { parseOrThrow } from "../../../lib/validation.ts"
import {
  getGeneralChatHistory,
  sendGeneralChatMessage,
} from "../services/chat.service.ts"
import type {
  ChatCallerResolver,
  ChatRouteDependencies,
} from "../types/chat.types.ts"
import {
  chatHistoryQuerySchema,
  generalChatBodySchema,
} from "../validation/chat.validation.ts"

function resolveCallerFrom(
  dependencies: ChatRouteDependencies,
): ChatCallerResolver {
  return (
    dependencies.getCaller ??
    ((headers) => getAuthenticatedUser(webHeadersFromExpress(headers)))
  )
}

export function createGeneralChatHandler(
  dependencies: ChatRouteDependencies = {},
) {
  const resolveCaller = resolveCallerFrom(dependencies)
  return async (req: Request, res: Response): Promise<void> => {
    const { message } = parseOrThrow(generalChatBodySchema, req.body)
    const caller = await resolveCaller(req.headers)
    const reply = await sendGeneralChatMessage(caller, message, {
      createInteraction: dependencies.createInteraction,
      repository: dependencies.repository,
    })
    res.json({ message: reply })
  }
}

export function createChatHistoryHandler(
  dependencies: ChatRouteDependencies = {},
) {
  const resolveCaller = resolveCallerFrom(dependencies)
  return async (req: Request, res: Response): Promise<void> => {
    const { limit } = parseOrThrow(chatHistoryQuerySchema, req.query)
    const caller = await resolveCaller(req.headers)
    const messages = await getGeneralChatHistory(
      caller,
      limit,
      dependencies.repository,
    )
    res.json({ data: messages })
  }
}
