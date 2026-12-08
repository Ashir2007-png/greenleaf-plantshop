import * as orderService from "../services/orderService.js";
import * as orderCancellationService from "../services/orderCancellationService.js";

export async function getPaymentConfig(_req, res) {
  const result = orderService.getPaymentConfig();
  return res.status(result.status).json(result.body);
}

export async function getCheckoutPreview(req, res) {
  const result = await orderService.getCheckoutPreview({
    user: req.user,
    params: { ...req.query, ...req.body },
  });
  return res.status(result.status).json(result.body);
}

export async function placeOrder(req, res) {
  const result = await orderService.placeOrder({
    user: req.user,
    body: req.body,
  });
  return res.status(result.status).json(result.body);
}

export async function verifyOrderPayment(req, res) {
  const result = await orderService.verifyOrderPayment({
    user: req.user,
    orderId: req.params.orderId,
    body: req.body,
  });
  return res.status(result.status).json(result.body);
}

export async function recordPaymentFailure(req, res) {
  const result = await orderService.recordPaymentFailure({
    user: req.user,
    orderId: req.params.orderId,
    body: req.body,
  });
  return res.status(result.status).json(result.body);
}

export async function retryOrderPayment(req, res) {
  const result = await orderService.retryOrderPayment({
    user: req.user,
    orderId: req.params.orderId,
  });
  return res.status(result.status).json(result.body);
}

export async function handleRazorpayWebhook(req, res) {
  const result = await orderService.handleRazorpayWebhook({
    signature: req.headers["x-razorpay-signature"],
    rawBody: req.rawBody,
    body: req.body,
  });
  return res.status(result.status).json(result.body);
}

export async function getMyOrders(req, res) {
  const result = await orderService.getMyOrders({
    user: req.user,
    query: req.query,
  });
  return res.status(result.status).json(result.body);
}

export async function getOrderDetails(req, res) {
  const result = await orderService.getOrderDetails({
    user: req.user,
    orderId: req.params.orderId,
  });
  return res.status(result.status).json(result.body);
}

export async function cancelMyOrder(req, res) {
  const result = await orderService.cancelMyOrder({
    user: req.user,
    orderId: req.params.orderId,
    reason: req.body?.reason,
  });
  return res.status(result.status).json(result.body);
}

export async function cancelMyOrderItem(req, res) {
  const result = await orderCancellationService.handleCancelOrderItemRequest({
    orderId: req.params.orderId,
    itemId: req.params.itemId,
    quantity: req.body?.quantity,
    expectedCancelledQuantity: req.body?.expectedCancelledQuantity,
    actorId: req.user._id,
    actorRole: "user",
    userRole: req.user?.role,
    reason: req.body?.reason,
    idempotencyKey: req.headers["idempotency-key"] || req.body?.idempotencyKey,
  });
  return res.status(result.status).json(result.body);
}

export async function requestOrderReturn(req, res) {
  const result = await orderService.requestOrderReturn({
    user: req.user,
    orderId: req.params.orderId,
    body: req.body,
  });
  return res.status(result.status).json(result.body);
}

export async function downloadOrderInvoice(req, res) {
  const result = await orderService.generateOrderInvoice({
    user: req.user,
    orderId: req.params.orderId,
  });
  if (result.buffer) {
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${result.filename}"`
    );
    return res.send(result.buffer);
  }
  return res.status(result.status).json(result.body);
}
