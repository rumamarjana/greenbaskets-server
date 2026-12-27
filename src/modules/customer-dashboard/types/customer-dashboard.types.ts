export type CustomerMoney = {
  amount: string
  currency: string
}

export type CustomerOrderSummary = {
  id: string
  storeId: string
  orderStatus: string
  paymentStatus: string
  total: CustomerMoney
  itemCount: number
  createdAt: string
  updatedAt: string
}

export type CustomerOverview = {
  totalOrders: number
  totalSpending: CustomerMoney
  spendingByCurrency: CustomerMoney[]
  pendingOrders: number
  deliveredOrders: number
  recentOrders: CustomerOrderSummary[]
}
