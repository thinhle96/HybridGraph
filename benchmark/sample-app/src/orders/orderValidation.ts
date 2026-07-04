// Pre-flight checks run before an order is accepted.
import { isPositiveInt } from "../lib/validation";

export interface LineItem {
  sku: string;
  qty: number;
}

// Validate a single basket line.
export function validateLineItems(items: LineItem[]): void {
  if (items.length === 0) {
    throw new Error("order must have at least one item");
  }
  for (const item of items) {
    if (!isPositiveInt(item.qty)) {
      throw new Error(`bad quantity for ${item.sku}`);
    }
  }
}

// Validate a whole order request before any money or stock moves.
export function validateOrder(userId: number, items: LineItem[]): void {
  if (!isPositiveInt(userId)) {
    throw new Error("invalid user id");
  }
  validateLineItems(items);
}
