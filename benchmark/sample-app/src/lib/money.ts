// Money helpers. Amounts are handled in integer cents to avoid float drift.

export function toCents(amount: number): number {
  return Math.round(amount * 100);
}

export function formatMoney(cents: number, currency = "USD"): string {
  return `${(cents / 100).toFixed(2)} ${currency}`;
}

export function addMoney(a: number, b: number): number {
  return a + b;
}
