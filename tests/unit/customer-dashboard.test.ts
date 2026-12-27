import assert from "node:assert/strict"
import test from "node:test"

import { Decimal128, ObjectId, type Document } from "mongodb"

import type { AuthenticatedUser } from "../../src/modules/auth/types/auth.types.ts"
import type { CustomerOverview } from "../../src/modules/customer-dashboard/types/customer-dashboard.types.ts"

process.env.MONGODB_URI =
  "mongodb://127.0.0.1:27017/greenbasket_customer_dashboard_unit_test?serverSelectionTimeoutMS=100"

const { AppError } = await import("../../src/lib/errors.ts")
const { parseOrThrow } = await import("../../src/lib/validation.ts")
const {
  buildCustomerOverviewPipeline,
  mapCustomerOverviewDocument,
} = await import("../../src/modules/customer-dashboard/models/customer-dashboard.model.ts")
const { getCustomerOverview } = await import(
  "../../src/modules/customer-dashboard/services/customer-dashboard.service.ts"
)
const {
  customerOverviewBodySchema,
  customerOverviewParamsSchema,
  customerOverviewQuerySchema,
} = await import("../../src/modules/customer-dashboard/validation/customer-dashboard.validation.ts")

const USER_ID = new ObjectId().toHexString()
const ORDER_ID = new ObjectId().toHexString()
const customer: AuthenticatedUser = {
  id: USER_ID,
  name: "Happy Shopper",
  email: "shopper@example.com",
  role: "CUSTOMER",
}

function lookupsIn(stages: Document[]): Document[] {
  return stages
    .filter((stage) => "$lookup" in stage)
    .map((stage) => stage.$lookup as Document)
}

test("buildCustomerOverviewPipeline scopes every branch to the authenticated userId", () => {
  const pipeline = buildCustomerOverviewPipeline(USER_ID)

  assert.deepEqual(pipeline[0], { $documents: [{}] })
  const facet = (pipeline[1] as Document).$facet as Record<string, Document[]>
  assert.deepEqual(Object.keys(facet).sort(), [
    "recentOrders",
    "spending",
    "summary",
  ])

  const expectedMatch = {
    userId: { $in: [new ObjectId(USER_ID), USER_ID] },
  }
  const summaryLookup = lookupsIn(facet.summary)[0]
  assert.equal(summaryLookup.from, "orders")
  assert.deepEqual((summaryLookup.pipeline as Document[])[0].$match, expectedMatch)

  const spendingLookup = lookupsIn(facet.spending)[0]
  const spendingMatch = (spendingLookup.pipeline as Document[])[0].$match as Document
  assert.deepEqual(spendingMatch.userId, expectedMatch.userId)
  assert.equal(spendingMatch.paymentStatus, "paid")
  assert.equal(spendingMatch.$expr.$not.$in[1].includes("cancelled"), true)
  assert.equal((spendingLookup.pipeline as Document[])[2].$group._id, "$currency")
  assert.equal(
    (spendingLookup.pipeline as Document[])[2].$group.amount.$sum,
    "$amount",
  )

  const recentLookup = lookupsIn(facet.recentOrders)[0]
  const recentPipeline = recentLookup.pipeline as Document[]
  assert.deepEqual(recentPipeline[0].$match, expectedMatch)
  assert.deepEqual(recentPipeline[1].$sort, { createdAt: -1, _id: -1 })
  assert.equal(recentPipeline[2].$limit, 5)

  const projection = (pipeline[2] as Document).$project as Document
  assert.equal(projection._id, 0)
  assert.equal(projection.totalSpending.amount.$ifNull[1], "0.00")
})

test("mapCustomerOverviewDocument converts aggregation output into structured JSON", () => {
  const overview = mapCustomerOverviewDocument({
    totalOrders: 5,
    pendingOrders: 1,
    deliveredOrders: 3,
    totalSpending: {
      amount: Decimal128.fromString("125.75"),
      currency: "BDT",
    },
    spendingByCurrency: [
      { amount: Decimal128.fromString("125.75"), currency: "BDT" },
    ],
    recentOrders: [
      {
        _id: new ObjectId(ORDER_ID),
        storeId: "507f1f77bcf86cd799439011",
        orderStatus: "delivered",
        paymentStatus: "paid",
        pricing: {
          total: Decimal128.fromString("32.50"),
          currency: "BDT",
        },
        itemCount: 3,
        createdAt: new Date("2026-12-27T10:00:00.000Z"),
        updatedAt: new Date("2026-12-27T10:05:00.000Z"),
      },
    ],
  })

  assert.deepEqual(overview, {
    totalOrders: 5,
    totalSpending: { amount: "125.75", currency: "BDT" },
    spendingByCurrency: [{ amount: "125.75", currency: "BDT" }],
    pendingOrders: 1,
    deliveredOrders: 3,
    recentOrders: [
      {
        id: ORDER_ID,
        storeId: "507f1f77bcf86cd799439011",
        orderStatus: "delivered",
        paymentStatus: "paid",
        total: { amount: "32.50", currency: "BDT" },
        itemCount: 3,
        createdAt: "2026-12-27T10:00:00.000Z",
        updatedAt: "2026-12-27T10:05:00.000Z",
      },
    ],
  })
})

test("mapCustomerOverviewDocument handles empty and malformed data", () => {
  assert.deepEqual(mapCustomerOverviewDocument(undefined), {
    totalOrders: 0,
    totalSpending: { amount: "0.00", currency: "BDT" },
    spendingByCurrency: [],
    pendingOrders: 0,
    deliveredOrders: 0,
    recentOrders: [],
  })

  assert.throws(
    () =>
      mapCustomerOverviewDocument({
        totalSpending: { amount: "not-a-decimal", currency: "BDT" },
      }),
    /Invalid decimal amount/,
  )
})

test("getCustomerOverview requires CUSTOMER and scopes by session userId", async () => {
  let receivedUserId = ""
  const repo = {
    async getOverview(userId: string): Promise<CustomerOverview> {
      receivedUserId = userId
      return mapCustomerOverviewDocument(undefined)
    },
  }

  await assert.rejects(
    getCustomerOverview(null, { overviewRepository: repo }),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 401 &&
      error.code === "UNAUTHORIZED",
  )
  for (const role of ["ADMIN", "STORE_MANAGER", "DELIVERY_PERSON"] as const) {
    await assert.rejects(
      getCustomerOverview({ ...customer, role }, { overviewRepository: repo }),
      (error: unknown) =>
        error instanceof AppError &&
        error.status === 403 &&
        error.code === "FORBIDDEN",
    )
  }
  assert.equal(receivedUserId, "")

  const result = await getCustomerOverview(customer, {
    overviewRepository: repo,
  })
  assert.equal(result.totalOrders, 0)
  assert.equal(receivedUserId, USER_ID)
})

test("getCustomerOverview wraps unexpected aggregation failures without leaking details", async () => {
  await assert.rejects(
    getCustomerOverview(customer, {
      overviewRepository: {
        async getOverview(): Promise<CustomerOverview> {
          throw new Error("secret stack trace")
        },
      },
    }),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 500 &&
      error.code === "CUSTOMER_OVERVIEW_AGGREGATION_FAILED" &&
      !error.message.includes("secret"),
  )
})

test("customer overview schemas reject unexpected external input", () => {
  assert.deepEqual(parseOrThrow(customerOverviewQuerySchema, {}), {})
  assert.deepEqual(parseOrThrow(customerOverviewParamsSchema, {}), {})
  assert.deepEqual(parseOrThrow(customerOverviewBodySchema, {}), {})
  assert.throws(
    () => parseOrThrow(customerOverviewQuerySchema, { userId: USER_ID }),
    AppError,
  )
})
