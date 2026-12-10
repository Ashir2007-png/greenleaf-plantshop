import { ORDERS_API } from "../config/api.js";
import { openRazorpayCheckout } from "./razorpayCheckout.js";
import { getAuthToken as getStoredAuthToken } from "./auth.js";

export const ORDER_STATUSES = [
  "Pending",
  "Confirmed",
  "Shipped",
  "Out for Delivery",
  "Delivered",
  "Cancelled",
  "Returned",
];

export const TRACKING_STEPS = [
  "Pending",
  "Confirmed",
  "Shipped",
  "Out for Delivery",
  "Delivered",
];

export const ADMIN_NEXT_TRANSITIONS = {
  Confirmed: ["Shipped", "Cancelled"],
  Shipped: ["Out for Delivery"],
  "Out for Delivery": ["Delivered"],
  Delivered: ["Returned"],
  Pending: ["Cancelled"],
};

export function getAuthToken() {
  if (typeof window === "undefined") return null;
  return getStoredAuthToken();
}

export function formatINR(amount) {
  const value = Number(amount || 0);
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatOrderDate(value, withTime = false, timeZone) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    ...(withTime ? { timeStyle: "short" } : {}),
    timeZone,
  }).format(new Date(value));
}

export async function apiFetch(url, { method = "GET", body, signal, headers = {} } = {}) {
  const token = getAuthToken();
  const res = await fetch(url, {
    method,
    signal,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || "Request failed. Please try again.");
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export async function downloadOrderInvoicePdf(orderId, orderNumber) {
  const token = getAuthToken();
  const res = await fetch(`${ORDERS_API}/${orderId}/invoice`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.message || "Could not download PDF invoice");
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `GreenLeaf-Invoice-${orderNumber || orderId}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function launchRazorpayForOrder({
  order,
  razorpayData,
  onVerified,
  onFailed,
}) {
  await openRazorpayCheckout({
    keyId: razorpayData.keyId,
    orderId: razorpayData.orderId,
    amount: razorpayData.amount,
    currency: razorpayData.currency || "INR",
    orderNumber: order.number,
    customer: {
      name: order.address?.fullName || order.customer?.name || "",
      email: order.customer?.email || "",
      phone: order.address?.phone || "",
    },
    onSuccess: async (rzpResponse) => {
      try {
        const verified = await apiFetch(`${ORDERS_API}/${order._id}/verify-payment`, {
          method: "POST",
          body: rzpResponse,
        });
        if (verified.order?.status === "Cancelled") {
          onFailed?.("The order was cancelled. View the order for its refund status.");
        } else {
          onVerified?.(verified.order || order);
        }
      } catch (err) {
        if (onFailed) onFailed(err.message || "Payment verification failed");
      }
    },
    onFailure: async (errObj) => {
      const reason = errObj?.description || errObj?.reason || "Payment failed at Razorpay";
      try {
        await apiFetch(`${ORDERS_API}/${order._id}/payment-failed`, {
          method: "POST",
          body: {
            reason: errObj?.reason,
            description: reason,
          },
        });
      } catch {}
      if (onFailed) onFailed(reason);
    },
    onDismiss: async () => {
      try {
        await apiFetch(`${ORDERS_API}/${order._id}/payment-failed`, {
          method: "POST",
          body: {
            reason: "modal_dismissed",
            description: "Payment window closed before completion",
          },
        });
      } catch {}
      if (onFailed) onFailed("Payment was cancelled before completion");
    },
  });
}

export function getItemActiveQuantity(item) {
  if (!item) return 0;
  if (Number.isFinite(Number(item.activeQuantity))) {
    return Math.max(0, Number(item.activeQuantity));
  }
  const qty = Math.max(0, Number(item.quantity) || 0);
  const cancelled = Math.min(qty, Math.max(0, Number(item.cancelledQuantity) || 0));
  return Math.max(0, qty - cancelled);
}

function getProcessedReturnTotal(order) {
  const history =
    Array.isArray(order?.returnHistory) && order.returnHistory.length > 0
      ? order.returnHistory
      : order?.returnRequest?.status === "approved"
        ? [order.returnRequest]
        : [];
  const totalPaise = history.reduce((sum, entry) => {
    if (entry?.status !== "approved") return sum;
    if (entry.refundStatus && entry.refundStatus !== "processed") return sum;
    return sum + Math.round((Number(entry.refundAmount) || 0) * 100);
  }, 0);
  return Math.round(totalPaise) / 100;
}

export function getOrderRefundBreakdown(order) {
  if (!order) {
    return { walletRefunded: 0, gatewayRefunded: 0, totalRefunded: 0 };
  }
  const walletRefunded = Math.round((Number(order.walletRefundedTotal || 0) + Number.EPSILON) * 100) / 100;
  const explicitGatewayRefunded =
    order.payment?.refundStatus === "processed"
      ? Math.round((Number(order.payment?.refundedAmount || 0) + Number.EPSILON) * 100) / 100
      : 0;
  const processedReturnTotal = getProcessedReturnTotal(order);
  const processedGatewayReturnTotal =
    Math.round(
      (order.returnHistory || [])
        .filter(
          (request) =>
            request?.status === "approved" &&
            request?.refundStatus === "processed" &&
            request?.refundDestination !== "wallet" &&
            request?.refundDestination !== "none"
        )
        .reduce((sum, request) => sum + Math.max(0, Number(request.refundAmount) || 0), 0) * 100
    ) / 100;
  const isRazorpay = order.payment?.method === "razorpay";
  const gatewayRefunded = isRazorpay
    ? Math.max(explicitGatewayRefunded, processedGatewayReturnTotal)
    : explicitGatewayRefunded;

  const explicitRefunded = Number(order.refundedAmount || 0);
  let totalRefunded = Math.max(
    explicitRefunded,
    Math.round((walletRefunded + gatewayRefunded) * 100) / 100,
    isRazorpay ? 0 : processedReturnTotal
  );

  if (
    order.status === "Cancelled" &&
    (order.payment?.status === "refunded" || order.payment?.refundStatus === "processed")
  ) {
    const capturedAmount = Number(order.payment?.capturedAmount || 0);
    const baseTotal =
      capturedAmount > 0
        ? capturedAmount
        : totalRefunded > 0
          ? totalRefunded
          : Number(order.originalTotal ?? order.total ?? 0);
    totalRefunded = Math.round(Math.max(totalRefunded, baseTotal) * 100) / 100;
  } else {
    totalRefunded = Math.round(totalRefunded * 100) / 100;
  }

  return {
    walletRefunded,
    gatewayRefunded,
    totalRefunded,
  };
}

export function getOrderRefundedAmount(order) {
  return getOrderRefundBreakdown(order).totalRefunded;
}

export function getStatusTone(status) {
  switch (status) {
    case "Confirmed":
      return "confirmed";
    case "Shipped":
      return "shipped";
    case "Out for Delivery":
      return "out-for-delivery";
    case "Delivered":
      return "delivered";
    case "Cancelled":
      return "cancelled";
    case "Returned":
      return "returned";
    default:
      return "pending";
  }
}
