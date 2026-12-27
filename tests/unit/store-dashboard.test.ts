import assert from "node:assert/strict"
import test from "node:test"

import { Decimal128, ObjectId, type Document } from "mongodb"

import type { AuthenticatedUser } from "../../src/modules/auth/types/auth.types.ts"
import type { StoreOverview } from "../../src/modules/store-dashboard/types/store-dashboard.types.ts"

process.env.MONGODB_URI =
  "mongodb://127.0.0.1:27017/greenbasket_store_dashboard_unit_test?serverSelectionTimeoutMS=100"

const { AppError } = await import("../../src/lib/errors.ts")
const { parseOrThrow } = await import("../../src/lib/validation.ts")
const {
  buildStoreOverviewPipeline,
  mapStoreOverviewDocument,
} = await import("../../src/modules/store-dashboard/models/store-dashboard.model.ts")
const { getStoreOverview } = await import(
  "../../src/modules/store-dashboard/services/store-dashboard.service.ts"
)
const {
  storeOverviewBodySchema,
  storeOverviewParamsSchema,
  storeOverviewQuerySchema,
} = await import("../../src/modules/store-dashboard/validation/store-dashboard.validation.ts")

const STORE_ID = new ObjectId().toHexString()
const PRODUCT_ID = new ObjectId().toHexString()
const manager: AuthenticatedUser = {
  id: "manager-1",
  name: "Store Manager",
  email: "manager@example.com",
  role: "STORE_MANAGER",
}

function lookupsIn(stages: Document[]): Document[] {
  return stages
    .filter((stage) => "$lookup" in stage)
    .map((stage) => stage.$lookup as Document)
}

test("buildStoreOverviewPipeline scopes every branch to the assigned storeId", () => {
  const pipeline = buildStoreOverviewPipeline(STORE_ID)

  assert.deepEqual(pipeline[0], { $documents: [{}] })
  const facet = (pipeline[1] as Document).$facet as Record<string, Document[]>
  assert.deepEqual(Object.keys(facet).sort(), [
    "orderStatus",
    "productMetrics",
    "products",
    "sales",
  ])

  const expectedStoreMatch = {
    storeId: { $in: [new ObjectId(STORE_ID), STORE_ID] },
  }
  const productLookups = lookupsIn(facet.productMetrics).concat(
    lookupsIn(facet.products),
  )
  assert.equal(productLookups[0].from, "products")
  assert.deepEqual((productLookups[0].pipeline as Document[])[0].$match, {
    ...expectedStoreMatch,
    status: { $in: ["active", "draft"] },
    deletedAt: null,
  })
  assert.equal(productLookups[1].from, "inventory")
  assert.deepEqual(
    ((productLookups[1].pipeline as Document[])[0].$match as Document).$expr
      .$and[1].$in,
    ["$storeId", expectedStoreMatch.storeId.$in],
  )

  const orderStatusLookup = lookupsIn(facet.orderStatus)[0]
  assert.equal((orderStatusLookup.pipeline as Document[])[0].$match.storeId.$in.length, 2)

  const salesLookup = lookupsIn(facet.sales)[0]
  assert.equal((salesLookup.pipeline as Document[])[0].$match.storeId.$in.length, 2)

  const projection = (pipeline[2] as Document).$project as Document
  assert.equal(projection._id, 0)
  assert.equal(projection.totalProducts.$ifNull[1], 0)
  assert.equal(projection.totalSales.amount.$ifNull[1], "0.00")
})

test("mapStoreOverviewDocument converts aggregation output into store dashboard DTOs", () => {
  const overview = mapStoreOverviewDocument(
    {
      totalProducts: 5,
      availableProducts: 3,
      lowStockProducts: 1,
      outOfStockProducts: 1,
      orderStatusBreakdown: [
        { status: "Delivered", count: 2 },
        { status: "Pending", count: 3 },
      ],
      salesByCurrency: [
        { amount: Decimal128.fromString("500.00"), currency: "BDT" },
      ],
      totalSales: {
        amount: Decimal128.fromString("500.00"),
        currency: "BDT",
      },
      products: [
        {
          id: new ObjectId(PRODUCT_ID),
          name: "Fresh Apples",
          price: {
            amount: Decimal128.fromString("2.50"),
            currency: "BDT",
          },
          unit: "kg",
          stock: 100,
          image: "products/apple.svg",
        },
      ],
    },
    STORE_ID,
    "Green Valley Market",
  )

  assert.deepEqual(overview, {
    storeId: STORE_ID,
    storeName: "Green Valley Market",
    totalProducts: 5,
    availableProducts: 3,
    lowStockProducts: 1,
    outOfStockProducts: 1,
    totalOrders: 5,
    pendingOrders: 3,
    completedOrders: 2,
    totalSales: { amount: "500.00", currency: "BDT" },
    salesByCurrency: [{ amount: "500.00", currency: "BDT" }],
    orderStatusBreakdown: [
      { status: "Pending", count: 3 },
      { status: "Processing", count: 0 },
      { status: "Ready for Delivery", count: 0 },
      { status: "Delivered", count: 2 },
    ],
    products: [
      {
        id: PRODUCT_ID,
        name: "Fresh Apples",
        price: { amount: "2.50", currency: "BDT" },
        unit: "kg",
        stock: 100,
        image: "products/apple.svg",
      },
    ],
  })
})

test("mapStoreOverviewDocument handles empty and malformed data", () => {
  assert.deepEqual(mapStoreOverviewDocument(undefined, null, null), {
    storeId: null,
    storeName: null,
    totalProducts: 0,
    availableProducts: 0,
    lowStockProducts: 0,
    outOfStockProducts: 0,
    totalOrders: 0,
    pendingOrders: 0,
    completedOrders: 0,
    totalSales: { amount: "0.00", currency: "BDT" },
    salesByCurrency: [],
    orderStatusBreakdown: [
      { status: "Pending", count: 0 },
      { status: "Processing", count: 0 },
      { status: "Ready for Delivery", count: 0 },
      { status: "Delivered", count: 0 },
    ],
    products: [],
  })

  assert.throws(
    () =>
      mapStoreOverviewDocument(
        { totalSales: { amount: "not-a-decimal", currency: "BDT" } },
        STORE_ID,
      ),
    /Invalid decimal amount/,
  )
})

function stubStores(docs: Document[]) {
  return {
    find: (() => ({
      toArray: async () => docs,
    })) as unknown as StoreOverviewRepositoryStub["stores"],
  }
}

type StoreOverviewRepositoryStub = {
  stores: Parameters<typeof getStoreOverview>[1]["stores"]
}

test("getStoreOverview enforces STORE_MANAGER and resolves the assigned store", async () => {
  const received: string[] = []
  const repo = {
    async getOverview(
      storeId: string,
      storeName?: string | null,
    ): Promise<StoreOverview> {
      received.push(storeId)
      return mapStoreOverviewDocument(undefined, storeId, storeName ?? null)
    },
  }

  await assert.rejects(
    getStoreOverview(null, { stores: stubStores([]), overviewRepository: repo }),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 401 &&
      error.code === "UNAUTHORIZED",
  )
  for (const role of ["ADMIN", "CUSTOMER", "DELIVERY_PERSON"] as const) {
    await assert.rejects(
      getStoreOverview({ ...manager, role }, {
        stores: stubStores([]),
        overviewRepository: repo,
      }),
      (error: unknown) =>
        error instanceof AppError &&
        error.status === 403 &&
        error.code === "FORBIDDEN",
    )
  }

  const noStore = await getStoreOverview(manager, {
    stores: stubStores([]),
    overviewRepository: repo,
  })
  assert.equal(noStore.storeId, null)
  assert.equal(noStore.totalOrders, 0)
  assert.equal(received.length, 0)

  const result = await getStoreOverview(manager, {
    stores: stubStores([
      { _id: new ObjectId(STORE_ID), ownerId: "manager-1", name: "My Store" },
    ]),
    overviewRepository: repo,
  })
  assert.deepEqual(received, [STORE_ID])
  assert.equal(result.storeName, "My Store")
})

test("getStoreOverview rejects ambiguous store assignments and wraps aggregation errors", async () => {
  await assert.rejects(
    getStoreOverview(manager, {
      stores: stubStores([
        { _id: new ObjectId(), ownerId: "manager-1", name: "Store A" },
        { _id: new ObjectId(), ownerId: new ObjectId("507f1f77bcf86cd799439011"), name: "Store B" },
      ]),
    }),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 409 &&
      error.code === "STORE_ASSIGNMENT_AMBIGUOUS",
  )

  await assert.rejects(
    getStoreOverview(manager, {
      stores: stubStores([
        { _id: new ObjectId(STORE_ID), ownerId: "manager-1", name: "My Store" },
      ]),
      overviewRepository: {
        async getOverview(): Promise<StoreOverview> {
          throw new Error("secret stack trace")
        },
      },
    }),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 500 &&
      error.code === "STORE_OVERVIEW_AGGREGATION_FAILED" &&
      !error.message.includes("secret"),
  )
})

test("store overview schemas reject unexpected external input", () => {
  assert.deepEqual(parseOrThrow(storeOverviewQuerySchema, {}), {})
  assert.deepEqual(parseOrThrow(storeOverviewParamsSchema, {}), {})
  assert.deepEqual(parseOrThrow(storeOverviewBodySchema, {}), {})
  assert.throws(
    () => parseOrThrow(storeOverviewQuerySchema, { storeId: STORE_ID }),
    AppError,
  )
})
