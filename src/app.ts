import cors from "cors"
import express, { type Express, type Request, type Response } from "express"

import { env } from "./config/env.ts"
import { errorHandler } from "./lib/errors.ts"
import { auth } from "./modules/auth/auth.ts"
import { toNodeHandler } from "better-auth/node"
import router from "./routes/index.ts"

const app: Express = express()
app.use(express.urlencoded({ extended: true }))
app.use(
  cors({
    origin: env.CLIENT_ORIGIN,
    credentials: true,
  }),
)

app.all("/api/auth/*splat", toNodeHandler(auth))
app.use(express.json({ limit: "1mb" }))
app.use(express.urlencoded({ extended: false }))

app.use("/api/v1", router)

app.get("/", (_req: Request, res: Response) => {
  res.send("GreenBasket server ready!")
})

app.use(errorHandler)

export default app