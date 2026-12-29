import { ObjectId, type Collection, type Document } from "mongodb"

import { db } from "../../../config/db.ts"
import type {
  ChatHistoryMessage,
  ChatMessageRepository,
  ChatRole,
} from "../types/chat.types.ts"

const COLLECTION = "chat_messages"

export interface ChatMessageDocument extends Document {
  _id: ObjectId
  userId: string
  role: ChatRole
  content: string
  createdAt?: Date | string | null
}

function toIsoTimestamp(value: unknown, fallback: Date): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString()
  }
  if (typeof value === "string" || typeof value === "number") {
    const parsed = new Date(value)
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString()
    }
  }
  return fallback.toISOString()
}

export function toRecord(document: ChatMessageDocument): ChatHistoryMessage {
  const fallbackTimestamp =
    document._id instanceof ObjectId
      ? document._id.getTimestamp()
      : new Date(0)

  return {
    id: document._id.toHexString(),
    role: document.role,
    content: document.content,
    createdAt: toIsoTimestamp(document.createdAt, fallbackTimestamp),
  }
}

function getCollection(): Collection<ChatMessageDocument> {
  return db.collection<ChatMessageDocument>(COLLECTION)
}

export const chatMessageRepository: ChatMessageRepository = {
  async ensureIndexes(): Promise<void> {
    await getCollection().createIndex({ userId: 1, createdAt: 1 })
  },

  async createExchange(
    userId: string,
    userMessage: string,
    assistantMessage: string,
  ): Promise<ChatHistoryMessage[]> {
    const documents: ChatMessageDocument[] = [
      {
        _id: new ObjectId(),
        userId,
        role: "user",
        content: userMessage,
        createdAt: new Date(),
      },
      {
        _id: new ObjectId(),
        userId,
        role: "assistant",
        content: assistantMessage,
        createdAt: new Date(),
      },
    ]

    await getCollection().insertMany(documents, { ordered: true })
    return documents.map(toRecord)
  },

  async findByUser(
    userId: string,
    limit: number,
  ): Promise<ChatHistoryMessage[]> {
    const documents = await getCollection()
      .find({ userId })
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .toArray()

    return documents.reverse().map(toRecord)
  },
}
