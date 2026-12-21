
import { Decimal128 } from "mongodb";
import { db } from "../../config/db.ts";
export type PaymentProvider = "provider_a";

export type PaymentStatus =
  | "requires_payment"
  | "processing"
  | "succeeded"
  | "failed"
  | "refunded"
  | "partially_refunded";

export interface PaymentAttempt {
  at: Date;
  providerStatus: string;
  eventId: string;
}

export interface PaymentRefund {
  refundId: string;
  providerRefundId: string | null;
  amount: Decimal128;
  reason: string;
  status: string;
  createdAt: Date;
}

export interface IPayment {
  _id?: string;

  orderId: string;

  provider: PaymentProvider;

  providerPaymentIntentId?: string | null;
  providerCustomerId?: string | null;

  amount: Decimal128;
  currency: string;

  status: PaymentStatus;
  statusReason?: string | null;

  attempts?: PaymentAttempt[];

  refunds?: PaymentRefund[];

  processedEventIds?: string[];

  capturedAt?: Date | null;
  failedAt?: Date | null;

  createdAt: Date;
  updatedAt: Date;
}



export const paymentsCollection = db.collection<IPayment>('payments');