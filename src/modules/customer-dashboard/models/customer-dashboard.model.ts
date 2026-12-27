import { ObjectId, type Document } from "mongodb"

import { db } from "../../../config/db.ts"
import {
  formatScaledDecimal,
  parseDecimalToScaled,
} from "../../cart/services/cart-money.ts"
import type {
  CustomerMoney,
  CustomerOrderSummary,
  CustomerOverview,
} from "../types/customer-dashboard.types.ts"

export type CustomerOverviewRepository = {
  getOverview(userId: string): Promise<CustomerOverview>
}

const ORDER_COLLECTION = "orders"
const DEFAULT_CURRENCY = "BDT"
const RECENT_ORDERS_LIMIT = 5

/** Returns both ObjectId and string forms so mixed-schema references match. */
function userIdVariants(userId: string): Array<ObjectId | string> {
  return ObjectId.isValid(userId)
    ? [new ObjectId(userId), userId]
    : [userId]
}

function facetScalar(facet: string, field: string): Document {
  return { $ifNull: [{ $arrayElemAt: [`$${facet}.${field}`, 0] }, 0] }
}

/** Effective order status normalized to the customer dashboard vocabulary. */
function orderStatusExpression(): Document {
  return {
    $switch: {
      branches: [
        {
          case: {
            $eq: [{ $toLower: { $ifNull: ["$orderStatus", ""] } }, "delivered"],
          },
          then: "delivered",
        },
        {
          case: {
            $in: [
              { $toLower: { $ifNull: ["$orderStatus", ""] } },
              ["cancelled", "canceled", "rejected"],
            ],
          },
          then: "cancelled",
        },
        {
          case: {
            $or: [
              {
                $in: [
                  { $toLower: { $ifNull: ["$orderStatus", ""] } },
                  ["confirmed", "accepted", "preparing", "ready", "out_for_delivery"],
                ],
              },
              { $eq: ["$paymentStatus", "paid"] },
            ],
          },
          then: "processing",
        },
      ],
      default: "pending",
    },
  }
}

/**
 * Single collectionless aggregation pipeline scoped to the authenticated
 * customer's userId. `$documents` guarantees a complete zeroed result even when
 * the customer has no orders.
 */
export function buildCustomerOverviewPipeline(userId: string): Document[] {
  const userIds = userIdVariants(userId)
  const ordersMatch = { userId: { $in: userIds } }

  return [
    { $documents: [{}] },
    {
      $facet: {
        summary: [
          {
            $lookup: {
              from: ORDER_COLLECTION,
              pipeline: [
                { $match: ordersMatch },
                {
                  $group: {
                    _id: null,
                    totalOrders: { $sum: 1 },
                    pendingOrders: {
                      $sum: {
                        $cond: [
                          { $eq: [orderStatusExpression(), "pending"] },
                          1,
                          0,
                        ],
                      },
                    },
                    deliveredOrders: {
                      $sum: {
                        $cond: [
                          { $eq: [orderStatusExpression(), "delivered"] },
                          1,
                          0,
                        ],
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
        spending: [
          {
            $lookup: {
              from: ORDER_COLLECTION,
              pipeline: [
                {
                  $match: {
                    ...ordersMatch,
                    paymentStatus: "paid",
                    $expr: {
                      $not: {
                        $in: [
                          { $toLower: { $ifNull: ["$orderStatus", ""] } },
                          ["cancelled", "canceled", "rejected"],
                        ],
                      },
                    },
                  },
                },
                {
                  $project: {
                    _id: 0,
                    currency: {
                      $ifNull: ["$pricing.currency", DEFAULT_CURRENCY],
                    },
                    amount: "$pricing.total",
                  },
                },
                {
                  $group: {
                    _id: "$currency",
                    amount: { $sum: "$amount" },
                  },
                },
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
        recentOrders: [
          {
            $lookup: {
              from: ORDER_COLLECTION,
              pipeline: [
                { $match: ordersMatch },
                { $sort: { createdAt: -1, _id: -1 } },
                { $limit: RECENT_ORDERS_LIMIT },
                {
                  $project: {
                    _id: 1,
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
        totalOrders: facetScalar("summary", "totalOrders"),
        pendingOrders: facetScalar("summary", "pendingOrders"),
        deliveredOrders: facetScalar("summary", "deliveredOrders"),
        totalSpending: {
          amount: {
            $ifNull: [{ $arrayElemAt: ["$spending.primary.amount", 0] }, "0.00"],
          },
          currency: {
            $ifNull: [
              { $arrayElemAt: ["$spending.primary._id", 0] },
              DEFAULT_CURRENCY,
            ],
          },
        },
        spendingByCurrency: {
          $map: {
            input: { $ifNull: [{ $arrayElemAt: ["$spending.rows", 0] }, []] },
            as: "row",
            in: { amount: "$$row.amount", currency: "$$row._id" },
          },
        },
        recentOrders: "$recentOrders",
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
    throw new Error("Invalid decimal amount in customer dashboard aggregation.")
  }
}

function toMoney(value: unknown, currency: unknown): CustomerMoney {
  return {
    amount: toMoneyAmount(value),
    currency:
      typeof currency === "string" && currency.length > 0
        ? currency
        : DEFAULT_CURRENCY,
  }
}

function asDocuments(value: unknown): Document[] {
  return Array.isArray(value)
    ? value.filter(
        (entry): entry is Document =>
          Boolean(entry && typeof entry === "object"),
      )
    : []
}

function toOrderSummary(raw: Document): CustomerOrderSummary {
  const pricing =
    raw.pricing && typeof raw.pricing === "object"
      ? (raw.pricing as Document)
      : {}
  const currency =
    typeof pricing.currency === "string" && pricing.currency.length > 0
      ? pricing.currency
      : DEFAULT_CURRENCY

  return {
    id: toIdString(raw._id),
    storeId: toIdString(raw.storeId),
    orderStatus: typeof raw.orderStatus === "string" ? raw.orderStatus : "",
    paymentStatus: typeof raw.paymentStatus === "string" ? raw.paymentStatus : "",
    total: toMoney(pricing.total, currency),
    itemCount: toCount(raw.itemCount),
    createdAt: toIsoString(raw.createdAt),
    updatedAt: toIsoString(raw.updatedAt),
  }
}

/** Converts the aggregation output (including an empty result) to the API DTO. */
export function mapCustomerOverviewDocument(
  raw: Document | undefined,
): CustomerOverview {
  const source = raw ?? {}
  const spending =
    source.totalSpending && typeof source.totalSpending === "object"
      ? (source.totalSpending as Document)
      : {}

  return {
    totalOrders: toCount(source.totalOrders),
    totalSpending: toMoney(spending.amount, spending.currency),
    spendingByCurrency: asDocuments(source.spendingByCurrency).map((entry) =>
      toMoney(entry.amount, entry.currency),
    ),
    pendingOrders: toCount(source.pendingOrders),
    deliveredOrders: toCount(source.deliveredOrders),
    recentOrders: asDocuments(source.recentOrders)
      .slice(0, RECENT_ORDERS_LIMIT)
      .map(toOrderSummary),
  }
}

export const customerOverviewRepository: CustomerOverviewRepository = {
  async getOverview(userId: string): Promise<CustomerOverview> {
    const rows = await db
      .aggregate(buildCustomerOverviewPipeline(userId))
      .toArray()
    return mapCustomerOverviewDocument(rows[0])
  },
}
