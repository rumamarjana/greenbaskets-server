import { Decimal128, ObjectId, type Document } from "mongodb"

import { db } from "../../../config/db.ts"
import {
  formatScaledDecimal,
  parseDecimalToScaled,
} from "../../cart/services/cart-money.ts"
import type {
  AdminTransaction,
  AdminTransactionPage,
  AdminTransactionQuery,
  AdminTransactionRepository,
  TransactionStatusFilter,
} from "../types/admin-transactions.types.ts"

const PAYMENT_COLLECTION = "payments"
const ORDER_COLLECTION = "orders"
const DEFAULT_CURRENCY = "BDT"

const STATUS_VALUES: Record<TransactionStatusFilter, string[]> = {
  succeeded: ["succeeded"],
  pending: ["requires_payment", "processing", "pending"],
  failed: ["failed"],
  refunded: ["refunded", "partially_refunded"],
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function toIdString(value: unknown): string {
  if (value instanceof ObjectId) {
    return value.toHexString()
  }
  return typeof value === "string" ? value : String(value ?? "")
}

function toDecimalString(value: unknown): string {
  if (value instanceof Decimal128) {
    return value.toString()
  }
  if (typeof value === "string" || typeof value === "number") {
    return String(value)
  }
  return "0"
}

function toIsoDate(value: unknown): string {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString()
  }
  if (typeof value === "string" || typeof value === "number") {
    const parsed = new Date(value)
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString()
    }
  }
  return ""
}

/** Maps the authoritative provider identifier to the label shown to admins. */
export function formatPaymentMethod(provider: unknown): string {
  if (provider === "provider_a" || provider === "sslcommerz") {
    return "SSLCommerz"
  }
  if (typeof provider === "string" && provider.trim()) {
    return provider
      .trim()
      .replace(/[_-]+/g, " ")
      .replace(/\b\w/g, (char) => char.toUpperCase())
  }
  return "Online Payment"
}

/**
 * Lookup tolerates both ObjectId and string `payments.orderId` values because
 * gateway callbacks store the validated query string while seed data uses ObjectId.
 */
export function buildAdminTransactionsPipeline(
  query: AdminTransactionQuery,
): Document[] {
  const searchText = query.q?.trim() ?? ""
  const searchRegex = searchText ? new RegExp(escapeRegExp(searchText), "i") : null
  const statusValues = query.status ? STATUS_VALUES[query.status] : null

  const match: Document = {}
  if (statusValues) {
    match.status = { $in: statusValues }
  }
  if (searchRegex) {
    match.$or = [
      { transactionIdText: { $regex: searchRegex } },
      { paymentIdText: { $regex: searchRegex } },
      { orderIdText: { $regex: searchRegex } },
      { customerNameText: { $regex: searchRegex } },
      { customerEmailText: { $regex: searchRegex } },
      { amountText: { $regex: searchRegex } },
      { paymentMethodText: { $regex: searchRegex } },
      { providerText: { $regex: searchRegex } },
      { status: { $regex: searchRegex } },
    ]
  }

  return [
    {
      $lookup: {
        from: ORDER_COLLECTION,
        let: { paymentOrderId: "$orderId" },
        pipeline: [
          {
            $match: {
              $expr: {
                $or: [
                  { $eq: ["$_id", "$$paymentOrderId"] },
                  {
                    $eq: [
                      { $toString: "$_id" },
                      { $toString: "$$paymentOrderId" },
                    ],
                  },
                ],
              },
            },
          },
          { $limit: 1 },
        ],
        as: "linkedOrder",
      },
    },
    { $unwind: { path: "$linkedOrder", preserveNullAndEmptyArrays: true } },
    {
      $addFields: {
        transactionIdText: {
          $ifNull: ["$providerPaymentIntentId", { $toString: "$_id" }],
        },
        paymentIdText: { $toString: "$_id" },
        orderIdText: { $toString: "$orderId" },
        amountText: {
          $toString: {
            $ifNull: ["$amount", 0],
          },
        },
        paymentMethodText: {
          $switch: {
            branches: [
              {
                case: { $in: ["$provider", ["provider_a", "sslcommerz"]] },
                then: "SSLCommerz",
              },
            ],
            default: { $ifNull: ["$provider", "Online Payment"] },
          },
        },
        providerText: { $ifNull: ["$provider", ""] },
        customerNameText: {
          $ifNull: [
            "$linkedOrder.customer.name",
            "$linkedOrder.deliveryDetails.contact.name",
            "",
          ],
        },
        customerEmailText: {
          $ifNull: [
            "$linkedOrder.customer.email",
            "$linkedOrder.deliveryDetails.contact.email",
            "",
          ],
        },
        sortDate: { $ifNull: ["$createdAt", "$updatedAt"] },
      },
    },
    ...(Object.keys(match).length > 0 ? [{ $match: match }] : []),
    {
      $facet: {
        items: [
          { $sort: { sortDate: -1, _id: -1 } },
          { $skip: (query.page - 1) * query.limit },
          { $limit: query.limit },
        ],
        total: [{ $count: "count" }],
      },
    },
  ]
}

/** Converts a persisted payment document (joined with its order) into an admin DTO. */
export function mapTransactionDocument(document: Document): AdminTransaction {
  const id = toIdString(document._id)
  const intentId =
    typeof document.providerPaymentIntentId === "string" &&
    document.providerPaymentIntentId.trim()
      ? document.providerPaymentIntentId.trim()
      : ""
  const linkedOrder =
    document.linkedOrder && typeof document.linkedOrder === "object"
      ? (document.linkedOrder as Document)
      : null
  const orderCustomer =
    linkedOrder?.customer && typeof linkedOrder.customer === "object"
      ? (linkedOrder.customer as Document)
      : null
  const orderContact =
    linkedOrder?.deliveryDetails &&
    typeof linkedOrder.deliveryDetails === "object"
      ? (linkedOrder.deliveryDetails as Document).contact
      : null
  const contactRecord =
    orderContact && typeof orderContact === "object"
      ? (orderContact as Document)
      : null

  const customerName =
    typeof orderCustomer?.name === "string" && orderCustomer.name.trim()
      ? orderCustomer.name.trim()
      : typeof contactRecord?.name === "string" && contactRecord.name.trim()
        ? contactRecord.name.trim()
        : ""
  const customerEmail =
    typeof orderCustomer?.email === "string" && orderCustomer.email.trim()
      ? orderCustomer.email.trim()
      : typeof contactRecord?.email === "string" && contactRecord.email.trim()
        ? contactRecord.email.trim()
        : null

  let amount = "0.00"
  try {
    amount = formatScaledDecimal(
      parseDecimalToScaled(toDecimalString(document.amount)),
    )
  } catch {
    amount = "0.00"
  }

  return {
    id,
    transactionId: intentId || id,
    orderId: toIdString(document.orderId),
    customer: customerName || customerEmail || "Unknown customer",
    customerEmail,
    amount,
    currency:
      typeof document.currency === "string" && document.currency.trim()
        ? document.currency.trim()
        : DEFAULT_CURRENCY,
    paymentMethod: formatPaymentMethod(document.provider),
    status:
      typeof document.status === "string" && document.status.trim()
        ? document.status.trim()
        : "pending",
    createdAt:
      toIsoDate(document.createdAt) || toIsoDate(document.updatedAt) || "",
  }
}

export const adminTransactionsRepository: AdminTransactionRepository = {
  async list(query: AdminTransactionQuery): Promise<AdminTransactionPage> {
    const rows = await db
      .collection<Document>(PAYMENT_COLLECTION)
      .aggregate(buildAdminTransactionsPipeline(query))
      .toArray()
    const facet = rows[0]
    const items = Array.isArray(facet?.items)
      ? facet.items.map(mapTransactionDocument)
      : []
    const totalEntry = Array.isArray(facet?.total) ? facet.total[0] : undefined
    const totalItems =
      typeof totalEntry?.count === "number" && Number.isFinite(totalEntry.count)
        ? totalEntry.count
        : 0
    const totalPages = Math.ceil(totalItems / query.limit)

    return {
      items,
      pagination: {
        page: query.page,
        limit: query.limit,
        totalItems,
        totalPages,
        hasNext: query.page < totalPages,
        hasPrevious: query.page > 1,
      },
    }
  },
}
