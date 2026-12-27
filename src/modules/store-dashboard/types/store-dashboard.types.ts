export type StoreMoney = {
  amount: string
  currency: string
}

export type StoreProductSummary = {
  id: string
  name: string
  price: StoreMoney
  unit: string
  stock: number
  image: string | null
}

export type StoreOrderStatusCount = {
  status: string
  count: number
}

export type StoreOverview = {
  storeId: string | null
  storeName: string | null
  totalProducts: number
  availableProducts: number
  lowStockProducts: number
  outOfStockProducts: number
  totalOrders: number
  pendingOrders: number
  completedOrders: number
  totalSales: StoreMoney
  salesByCurrency: StoreMoney[]
  orderStatusBreakdown: StoreOrderStatusCount[]
  products: StoreProductSummary[]
}
