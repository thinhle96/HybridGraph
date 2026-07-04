import { paymentService } from "../src/payments/paymentService";

describe("PaymentService", () => {
  it("charges a card and returns a charge id", () => {
    const charge = paymentService.chargeCard("tok_visa", 25.5);
    expect(charge.amountCents).toBe(2550);
    expect(charge.chargeId).toContain("charge_");
  });
});
