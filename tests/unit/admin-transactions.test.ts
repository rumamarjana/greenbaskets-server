import assert from "node:assert/strict"
import test from "node:test"

import { Decimal128, ObjectId, type Document } from "mongodb"

import { AppError } from "../../src/lib/errors.ts"
import {
  buildAdminTransactionsPipeline,
  formatPaymentMethod,
  mapTransactionDocument,
} from "../../src/modules/admin/models/admin-transactions.model.ts"
import { getAdminTransactions } from "../../src/modules/admin/services/admin.service.ts"
import type {
  AdminTransactionPage,
  AdminTransactionRepository,
} from "../../src/modules/admin/types/admin-transactions.types.ts"
import { adminTransactionsQuerySchema } from "../../src/modules/admin/validation/admin.validation.ts"
import type { AuthenticatedUser } from "../../src/modules/auth/types/auth.types.ts"

const admin: AuthenticatedUser = {
  id: "admin-1",
  name: "Admin",
  email: "admin@example.com",
  role: "ADMIN",
}
const customer: AuthenticatedUser = {
  id: "customer-1",
  name: "Shopper",
  email: "shopper@example.com",
  role: "CUSTOMER",
}

const PAYMENT_ID = new ObjectId().toHexString()
const ORDER_ID = new ObjectId().toHexString()

test("adminTransactionsQuerySchema validates and normalizes external query input", () => {
  assert.deepEqual(adminTransactionsQuerySchema.parse({}), {
    q: undefined,
    status: undefined,
    page: 1,
    limit: 10,
  })
  assert.deepEqual(
    adminTransactionsQuerySchema.parse({
      q: "  apples  ",
      status: "succeeded",
      page: "3",
      limit: "25",
    }),
    { q: "apples", status: "succeeded", page: 3, limit: 25 },
  )
  assert.deepEqual(
    adminTransactionsQuerySchema.parse({ search: "pay", status: "all" }),
    { q: "pay", status: undefined, page: 1, limit: 10 },
  )

  assert.equal(
    adminTransactionsQuerySchema.safeParse({ status: "unknown" }).success,
    false,
  )
  assert.equal(adminTransactionsQuerySchema.safeParse({ page: "0" }).success, false)
  assert.equal(adminTransactionsQuerySchema.safeParse({ limit: "101" }).success, false)
  assert.equal(
    adminTransactionsQuerySchema.safeParse({ storeId: ORDER_ID }).success,
    false,
  )
  assert.equal(
    adminTransactionsQuerySchema.safeParse({ status: "succeeded", userId: "x" })
      .success,
    false,
  )
})

test("buildAdminTransactionsPipeline joins orders, escapes search, filters status, and paginates", () => {
  const pipeline = buildAdminTransactionsPipeline({
    q: "a.b*",
    status: "refunded",
    page: 3,
    limit: 20,
  })

  const lookup = pipeline.find((stage) => "$lookup" in stage) as {
    $lookup: { from: string; let: Document; pipeline: Document[] }
  }
  assert.equal(lookup.$lookup.from, "orders")
  assert.ok(
    lookup.$lookup.pipeline.some(
      (stage) => stage.$match && "$expr" in stage.$match,
    ),
  )

  const match = pipeline.find((stage) => "$match" in stage) as {
    $match: { status: { $in: string[] }; $or: Array<{ status: { $regex: RegExp } }> }
  }
  assert.deepEqual(match.$match.status.$in, ["refunded", "partially_refunded"])
  const statusRegex = match.$match.$or.at(-1)?.status.$regex
  assert.ok(statusRegex instanceof RegExp)
  assert.equal(statusRegex.source, "a\\.b\\*")

  const facet = pipeline.find((stage) => "$facet" in stage) as {
    $facet: { items: Document[]; total: Document[] }
  }
  assert.deepEqual(facet.$facet.items, [
    { $sort: { sortDate: -1, _id: -1 } },
    { $skip: 40 },
    { $limit: 20 },
  ])
})

test("mapTransactionDocument normalizes persisted payment and linked order data", () => {
  const document: Document = {
    _id: new ObjectId(PAYMENT_ID),
    orderId: ORDER_ID,
    provider: "provider_a",
    providerPaymentIntentId: "pi_synthetic_0001",
    amount: Decimal128.fromString("13.76"),
    currency: "BDT",
    status: "succeeded",
    createdAt: new Date("2026-12-18T10:17:00.000Z"),
    linkedOrder: {
      customer: { name: "Fatemah Aster", email: "fatemah@example.com" },
      deliveryDetails: { contact: { name: "Fallback Name" } },
    },
  }

  assert.deepEqual(mapTransactionDocument(document), {
    id: PAYMENT_ID,
    transactionId: "pi_synthetic_0001",
    orderId: ORDER_ID,
    customer: "Fatemah Aster",
    customerEmail: "fatemah@example.com",
    amount: "13.76",
    currency: "BDT",
    paymentMethod: "SSLCommerz",
    status: "succeeded",
    createdAt: "2026-12-18T10:17:00.000Z",
  })

  const stringIdDocument: Document = {
    _id: PAYMENT_ID,
    orderId: new ObjectId(ORDER_ID),
    provider: "bkash",
    amount: "42.5",
    currency: "USD",
    status: "failed",
    createdAt: "2026-12-19T09:00:00.000Z",
    linkedOrder: {
      deliveryDetails: { contact: { name: "Rahim Uddin" } },
    },
  }
  const mapped = mapTransactionDocument(stringIdDocument)
  assert.equal(mapped.transactionId, PAYMENT_ID)
  assert.equal(mapped.orderId, ORDER_ID)
  assert.equal(mapped.customer, "Rahim Uddin")
  assert.equal(mapped.customerEmail, null)
  assert.equal(mapped.amount, "42.50")
  assert.equal(mapped.paymentMethod, "Bkash")
  assert.equal(formatPaymentMethod(null), "Online Payment")
})

test("getAdminTransactions enforces ADMIN authorization and handles repository failures", async () => {
  const page: AdminTransactionPage = {
    items: [],
    pagination: {
      page: 1,
      limit: 10,
      totalItems: 0,
      totalPages: 0,
      hasNext: false,
      hasPrevious: false,
    },
  }
  let receivedQuery: unknown = null
  const repository: AdminTransactionRepository = {
    async list(query) {
      receivedQuery = query
      return page
    },
  }
  const deps = { transactionRepository: repository }
  const input = { q: "pi_1", status: "succeeded" as const, page: 2, limit: 5 }

  await assert.rejects(
    getAdminTransactions(null, input, deps),
    (error: unknown) => error instanceof AppError && error.status === 401,
  )
  await assert.rejects(
    getAdminTransactions(customer, input, deps),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 403 &&
      error.code === "FORBIDDEN",
  )

  assert.equal(await getAdminTransactions(admin, input, deps), page)
  assert.deepEqual(receivedQuery, input)

  await assert.rejects(
    getAdminTransactions(admin, input, {
      transactionRepository: {
        async list() {
          throw new Error("database unavailable")
        },
      },
    }),
    (error: unknown) =>
      error instanceof AppError &&
      error.status === 500 &&
      error.code === "TRANSACTIONS_LOAD_FAILED",
  )
})
