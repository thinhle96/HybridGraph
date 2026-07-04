// Generic input validation helpers shared across the app.

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function isPositiveInt(value: unknown): boolean {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

export function assertNonEmpty(name: string, value: string): void {
  if (!value || value.trim().length === 0) {
    throw new Error(`${name} must not be empty`);
  }
}
