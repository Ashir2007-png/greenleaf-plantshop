import Order, { fulfillmentStatuses } from "../models/Order.js";
import Address from "../models/Address.js";
import Product from "../models/Product.js";
import User from "../models/User.js";
import { CartError, readCheckoutCart } from "./cartController.js";
import { catalogSearch, isObjectId, isProductVisible, queryText, TAX_RATE } from "../utils/catalog.js";
import {
  OrderError,
  razorpay,
  razorpayAvailable,
  razorpayWebhookAvailable,
  validSignature,
  verifyRazorpayPaymentSignature,
} from "../utils/razorpay.js";
import {
  cancelOrderWithStockRestore,
  confirmPaidOrder,
  createOrderFromCart,
  ensureGatewayOrderOnPendingOrder,
  readBuyNowTotals,
  reconcileRazorpayRefund,
  sanitizeOrderForResponse,
} from "../utils/orderService.js";
import { buildInvoicePdfBuffer } from "../utils/invoicePdf.js";
import { creditWallet, getOrCreateWallet } from "../utils/walletService.js";
import { validateReturnItems, returnRefundAmount } from "../utils/returnItems.js";
import { emitAdminOrderEvent } from "../utils/orderEvents.js";
import { notifyCustomerOrderEvent } from "../utils/orderNotifications.js";

function handleOrderError(res, err, fallbackMessage) {
  if (err instanceof OrderError || err instanceof CartError) {
    return res.status(err.status).json({ message: err.message });
  }
  if (err?.name === "VersionError") {
    return res.status(409).json({ message: "This order was updated by another request. Please refresh and try again." });
  }
  return res.status(500).json({ message: fallbackMessage });
}

export async function getPaymentConfig(req, res) {
  const enabled = razorpayAvailable();
  return res.json({
    razorpayEnabled: enabled,
    keyId: enabled ? process.env.RAZORPAY_KEY_ID : null,
  });
}

export async function getCheckoutPreview(req, res) {
  try {
    if (req.user?.role === "admin") {
      return res.status(403).json({ message: "Administrators cannot place customer orders" });
    }

    const { productId, quantity, buyNow, selectedProductIds } = { ...req.query, ...req.body };
    const isDirectBuy = Boolean(buyNow && productId && isObjectId(productId));

    let totalsPromise;
    if (isDirectBuy) {
      totalsPromise = readBuyNowTotals(productId, quantity);
    } else {
      totalsPromise = readCheckoutCart(req.user._id, null, selectedProductIds).then((r) => r.totals);
    }

    const [totals, addresses, wallet] = await Promise.all([
      totalsPromise,
      Address.find({ userId: req.user._id }).sort({ isDefault: -1, createdAt: -1 }).lean(),
      getOrCreateWallet(req.user._id),
    ]);

    const enabled = razorpayAvailable();
    return res.json({
      ...totals,
      taxRate: TAX_RATE,
      addresses,
      walletBalance: Math.round((Number(wallet.balance) || 0) * 100) / 100,
      razorpayEnabled: enabled,
      keyId: enabled ? process.env.RAZORPAY_KEY_ID : null,
      isBuyNow: isDirectBuy,
    });
  } catch (error) {
    return res.status(error.status || 500).json({ message: error.message || "Could not load checkout details" });
  }
}

export async function placeOrder(req, res) {
  try {
    if (req.user?.role === "admin") {
      return res.status(403).json({ message: "Administrators cannot place customer orders" });
    }

    const {
      addressId,
      paymentMethod,
      checkoutKey,
      expectedTotal,
      couponCode,
      buyNow,
      productId,
      quantity,
      selectedProductIds,
    } = req.body ?? {};
    const result = await createOrderFromCart({
      user: req.user,
      addressId,
      paymentMethod,
      checkoutKey,
      expectedTotal,
      couponCode,
      buyNow: Boolean(buyNow),
      productId,
      quantity,
      selectedProductIds,
    });

    if (result.paymentInitError) {
      return res.status(502).json({
        message: result.paymentInitError,
        order: result.order,
        canRetry: true,
      });
    }

    const isConfirmed = result.order?.status === "Confirmed" || result.order?.payment?.status === "paid";
    if (!result.idempotent && result.order && (isConfirmed || result.order.payment?.method === "cod")) {
      await emitAdminOrderEvent({ type: "order_placed", order: result.order });
      await notifyCustomerOrderEvent({ type: "order_confirmed", order: result.order });
    }
    return res.status(result.idempotent ? 200 : 201).json({
      message: result.idempotent
        ? "Existing order retrieved"
        : isConfirmed
        ? result.order.payment?.method === "wallet"
          ? "Order paid via GreenLeaf Wallet and confirmed!"
          : "Order placed and confirmed!"
        : result.order.payment?.method === "cod"
        ? "Order placed and confirmed!"
        : "Order created. Complete Razorpay payment to confirm.",
      ...result,
    });
  } catch (err) {
    return handleOrderError(res, err, "Could not place order");
  }
}

export async function verifyOrderPayment(req, res) {
  try {
    if (req.user?.role === "admin") {
      return res.status(403).json({ message: "Administrators cannot verify customer payments" });
    }

    const { orderId } = req.params;
    if (!isObjectId(orderId)) {
      return res.status(400).json({ message: "Invalid order ID" });
    }

    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body ?? {};
    if (
      typeof razorpay_order_id !== "string" ||
      typeof razorpay_payment_id !== "string" ||
      typeof razorpay_signature !== "string" ||
      !razorpay_order_id.trim() ||
      !/^pay_[a-z0-9]+$/i.test(razorpay_payment_id.trim()) ||
      !razorpay_signature.trim()
    ) {
      return res.status(400).json({ message: "Missing Razorpay payment verification details" });
    }

    const order = await Order.findById(orderId).select("+stockHeld");
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }
    if (!order.user.equals(req.user._id)) {
      return res.status(403).json({ message: "You are not authorized to access this order" });
    }
    if (order.payment.method !== "razorpay") {
      return res.status(400).json({ message: "This order does not use Razorpay payment" });
    }

    if (order.payment.gatewayOrderId !== razorpay_order_id.trim()) {
      return res.status(400).json({ message: "Razorpay order ID mismatch" });
    }

    const signatureValid = verifyRazorpayPaymentSignature({
      orderId: razorpay_order_id.trim(),
      paymentId: razorpay_payment_id.trim(),
      signature: razorpay_signature.trim(),
    });

    if (!signatureValid) {
      return res.status(400).json({ message: "Invalid payment signature" });
    }

    if (order.payment.gatewayPaymentId === razorpay_payment_id.trim() && order.status !== "Pending") {
      return res.json({ message: "Payment already verified", order: sanitizeOrderForResponse(order), alreadyProcessed: true });
    }

    let paymentEntity = await razorpay(`payments/${razorpay_payment_id.trim()}`);
    const expectedPaise = Math.round(order.total * 100);

    if (
      paymentEntity.order_id !== razorpay_order_id.trim() ||
      paymentEntity.id !== razorpay_payment_id.trim() ||
      paymentEntity.amount !== expectedPaise ||
      paymentEntity.currency !== "INR"
    ) {
      return res.status(400).json({ message: "Payment details do not match this order" });
    }

    if (paymentEntity.status === "authorized") {
      paymentEntity = await razorpay(`payments/${razorpay_payment_id.trim()}/capture`, {
        body: { amount: expectedPaise, currency: "INR" },
      });
    }

    if (paymentEntity.status !== "captured") {
      return res.status(400).json({ message: "Payment has not been captured by Razorpay" });
    }

    const result = await confirmPaidOrder({
      orderId: order._id,
      paymentId: razorpay_payment_id.trim(),
      signature: razorpay_signature.trim(),
      actorId: req.user._id,
      actorRole: "user",
      source: "checkout_verify",
    });

    if (result.order && !result.alreadyProcessed) {
      await emitAdminOrderEvent({ type: "order_placed", order: result.order });
      await notifyCustomerOrderEvent({ type: "order_confirmed", order: result.order });
    }

    return res.json({
      message: result.alreadyProcessed ? "Payment already verified" : "Payment verified and order confirmed!",
      ...result,
    });
  } catch (err) {
    return handleOrderError(res, err, "Could not verify payment");
  }
}

export async function recordPaymentFailure(req, res) {
  try {
    if (req.user?.role === "admin") {
      return res.status(403).json({ message: "Administrators cannot update customer payment status" });
    }

    const { orderId } = req.params;
    if (!isObjectId(orderId)) {
      return res.status(400).json({ message: "Invalid order ID" });
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }
    if (!order.user.equals(req.user._id)) {
      return res.status(403).json({ message: "You are not authorized to access this order" });
    }
    if (order.payment.method !== "razorpay") {
      return res.status(400).json({ message: "Only Razorpay orders support payment failure tracking" });
    }

    if (order.status !== "Pending" || order.payment.status === "paid") {
      return res.json({ order: sanitizeOrderForResponse(order) });
    }

    const reason = (
      queryText(req.body?.description) ||
      queryText(req.body?.reason) ||
      "Payment failed or cancelled"
    ).slice(0, 300);
    order.payment.status = "failed";
    order.payment.lastFailureReason = reason;
    order.history.push({
      event: "payment_failed",
      details: reason,
      actor: req.user._id,
      actorRole: "user",
    });
    await order.save();

    return res.json({
      message: "Payment failure recorded. You can retry payment without creating a new order.",
      order: sanitizeOrderForResponse(order),
    });
  } catch (err) {
    return handleOrderError(res, err, "Could not record payment status");
  }
}

export async function retryOrderPayment(req, res) {
  try {
    if (req.user?.role === "admin") {
      return res.status(403).json({ message: "Administrators cannot pay for orders" });
    }

    const { orderId } = req.params;
    if (!isObjectId(orderId)) {
      return res.status(400).json({ message: "Invalid order ID" });
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }
    if (!order.user.equals(req.user._id)) {
      return res.status(403).json({ message: "You are not authorized to access this order" });
    }
    if (order.payment.method !== "razorpay") {
      return res.status(400).json({ message: "Only Razorpay orders support payment retry" });
    }
    if (order.payment.status === "paid") {
      return res.json({
        message: "This order is already paid",
        order: sanitizeOrderForResponse(order),
        alreadyPaid: true,
      });
    }
    if (order.status !== "Pending" || !["pending", "failed"].includes(order.payment.status)) {
      return res.status(409).json({ message: "This order is no longer eligible for payment retry" });
    }

    if (order.payment.gatewayOrderId && razorpayAvailable()) {
      const { items } = await razorpay(`orders/${order.payment.gatewayOrderId}/payments`);
      const candidates = (items ?? []).filter((payment) =>
        payment.order_id === order.payment.gatewayOrderId && payment.amount === Math.round(order.total * 100) &&
        payment.currency === "INR" && /^pay_[a-z0-9]+$/i.test(payment.id));
      const captured = candidates.find((payment) => payment.status === "captured");
      if (captured) {
        const confirmed = await confirmPaidOrder({
          orderId: order._id, paymentId: captured.id, actorId: req.user._id, actorRole: "user", source: "retry_reconcile",
        });
        if (confirmed.order && !confirmed.alreadyProcessed) {
          await emitAdminOrderEvent({ type: "order_placed", order: confirmed.order });
          await notifyCustomerOrderEvent({ type: "order_confirmed", order: confirmed.order });
        }
        return res.json({ ...confirmed, alreadyPaid: true });
      }
      const authorized = candidates.find((payment) => payment.status === "authorized");
      if (authorized) {
        let capturedPayment = null;
        try {
          const captureResult = await razorpay(`payments/${authorized.id}/capture`, {
            body: { amount: Math.round(order.total * 100), currency: "INR" },
          });
          if (captureResult?.status === "captured") {
            capturedPayment = captureResult;
          }
        } catch {
          try {
            const refreshed = await razorpay(`payments/${authorized.id}`);
            if (refreshed?.status === "captured") {
              capturedPayment = refreshed;
            }
          } catch {}
        }

        if (capturedPayment) {
          const confirmed = await confirmPaidOrder({
            orderId: order._id,
            paymentId: capturedPayment.id,
            actorId: req.user._id,
            actorRole: "user",
            source: "retry_capture_reconcile",
          });
          if (confirmed.order && !confirmed.alreadyProcessed) {
            await emitAdminOrderEvent({ type: "order_placed", order: confirmed.order });
            await notifyCustomerOrderEvent({ type: "order_confirmed", order: confirmed.order });
          }
          return res.json({ ...confirmed, alreadyPaid: true });
        }

        return res.json({ order: sanitizeOrderForResponse(order), processing: true });
      }
    }

    const productIds = order.items.map((item) => item.product);
    const products = await Product.find({ _id: { $in: productIds } })
      .populate("category", "isDeleted")
      .lean();
    const productMap = new Map(products.map((p) => [String(p._id), p]));

    for (const item of order.items) {
      const prod = productMap.get(String(item.product));
      if (!isProductVisible(prod)) {
        return res.status(409).json({
          message: `${item.name} is currently unavailable. Please cancel this order and place a new one.`,
        });
      }
      if (prod.stock < item.quantity) {
        return res.status(409).json({
          message: `Only ${prod.stock} unit(s) of ${item.name} left in stock.`,
        });
      }
    }

    const latest = await Order.findById(order._id);
    if (latest.status !== "Pending") return res.json({ order: sanitizeOrderForResponse(latest), alreadyPaid: latest.payment.status === "paid" });
    const result = await ensureGatewayOrderOnPendingOrder(latest, true);
    return res.status(result.paymentInitError ? 502 : 200).json({
      ...(result.paymentInitError ? { message: result.paymentInitError } : {}),
      ...result,
    });
  } catch (err) {
    return handleOrderError(res, err, "Could not initiate payment retry");
  }
}

export async function handleRazorpayWebhook(req, res) {
  try {
    if (!razorpayWebhookAvailable()) {
      return res.status(503).json({ message: "Webhook secret is not configured" });
    }

    const signature = req.headers["x-razorpay-signature"];
    const payload = req.rawBody || JSON.stringify(req.body ?? {});

    if (!validSignature(payload, signature, process.env.RAZORPAY_WEBHOOK_SECRET)) {
      return res.status(400).json({ message: "Invalid webhook signature" });
    }

    const event = req.body?.event;
    const paymentEntity = req.body?.payload?.payment?.entity;
    if (["refund.created", "refund.processed", "refund.failed"].includes(event)) {
      await reconcileRazorpayRefund(req.body?.payload?.refund?.entity);
      return res.json({ received: true });
    }
    const gatewayOrderId = paymentEntity?.order_id || req.body?.payload?.order?.entity?.id;

    if (!gatewayOrderId) {
      return res.json({ received: true });
    }

    const order = await Order.findOne({ "payment.gatewayOrderId": gatewayOrderId });
    if (!order) {
      if (
        (event === "payment.captured" || event === "order.paid") &&
        paymentEntity?.status === "captured" &&
        paymentEntity.currency === "INR" &&
        /^pay_[a-z0-9]+$/i.test(paymentEntity.id) &&
        Number(paymentEntity.amount) > 0
      ) {
        const payloadOrderEntity = req.body?.payload?.order?.entity;
        const payloadOrderMatches =
          payloadOrderEntity &&
          typeof payloadOrderEntity === "object" &&
          payloadOrderEntity.id === gatewayOrderId;
        const webhookOrderNotes =
          payloadOrderMatches &&
          payloadOrderEntity.notes &&
          typeof payloadOrderEntity.notes === "object" &&
          !Array.isArray(payloadOrderEntity.notes)
            ? payloadOrderEntity.notes
            : {};
        let orderNotes = webhookOrderNotes;
        let verifiedOrderCurrency = payloadOrderMatches ? payloadOrderEntity.currency : undefined;
        let verifiedOrderAmount = payloadOrderMatches ? payloadOrderEntity.amount : undefined;
        if (!orderNotes.type || !orderNotes.userId) {
          if (!razorpayAvailable()) {
            return res.status(503).json({ message: "Razorpay gateway credentials unavailable for webhook order lookup" });
          }
          const rzpOrder = await razorpay(`orders/${gatewayOrderId}`);
          if (!rzpOrder || rzpOrder.id !== gatewayOrderId) {
            return res.status(502).json({ message: "Could not verify Razorpay order during webhook recovery" });
          }
          orderNotes =
            rzpOrder.notes && typeof rzpOrder.notes === "object" && !Array.isArray(rzpOrder.notes)
              ? rzpOrder.notes
              : {};
          verifiedOrderCurrency = rzpOrder.currency;
          verifiedOrderAmount = rzpOrder.amount;
        }
        const orderMatchesPayment =
          (!verifiedOrderCurrency || verifiedOrderCurrency === "INR") &&
          (!Number.isFinite(verifiedOrderAmount) || Number(verifiedOrderAmount) === Number(paymentEntity.amount));
        if (
          orderMatchesPayment &&
          orderNotes?.type === "wallet_topup" &&
          isObjectId(String(orderNotes?.userId || ""))
        ) {
          const userExists = await User.exists({ _id: orderNotes.userId });
          if (userExists) {
            const topupAmount = Math.round(Number(paymentEntity.amount)) / 100;
            if (topupAmount > 0) {
              await creditWallet({
                userId: orderNotes.userId,
                amount: topupAmount,
                source: "wallet_topup",
                description: `Added ₹${topupAmount.toFixed(2)} via Razorpay (${paymentEntity.id})`,
                gatewayPaymentId: paymentEntity.id,
              });
              return res.json({ received: true, walletTopupRecovered: true });
            }
          }
        }
      }
      return res.json({ received: true });
    }

    if (event === "payment.captured" || event === "order.paid") {
      if (paymentEntity?.status === "captured" && paymentEntity.amount === Math.round(order.total * 100) &&
          paymentEntity.currency === "INR" && /^pay_[a-z0-9]+$/i.test(paymentEntity.id)) {
        try {
          const confirmed = await confirmPaidOrder({
            orderId: order._id,
            paymentId: paymentEntity.id,
            actorId: order.user,
            actorRole: "system",
            source: "webhook",
          });
          if (confirmed?.order && !confirmed?.alreadyProcessed) {
            await emitAdminOrderEvent({ type: "order_placed", order: confirmed.order });
            await notifyCustomerOrderEvent({ type: "order_confirmed", order: confirmed.order });
          }
        } catch (err) {
          if (err instanceof OrderError && err.status === 409) {
            const latestOrder = await Order.findById(order._id).lean();
            if (latestOrder?.status === "Cancelled" && latestOrder?.payment?.status === "paid") {
              return res.json({
                received: true,
                conflictHandled: true,
                refundStatus: latestOrder.payment.refundStatus || "pending",
                message: err.message,
              });
            }
            return res.status(409).json({
              received: true,
              conflictHandled: false,
              message: err.message,
            });
          }
          throw err;
        }
      }
    } else if (event === "payment.failed") {
      if (order.status === "Pending" && order.payment.status !== "paid") {
        order.payment.status = "failed";
        order.payment.lastFailureReason =
          paymentEntity?.error_description || "Payment failed at gateway";
        order.history.push({
          event: "payment_failed",
          details: `Webhook failure: ${order.payment.lastFailureReason}`,
          actor: order.user,
          actorRole: "system",
        });
        await order.save();
      }
    }

    return res.json({ received: true });
  } catch (err) {
    return res.status(err instanceof OrderError ? err.status : 500).json({ message: "Webhook processing error" });
  }
}

export async function getMyOrders(req, res) {
  try {
    if (req.user?.role === "admin") {
      return res.status(403).json({ message: "Use the admin orders dashboard" });
    }

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, Math.min(50, parseInt(req.query.limit, 10) || 10));
    const search = queryText(req.query.search) || queryText(req.query.q);
    const status = queryText(req.query.status);

    const filter = { user: req.user._id };

    if (status && status !== "all") {
      if (!fulfillmentStatuses.includes(status)) {
        return res.status(400).json({ message: "Invalid order status filter" });
      }
      filter.status = status;
    }

    if (search) {
      const pattern = catalogSearch(search);
      filter.$or = [
        { number: pattern },
        { "items.name": pattern },
        { status: pattern },
      ];
    }

    const [total, allOrdersCount, initialOrders] = await Promise.all([
      Order.countDocuments(filter),
      Order.countDocuments({ user: req.user._id }),
      page === 1
        ? Order.find(filter)
            .sort({ createdAt: -1, _id: -1 })
            .limit(limit)
            .lean()
        : Promise.resolve(null),
    ]);
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const currentPage = Math.min(page, totalPages);

    const orders =
      initialOrders !== null && currentPage === 1
        ? initialOrders
        : await Order.find(filter)
            .sort({ createdAt: -1, _id: -1 })
            .skip((currentPage - 1) * limit)
            .limit(limit)
            .lean();

    return res.json({
      orders: orders.map(sanitizeOrderForResponse),
      total,
      allOrdersCount,
      page: currentPage,
      totalPages,
      limit,
    });
  } catch {
    return res.status(500).json({ message: "Could not load your orders" });
  }
}

export async function getOrderDetails(req, res) {
  try {
    const { orderId } = req.params;
    if (!isObjectId(orderId)) {
      return res.status(400).json({ message: "Invalid order ID" });
    }

    const order = await Order.findById(orderId).lean();
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    const isOwner = String(order.user) === String(req.user._id);
    if (!isOwner && req.user.role !== "admin") {
      return res.status(403).json({ message: "You are not authorized to view this order" });
    }

    return res.json({ order: sanitizeOrderForResponse(order) });
  } catch {
    return res.status(500).json({ message: "Could not load order details" });
  }
}

export async function cancelMyOrder(req, res) {
  try {
    if (req.user?.role === "admin") {
      return res.status(403).json({ message: "Use the admin orders dashboard to cancel orders" });
    }

    const { orderId } = req.params;
    if (!isObjectId(orderId)) {
      return res.status(400).json({ message: "Invalid order ID" });
    }

    const reason = req.body?.reason || "";
    const result = await cancelOrderWithStockRestore({
      orderId,
      actorId: req.user._id,
      actorRole: "user",
      reason,
    });

    if (!result.alreadyCancelled && result.order) {
      await emitAdminOrderEvent({ type: "order_cancelled", order: result.order, reason });
      await notifyCustomerOrderEvent({ type: "Cancelled", order: result.order, reason });
    }

    return res.json({
      message: result.alreadyCancelled
        ? "Order is already cancelled"
        : "Order cancelled successfully",
      ...result,
    });
  } catch (err) {
    return handleOrderError(res, err, "Could not cancel order");
  }
}

export async function requestOrderReturn(req, res) {
  try {
    if (req.user?.role === "admin") {
      return res.status(403).json({ message: "Administrators cannot request order returns" });
    }

    const { orderId } = req.params;
    if (!isObjectId(orderId)) {
      return res.status(400).json({ message: "Invalid order ID" });
    }

    const reason = queryText(req.body?.reason);
    if (!reason || reason.length < 5 || reason.length > 500) {
      return res.status(400).json({
        message: "Please provide a return reason (between 5 and 500 characters)",
      });
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }
    if (!order.user.equals(req.user._id)) {
      return res.status(403).json({ message: "You are not authorized to return this order" });
    }
    if (order.status !== "Delivered") {
      return res.status(409).json({ message: "Only delivered orders are eligible for return" });
    }
    if (order.returnRequest?.status === "requested") {
      return res.status(409).json({
        message: "A return request is already awaiting review for this order",
      });
    }

    if (order.returnHistory?.some((request) => request.status === "approved" && ["pending", "processing", "failed", "manual"].includes(request.refundStatus))) {
      return res.status(409).json({ message: "Please wait until the previous refund is completed" });
    }
    let items;
    try {
      const selected = req.body?.items ?? order.items.map((item, itemIndex) => ({ itemIndex, quantity: item.quantity }));
      items = validateReturnItems(order, selected);
    } catch (error) {
      return res.status(400).json({ message: error.message });
    }

    if (order.returnRequest?.status === "rejected" && !order.returnHistory?.some((request) => String(request.requestId) === String(order.returnRequest.requestId))) {
      order.returnHistory.push(order.returnRequest.toObject());
    }
    order.returnRequest = {
      status: "requested",
      reason,
      requestedAt: new Date(),
      items,
      refundAmount: returnRefundAmount(order, items),
    };
    order.history.push({
      event: "return_requested",
      details: `Return requested by customer: ${reason}`,
      actor: req.user._id,
      actorRole: "user",
    });

    await order.save();

    const sanitizedOrder = sanitizeOrderForResponse(order);
    await emitAdminOrderEvent({ type: "return_requested", order: sanitizedOrder, reason });

    return res.json({
      message: "Return request submitted for admin review",
      order: sanitizedOrder,
    });
  } catch (err) {
    return handleOrderError(res, err, "Could not submit return request");
  }
}

export async function downloadOrderInvoice(req, res) {
  try {
    const { orderId } = req.params;
    if (!isObjectId(orderId)) {
      return res.status(400).json({ message: "Invalid order ID" });
    }

    const order = await Order.findById(orderId).lean();
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    const isOwner = String(order.user) === String(req.user._id);
    if (!isOwner && req.user.role !== "admin") {
      return res.status(403).json({ message: "You are not authorized to download this invoice" });
    }

    const pdfBuffer = await buildInvoicePdfBuffer(order);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="GreenLeaf-Invoice-${order.number}.pdf"`
    );
    return res.send(pdfBuffer);
  } catch {
    return res.status(500).json({ message: "Could not generate PDF invoice" });
  }
}
