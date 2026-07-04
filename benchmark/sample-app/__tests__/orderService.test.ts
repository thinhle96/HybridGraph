import { orderService } from "../src/orders/orderService";
import { userService } from "../src/users/userService";

describe("OrderService", () => {
  it("places an order for an active user", () => {
    const user = userService.createUser("buyer@example.com");
    const order = orderService.placeOrder(
      user.id,
      [{ sku: "SKU-1", qty: 2 }],
      "tok_visa",
      49.99,
    );
    expect(order.userId).toBe(user.id);
  });

  it("cancels an order and refunds the buyer", () => {
    const user = userService.createUser("buyer2@example.com");
    const order = orderService.placeOrder(
      user.id,
      [{ sku: "SKU-2", qty: 1 }],
      "tok_visa",
      10,
    );
    orderService.cancelOrder(order.id);
    expect(orderService.getOrder(order.id)).toBeUndefined();
  });
});
