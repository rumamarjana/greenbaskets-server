import { GoogleGenAI } from "@google/genai"

import { env } from "../../../config/env.ts"
import { AppError } from "../../../lib/errors.ts"
import type { AuthenticatedUser } from "../../auth/types/auth.types.ts"
import { chatMessageRepository } from "../models/chat-message.model.ts"
import type {
  ChatHistoryMessage,
  ChatMessageRepository,
  GeminiInteractionCreator,
  GeminiInteractionResult,
} from "../types/chat.types.ts"

const ai = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY })

const defaultCreateInteraction: GeminiInteractionCreator = (params) =>
  ai.interactions.create(params)

export type ChatServiceDependencies = {
  createInteraction?: GeminiInteractionCreator
  repository?: ChatMessageRepository
}

function requireAuthenticatedUser(
  caller: AuthenticatedUser | null,
): AuthenticatedUser {
  if (!caller) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication required.")
  }
  return caller
}

export async function generateGeneralChatReply(
  message: string,
  createInteraction: GeminiInteractionCreator = defaultCreateInteraction,
): Promise<string> {
  let interaction: GeminiInteractionResult
  try {
    interaction = await createInteraction({
      model: env.GEMINI_AI_MODEL,
      input: message,
    })
  } catch {
    throw new AppError(
      502,
      "AI_PROVIDER_ERROR",
      "Unable to generate a chat response right now.",
    )
  }

  const output = interaction?.output_text
  const reply = typeof output === "string" ? output.trim() : ""
  if (!reply) {
    throw new AppError(
      502,
      "AI_PROVIDER_ERROR",
      "The AI provider returned an empty response.",
    )
  }

  return reply
}

export async function sendGeneralChatMessage(
  caller: AuthenticatedUser | null,
  message: string,
  dependencies: ChatServiceDependencies = {},
): Promise<string> {
  const user = requireAuthenticatedUser(caller)
  const createInteraction = dependencies.createInteraction ?? defaultCreateInteraction
  const repository = dependencies.repository ?? chatMessageRepository

  const reply = await generateGeneralChatReply(message, createInteraction)

  try {
    await repository.createExchange(user.id, message, reply)
  } catch {
    throw new AppError(
      500,
      "CHAT_PERSISTENCE_ERROR",
      "Failed to save the chat exchange.",
    )
  }

  return reply
}

export async function getGeneralChatHistory(
  caller: AuthenticatedUser | null,
  limit: number,
  repository: ChatMessageRepository = chatMessageRepository,
): Promise<ChatHistoryMessage[]> {
  const user = requireAuthenticatedUser(caller)

  try {
    return await repository.findByUser(user.id, limit)
  } catch {
    throw new AppError(
      500,
      "CHAT_HISTORY_ERROR",
      "Failed to load chat history.",
    )
  }
}
