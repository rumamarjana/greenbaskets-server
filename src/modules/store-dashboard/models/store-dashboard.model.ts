import { ObjectId, type Document } from "mongodb"

import { db } from "../../../config/db.ts"
import {
  formatScaledDecimal,
  parseDecimalToScaled,
} from "../../cart/services/cart-money.ts"
import type {
  StoreMoney,
  StoreOrderStatusCount,
  StoreOverview,
  StoreProductSummary,
} from "../types/store-dashboard.types.ts"

export type StoreOverviewRepository = {
  getOverview(storeId: string, storeName?: string | null): Promise<StoreOverview>
}

const PRODUCT_COLLECTION = "products"
const INVENTORY_COLLECTION = "inventory"
const ORDER_COLLECTION = "orders"
const PAYMENT_COLLECTION = "payments"

const DEFAULT_CURRENCY = "BDT"
const LOW_STOCK_THRESHOLD = 10
const PRODUCT_STATUSES = ["active", "draft"]
const SUCCESSFUL_PAYMENT_STATUSES = ["succeeded", "partially_refunded"]
const COMPLETED_REFUND_STATUSES = ["succeeded", "completed", "processed"]
const ORDER_STATUS_BUCKETS = [
  "Pending",
  "Processing",
  "Ready for Delivery",
  "Delivered",
]

/** Returns both ObjectId and string forms so mixed-schema references match. */
function storeIdVariants(storeId: string): Array<ObjectId | string> {
  return ObjectId.isValid(storeId)
    ? [new ObjectId(storeId), storeId]
    : [storeId]
}

function facetScalar(facet: string, field: string): Document {
  return { $ifNull: [{ $arrayElemAt: [`$${facet}.${field}`, 0] }, 0] }
}

function productLookupStage(storeIds: Array<ObjectId | string>): Document {
  return {
    $lookup: {
      from: PRODUCT_COLLECTION,
      pipeline: [
        {
          $match: {
            storeId: { $in: storeIds },
            status: { $in: PRODUCT_STATUSES },
            deletedAt: null,
          },
        },
      ],
      as: "products",
    },
  }
}

function inventoryLookupStage(storeIds: Array<ObjectId | string>): Document {
  return {
    $lookup: {
      from: INVENTORY_COLLECTION,
      let: { productId: "$_id" },
      pipeline: [
        {
          $match: {
            $expr: {
              $and: [
                { $eq: ["$productId", "$$productId"] },
                { $in: ["$storeId", storeIds] },
              ],
            },
          },
        },
        { $limit: 1 },
      ],
      as: "inventory",
    },
  }
}

function netPaymentAmountExpression(): Document {
  return {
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
                        { $ifNull: ["$$refund.status", "succeeded"] },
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
  }
}

/**
 * Builds the store-scoped aggregation pipeline. All branches filter by the
 * manager's assigned storeId; starting from one synthetic document guarantees a
 * complete result even when a store has no products, orders, or payments.
 */
export function buildStoreOverviewPipeline(storeId: string): Document[] {
  const storeIds = storeIdVariants(storeId)
  const ordersMatch = { storeId: { $in: storeIds } }

  const effectiveStatusExpression: Document = {
    $switch: {
      branches: [
        {
          case: {
            $eq: [{ $toLower: { $ifNull: ["$orderStatus", ""] } }, "delivered"],
          },
          then: "Delivered",
        },
        {
          case: {
            $in: [
              { $toLower: { $ifNull: ["$orderStatus", ""] } },
              ["ready", "ready_for_delivery", "out_for_delivery"],
            ],
          },
          then: "Ready for Delivery",
        },
        {
          case: {
            $or: [
              {
                $in: [
                  { $toLower: { $ifNull: ["$orderStatus", ""] } },
                  ["confirmed", "accepted", "preparing", "processing"],
                ],
              },
              { $eq: ["$paymentStatus", "paid"] },
            ],
          },
          then: "Processing",
        },
      ],
      default: "Pending",
    },
  }

  return [
    { $documents: [{}] },
    {
      $facet: {
        productMetrics: [
          productLookupStage(storeIds),
          { $unwind: "$products" },
          inventoryLookupStage(storeIds),
          {
            $addFields: {
              effectiveStock: {
                $ifNull: [
                  { $arrayElemAt: ["$inventory.available", 0] },
                  "$products.stock",
                ],
              },
              reorderLevel: {
                $ifNull: [
                  { $arrayElemAt: ["$inventory.reorderLevel", 0] },
                  LOW_STOCK_THRESHOLD,
                ],
              },
            },
          },
          {
            $group: {
              _id: null,
              totalProducts: { $sum: 1 },
              availableProducts: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        { $eq: ["$products.status", "active"] },
                        {
                          $or: [
                            { $eq: ["$effectiveStock", null] },
                            { $gt: ["$effectiveStock", 0] },
                          ],
                        },
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },
              lowStockProducts: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        { $eq: ["$products.status", "active"] },
                        { $gt: ["$effectiveStock", 0] },
                        { $lte: ["$effectiveStock", "$reorderLevel"] },
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },
              outOfStockProducts: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        { $eq: ["$products.status", "active"] },
                        { $lte: ["$effectiveStock", 0] },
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
        ],
        products: [
          productLookupStage(storeIds),
          { $unwind: "$products" },
          inventoryLookupStage(storeIds),
          {
            $addFields: {
              effectiveStock: {
                $ifNull: [
                  { $arrayElemAt: ["$inventory.available", 0] },
                  "$products.stock",
                ],
              },
            },
          },
          { $sort: { "products.createdAt": -1, "products._id": -1 } },
          {
            $project: {
              _id: 0,
              id: "$products._id",
              name: "$products.name",
              price: "$products.price",
              unit: "$products.unit",
              stock: "$effectiveStock",
              image: {
                $ifNull: [{ $arrayElemAt: ["$products.imageKeys", 0] }, null],
              },
            },
          },
        ],
        orderStatus: [
          {
            $lookup: {
              from: ORDER_COLLECTION,
              pipeline: [
                { $match: ordersMatch },
                {
                  $group: {
                    _id: effectiveStatusExpression,
                    count: { $sum: 1 },
                  },
                },
                { $project: { _id: 0, status: "$_id", count: 1 } },
                { $sort: { count: -1, status: 1 } },
              ],
              as: "rows",
            },
          },
          { $unwind: "$rows" },
          { $replaceRoot: { newRoot: "$rows" } },
        ],
        sales: [
          {
            $lookup: {
              from: ORDER_COLLECTION,
              pipeline: [
                { $match: ordersMatch },
                { $project: { _id: 1 } },
              ],
              as: "orders",
            },
          },
          {
            $project: {
              orderIds: {
                $filter: {
                  input: {
                    $reduce: {
                      input: "$orders",
                      initialValue: [],
                      in: {
                        $concatArrays: [
                          "$$value",
                          [
                            { $toString: "$$this._id" },
                            {
                              $convert: {
                                input: { $toString: "$$this._id" },
                                to: "objectId",
                                onError: null,
                                onNull: null,
                              },
                            },
                          ],
                        ],
                      },
                    },
                  },
                  as: "id",
                  cond: { $ne: ["$$id", null] },
                },
              },
            },
          },
          {
            $lookup: {
              from: PAYMENT_COLLECTION,
              let: { orderIds: "$orderIds" },
              pipeline: [
                {
                  $match: {
                    status: { $in: SUCCESSFUL_PAYMENT_STATUSES },
                    $expr: { $in: ["$orderId", "$$orderIds"] },
                  },
                },
                {
                  $project: {
                    _id: 0,
                    currency: { $ifNull: ["$currency", DEFAULT_CURRENCY] },
                    netAmount: netPaymentAmountExpression(),
                  },
                },
                {
                  $group: {
                    _id: "$currency",
                    amount: { $sum: "$netAmount" },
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
      },
    },
    {
      $project: {
        _id: 0,
        totalProducts: facetScalar("productMetrics", "totalProducts"),
        availableProducts: facetScalar("productMetrics", "availableProducts"),
        lowStockProducts: facetScalar("productMetrics", "lowStockProducts"),
        outOfStockProducts: facetScalar("productMetrics", "outOfStockProducts"),
        orderStatusBreakdown: "$orderStatus",
        salesByCurrency: {
          $map: {
            input: { $ifNull: [{ $arrayElemAt: ["$sales.rows", 0] }, []] },
            as: "row",
            in: { amount: "$$row.amount", currency: "$$row._id" },
          },
        },
        totalSales: {
          amount: {
            $ifNull: [{ $arrayElemAt: ["$sales.primary.amount", 0] }, "0.00"],
          },
          currency: {
            $ifNull: [
              { $arrayElemAt: ["$sales.primary._id", 0] },
              DEFAULT_CURRENCY,
            ],
          },
        },
        products: "$products",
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

function toMoneyAmount(value: unknown): string {
  if (value === null || value === undefined) {
    return "0.00"
  }
  try {
    return formatScaledDecimal(parseDecimalToScaled(String(value)))
  } catch {
    throw new Error("Invalid decimal amount in store dashboard aggregation.")
  }
}

function toMoney(value: unknown, currency: unknown): StoreMoney {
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

function toProductSummary(raw: Document): StoreProductSummary {
  const price =
    raw.price && typeof raw.price === "object" ? (raw.price as Document) : {}
  const currency =
    typeof price.currency === "string" && price.currency.length > 0
      ? price.currency
      : DEFAULT_CURRENCY
  const image =
    typeof raw.image === "string" && raw.image.length > 0 ? raw.image : null

  return {
    id: toIdString(raw.id),
    name: typeof raw.name === "string" ? raw.name : "",
    price: toMoney(price.amount, currency),
    unit: typeof raw.unit === "string" ? raw.unit : "",
    stock: toCount(raw.stock),
    image,
  }
}

/** Converts the aggregation output (including an empty result) to the API DTO. */
export function mapStoreOverviewDocument(
  raw: Document | undefined,
  storeId: string | null,
  storeName: string | null = null,
): StoreOverview {
  const source = raw ?? {}
  const salesByCurrency = asDocuments(source.salesByCurrency).map((entry) =>
    toMoney(entry.amount, entry.currency),
  )
  const totalSalesValue =
    source.totalSales && typeof source.totalSales === "object"
      ? (source.totalSales as Document)
      : {}
  const countsByStatus = new Map<string, number>()
  for (const entry of asDocuments(source.orderStatusBreakdown)) {
    if (typeof entry.status === "string") {
      countsByStatus.set(entry.status, toCount(entry.count))
    }
  }
  const orderStatusBreakdown: StoreOrderStatusCount[] = ORDER_STATUS_BUCKETS.map(
    (status) => ({ status, count: countsByStatus.get(status) ?? 0 }),
  )
  const products = asDocuments(source.products).map(toProductSummary)
  const totalOrders = orderStatusBreakdown.reduce(
    (sum, entry) => sum + entry.count,
    0,
  )
  const pendingOrders = countsByStatus.get("Pending") ?? 0

  return {
    storeId,
    storeName,
    totalProducts: toCount(source.totalProducts),
    availableProducts: toCount(source.availableProducts),
    lowStockProducts: toCount(source.lowStockProducts),
    outOfStockProducts: toCount(source.outOfStockProducts),
    totalOrders,
    pendingOrders,
    completedOrders: totalOrders - pendingOrders,
    totalSales: toMoney(totalSalesValue.amount, totalSalesValue.currency),
    salesByCurrency,
    orderStatusBreakdown,
    products,
  }
}

export const storeOverviewRepository: StoreOverviewRepository = {
  async getOverview(
    storeId: string,
    storeName: string | null = null,
  ): Promise<StoreOverview> {
    const rows = await db
      .aggregate(buildStoreOverviewPipeline(storeId))
      .toArray()
    return mapStoreOverviewDocument(rows[0], storeId, storeName)
  },
}
