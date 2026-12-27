import assert from "node:assert/strict"
import test from "node:test"

import { Decimal128, ObjectId, type Document } from "mongodb"

import type { AdminOverview } from "../../src/modules/admin/types/admin.types.ts"
import type { AuthenticatedUser } from "../../src/modules/auth/types/auth.types.ts"

// Prevent Better Auth / db module initialization from targeting a configured database.
process.env.MONGODB_URI =
  "mongodb://127.0.0.1:27017/greenbasket_admin_overview_unit_test?serverSelectionTimeoutMS=100"

const { AppError } = await import("../../src/lib/errors.ts")
const { parseOrThrow } = await import("../../src/lib/validation.ts")
const {
  buildAdminOverviewPipeline,
  mapOverviewDocument,
} = await import("../../src/modules/admin/models/admin-overview.model.ts")
const { getAdminOverview } = await import(
  "../../src/modules/admin/services/admin.service.ts"
)
const {
  adminOverviewBodySchema,
  adminOverviewParamsSchema,
  adminOverviewQuerySchema,
} = await import("../../src/modules/admin/validation/admin.validation.ts")
const admin: AuthenticatedUser = {
  id: "admin-1",
  name: "Platform Admin",
  email: "admin@example.com",
  role: "ADMIN",
}

function findings(lookupStage: Document): Document[] {
  return (lookupStage.$lookup as Document).pipeline as Document[]
}

function currentMonthKey(): string {
  const now = new Date()
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`
}

test("buildAdminOverviewPipeline uses a single $documents + $facet aggregation across collections", () => {
  const pipeline = buildAdminOverviewPipeline()

  assert.deepEqual(pipeline[0], { $documents: [{}] })
  const facet = (pipeline[1] as Document).$facet as Record<string, Document[]>
  assert.deepEqual(Object.keys(facet).sort(), [
    "activeStores",
    "latestOrders",
    "monthlyOrders",
    "monthlyRevenue",
    "orderStatus",
    "orders",
    "payments",
    "products",
    "topProducts",
    "users",
  ])

  const lookups = Object.values(facet).flatMap((branch) =>
    branch
      .filter((stage) => "$lookup" in stage)
      .map((stage) => (stage.$lookup as Document).from),
  )
  assert.deepEqual(lookups.sort(), [
    "orders",
    "orders",
    "orders",
    "orders",
    "orders",
    "payments",
    "payments",
    "products",
    "stores",
    "user",
  ])

  const usersGroup = findings(facet.users[0])[0].$group as Document
  assert.equal(usersGroup.totalUsers.$sum, 1)
  assert.equal(usersGroup.customers.$sum.$cond[0].$eq[1], "CUSTOMER")
  assert.equal(usersGroup.storeManagers.$sum.$cond[0].$eq[1], "STORE_MANAGER")

  const activeStoresPipeline = findings(facet.activeStores[0])
  assert.deepEqual(activeStoresPipeline[0].$match, { status: "active" })

  const productsPipeline = findings(facet.products[0])
  assert.deepEqual(productsPipeline[0].$match, { deletedAt: null })

  const ordersGroup = findings(facet.orders[0])[0].$group as Document
  const confirmedCondition = ordersGroup.confirmedOrders.$sum.$cond[0]
  assert.equal(confirmedCondition.$or[0].$in[1].includes("confirmed"), true)
  assert.deepEqual(confirmedCondition.$or[1], { $eq: ["$paymentStatus", "paid"] })

  const paymentsPipeline = findings(facet.payments[0])
  assert.deepEqual(paymentsPipeline[0].$match, {
    status: { $in: ["succeeded", "partially_refunded"] },
  })
  const paymentProjection = paymentsPipeline[1].$project as Document
  assert.deepEqual(Object.keys(paymentProjection).sort(), [
    "_id",
    "currency",
    "netAmount",
  ])
  assert.equal(paymentProjection._id, 0)
  assert.equal(paymentsPipeline[2].$group.amount.$sum, "$netAmount")
  assert.equal(paymentsPipeline[2].$group._id, "$currency")
  assert.deepEqual(paymentsPipeline[3].$sort, { amount: -1, _id: 1 })

  const monthlyRevenuePipeline = findings(facet.monthlyRevenue[0])
  assert.deepEqual(monthlyRevenuePipeline[0].$match.status, {
    $in: ["succeeded", "partially_refunded"],
  })
  assert.equal(monthlyRevenuePipeline[2].$group.amount.$sum, "$netAmount")

  const monthlyOrdersPipeline = findings(facet.monthlyOrders[0])
  assert.deepEqual(monthlyOrdersPipeline[0].$match, {
    createdAt: { $type: "date" },
  })

  const orderStatusPipeline = findings(facet.orderStatus[0])
  assert.equal(orderStatusPipeline[0].$group.count.$sum, 1)

  const topProductsPipeline = findings(facet.topProducts[0])
  assert.deepEqual(topProductsPipeline[1], { $unwind: "$items" })
  assert.equal(topProductsPipeline[3].$sort.unitsSold, -1)
  assert.equal(topProductsPipeline[4].$limit, 5)

  const latestOrdersPipeline = findings(facet.latestOrders[0])
  assert.deepEqual(latestOrdersPipeline[0].$sort, { createdAt: -1, _id: -1 })
  assert.equal(latestOrdersPipeline[1].$limit, 5)

  const projection = pipeline[2] as Document
  assert.equal((projection.$project as Document)._id, 0)
})

test("mapOverviewDocument converts aggregation output into structured JSON", () => {
  const orderId = new ObjectId()
  const createdAt = new Date("2026-12-27T10:00:00.000Z")
  const updatedAt = new Date("2026-12-27T10:05:00.000Z")

  const overview = mapOverviewDocument({
    totalUsers: 10,
    customers: 7,
    storeManagers: 2,
    activeStores: 3,
    products: 42,
    orders: 8,
    confirmedOrders: 5,
    successfulPaymentRevenue: {
      amount: Decimal128.fromString("1234.50"),
      currency: "BDT",
    },
    revenueByCurrency: [
      { amount: Decimal128.fromString("1234.50"), currency: "BDT" },
      { amount: Decimal128.fromString("20.00"), currency: "USD" },
    ],
    monthlyRevenue: [
      {
        month: currentMonthKey(),
        currency: "BDT",
        amount: Decimal128.fromString("1234.50"),
      },
      {
        month: currentMonthKey(),
        currency: "USD",
        amount: Decimal128.fromString("20.00"),
      },
    ],
    monthlyOrders: [{ month: currentMonthKey(), count: 4 }],
    orderStatusBreakdown: [
      { status: "paid", count: 3 },
      { status: "pending", count: 5 },
    ],
    topProducts: [
      {
        productId: new ObjectId(),
        name: "Organic Bananas",
        currency: "BDT",
        unitsSold: 12,
        revenue: Decimal128.fromString("240.00"),
      },
    ],
    latestOrders: [
      {
        _id: orderId,
        userId: "customer-1",
        customer: { userId: "customer-1", name: "Asha", email: "asha@example.com" },
        storeId: "store-1",
        orderStatus: "confirmed",
        paymentStatus: "paid",
        pricing: {
          subtotal: Decimal128.fromString("100.00"),
          total: Decimal128.fromString("120.00"),
          currency: "BDT",
        },
        itemCount: 3,
        createdAt,
        updatedAt,
      },
    ],
  })

  assert.deepEqual(overview, {
    totalUsers: 10,
    customers: 7,
    storeManagers: 2,
    activeStores: 3,
    products: 42,
    orders: 8,
    confirmedOrders: 5,
    successfulPaymentRevenue: { amount: "1234.50", currency: "BDT" },
    revenueByCurrency: [
      { amount: "1234.50", currency: "BDT" },
      { amount: "20.00", currency: "USD" },
    ],
    monthlyTrend: [
      ...Array.from({ length: 5 }, (_, index) => {
        const date = new Date()
        date.setUTCMonth(date.getUTCMonth() - (5 - index), 1)
        return {
          month: `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`,
          label: new Intl.DateTimeFormat("en-US", {
            month: "short",
            timeZone: "UTC",
          }).format(date),
          revenue: { amount: "0.00", currency: "BDT" },
          orders: 0,
        }
      }),
      {
        month: currentMonthKey(),
        label: new Intl.DateTimeFormat("en-US", {
          month: "short",
          timeZone: "UTC",
        }).format(new Date()),
        revenue: { amount: "1234.50", currency: "BDT" },
        orders: 4,
      },
    ],
    orderStatusBreakdown: [
      { status: "Paid", count: 3 },
      { status: "Pending", count: 5 },
    ],
    topProducts: [
      {
        productId: overview.topProducts[0].productId,
        name: "Organic Bananas",
        unitsSold: 12,
        revenue: { amount: "240.00", currency: "BDT" },
      },
    ],
    latestOrders: [
      {
        id: orderId.toHexString(),
        userId: "customer-1",
        customer: {
          userId: "customer-1",
          name: "Asha",
          email: "asha@example.com",
        },
        storeId: "store-1",
        orderStatus: "confirmed",
        paymentStatus: "paid",
        pricing: {
          subtotal: { amount: "100.00", currency: "BDT" },
          total: { amount: "120.00", currency: "BDT" },
          currency: "BDT",
        },
        itemCount: 3,
        createdAt: "2026-12-27T10:00:00.000Z",
        updatedAt: "2026-12-27T10:05:00.000Z",
      },
    ],
  })
})

test("mapOverviewDocument handles empty and partial aggregation results", () => {
  assert.deepEqual(mapOverviewDocument(undefined), {
    totalUsers: 0,
    customers: 0,
    storeManagers: 0,
    activeStores: 0,
    products: 0,
    orders: 0,
    confirmedOrders: 0,
    successfulPaymentRevenue: { amount: "0.00", currency: "BDT" },
    revenueByCurrency: [],
    latestOrders: [],
    monthlyTrend: Array.from({ length: 6 }, (_, index) => {
      const date = new Date()
      date.setUTCMonth(date.getUTCMonth() - (5 - index), 1)
      return {
        month: `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`,
        label: new Intl.DateTimeFormat("en-US", {
          month: "short",
          timeZone: "UTC",
        }).format(date),
        revenue: { amount: "0.00", currency: "BDT" },
        orders: 0,
      }
    }),
    orderStatusBreakdown: [],
    topProducts: [],
  })

  const partial = mapOverviewDocument({
    totalUsers: 1,
    latestOrders: [{ _id: new ObjectId(), pricing: {} }],
    orderStatusBreakdown: [{ status: "out_for_delivery", count: 2 }],
  })
  assert.deepEqual(partial.orderStatusBreakdown, [
    { status: "Out For Delivery", count: 2 },
  ])
  assert.equal(partial.totalUsers, 1)
  assert.equal(partial.orders, 0)
  assert.equal(partial.latestOrders.length, 1)
  assert.equal(partial.latestOrders[0].pricing.total.amount, "0.00")
  assert.equal(partial.latestOrders[0].pricing.total.currency, "BDT")
})

test("getAdminOverview requires authentication and the ADMIN role", async () => {
  let calls = 0
  const repo = {
    async getOverview(): Promise<AdminOverview> {
      calls += 1
      return mapOverviewDocument(undefined)
    },
  }

  await assert.rejects(
    getAdminOverview(null, { overviewRepository: repo }),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 401 &&
      error.code === "UNAUTHORIZED",
  )

  for (const role of ["CUSTOMER", "STORE_MANAGER", "DELIVERY_PERSON"] as const) {
    await assert.rejects(
      getAdminOverview({ ...admin, role }, { overviewRepository: repo }),
      (error: unknown) =>
        error instanceof AppError &&
        error.status === 403 &&
        error.code === "FORBIDDEN",
    )
  }

  assert.equal(calls, 0)

  const result = await getAdminOverview(admin, { overviewRepository: repo })
  assert.equal(result.totalUsers, 0)
  assert.equal(calls, 1)
})

test("getAdminOverview wraps unexpected aggregation failures without leaking details", async () => {
  await assert.rejects(
    getAdminOverview(admin, {
      overviewRepository: {
        async getOverview(): Promise<AdminOverview> {
          throw new Error("secret connection string / stack trace")
        },
      },
    }),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 500 &&
      error.code === "OVERVIEW_AGGREGATION_FAILED" &&
      !error.message.includes("secret"),
  )
})

test("mapOverviewDocument surfaces malformed decimal data as an aggregation failure, not a 422", async () => {
  await assert.rejects(
    getAdminOverview(admin, {
      overviewRepository: {
        async getOverview(): Promise<AdminOverview> {
          return mapOverviewDocument({
            successfulPaymentRevenue: { amount: "not-a-decimal", currency: "BDT" },
          })
        },
      },
    }),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 500 &&
      error.code === "OVERVIEW_AGGREGATION_FAILED",
  )
})

test("admin overview schemas reject unexpected external input", () => {
  assert.deepEqual(parseOrThrow(adminOverviewQuerySchema, {}), {})
  assert.deepEqual(parseOrThrow(adminOverviewParamsSchema, {}), {})
  assert.deepEqual(parseOrThrow(adminOverviewBodySchema, {}), {})

  for (const schema of [
    adminOverviewQuerySchema,
    adminOverviewParamsSchema,
    adminOverviewBodySchema,
  ]) {
    assert.throws(() => parseOrThrow(schema, { unexpected: "value" }), AppError)
  }
})
