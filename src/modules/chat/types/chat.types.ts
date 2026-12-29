import type { IncomingHttpHeaders } from "node:http"

import type { AuthenticatedUser } from "../../auth/types/auth.types.ts"

export type GeminiInteractionResult = {
  output_text?: string | undefined
}

export type GeminiInteractionCreator = (params: {
  model: string
  input: string
}) => Promise<GeminiInteractionResult>

export type ChatRole = "user" | "assistant"

export type ChatHistoryMessage = {
  id: string
  role: ChatRole
  content: string
  createdAt: string
}

export type ChatMessageRepository = {
  ensureIndexes(): Promise<void>
  createExchange(
    userId: string,
    userMessage: string,
    assistantMessage: string,
  ): Promise<ChatHistoryMessage[]>
  findByUser(userId: string, limit: number): Promise<ChatHistoryMessage[]>
}

export type ChatCallerResolver = (
  headers: IncomingHttpHeaders,
) => Promise<AuthenticatedUser | null>

export type ChatRouteDependencies = {
  getCaller?: ChatCallerResolver
  createInteraction?: GeminiInteractionCreator
  repository?: ChatMessageRepository
}
