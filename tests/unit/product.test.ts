import assert from "node:assert/strict"
import test from "node:test"

import { Decimal128, ObjectId, type Collection } from "mongodb"

import { AppError } from "../../src/lib/errors.ts"
import type { IProduct } from "../../src/modules/product/product.model.ts"
import productService from "../../src/modules/product/product.service.ts"
import { productIdSchema } from "../../src/modules/product/product.validation.ts"

function makeProduct(overrides: Partial<IProduct> = {}): IProduct {
  return {
    _id: new ObjectId(),
    storeId: "676a12345678901234567891",
    categoryId: "676a12345678901234567892",
    name: "Fresh Organic Apples",
    slug: "fresh-organic-apples",
    description: "Fresh and juicy organic apples.",
    imageKeys: ["products/apples/apple-1.jpg"],
    unit: "kg",
    price: { amount: Decimal128.fromString("250.00"), currency: "BDT" },
    status: "active",
    deletedAt: null,
    createdAt: "2026-12-20T10:00:00.000Z",
    updatedAt: "2026-12-20T10:00:00.000Z",
    ...overrides,
  }
}

function fakeCollection(documents: IProduct[]): Pick<Collection<IProduct>, "findOne"> {
  return {
    findOne: (async (filter: {
      _id?: ObjectId
      status?: string
      deletedAt?: Date | null
    }) =>
      documents.find(
        (doc) =>
          (!filter._id || doc._id.equals(filter._id)) &&
          (!filter.status || doc.status === filter.status) &&
          (filter.deletedAt === undefined || doc.deletedAt === filter.deletedAt),
      ) ?? null) as Collection<IProduct>["findOne"],
  }
}

test("loadProductById returns an active product by ObjectId", async () => {
  const product = makeProduct()
  const collection = fakeCollection([product])

  const found = await productService.loadProductById(
    product._id.toHexString(),
    collection,
  )
  assert.equal(found._id.toHexString(), product._id.toHexString())
  assert.equal(found.name, "Fresh Organic Apples")
})

test("loadProductById rejects invalid IDs and hides missing, draft, or deleted products", async () => {
  const active = makeProduct()
  const draft = makeProduct({ status: "draft" })
  const deleted = makeProduct({ deletedAt: new Date() })
  const collection = fakeCollection([active, draft, deleted])

  await assert.rejects(
    () => productService.loadProductById("not-an-object-id", collection),
    (error: unknown) =>
      error instanceof AppError && error.status === 400 && error.code === "VALIDATION_ERROR",
  )
  await assert.rejects(
    () => productService.loadProductById(new ObjectId().toHexString(), collection),
    (error: unknown) =>
      error instanceof AppError && error.status === 404 && error.code === "PRODUCT_NOT_FOUND",
  )
  await assert.rejects(
    () => productService.loadProductById(draft._id.toHexString(), collection),
    (error: unknown) => error instanceof AppError && error.status === 404,
  )
  await assert.rejects(
    () => productService.loadProductById(deleted._id.toHexString(), collection),
    (error: unknown) => error instanceof AppError && error.status === 404,
  )
})

test("productIdSchema validates 24-character hex ObjectIds", () => {
  assert.equal(
    productIdSchema.safeParse({ productId: new ObjectId().toHexString() }).success,
    true,
  )
  assert.equal(
    productIdSchema.safeParse({ productId: "676a12345678901234567892" }).success,
    true,
  )
  assert.equal(productIdSchema.safeParse({ productId: "not-an-object-id" }).success, false)
  assert.equal(productIdSchema.safeParse({ productId: "123456789012" }).success, false)
})
