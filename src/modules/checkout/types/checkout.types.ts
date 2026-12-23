import type { CartQuoteLine } from "../../cart/types/cart.types.ts"

export type CheckoutPaymentMethod = "COD" | "ONLINE"

export type CheckoutOrderStatus = "PLACED" | "AWAITING_PAYMENT"

/** Derived from the selected payment method; never accepted from the client. */
export type CheckoutPaymentStatus = "DUE_ON_DELIVERY" | "AWAITING_GATEWAY"

export type CheckoutAddress = {
  line1: string
  line2?: string
  city: string
  region?: string
  postalCode: string
  country: string
}

export type CheckoutContact = {
  name: string
  phone: string
  email?: string
}

export type CheckoutQuote = {
  currency: string
  lines: CartQuoteLine[]
  subtotal: string
  deliveryFee: string
  tax: string
  discount: string
  total: string
  hasChanges: boolean
  freeDeliveryThreshold: string
}

export type CheckoutMoney = {
  amount: string
  currency: string
}

export type CheckoutOrderItem = {
  productId: string
  name: string
  unit: string
  imageKey: string | null
  quantity: number
  unitPrice: CheckoutMoney
  lineTotal: CheckoutMoney
}

export type CheckoutOrderPricing = {
  subtotal: CheckoutMoney
  deliveryFee: CheckoutMoney
  tax: CheckoutMoney
  discount: CheckoutMoney
  total: CheckoutMoney
  currency: string
}

export type CheckoutFulfillment = {
  deliveryAddress: CheckoutAddress
  contact: CheckoutContact
  instructions?: string
}

export type CheckoutOrder = {
  id: string
  orderNumber: string
  userId: string
  storeId: string
  status: CheckoutOrderStatus
  paymentMethod: CheckoutPaymentMethod
  paymentStatus: CheckoutPaymentStatus
  items: CheckoutOrderItem[]
  pricing: CheckoutOrderPricing
  fulfillment: CheckoutFulfillment
  confirmPriceChanges: boolean
  placedAt: string
  createdAt: string
  updatedAt: string
}

export type IdempotencyRecord = {
  userId: string
  scope: "checkout"
  key: string
  requestHash: string
  orderId: string
  createdAt: string
}
