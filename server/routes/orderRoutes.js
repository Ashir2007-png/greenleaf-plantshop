import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { streamOrderEvents } from "../utils/orderEvents.js";
import {
  cancelMyOrder,
  cancelMyOrderItem,
  downloadOrderInvoice,
  getCheckoutPreview,
  getMyOrders,
  getOrderDetails,
  getPaymentConfig,
  handleRazorpayWebhook,
  placeOrder,
  recordPaymentFailure,
  requestOrderReturn,
  retryOrderPayment,
  verifyOrderPayment,
} from "../controllers/orderController.js";

const router = express.Router();

router.post("/razorpay-webhook", handleRazorpayWebhook);

router.use(protect);
router.use((_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});

router.get("/payment-config", getPaymentConfig);
router.get("/checkout-preview", getCheckoutPreview);
router.post("/checkout-preview", getCheckoutPreview);
router.get("/events", streamOrderEvents);
router.post("/", placeOrder);
router.get("/", getMyOrders);
router.get("/:orderId", getOrderDetails);
router.post("/:orderId/verify-payment", verifyOrderPayment);
router.post("/:orderId/payment-failed", recordPaymentFailure);
router.post("/:orderId/retry-payment", retryOrderPayment);
router.post("/:orderId/cancel", cancelMyOrder);
router.post("/:orderId/items/:itemId/cancel", cancelMyOrderItem);
router.post("/:orderId/return", requestOrderReturn);
router.get("/:orderId/invoice", downloadOrderInvoice);

export default router;
