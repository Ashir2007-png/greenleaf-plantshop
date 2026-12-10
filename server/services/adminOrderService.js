import Order, { fulfillmentStatuses } from "../models/Order.js";
import { catalogSearch, isObjectId, queryText } from "../utils/catalog.js";
import { OrderError } from "../utils/razorpay.js";
import { broadcastOrderChange } from "../utils/orderEvents.js";
import { notifyCustomerOrderEvent } from "../utils/orderNotifications.js";
import {
  advanceOrderStatus,
  decideReturnRequest,
  processAdditionalCaptureRefund,
  processRazorpayRefund,
  sanitizeOrderForResponse,
} from "./orderService.js";
import { handleCancelOrderItemRequest } from "./orderCancellationService.js";

function mapAdminOrderError(err, fallbackMessage) {
  if (err instanceof OrderError) {
    return { status: err.status, body: { message: err.message } };
  }
  if (err?.name === "VersionError") {
    return {
      status: 409,
      body: {
        message: "This order was updated by another request. Please refresh and try again.",
      },
    };
  }
  return { status: 500, body: { message: fallbackMessage } };
}

export async function getAdminOrders({ query }) {
  try {
    const requestedPage = Math.max(1, parseInt(query?.page, 10) || 1);
    const limit = Math.max(1, Math.min(50, parseInt(query?.limit, 10) || 10));
    const search = queryText(query?.search) || queryText(query?.q);
    const status = queryText(query?.status || "all");
    const sortKey = queryText(query?.sort || "newest");

    const filter = {};
    if (status && status !== "all") {
      if (status === "return_requested") {
        filter["returnRequest.status"] = "requested";
      } else if (fulfillmentStatuses.includes(status)) {
        filter.status = status;
      } else {
        return { status: 400, body: { message: "Invalid order status filter" } };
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

    const hasFilter = Object.keys(filter).length > 0;
    const projection = {
      stockHeld: 0,
      checkoutKey: 0,
      "payment.gatewaySignature": 0,
      "payment.initializingUntil": 0,
      "items.unitCost": 0,
    };

    const [
      filteredTotal,
      totalOrders,
      pendingOrders,
      confirmedOrders,
      returnRequests,
      initialOrders,
    ] = await Promise.all([
      hasFilter ? Order.countDocuments(filter) : Order.estimatedDocumentCount(),
      Order.estimatedDocumentCount(),
      Order.countDocuments({ status: "Pending" }),
      Order.countDocuments({ status: "Confirmed" }),
      Order.countDocuments({ "returnRequest.status": "requested" }),
      Order.find(filter)
        .select(projection)
        .sort(sortObj)
        .skip((requestedPage - 1) * limit)
        .limit(limit)
        .lean(),
    ]);

    const totalPages = Math.max(1, Math.ceil(filteredTotal / limit));
    const page = Math.min(requestedPage, totalPages);

    const orders =
      filteredTotal > 0 && requestedPage > totalPages
        ? await Order.find(filter)
            .select(projection)
            .sort(sortObj)
            .skip((page - 1) * limit)
            .limit(limit)
            .lean()
        : initialOrders;

    return {
      status: 200,
      body: {
        orders: orders.map(sanitizeOrderForResponse),
        total: filteredTotal,
        page,
        totalPages,
        limit,
        stats: {
          totalOrders,
          pendingOrders,
          confirmedOrders,
          returnRequests,
        },
      },
    };
  } catch {
    return { status: 500, body: { message: "Could not load orders" } };
  }
}

export async function getAdminOrderDetails({ orderId }) {
  try {
    if (!isObjectId(orderId)) {
      return { status: 400, body: { message: "Invalid order ID" } };
    }

    const order = await Order.findById(orderId).lean();
    if (!order) {
      return { status: 404, body: { message: "Order not found" } };
    }

    return { status: 200, body: { order: sanitizeOrderForResponse(order) } };
  } catch {
    return { status: 500, body: { message: "Could not load order details" } };
  }
}

export async function updateAdminOrderStatus({ adminId, orderId, body }) {
  try {
    if (!isObjectId(orderId)) {
      return { status: 400, body: { message: "Invalid order ID" } };
    }

    const targetStatus = queryText(body?.status);
    if (!fulfillmentStatuses.includes(targetStatus)) {
      return { status: 400, body: { message: "Invalid target order status" } };
    }

    const reason = queryText(body?.reason);
    const result = await advanceOrderStatus({
      orderId,
      targetStatus,
      adminId,
      reason,
    });

    broadcastOrderChange(result.order?.user);
    if (!result.alreadyUpdated && !result.alreadyCancelled && result.order) {
      await notifyCustomerOrderEvent({ type: targetStatus, order: result.order, reason });
    }

    return {
      status: 200,
      body: {
        message:
          result.alreadyUpdated || result.alreadyCancelled
            ? `Order is already ${targetStatus}`
            : `Order updated to ${targetStatus}`,
        ...result,
      },
    };
  } catch (err) {
    return mapAdminOrderError(err, "Could not update order status");
  }
}

export async function cancelAdminOrderItem({
  adminId,
  orderId,
  itemId,
  body,
  idempotencyKey = "",
}) {
  const result = await handleCancelOrderItemRequest({
    orderId,
    itemId,
    quantity: body?.quantity,
    expectedCancelledQuantity: body?.expectedCancelledQuantity,
    actorId: adminId,
    actorRole: "admin",
    reason: body?.reason || "Cancelled by administrator",
    idempotencyKey: idempotencyKey || body?.idempotencyKey || "",
  });

  return result;
}

export async function reviewAdminReturnRequest({ adminId, orderId, body }) {
  try {
    if (!isObjectId(orderId)) {
      return { status: 400, body: { message: "Invalid order ID" } };
    }

    const decision = queryText(body?.decision);
    const adminNote = queryText(body?.adminNote);

    const result = await decideReturnRequest({
      orderId,
      decision,
      adminId,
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

    return {
      status: 200,
      body: {
        message:
          decision === "approved"
            ? result.alreadyProcessed
              ? "Return request was already approved"
              : "Return approved and inventory restored"
            : "Return request rejected",
        ...result,
      },
    };
  } catch (err) {
    return mapAdminOrderError(err, "Could not review return request");
  }
}

export async function syncAdminOrderRefund({ adminId, orderId, additionalPaymentId = null }) {
  try {
    if (!isObjectId(orderId)) {
      return { status: 400, body: { message: "Invalid order ID" } };
    }

    const order = await Order.findById(orderId);
    if (!order) {
      return { status: 404, body: { message: "Order not found" } };
    }
    if (order.payment?.method !== "razorpay") {
      return {
        status: 400,
        body: { message: "Only Razorpay orders support online refund sync" },
      };
    }
    if (additionalPaymentId != null) {
      if (typeof additionalPaymentId !== "string" || !/^pay_[a-z0-9]+$/i.test(additionalPaymentId)) {
        return { status: 400, body: { message: "Invalid additional payment ID" } };
      }
      const updated = await processAdditionalCaptureRefund(order._id, additionalPaymentId, adminId, "admin");
      broadcastOrderChange(updated.user);
      const refund = updated.refundLedger.find((entry) => entry.gatewayPaymentId === additionalPaymentId);
      return {
        status: 200,
        body: {
          message: `Additional payment refund is ${refund.gatewayRefundStatus}`,
          order: sanitizeOrderForResponse(updated),
        },
      };
    }
    if (
      !["Cancelled", "Returned"].includes(order.status) &&
      !(
        order.status === "Delivered" &&
        order.returnRequest?.status === "approved" &&
        order.returnRequest.refundStatus
      )
    ) {
      return {
        status: 400,
        body: { message: "Only cancelled or returned orders can be refunded" },
      };
    }

    if (
      order.returnRequest?.status === "approved" &&
      ["wallet", "none"].includes(order.returnRequest?.refundDestination) &&
      order.returnRequest?.refundStatus === "processed"
    ) {
      return {
        status: 200,
        body: {
          message: "Return refund was already credited to the customer's GreenLeaf Wallet",
          order: sanitizeOrderForResponse(order),
        },
      };
    }

    const updated = await processRazorpayRefund(order._id, adminId, "admin");
    broadcastOrderChange(updated?.user);
    const status = updated?.payment?.refundStatus || "unknown";
    if (updated && (status === "processed" || status === "failed")) {
      await notifyCustomerOrderEvent({
        type: status === "processed" ? "refund_processed" : "refund_failed",
        order: updated,
      });
    }
    const message =
      status === "processed"
        ? "Refund processed successfully"
        : status === "processing"
          ? "Refund is currently processing at Razorpay"
          : status === "failed"
            ? "Refund attempt failed. Please check payment gateway."
            : "Refund status updated";

    return {
      status: 200,
      body: {
        message,
        order: sanitizeOrderForResponse(updated),
      },
    };
  } catch (err) {
    return mapAdminOrderError(err, "Could not sync refund status");
  }
}
