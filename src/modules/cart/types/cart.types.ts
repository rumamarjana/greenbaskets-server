export type CartStatus = "active" | "converted" | "abandoned"

export type Money = {
  amount: string
  currency: string
}

export type CatalogProduct = {
  id: string
  storeId: string
  name: string
  unit: string
  imageKey: string | null
  status: string
  deletedAt: string | null
  price: Money
  /** Authoritative stock from the inventory record, or product stock when tracked; null when not tracked. */
  stock: number | null
}

export type CatalogStockRepository = {
  findActiveProduct(productId: string): Promise<CatalogProduct | null>
}

export type CartQuoteLine = {
  productId: string
  name: string
  unit: string
  imageKey: string | null
  quantity: number
  quotedUnitPrice: Money
  currentUnitPrice: Money
  changed: boolean
  available: boolean
  lineTotal: Money
}

export type CartQuote = {
  currency: string
  lines: CartQuoteLine[]
  subtotal: Money
  deliveryFee: Money
  tax: Money
  discount: Money
  total: Money
  hasChanges: boolean
}
