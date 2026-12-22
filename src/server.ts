import { env } from "./config/env.ts"
import { connectToMongoDB, disconnectFromMongoDB } from "./config/db.ts"

async function startServer() {
  await connectToMongoDB()
  const { default: app } = await import("./app.ts")
  const server = app.listen(env.PORT, () => {
    console.log(`GreenBasket server listening on port ${env.PORT}`)
  })

  const shutdown = (signal: NodeJS.Signals) => {
    console.log(`${signal} received; shutting down`)
    server.close(() => {
      void disconnectFromMongoDB().catch((error: unknown) => {
        console.error("Failed to close the MongoDB connection", error)
        process.exitCode = 1
      })
    })
  }

  process.once("SIGINT", shutdown)
  process.once("SIGTERM", shutdown)
}

void startServer().catch((error: unknown) => {
  console.error("Server startup failed", error)
  process.exitCode = 1
})

