// HTTP layer. Express routes mapping URLs onto the service methods.
import express from "express";
import { orderService } from "../orders/orderService";
import { userService } from "../users/userService";

export const router = express.Router();

// Create an account.
router.post("/users", (req, res) => {
  const user = userService.createUser(req.body.email);
  res.json(user);
});

// Place an order (checkout endpoint).
router.post("/orders", (req, res) => {
  const { userId, items, cardToken, amount } = req.body;
  const order = orderService.placeOrder(userId, items, cardToken, amount);
  res.json(order);
});

// Cancel an order.
router.delete("/orders/:id", (req, res) => {
  orderService.cancelOrder(Number(req.params.id));
  res.status(204).end();
});
