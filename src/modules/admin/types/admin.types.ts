export type AdminMoney = {
  amount: string
  currency: string
}

export type AdminOrderPricing = {
  subtotal: AdminMoney
  total: AdminMoney
  currency: string
}

export type AdminOrderSummary = {
  id: string
  userId: string
  customer?: {
    userId?: string
    name?: string
    email?: string
  }
  storeId: string
  orderStatus: string
  paymentStatus: string
  pricing: AdminOrderPricing
  itemCount: number
  createdAt: string
  updatedAt: string
}

export type AdminMonthlyPoint = {
  month: string
  label: string
  revenue: AdminMoney
  orders: number
}

export type AdminOrderStatusCount = {
  status: string
  count: number
}

export type AdminTopProduct = {
  productId: string
  name: string
  unitsSold: number
  revenue: AdminMoney
}

export type AdminOverview = {
  totalUsers: number
  customers: number
  storeManagers: number
  activeStores: number
  products: number
  orders: number
  confirmedOrders: number
  successfulPaymentRevenue: AdminMoney
  revenueByCurrency: AdminMoney[]
  latestOrders: AdminOrderSummary[]
  monthlyTrend: AdminMonthlyPoint[]
  orderStatusBreakdown: AdminOrderStatusCount[]
  topProducts: AdminTopProduct[]
}
