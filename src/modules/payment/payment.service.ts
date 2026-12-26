import { randomUUID } from "node:crypto"

import { formatScaledDecimal, parseDecimalToScaled } from "../cart/services/cart-money.ts"
import type { OrderRecord } from "../order/types/order.types.ts"
import { paymentsCollection } from "./payment.model.ts"

const loadAllPayments = async() =>{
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

export default {
    loadAllPayments,
    calculateOrderTotal,
    createTransactionId
}