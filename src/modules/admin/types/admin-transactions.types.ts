export const TRANSACTION_STATUS_FILTERS = [
  "succeeded",
  "pending",
  "failed",
  "refunded",
] as const

export type TransactionStatusFilter = (typeof TRANSACTION_STATUS_FILTERS)[number]

export type AdminTransaction = {
  id: string
  transactionId: string
  orderId: string
  customer: string
  customerEmail: string | null
  amount: string
  currency: string
  paymentMethod: string
  status: string
  createdAt: string
}

export type AdminTransactionQuery = {
  q?: string
  status?: TransactionStatusFilter
  page: number
  limit: number
}

export type AdminTransactionPagination = {
  page: number
  limit: number
  totalItems: number
  totalPages: number
  hasNext: boolean
  hasPrevious: boolean
}

export type AdminTransactionPage = {
  items: AdminTransaction[]
  pagination: AdminTransactionPagination
}

export type AdminTransactionRepository = {
  list(query: AdminTransactionQuery): Promise<AdminTransactionPage>
}
