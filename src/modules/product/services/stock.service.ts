import {
  stockAdjustmentRepository,
  type StockAdjustmentRepository,
  type StockChange,
} from "../models/stock.model.ts"

export type { StockAdjustmentRepository, StockChange }

export type StockServiceDependencies = {
  repository?: StockAdjustmentRepository
}

export type StockService = {
  deductStock(
    items: readonly StockChange[],
    deps?: StockServiceDependencies,
  ): Promise<void>
  restoreStock(
    items: readonly StockChange[],
    deps?: StockServiceDependencies,
  ): Promise<void>
}

/** Product-module service interface used by other modules for authoritative stock changes. */
export const stockService: StockService = {
  async deductStock(items, deps = {}) {
    if (items.length === 0) {
      return
    }
    await (deps.repository ?? stockAdjustmentRepository).deduct(items)
  },
  async restoreStock(items, deps = {}) {
    if (items.length === 0) {
      return
    }
    await (deps.repository ?? stockAdjustmentRepository).restore(items)
  },
}
