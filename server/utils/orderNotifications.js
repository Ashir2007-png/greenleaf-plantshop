import Notification from "../models/Notification.js";
import User from "../models/User.js";
import { broadcastUserNotification } from "./orderEvents.js";
import { formatOrderStatusEmail, sendEmail } from "./email.js";

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function buildOrderNotificationCopy({ type, order, reason = "" }) {
  const orderNumber = order.number || String(order._id || "");
  const cleanReason = typeof reason === "string" ? reason.trim() : "";

  switch (type) {
    case "order_confirmed":
      return {
        type,
        status: order.status || "Confirmed",
        title: `Order #${orderNumber} Confirmed`,
        message: "Thank you for your order! Our nursery team is preparing your plants for dispatch.",
        emailSubject: `Order #${orderNumber} Confirmed — GreenLeaf`,
        emailHeadline: "Your Order Is Confirmed!",
        emailMessage: `Great news! We have received your order <strong>#${escapeHtml(orderNumber)}</strong> and our botanical team is carefully inspecting and packing your plants.`,
      };
    case "Shipped":
      return {
        type: "order_shipped",
        status: "Shipped",
        title: `Order #${orderNumber} Shipped`,
        message: cleanReason
          ? `Your order has been dispatched (${cleanReason}). Track delivery live in your orders page.`
          : "Your GreenLeaf parcel has been handed over to our delivery partner and is on its way!",
        emailSubject: `Order #${orderNumber} Shipped — GreenLeaf`,
        emailHeadline: "Your Order Has Been Shipped!",
        emailMessage: `Your GreenLeaf order <strong>#${escapeHtml(orderNumber)}</strong> has shipped and is on its way to you.${cleanReason ? `<br><br>Note: ${escapeHtml(cleanReason)}` : ""}`,
      };
    case "Out for Delivery":
      return {
        type: "order_out_for_delivery",
        status: "Out for Delivery",
        title: `Order #${orderNumber} Out for Delivery`,
        message: cleanReason
          ? `Our delivery partner is heading to your address today (${cleanReason}).`
          : "Exciting news! Your plants are out for delivery and will arrive today.",
        emailSubject: `Order #${orderNumber} is Out for Delivery — GreenLeaf`,
        emailHeadline: "Your Order Is Out for Delivery Today!",
        emailMessage: `Get ready! Your GreenLeaf order <strong>#${escapeHtml(orderNumber)}</strong> is out for delivery and scheduled to arrive shortly.${cleanReason ? `<br><br>Delivery note: ${escapeHtml(cleanReason)}` : ""}`,
      };
    case "Delivered":
      return {
        type: "order_delivered",
        status: "Delivered",
        title: `Order #${orderNumber} Delivered`,
        message: "Your order has been delivered! Enjoy your greenery and share a rating when you settle it in.",
        emailSubject: `Order #${orderNumber} Delivered — GreenLeaf`,
        emailHeadline: "Your GreenLeaf Order Has Arrived!",
        emailMessage: `Your order <strong>#${escapeHtml(orderNumber)}</strong> has been marked as <strong>Delivered</strong>. We hope your new plants bring joy to your space! You can now rate and review them on the product page.`,
      };
    case "Cancelled":
      return {
        type: "order_cancelled",
        status: "Cancelled",
        title: `Order #${orderNumber} Cancelled`,
        message: cleanReason
          ? `Order cancelled: ${cleanReason}. Any eligible refund has been initiated.`
          : "Your order has been cancelled. Any eligible refund has been initiated.",
        emailSubject: `Order #${orderNumber} Cancelled — GreenLeaf`,
        emailHeadline: "Order Cancellation Notice",
        emailMessage: `Your order <strong>#${escapeHtml(orderNumber)}</strong> has been cancelled.${cleanReason ? `<br><br>Reason: ${escapeHtml(cleanReason)}` : ""}`,
      };
    case "Returned":
    case "return_approved":
      return {
        type: "return_approved",
        status: "Returned",
        title: `Return Approved for #${orderNumber}`,
        message: cleanReason
          ? `Your return request was approved (${cleanReason}). Refund processing has started.`
          : "Your return request was approved and your refund is being processed.",
        emailSubject: `Return Approved for Order #${orderNumber} — GreenLeaf`,
        emailHeadline: "Return Request Approved",
        emailMessage: `Your return request for order <strong>#${escapeHtml(orderNumber)}</strong> has been approved.${cleanReason ? `<br><br>Admin note: ${escapeHtml(cleanReason)}` : ""}`,
      };
    case "return_rejected":
      return {
        type: "return_rejected",
        status: order.status || "Delivered",
        title: `Return Update for #${orderNumber}`,
        message: cleanReason
          ? `Your return request could not be approved: ${cleanReason}.`
          : "Your return request could not be approved. Please check order details for more information.",
        emailSubject: `Return Request Update for Order #${orderNumber} — GreenLeaf`,
        emailHeadline: "Return Request Update",
        emailMessage: `Your return request for order <strong>#${escapeHtml(orderNumber)}</strong> was not approved.${cleanReason ? `<br><br>Reason: ${escapeHtml(cleanReason)}` : ""}`,
      };
    case "refund_processed":
      return {
        type: "refund_processed",
        status: order.status || "Refunded",
        title: `Refund Completed for #${orderNumber}`,
        message: "Your refund has been processed. Funds will reflect in your account or GreenLeaf Wallet shortly.",
        emailSubject: `Refund Processed for Order #${orderNumber} — GreenLeaf`,
        emailHeadline: "Refund Completed",
        emailMessage: `Good news! The refund for your order <strong>#${escapeHtml(orderNumber)}</strong> has been processed successfully.`,
      };
    case "refund_failed":
      return {
        type: "refund_failed",
        status: order.status || "Refund Pending",
        title: `Refund Attention Needed for #${orderNumber}`,
        message: "Automatic gateway refund needs review. Please check your order page or contact GreenLeaf support.",
        emailSubject: `Refund Update for Order #${orderNumber} — GreenLeaf`,
        emailHeadline: "Refund Status Update",
        emailMessage: `We encountered a delay processing the automatic refund for order <strong>#${escapeHtml(orderNumber)}</strong>. Our team is looking into it.`,
      };
    default:
      return {
        type: "order_update",
        status: order.status || "",
        title: `Update on Order #${orderNumber}`,
        message: order.status
          ? `Your order status is now ${order.status}.`
          : "There is a new update on your order.",
        emailSubject: `Order #${orderNumber} Update — GreenLeaf`,
        emailHeadline: "Order Status Update",
        emailMessage: `Your order <strong>#${escapeHtml(orderNumber)}</strong> has been updated${order.status ? ` to <strong>${escapeHtml(order.status)}</strong>` : ""}.`,
      };
  }
}

export async function notifyCustomerOrderEvent({ type, order, reason = "" } = {}) {
  try {
    if (!order || !order.user || !order._id) return null;

    const copy = buildOrderNotificationCopy({ type, order, reason });
    const orderNumber = order.number || String(order._id);

    const created = await Notification.create({
      user: order.user,
      order: order._id,
      orderNumber,
      type: copy.type,
      status: copy.status,
      title: copy.title,
      message: copy.message,
    });

    const payload = {
      _id: String(created._id),
      order: String(created.order),
      orderNumber: created.orderNumber,
      type: created.type,
      status: created.status,
      title: created.title,
      message: created.message,
      isRead: false,
      createdAt: created.createdAt ? created.createdAt.toISOString() : new Date().toISOString(),
    };

    broadcastUserNotification(order.user, payload);

    if (process.env.EMAIL_USER && process.env.EMAIL_PASS) {
      Promise.resolve()
        .then(async () => {
          let recipientEmail = order.customer?.email || "";
          let recipientName = order.customer?.name || order.address?.fullName || "Plant Lover";
          if (!recipientEmail) {
            const userDoc = await User.findById(order.user).select("email name").lean();
            recipientEmail = userDoc?.email || "";
            if (userDoc?.name) recipientName = userDoc.name;
          }
          if (!recipientEmail) return;

          const baseClientUrl = (process.env.CLIENT_URL || "https://greenleaf-plantshop.duckdns.org")
            .split(",")[0]
            .trim()
            .replace(/\/$/, "");
          const orderUrl = `${baseClientUrl}/orders/${String(order._id)}`;
          const html = formatOrderStatusEmail({
            customerName: recipientName,
            orderNumber,
            status: copy.status,
            headline: copy.emailHeadline,
            message: copy.emailMessage,
            orderUrl,
            items: Array.isArray(order.items) ? order.items : [],
            total: order.total,
          });
          await sendEmail(recipientEmail, copy.emailSubject, copy.message, html);
        })
        .catch(() => {});
    }

    return payload;
  } catch {
    return null;
  }
}
