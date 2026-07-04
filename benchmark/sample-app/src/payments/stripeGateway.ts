// Thin wrapper over the (pretend) Stripe API. Two-step auth + capture flow.

export interface AuthResult {
  authId: string;
  amountCents: number;
}

export class StripeGateway {
  // Place a hold on the card for the given amount.
  authorize(token: string, amountCents: number): AuthResult {
    if (!token.startsWith("tok_")) {
      throw new Error("bad card token");
    }
    return { authId: `auth_${Date.now()}`, amountCents };
  }

  // Actually move the money for a prior authorization.
  capture(auth: AuthResult): string {
    return `charge_${auth.authId}`;
  }

  // Cancel a hold without taking any money.
  void(auth: AuthResult): void {
    // no-op stand-in
  }
}

export const stripeGateway = new StripeGateway();
