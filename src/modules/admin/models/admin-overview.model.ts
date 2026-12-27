import { ObjectId, type Document } from "mongodb"

import { db } from "../../../config/db.ts"
import {
  formatScaledDecimal,
  parseDecimalToScaled,
} from "../../cart/services/cart-money.ts"
import type { AdminMoney, AdminOrderSummary, AdminOverview } from "../types/admin.types.ts"

export type AdminOverviewRepository = {
  getOverview(): Promise<AdminOverview>
}

const USER_COLLECTION = "user"
const STORE_COLLECTION = "stores"
const PRODUCT_COLLECTION = "products"
const ORDER_COLLECTION = "orders"
const PAYMENT_COLLECTION = "payments"

const DEFAULT_CURRENCY = "BDT"
const LATEST_ORDERS_LIMIT = 5

/**
 * Order statuses that represent a store-confirmed or further fulfilled order.
 * Payment confirmation (`paymentStatus: "paid"`) also counts as confirmed,
 * since it is the only authoritative order state transition implemented today.
 */
const CONFIRMED_ORDER_STATUSES = [
  "confirmed",
  "accepted",
  "preparing",
  "ready",
  "out_for_delivery",
  "delivered",
]

/** Provider-derived payment states that represent captured (non-refunded) revenue. */
const SUCCESSFUL_PAYMENT_STATUSES = ["succeeded", "partially_refunded"]

/** Refund states that reduce captured revenue. */
const COMPLETED_REFUND_STATUSES = ["succeeded", "completed", "processed"]

/** Extracts a scalar from a single-document `$facet` branch, defaulting to 0. */
function facetScalar(facet: string, field: string): Document {
  return {
    $ifNull: [{ $arrayElemAt: [`$${facet}.${field}`, 0] }, 0],
  }
}

/**
 * Single collectionless aggregation pipeline that computes all admin overview
 * metrics and the latest five orders in one round-trip. Each branch starts from
 * one synthetic document so empty collections still produce a complete result.
 */
export function buildAdminOverviewPipeline(): Document[] {
  const countLookup = (from: string, pipeline: Document[]) => [
    {
      $lookup: { from, pipeline, as: "result" },
    },
    { $unwind: "$result" },
    { $replaceRoot: { newRoot: "$result" } },
  ]

  return [
    { $documents: [{}] },
    {
      $facet: {
        users: [
          {
            $lookup: {
              from: USER_COLLECTION,
              pipeline: [
                {
                  $group: {
                    _id: null,
                    totalUsers: { $sum: 1 },
                    customers: {
                      $sum: { $cond: [{ $eq: ["$role", "CUSTOMER"] }, 1, 0] },
                    },
                    storeManagers: {
                      $sum: {
                        $cond: [{ $eq: ["$role", "STORE_MANAGER"] }, 1, 0],
                      },
                    },
                  },
                },
                { $project: { _id: 0 } },
              ],
              as: "result",
            },
          },
          { $unwind: "$result" },
          { $replaceRoot: { newRoot: "$result" } },
        ],
        activeStores: countLookup(STORE_COLLECTION, [
          { $match: { status: "active" } },
          { $count: "count" },
          { $project: { _id: 0 } },
        ]),
        products: countLookup(PRODUCT_COLLECTION, [
          { $match: { deletedAt: null } },
          { $count: "count" },
          { $project: { _id: 0 } },
        ]),
        orders: countLookup(ORDER_COLLECTION, [
          {
            $group: {
              _id: null,
              totalOrders: { $sum: 1 },
              confirmedOrders: {
                $sum: {
                  $cond: [
                    {
                      $or: [
                        {
                          $in: [
                            { $toLower: { $ifNull: ["$orderStatus", ""] } },
                            CONFIRMED_ORDER_STATUSES,
                          ],
                        },
                        { $eq: ["$paymentStatus", "paid"] },
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },
            },
          },
          { $project: { _id: 0 } },
        ]),
        payments: [
          {
            $lookup: {
              from: PAYMENT_COLLECTION,
              pipeline: [
                { $match: { status: { $in: SUCCESSFUL_PAYMENT_STATUSES } } },
                {
                  $project: {
                    _id: 0,
                    currency: { $ifNull: ["$currency", DEFAULT_CURRENCY] },
                    netAmount: {
                      $subtract: [
                        { $ifNull: ["$amount", 0] },
                        {
                          $ifNull: [
                            {
                              $sum: {
                                $map: {
                                  input: {
                                    $filter: {
                                      input: { $ifNull: ["$refunds", []] },
                                      as: "refund",
                                      cond: {
                                        $in: [
                                          {
                                            $ifNull: [
                                              "$$refund.status",
                                              "succeeded",
                                            ],
                                          },
                                          COMPLETED_REFUND_STATUSES,
                                        ],
                                      },
                                    },
                                  },
                                  as: "refund",
                                  in: { $ifNull: ["$$refund.amount", 0] },
                                },
                              },
                            },
                            0,
                          ],
                        },
                      ],
                    },
                  },
                },
                { $group: { _id: "$currency", amount: { $sum: "$netAmount" } } },
                { $sort: { amount: -1, _id: 1 } },
              ],
              as: "rows",
            },
          },
          {
            $project: {
              _id: 0,
              rows: 1,
              primary: { $arrayElemAt: ["$rows", 0] },
            },
          },
        ],
        latestOrders: [
          {
            $lookup: {
              from: ORDER_COLLECTION,
              pipeline: [
                { $sort: { createdAt: -1, _id: -1 } },
                { $limit: LATEST_ORDERS_LIMIT },
                {
                  $project: {
                    _id: 1,
                    userId: 1,
                    customer: 1,
                    storeId: 1,
                    orderStatus: 1,
                    paymentStatus: 1,
                    pricing: 1,
                    createdAt: 1,
                    updatedAt: 1,
                    itemCount: { $size: { $ifNull: ["$items", []] } },
                  },
                },
              ],
              as: "rows",
            },
          },
          { $unwind: "$rows" },
          { $replaceRoot: { newRoot: "$rows" } },
        ],
      },
    },
    {
      $project: {
        _id: 0,
        totalUsers: facetScalar("users", "totalUsers"),
        customers: facetScalar("users", "customers"),
        storeManagers: facetScalar("users", "storeManagers"),
        activeStores: facetScalar("activeStores", "count"),
        products: facetScalar("products", "count"),
        orders: facetScalar("orders", "totalOrders"),
        confirmedOrders: facetScalar("orders", "confirmedOrders"),
        successfulPaymentRevenue: {
          amount: {
            $ifNull: [{ $arrayElemAt: ["$payments.primary.amount", 0] }, "0.00"],
          },
          currency: {
            $ifNull: [
              { $arrayElemAt: ["$payments.primary._id", 0] },
              DEFAULT_CURRENCY,
            ],
          },
        },
        revenueByCurrency: {
          $map: {
            input: { $ifNull: [{ $arrayElemAt: ["$payments.rows", 0] }, []] },
            as: "row",
            in: { amount: "$$row.amount", currency: "$$row._id" },
          },
        },
        latestOrders: "$latestOrders",
      },
    },
  ]
}

function toCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0
}

function toIdString(value: unknown): string {
  if (value instanceof ObjectId) {
    return value.toHexString()
  }
  return typeof value === "string" ? value : ""
}

function toIsoString(value: unknown): string {
  if (value instanceof Date) {
    return value.toISOString()
  }
  return typeof value === "string" ? value : ""
}

function toMoneyAmount(value: unknown): string {
  if (value === null || value === undefined) {
    return "0.00"
  }
  try {
    return formatScaledDecimal(parseDecimalToScaled(String(value)))
  } catch {
    // Surface as an aggregation failure (500), not a client catalog-price error.
    throw new Error("Invalid decimal amount in admin overview aggregation.")
  }
}

function toMoney(value: unknown, currency: unknown): AdminMoney {
  return {
    amount: toMoneyAmount(value),
    currency:
      typeof currency === "string" && currency.length > 0
        ? currency
        : DEFAULT_CURRENCY,
  }
}

function toOrderSummary(raw: Document): AdminOrderSummary {
  const pricing =
    raw.pricing && typeof raw.pricing === "object"
      ? (raw.pricing as Document)
      : {}
  const currency =
    typeof pricing.currency === "string" && pricing.currency.length > 0
      ? pricing.currency
      : DEFAULT_CURRENCY
  const customer =
    raw.customer && typeof raw.customer === "object"
      ? (raw.customer as Document)
      : undefined

  return {
    id: toIdString(raw._id),
    userId: toIdString(raw.userId),
    ...(customer
      ? {
          customer: {
            userId: toIdString(customer.userId),
            name: typeof customer.name === "string" ? customer.name : "",
            email: typeof customer.email === "string" ? customer.email : "",
          },
        }
      : {}),
    storeId: toIdString(raw.storeId),
    orderStatus: typeof raw.orderStatus === "string" ? raw.orderStatus : "",
    paymentStatus: typeof raw.paymentStatus === "string" ? raw.paymentStatus : "",
    pricing: {
      subtotal: toMoney(pricing.subtotal, currency),
      total: toMoney(pricing.total, currency),
      currency,
    },
    itemCount: toCount(raw.itemCount),
    createdAt: toIsoString(raw.createdAt),
    updatedAt: toIsoString(raw.updatedAt),
  }
}

/** Converts the aggregation output (including an empty result) to the API DTO. */
export function mapOverviewDocument(raw: Document | undefined): AdminOverview {
  const source = raw ?? {}
  const revenue =
    source.successfulPaymentRevenue &&
    typeof source.successfulPaymentRevenue === "object"
      ? (source.successfulPaymentRevenue as Document)
      : {}
  const revenueByCurrency = Array.isArray(source.revenueByCurrency)
    ? source.revenueByCurrency
        .filter((entry): entry is Document => Boolean(entry && typeof entry === "object"))
        .map((entry) => toMoney(entry.amount, entry.currency))
    : []
  const latestOrders = Array.isArray(source.latestOrders)
    ? source.latestOrders
        .filter((entry): entry is Document => Boolean(entry && typeof entry === "object"))
        .slice(0, LATEST_ORDERS_LIMIT)
        .map(toOrderSummary)
    : []

  return {
    totalUsers: toCount(source.totalUsers),
    customers: toCount(source.customers),
    storeManagers: toCount(source.storeManagers),
    activeStores: toCount(source.activeStores),
    products: toCount(source.products),
    orders: toCount(source.orders),
    confirmedOrders: toCount(source.confirmedOrders),
    successfulPaymentRevenue: toMoney(revenue.amount, revenue.currency),
    revenueByCurrency,
    latestOrders,
  }
}

export const adminOverviewRepository: AdminOverviewRepository = {
  async getOverview(): Promise<AdminOverview> {
    const rows = await db.aggregate(buildAdminOverviewPipeline()).toArray()
    return mapOverviewDocument(rows[0])
  },
}
