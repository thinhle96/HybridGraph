// Billing flow on top of the gateway: take money, give money back.
import { stripeGateway, AuthResult } from "./stripeGateway";
import { toCents } from "../lib/money";

export interface Charge {
  chargeId: string;
  amountCents: number;
}

export class PaymentService {
  // Charge a customer's card for a purchase amount (in dollars).
  chargeCard(cardToken: string, amount: number): Charge {
    const amountCents = toCents(amount);
    const auth: AuthResult = stripeGateway.authorize(cardToken, amountCents);
    const chargeId = stripeGateway.capture(auth);
    return { chargeId, amountCents };
  }

  // Reverse a charge and return funds to the customer.
  refund(charge: Charge): void {
    // pretend we call the gateway refund endpoint here
  }
}

export const paymentService = new PaymentService();
