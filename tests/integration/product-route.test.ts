import assert from "node:assert/strict"
import test, { after, before } from "node:test"

import express from "express"

// Keep Better Auth's background index creation away from any configured database.
process.env.MONGODB_URI =
  "mongodb://127.0.0.1:27017/greenbasket_product_route_test?serverSelectionTimeoutMS=100"

const { disconnectFromMongoDB } = await import("../../src/config/db.ts")
const { errorHandler } = await import("../../src/lib/errors.ts")
const { productRouter } = await import("../../src/modules/product/product.route.ts")

let baseUrl = ""
let server: ReturnType<ReturnType<typeof express>["listen"]>

before(async () => {
  const app = express()
  app.use(express.json({ limit: "1mb" }))
  app.use("/products", productRouter)
  app.use(errorHandler)

  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      const address = server.address()
      assert.ok(address && typeof address !== "string")
      baseUrl = `http://127.0.0.1:${address.port}`
      resolve()
    })
  })
})

after(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()))
    server.closeAllConnections()
  })
  await disconnectFromMongoDB()
})

test("GET /products rejects invalid search and filter query parameters", async () => {
  for (const query of [
    "?categoryId=invalid",
    "?storeId=invalid",
    "?minPrice=-5",
    "?maxPrice=1.234",
    "?minPrice=50&maxPrice=10",
    "?available=maybe",
    "?availability=low_stock",
    "?discounted=maybe",
    "?discounted=true&discount=false",
    "?sort=name_asc",
    "?page=0",
    "?limit=101",
    "?unknown=value",
  ]) {
    const response = await fetch(`${baseUrl}/products${query}`)
    assert.equal(response.status, 400, query)
    assert.equal(
      ((await response.json()) as { error: { code: string } }).error.code,
      "VALIDATION_ERROR",
      query,
    )
  }
})
