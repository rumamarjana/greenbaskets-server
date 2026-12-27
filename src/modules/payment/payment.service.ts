import { randomUUID } from "node:crypto"

import { Decimal128 } from "mongodb"

import { requireRole } from "../auth/services/role-authorization.ts"
import type { AuthenticatedUser } from "../auth/types/auth.types.ts"
import { formatScaledDecimal, parseDecimalToScaled } from "../cart/services/cart-money.ts"
import { markOrderPaid } from "../order/services/order.service.ts"
import type { OrderRecord } from "../order/types/order.types.ts"
import { paymentsCollection } from "./payment.model.ts"

/** Payment records are platform-wide revenue data; only ADMIN may list them. */
const loadAllPayments = async(caller: AuthenticatedUser | null = null) =>{
    requireRole(caller?.role ?? null, ["ADMIN"])
    const cursor = paymentsCollection.find();
    const result = await cursor.toArray();
    return result;
}

/** Derives the gateway amount from the persisted order's line items, not client input. */
const calculateOrderTotal = (order: OrderRecord): string => {
    const totalScaled = order.items.reduce(
        (sum, item) =>
            sum + parseDecimalToScaled(item.unitPrice.amount) * BigInt(item.quantity),
        0n,
    )
    return formatScaledDecimal(totalScaled)
}

/** Generates a fresh unique transaction ID for every payment init call. */
const createTransactionId = (): string => randomUUID()

/**
 * Marks the order paid and records a succeeded payment for the verified
 * transaction. Keyed by tran_id so replayed callbacks cannot create duplicates.
 */
const confirmPayment = async(input: {
    orderId: string
    tranId: string
    valId: string
    amount: string
    currency: string
}): Promise<boolean> => {
    const paid = await markOrderPaid(input.orderId, input.amount)
    if (!paid) return false

    const now = new Date()
    await paymentsCollection.updateOne(
        { _id: input.tranId },
        {
            $setOnInsert: {
                orderId: input.orderId,
                provider: "provider_a",
                providerPaymentIntentId: input.tranId,
                amount: Decimal128.fromString(input.amount),
                currency: input.currency,
                status: "succeeded",
                processedEventIds: [input.valId],
                capturedAt: now,
                createdAt: now,
                updatedAt: now,
            },
        },
        { upsert: true },
    )
    return true
}

export default {
    loadAllPayments,
    calculateOrderTotal,
    createTransactionId,
    confirmPayment
}