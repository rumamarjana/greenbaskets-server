import assert from "node:assert/strict"
import test from "node:test"

import { Decimal128, ObjectId, type Collection } from "mongodb"

import { AppError } from "../../src/lib/errors.ts"
import type { AuthenticatedUser } from "../../src/modules/auth/types/auth.types.ts"
import type { IProduct } from "../../src/modules/product/product.model.ts"
import productService from "../../src/modules/product/product.service.ts"
import type { ProductDependencies } from "../../src/modules/product/product.service.ts"
import {
  productCreateSchema,
  productIdSchema,
  productUpdateSchema,
} from "../../src/modules/product/product.validation.ts"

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

function cursor<T>(documents: T[]) {
  return { toArray: async () => documents }
}

const manager: AuthenticatedUser = {
  id: "676a12345678901234567890",
  name: "Store Manager",
  email: "manager@example.test",
  role: "STORE_MANAGER",
}

const validUpdate = {
  name: "Updated Product",
  categoryId: "676a12345678901234567892",
  description: null,
  imageKey: "",
  price: "12.50",
  compareAtPrice: "15.00",
}

const validCreate = {
  name: "Fresh Organic Apples",
  categoryId: "676a12345678901234567892",
  description: "Fresh and juicy organic apples.",
  imageKey: "products/apples/apple-1.jpg",
  price: "90.00",
  discountPercent: 10,
  unit: "kg",
  stock: 12,
}

test("productCreateSchema validates manager product creation fields", () => {
  assert.equal(productCreateSchema.safeParse(validCreate).success, true)
  assert.equal(
    productCreateSchema.safeParse({ ...validCreate, storeId: "untrusted-store" }).success,
    false,
  )
  assert.equal(productCreateSchema.safeParse({ ...validCreate, stock: -1 }).success, false)
  assert.equal(
    productCreateSchema.safeParse({ ...validCreate, discountPercent: 100 }).success,
    false,
  )
})

test("createManagerProduct assigns the manager's store and persists product and stock", async () => {
  const storeId = new ObjectId()
  const categoryId = new ObjectId(validCreate.categoryId)
  let insertedProduct: IProduct | null = null
  let storeFilter: unknown
  let categoryFilter: unknown
  const dependencies = {
    stores: {
      find: ((filter: unknown) => {
        storeFilter = filter
        return cursor([{ _id: storeId, ownerId: new ObjectId(manager.id) }])
      }) as ProductDependencies["stores"]["find"],
    },
    categories: {
      find: ((filter: unknown) => {
        categoryFilter = filter
        return cursor([{ _id: categoryId, name: "Fruit", isActive: true }])
      }) as NonNullable<ProductDependencies["categories"]>["find"],
    },
    products: {
      insertOne: (async (product: IProduct) => {
        insertedProduct = product
        return { acknowledged: true, insertedId: product._id }
      }) as ProductDependencies["products"]["insertOne"],
    },
    inventory: {
      find: (() => cursor([])) as ProductDependencies["inventory"]["find"],
    },
  } as ProductDependencies

  const productId = await productService.createManagerProduct(
    manager,
    validCreate,
    dependencies,
  )

  assert.equal(productId, insertedProduct?._id.toHexString())
  assert.deepEqual(
    (storeFilter as { ownerId: { $in: Array<string | ObjectId> } }).ownerId.$in.map(
      (id) => String(id),
    ),
    [manager.id, manager.id],
  )
  assert.deepEqual(
    (categoryFilter as { _id: ObjectId })._id,
    categoryId,
  )
  assert.equal(insertedProduct?.storeId, storeId)
  assert.equal(String(insertedProduct?.categoryId), categoryId.toHexString())
  assert.equal(insertedProduct?.stock, 12)
  assert.equal(insertedProduct?.status, "active")
  assert.equal(insertedProduct?.price.amount.toString(), "90.00")
  assert.equal(insertedProduct?.compareAtPrice?.amount.toString(), "100.00")
  assert.equal(insertedProduct?.price.currency, "BDT")
})

test("createManagerProduct rejects unassigned or ambiguous stores", async () => {
  let insertAttempted = false
  const makeDependencies = (stores: Array<{ _id: ObjectId; ownerId: ObjectId }>) =>
    ({
      stores: {
        find: (() => cursor(stores)) as ProductDependencies["stores"]["find"],
      },
      categories: {
        find: (() =>
          cursor([
            {
              _id: new ObjectId(validCreate.categoryId),
              name: "Fruit",
              isActive: true,
            },
          ])) as NonNullable<ProductDependencies["categories"]>["find"],
      },
      products: {
        insertOne: (async () => {
          insertAttempted = true
          return { acknowledged: true, insertedId: new ObjectId() }
        }) as ProductDependencies["products"]["insertOne"],
      },
      inventory: {
        find: (() => cursor([])) as ProductDependencies["inventory"]["find"],
      },
    }) as ProductDependencies

  await assert.rejects(
    () => productService.createManagerProduct(manager, validCreate, makeDependencies([])),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 403 &&
      error.code === "STORE_NOT_ASSIGNED",
  )
  await assert.rejects(
    () =>
      productService.createManagerProduct(
        manager,
        validCreate,
        makeDependencies([
          { _id: new ObjectId(), ownerId: new ObjectId(manager.id) },
          { _id: new ObjectId(), ownerId: new ObjectId(manager.id) },
        ]),
      ),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 409 &&
      error.code === "STORE_ASSIGNMENT_AMBIGUOUS",
  )
  assert.equal(insertAttempted, false)
})

test("createManagerProduct rejects callers without the store manager role", async () => {
  const customer: AuthenticatedUser = { ...manager, role: "CUSTOMER" }
  await assert.rejects(
    () =>
      productService.createManagerProduct(customer, validCreate, {} as ProductDependencies),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 403 &&
      error.code === "FORBIDDEN",
  )
})

test("createManagerProduct rejects inactive or missing categories", async () => {
  const storeId = new ObjectId()
  let insertAttempted = false
  const dependencies = {
    stores: {
      find: (() =>
        cursor([{ _id: storeId, ownerId: new ObjectId(manager.id) }])) as ProductDependencies["stores"]["find"],
    },
    categories: {
      find: (() => cursor([])) as NonNullable<ProductDependencies["categories"]>["find"],
    },
    products: {
      insertOne: (async () => {
        insertAttempted = true
        return { acknowledged: true, insertedId: new ObjectId() }
      }) as ProductDependencies["products"]["insertOne"],
    },
    inventory: {
      find: (() => cursor([])) as ProductDependencies["inventory"]["find"],
    },
  } as ProductDependencies

  await assert.rejects(
    () => productService.createManagerProduct(manager, validCreate, dependencies),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 400 &&
      error.code === "INVALID_CATEGORY",
  )
  assert.equal(insertAttempted, false)
})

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

test("loadManagerProducts scopes results to the authenticated manager's assigned store", async () => {
  const storeId = new ObjectId()
  const product = makeProduct({ storeId })
  let requestedStores: unknown
  let requestedProducts: unknown
  let requestedInventory: unknown
  const dependencies = {
    stores: {
      find: ((filter: unknown) => {
        requestedStores = filter
        return cursor([{ _id: storeId, ownerId: new ObjectId(manager.id) }])
      }) as ProductDependencies["stores"]["find"],
    },
    products: {
      find: ((filter: unknown) => {
        requestedProducts = filter
        return cursor([product])
      }) as ProductDependencies["products"]["find"],
    },
    inventory: {
      find: ((filter: unknown) => {
        requestedInventory = filter
        return cursor([{ productId: product._id, available: 38 }])
      }) as ProductDependencies["inventory"]["find"],
    },
  } as ProductDependencies

  const products = await productService.loadManagerProducts(manager, dependencies)

  assert.deepEqual(
    (requestedStores as { ownerId: { $in: Array<string | ObjectId> } }).ownerId.$in.map(
      (id) => String(id),
    ),
    [manager.id, manager.id],
  )
  assert.deepEqual(
    (requestedProducts as { storeId: { $in: Array<string | ObjectId> } }).storeId.$in,
    [storeId.toHexString(), storeId],
  )
  assert.deepEqual(
    (requestedInventory as { storeId: { $in: Array<string | ObjectId> } }).storeId.$in,
    [storeId.toHexString(), storeId],
  )
  assert.equal(products.length, 1)
  assert.equal(products[0]?.stock, 38)
})

test("updateManagerProduct rejects products outside the manager's store", async () => {
  const storeId = new ObjectId()
  let updateWasCalled = false
  const dependencies = {
    stores: {
      find: (() => cursor([{ _id: storeId, ownerId: new ObjectId(manager.id) }])) as ProductDependencies["stores"]["find"],
    },
    products: {
      findOne: (async () => null) as ProductDependencies["products"]["findOne"],
      updateOne: (async () => {
        updateWasCalled = true
        return { matchedCount: 1 }
      }) as ProductDependencies["products"]["updateOne"],
    },
    inventory: {
      find: (() => cursor([])) as ProductDependencies["inventory"]["find"],
    },
  } as ProductDependencies

  await assert.rejects(
    () =>
      productService.updateManagerProduct(
        manager,
        new ObjectId().toHexString(),
        validUpdate,
        dependencies,
      ),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 404 &&
      error.code === "PRODUCT_NOT_FOUND",
  )
  assert.equal(updateWasCalled, false)
})

test("manager product reads and mutations reject multiple store assignments", async () => {
  const firstStoreId = new ObjectId()
  const secondStoreId = new ObjectId()
  let productReadAttempted = false
  let productWriteAttempted = false
  const dependencies = {
    stores: {
      find: (() =>
        cursor([
          { _id: firstStoreId, ownerId: new ObjectId(manager.id) },
          { _id: secondStoreId, ownerId: new ObjectId(manager.id) },
        ])) as ProductDependencies["stores"]["find"],
    },
    products: {
      find: (() => {
        productReadAttempted = true
        return cursor([])
      }) as ProductDependencies["products"]["find"],
      findOne: (async () => {
        productReadAttempted = true
        return null
      }) as ProductDependencies["products"]["findOne"],
      updateOne: (async () => {
        productWriteAttempted = true
        return { matchedCount: 1 }
      }) as ProductDependencies["products"]["updateOne"],
    },
    inventory: {
      find: (() => cursor([])) as ProductDependencies["inventory"]["find"],
    },
  } as ProductDependencies
  const productId = new ObjectId().toHexString()

  for (const operation of [
    () => productService.loadManagerProducts(manager, dependencies),
    () =>
      productService.updateManagerProduct(
        manager,
        productId,
        validUpdate,
        dependencies,
      ),
    () => productService.deleteManagerProduct(manager, productId, dependencies),
  ]) {
    await assert.rejects(
      operation,
      (error: unknown) =>
        error instanceof AppError &&
        error.status === 409 &&
        error.code === "STORE_ASSIGNMENT_AMBIGUOUS",
    )
  }

  assert.equal(productReadAttempted, false)
  assert.equal(productWriteAttempted, false)
})

test("updateManagerProduct saves validated product fields within the owned store", async () => {
  const storeId = new ObjectId()
  const product = makeProduct({ storeId })
  let updateDocument: unknown
  let findFilter: unknown
  let updateFilter: unknown
  const dependencies = {
    stores: {
      find: (() => cursor([{ _id: storeId, ownerId: new ObjectId(manager.id) }])) as ProductDependencies["stores"]["find"],
    },
    products: {
      findOne: (async (filter: unknown) => {
        findFilter = filter
        return product
      }) as ProductDependencies["products"]["findOne"],
      updateOne: (async (filter: unknown, update: unknown) => {
        updateFilter = filter
        updateDocument = update
        return { matchedCount: 1 }
      }) as ProductDependencies["products"]["updateOne"],
    },
    inventory: {
      find: (() => cursor([])) as ProductDependencies["inventory"]["find"],
    },
  } as ProductDependencies

  await productService.updateManagerProduct(
    manager,
    product._id.toHexString(),
    validUpdate,
    dependencies,
  )

  assert.deepEqual(
    (findFilter as { storeId: { $in: Array<string | ObjectId> } }).storeId.$in,
    [storeId.toHexString(), storeId],
  )
  assert.deepEqual(
    (updateFilter as { storeId: { $in: Array<string | ObjectId> } }).storeId.$in,
    [storeId.toHexString(), storeId],
  )
  const set = (
    updateDocument as {
      $set: {
        name: string
        categoryId: ObjectId
        price: { amount: Decimal128; currency: string }
        compareAtPrice: { amount: Decimal128; currency: string }
      }
    }
  ).$set
  assert.equal(set.name, validUpdate.name)
  assert.equal(set.categoryId.toHexString(), validUpdate.categoryId)
  assert.equal(set.price.amount.toString(), validUpdate.price)
  assert.equal(set.price.currency, "BDT")
  assert.equal(set.compareAtPrice.amount.toString(), validUpdate.compareAtPrice)
})

test("deleteManagerProduct archives only a product in the manager's store", async () => {
  const storeId = new ObjectId()
  let updateFilter: unknown
  let updateDocument: unknown
  const dependencies = {
    stores: {
      find: (() => cursor([{ _id: storeId, ownerId: new ObjectId(manager.id) }])) as ProductDependencies["stores"]["find"],
    },
    products: {
      updateOne: (async (filter: unknown, update: unknown) => {
        updateFilter = filter
        updateDocument = update
        return { matchedCount: 1 }
      }) as ProductDependencies["products"]["updateOne"],
    },
    inventory: {
      find: (() => cursor([])) as ProductDependencies["inventory"]["find"],
    },
  } as ProductDependencies

  await productService.deleteManagerProduct(
    manager,
    new ObjectId().toHexString(),
    dependencies,
  )

  assert.deepEqual(
    (updateFilter as { storeId: { $in: Array<string | ObjectId> } }).storeId.$in,
    [storeId.toHexString(), storeId],
  )
  assert.equal(
    (updateDocument as { $set: { status: string } }).$set.status,
    "archived",
  )
})

test("loadManagerProducts surfaces invalid inventory rather than reporting zero stock", async () => {
  const storeId = new ObjectId()
  const product = makeProduct({ storeId })
  const dependencies = {
    stores: {
      find: (() => cursor([{ _id: storeId, ownerId: new ObjectId(manager.id) }])) as ProductDependencies["stores"]["find"],
    },
    products: {
      find: (() => cursor([product])) as ProductDependencies["products"]["find"],
    },
    inventory: {
      find: (() => cursor([{ productId: product._id, available: -1 }])) as ProductDependencies["inventory"]["find"],
    },
  } as ProductDependencies

  await assert.rejects(
    () => productService.loadManagerProducts(manager, dependencies),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 500 &&
      error.code === "INVALID_INVENTORY",
  )
})

test("loadAllProducts enriches active products with store, category, and availability", async () => {
  const product = makeProduct()
  let productFilter: unknown
  const dependencies = {
    products: {
      find: ((filter: unknown) => {
        productFilter = filter
        return {
          sort: () => cursor([product]),
        }
      }) as ProductDependencies["products"]["find"],
    },
    stores: {
      find: (() => cursor([{ _id: new ObjectId(product.storeId), name: "Green Valley" }])) as ProductDependencies["stores"]["find"],
    },
    categories: {
      find: (() => cursor([{ _id: new ObjectId(product.categoryId), name: "Produce" }])) as NonNullable<ProductDependencies["categories"]>["find"],
    },
    inventory: {
      find: (() => cursor([{ productId: product._id, available: 0 }])) as ProductDependencies["inventory"]["find"],
    },
  } as ProductDependencies

  const products = await productService.loadAllProducts(dependencies)

  assert.deepEqual(productFilter, { status: "active", deletedAt: null })
  assert.equal(products.length, 1)
  assert.equal(products[0]?.storeName, "Green Valley")
  assert.equal(products[0]?.categoryName, "Produce")
  assert.equal(products[0]?.isAvailable, false)
  assert.equal(products[0]?.stock, undefined)
})

test("productUpdateSchema rejects a discount price below or equal to the current price", () => {
  assert.equal(productUpdateSchema.safeParse(validUpdate).success, true)
  assert.equal(
    productUpdateSchema.safeParse({ ...validUpdate, compareAtPrice: "12.50" }).success,
    false,
  )
  assert.equal(
    productUpdateSchema.safeParse({ ...validUpdate, compareAtPrice: "10.00" }).success,
    false,
  )
})
