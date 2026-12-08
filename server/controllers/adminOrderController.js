import * as adminOrderService from "../services/adminOrderService.js";

export async function getAdminOrders(req, res) {
  const result = await adminOrderService.getAdminOrders({
    query: req.query,
  });
  return res.status(result.status).json(result.body);
}

export async function getAdminOrderDetails(req, res) {
  const result = await adminOrderService.getAdminOrderDetails({
    orderId: req.params.orderId,
  });
  return res.status(result.status).json(result.body);
}

export async function updateAdminOrderStatus(req, res) {
  const result = await adminOrderService.updateAdminOrderStatus({
    adminId: req.user._id,
    orderId: req.params.orderId,
    body: req.body,
  });
  return res.status(result.status).json(result.body);
}

export async function cancelAdminOrderItem(req, res) {
  const result = await adminOrderService.cancelAdminOrderItem({
    adminId: req.user._id,
    orderId: req.params.orderId,
    itemId: req.params.itemId,
    body: req.body,
    idempotencyKey: req.headers["idempotency-key"],
  });
  return res.status(result.status).json(result.body);
}

export async function reviewAdminReturnRequest(req, res) {
  const result = await adminOrderService.reviewAdminReturnRequest({
    adminId: req.user._id,
    orderId: req.params.orderId,
    body: req.body,
  });
  return res.status(result.status).json(result.body);
}

export async function syncAdminOrderRefund(req, res) {
  const result = await adminOrderService.syncAdminOrderRefund({
    adminId: req.user._id,
    orderId: req.params.orderId,
    additionalPaymentId: req.body?.additionalPaymentId,
  });
  return res.status(result.status).json(result.body);
}
