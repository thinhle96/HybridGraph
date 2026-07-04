// Stock bookkeeping: holding units for an order and putting them back.

const stock = new Map<string, number>([
  ["SKU-1", 100],
  ["SKU-2", 50],
]);

// Hold units of a SKU so two orders cannot claim the same item.
export function reserveStock(sku: string, qty: number): void {
  const available = stock.get(sku) ?? 0;
  if (available < qty) {
    throw new Error(`out of stock: ${sku}`);
  }
  stock.set(sku, available - qty);
}

// Return previously held units to the pool (e.g. when an order is cancelled).
export function releaseStock(sku: string, qty: number): void {
  const available = stock.get(sku) ?? 0;
  stock.set(sku, available + qty);
}

export function availableStock(sku: string): number {
  return stock.get(sku) ?? 0;
}
