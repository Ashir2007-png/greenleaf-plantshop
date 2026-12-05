import Order, { fulfillmentStatuses } from "../models/Order.js";
import { catalogSearch, isObjectId, queryText } from "../utils/catalog.js";
import { OrderError } from "../utils/razorpay.js";
import { broadcastOrderChange } from "../utils/orderEvents.js";
import { notifyCustomerOrderEvent } from "../utils/orderNotifications.js";
import {
  advanceOrderStatus,
  decideReturnRequest,
  processRazorpayRefund,
  sanitizeOrderForResponse,
} from "../utils/orderService.js";

function handleAdminOrderError(res, err, fallbackMessage) {
  if (err instanceof OrderError) {
    return res.status(err.status).json({ message: err.message });
  }
  if (err?.name === "VersionError") {
    return res.status(409).json({ message: "This order was updated by another request. Please refresh and try again." });
  }
  return res.status(500).json({ message: fallbackMessage });
}

export async function getAdminOrders(req, res) {
  try {
    const requestedPage = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, Math.min(50, parseInt(req.query.limit, 10) || 10));
    const search = queryText(req.query.search) || queryText(req.query.q);
    const status = queryText(req.query.status || "all");
    const sortKey = queryText(req.query.sort || "newest");

    const filter = {};

    if (status && status !== "all") {
      if (status === "return_requested") {
        filter["returnRequest.status"] = "requested";
      } else if (fulfillmentStatuses.includes(status)) {
        filter.status = status;
      } else {
        return res.status(400).json({ message: "Invalid order status filter" });
      }
    }

    if (search) {
      const pattern = catalogSearch(search);
      filter.$or = [
        { number: pattern },
        { "customer.name": pattern },
        { "customer.email": pattern },
        { "address.fullName": pattern },
        { "address.phone": pattern },
        { "items.name": pattern },
      ];
    }

    let sortObj = { createdAt: -1, _id: -1 };
    if (sortKey === "oldest") sortObj = { createdAt: 1, _id: 1 };
    else if (sortKey === "total_desc") sortObj = { total: -1, createdAt: -1, _id: -1 };
    else if (sortKey === "total_asc") sortObj = { total: 1, createdAt: -1, _id: -1 };

    const [total, totalOrders, pendingOrders, confirmedOrders, returnRequests, initialOrders] = await Promise.all([
      Order.countDocuments(filter),
      Order.countDocuments({}),
      Order.countDocuments({ status: "Pending" }),
      Order.countDocuments({ status: "Confirmed" }),
      Order.countDocuments({ "returnRequest.status": "requested" }),
      requestedPage === 1
        ? Order.find(filter)
            .sort(sortObj)
            .limit(limit)
            .lean()
        : Promise.resolve(null),
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));
    const page = Math.min(requestedPage, totalPages);

    const orders =
      initialOrders !== null && page === 1
        ? initialOrders
        : await Order.find(filter)
            .sort(sortObj)
            .skip((page - 1) * limit)
            .limit(limit)
            .lean();

    return res.json({
      orders: orders.map(sanitizeOrderForResponse),
      total,
      page,
      totalPages,
      limit,
      stats: {
        totalOrders,
        pendingOrders,
        confirmedOrders,
        returnRequests,
      },
    });
  } catch {
    return res.status(500).json({ message: "Could not load orders" });
  }
}

export async function getAdminOrderDetails(req, res) {
  try {
    const { orderId } = req.params;
    if (!isObjectId(orderId)) {
      return res.status(400).json({ message: "Invalid order ID" });
    }

    const order = await Order.findById(orderId).lean();
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }

    return res.json({ order: sanitizeOrderForResponse(order) });
  } catch {
    return res.status(500).json({ message: "Could not load order details" });
  }
}

export async function updateAdminOrderStatus(req, res) {
  try {
    const { orderId } = req.params;
    if (!isObjectId(orderId)) {
      return res.status(400).json({ message: "Invalid order ID" });
    }

    const targetStatus = queryText(req.body?.status);
    if (!fulfillmentStatuses.includes(targetStatus)) {
      return res.status(400).json({ message: "Invalid target order status" });
    }

    const reason = queryText(req.body?.reason);
    const result = await advanceOrderStatus({
      orderId,
      targetStatus,
      adminId: req.user._id,
      reason,
    });

    broadcastOrderChange(result.order?.user);
    if (!result.alreadyUpdated && !result.alreadyCancelled && result.order) {
      await notifyCustomerOrderEvent({ type: targetStatus, order: result.order, reason });
    }

    return res.json({
      message: result.alreadyUpdated || result.alreadyCancelled
        ? `Order is already ${targetStatus}`
        : `Order updated to ${targetStatus}`,
      ...result,
    });
  } catch (err) {
    return handleAdminOrderError(res, err, "Could not update order status");
  }
}

export async function reviewAdminReturnRequest(req, res) {
  try {
    const { orderId } = req.params;
    if (!isObjectId(orderId)) {
      return res.status(400).json({ message: "Invalid order ID" });
    }

    const decision = queryText(req.body?.decision);
    const adminNote = queryText(req.body?.adminNote);

    const result = await decideReturnRequest({
      orderId,
      decision,
      adminId: req.user._id,
      adminNote,
    });

    broadcastOrderChange(result.order?.user);
    if (!result.alreadyProcessed && result.order) {
      await notifyCustomerOrderEvent({
        type: decision === "approved" ? "return_approved" : "return_rejected",
        order: result.order,
        reason: adminNote,
      });
    }

    return res.json({
      message:
        decision === "approved"
          ? (result.alreadyProcessed
              ? "Return request was already approved"
              : "Return approved and inventory restored")
          : "Return request rejected",
      ...result,
    });
  } catch (err) {
    return handleAdminOrderError(res, err, "Could not review return request");
  }
}

export async function syncAdminOrderRefund(req, res) {
  try {
    const { orderId } = req.params;
    if (!isObjectId(orderId)) {
      return res.status(400).json({ message: "Invalid order ID" });
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return res.status(404).json({ message: "Order not found" });
    }
    if (order.payment?.method !== "razorpay") {
      return res.status(400).json({ message: "Only Razorpay orders support online refund sync" });
    }
    if (!["Cancelled", "Returned"].includes(order.status) && !(order.status === "Delivered" && order.returnRequest?.status === "approved" && order.returnRequest.refundStatus)) {
      return res.status(400).json({ message: "Only cancelled or returned orders can be refunded" });
    }

    const updated = await processRazorpayRefund(order._id, req.user._id, "admin");
    broadcastOrderChange(updated?.user);
    const status = updated?.payment?.refundStatus || "unknown";
    if (updated && (status === "processed" || status === "failed")) {
      await notifyCustomerOrderEvent({
        type: status === "processed" ? "refund_processed" : "refund_failed",
        order: updated,
      });
    }
    const message = status === "processed"
      ? "Refund processed successfully"
      : status === "processing"
      ? "Refund is currently processing at Razorpay"
      : status === "failed"
      ? "Refund attempt failed. Please check payment gateway."
      : "Refund status updated";

    return res.json({
      message,
      order: sanitizeOrderForResponse(updated),
    });
  } catch (err) {
    return handleAdminOrderError(res, err, "Could not sync refund status");
  }
}
