// The order workflow ties together validation, users, stock, billing and email.
import { validateOrder, LineItem } from "./orderValidation";
import { userService } from "../users/userService";
import { paymentService, Charge } from "../payments/paymentService";
import { reserveStock, releaseStock } from "../inventory/inventoryService";
import { sendOrderConfirmation, sendRefundNotice } from "../notifications/emailService";

export interface Order {
  id: number;
  userId: number;
  items: LineItem[];
  charge: Charge;
}

let orderSeq = 1;
const orders = new Map<number, Order>();

export class OrderService {
  // Place a new order end-to-end: validate, hold stock, charge, confirm.
  placeOrder(userId: number, items: LineItem[], cardToken: string, amount: number): Order {
    validateOrder(userId, items);

    const user = userService.getUser(userId);
    if (!user || !user.active) {
      throw new Error("user cannot place orders");
    }

    for (const item of items) {
      reserveStock(item.sku, item.qty);
    }

    const charge = paymentService.chargeCard(cardToken, amount);
    const order: Order = { id: orderSeq++, userId, items, charge };
    orders.set(order.id, order);

    sendOrderConfirmation(user.email, order.id);
    return order;
  }

  getOrder(id: number): Order | undefined {
    return orders.get(id);
  }

  // Cancel an order: refund the buyer and put the stock back.
  cancelOrder(id: number): void {
    const order = orders.get(id);
    if (!order) {
      throw new Error("order not found");
    }
    paymentService.refund(order.charge);
    for (const item of order.items) {
      releaseStock(item.sku, item.qty);
    }
    const user = userService.getUser(order.userId);
    if (user) {
      sendRefundNotice(user.email, order.id);
    }
    orders.delete(id);
  }
}

export const orderService = new OrderService();
