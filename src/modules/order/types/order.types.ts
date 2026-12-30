export type OrderStatus =
  | "pending"
  | "processing"
  | "ready_for_delivery"
  | "delivered"
  | "cancelled"
  | "confirmed"
  | "accepted"
  | "preparing"
  | "ready"
  | "out_for_delivery"
export type OrderPaymentStatus = "unpaid" | "paid"

export type OrderMoney = {
  amount: string
  currency: string
}

export type OrderAddress = {
  line1: string
  line2?: string
  city: string
  region?: string
  postalCode: string
  country: string
}

export type OrderContact = {
  name: string
  phone: string
  email?: string
}

export type OrderDeliveryDetails = {
  address: OrderAddress
  contact: OrderContact
  instructions?: string
}

export type OrderCustomer = {
  userId: string
  name: string
  email: string
}

export type OrderItem = {
  productId: string
  name: string
  unit: string
  imageKey: string | null
  quantity: number
  unitPrice: OrderMoney
  lineTotal: OrderMoney
}

export type OrderPricing = {
  subtotal: OrderMoney
  total: OrderMoney
  currency: string
}

export type OrderRecord = {
  id: string
  userId: string
  customer: OrderCustomer
  storeId: string
  items: OrderItem[]
  pricing: OrderPricing
  deliveryDetails: OrderDeliveryDetails
  orderStatus: OrderStatus
  paymentStatus: OrderPaymentStatus
  /** True once stock was atomically deducted for this order's items. */
  stockDeducted?: boolean
  /** True once deducted stock was restored for a cancelled order. */
  stockRestored?: boolean
  createdAt: string
  updatedAt: string
}
