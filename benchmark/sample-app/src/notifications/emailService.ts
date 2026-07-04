// Transactional emails sent to buyers.

export function sendEmail(to: string, subject: string, body: string): void {
  // pretend SMTP send
}

// Send the buyer a receipt confirming a completed purchase.
export function sendOrderConfirmation(email: string, orderId: number): void {
  sendEmail(email, "Your order is confirmed", `Order #${orderId} confirmed.`);
}

// Tell the buyer their money has been returned.
export function sendRefundNotice(email: string, orderId: number): void {
  sendEmail(email, "Refund processed", `Order #${orderId} was refunded.`);
}
