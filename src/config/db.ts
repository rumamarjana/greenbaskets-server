import { MongoClient } from "mongodb"

import { env } from "./env.ts"

const client = new MongoClient(env.MONGODB_URI)
let connectionPromise: Promise<void> | undefined

export const db = client.db(env.DB_NAME)

export async function connectToMongoDB() {
  if (!connectionPromise) {
    connectionPromise = client
      .connect()
      .then(async () => {
        await db.command({ ping: 1 })
      })
      .catch((error: unknown) => {
        connectionPromise = undefined
        throw error
      })
  }

  await connectionPromise
  return db
}

export async function disconnectFromMongoDB() {
  await client.close()
  connectionPromise = undefined
}