import { useEffect, useState } from "react";
import Header from "../../components/common/Header.jsx";
import { ORDERS_API } from "../../config/api.js";
import {
  apiFetch,
  downloadOrderInvoicePdf,
  formatINR,
  getAuthToken,
  launchRazorpayForOrder,
} from "../../utils/orders.js";
import "./PaymentResult.css";

export default function PaymentResult({ mode = "success" }) {
  const token = getAuthToken();
  const params = new URLSearchParams(window.location.search);
  const orderId = params.get("orderId");
  const reasonParam = params.get("reason") || "";

  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(Boolean(token && orderId));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function loadOrder() {
    if (!token || !orderId) return;
    try {
      const data = await apiFetch(`${ORDERS_API}/${encodeURIComponent(orderId)}`);
      if (!data.order) {
        setError("Could not retrieve order details");
      } else {
        setOrder(data.order);
      }
    } catch (err) {
      setError(err.message || "Could not retrieve order details");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!token || !orderId) return;
    let active = true;
    async function load() {
      try {
        const data = await apiFetch(`${ORDERS_API}/${encodeURIComponent(orderId)}`);
        if (!active) return;
        if (!data.order) {
          setError("Could not retrieve order details");
        } else {
          setOrder(data.order);
        }
      } catch (err) {
        if (active) setError(err.message || "Could not retrieve order details");
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [token, orderId]);

  async function handleDownloadInvoice() {
    if (!order?._id || busy) return;
    setBusy(true);
    setError("");
    try {
      await downloadOrderInvoicePdf(order._id, order.number);
    } catch (err) {
      setError(err.message || "Could not download PDF invoice");
    } finally {
      setBusy(false);
    }
  }

  async function handleRetryPayment() {
    if (!order?._id || busy) return;
    setBusy(true);
    setError("");

    try {
      const data = await apiFetch(`${ORDERS_API}/${order._id}/retry-payment`, {
        method: "POST",
      });

      if (data.alreadyPaid) {
        window.location.assign(`/payment/success?orderId=${encodeURIComponent(order._id)}`);
        return;
      }

      if (data.processing || !data.razorpay) {
        await loadOrder();
        setError(
          data.processing
            ? "Payment confirmation is pending. Check again shortly."
            : "This order is no longer awaiting payment."
        );
        setBusy(false);
        return;
      }

      await launchRazorpayForOrder({
        order: data.order || order,
        razorpayData: data.razorpay,
        onVerified: (verifiedOrder) => {
          window.location.assign(
            `/payment/success?orderId=${encodeURIComponent(verifiedOrder._id)}`
          );
        },
        onFailed: async (reason) => {
          await loadOrder();
          setError(reason || "Payment attempt failed. You can try again.");
          setBusy(false);
        },
      });
    } catch (err) {
      setError(err.message || "Could not launch Razorpay checkout");
      if (err?.status === 409 || err?.status === 404) {
        await loadOrder();
      }
      setBusy(false);
    }
  }

  async function handleCancelPendingOrder() {
    if (!order?._id || busy) return;
    setBusy(true);
    setError("");
    try {
      const data = await apiFetch(`${ORDERS_API}/${order._id}/cancel`, {
        method: "POST",
        body: { reason: "Cancelled after payment failure" },
      });
      setOrder(data.order);
    } catch (err) {
      setError(err.message || "Could not cancel order");
      if (err?.status === 409) {
        await loadOrder();
      }
    } finally {
      setBusy(false);
    }
  }

  const isSuccessPage = Boolean(
    order &&
      ["Confirmed", "Shipped", "Out for Delivery", "Delivered"].includes(order.status) &&
      (order.payment?.method === "cod" || order.payment?.status === "paid")
  );
  const canRetry =
    order &&
    order.payment?.method === "razorpay" &&
    order.status === "Pending" &&
    ["pending", "failed"].includes(order.payment?.status);

  const heroTitle = isSuccessPage
    ? order.payment?.method === "cod"
      ? "Order Placed Successfully!"
      : "Payment Successful & Order Confirmed!"
    : order?.status === "Cancelled"
    ? "Order Cancelled"
    : order?.status === "Returned"
    ? "Order Returned"
    : mode === "success"
    ? "Payment Pending Confirmation"
    : "Payment Was Not Completed";

  const cancelledSubtitle = order?.payment?.refundStatus
    ? `This order was cancelled${order.cancellationReason ? ` (${order.cancellationReason})` : ""}. Refund status: ${order.payment.refundStatus.toUpperCase()}.`
    : order?.cancellationReason
    ? `This order has been cancelled (${order.cancellationReason}).`
    : "This pending order has been cancelled.";

  const heroSubtitle = isSuccessPage
    ? `Thank you for your order (${order.number}). Your order has been placed.`
    : order?.status === "Cancelled"
    ? cancelledSubtitle
    : order?.status === "Returned"
    ? `This order has been marked as returned${order.payment?.refundStatus ? ` (Refund: ${order.payment.refundStatus.toUpperCase()})` : ""}.`
    : mode === "success" && order?.payment?.status === "pending"
    ? "Your payment has not been confirmed yet. If you haven't completed payment, you can retry below without creating a duplicate order."
    : order?.payment?.lastFailureReason ||
      reasonParam ||
      "Your online payment did not go through. Your order is saved safely—you can retry payment below without creating a duplicate order.";

  return (
    <div className="gl-payres-page">
      <Header activeNav="orders" />

      <main className="gl-payres-main">
        {loading ? (
          <div className="gl-payres-card" style={{ textAlign: "center" }}>
            Loading order confirmation...
          </div>
        ) : !order ? (
          <div className="gl-payres-card" style={{ textAlign: "center" }}>
            <h1 className="gl-payres-title">Order Information Unavailable</h1>
            <p className="gl-payres-sub">
              {error || reasonParam || "We could not find this order record."}
            </p>
            <div className="gl-payres-actions">
              <a href="/orders" className="gl-payres-btn-primary">Go to My Orders</a>
              <a href="/shop" className="gl-payres-btn-secondary">Back to Shop</a>
            </div>
          </div>
        ) : (
          <div className="gl-payres-card">
            <div className="gl-payres-hero">
              <div className={`gl-payres-icon ${isSuccessPage ? "success" : "failed"}`}>
                {isSuccessPage ? (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10" />
                    <line x1="15" y1="9" x2="9" y2="15" />
                    <line x1="9" y1="9" x2="15" y2="15" />
                  </svg>
                )}
              </div>

              <h1 className="gl-payres-title">{heroTitle}</h1>
              <p className="gl-payres-sub">{heroSubtitle}</p>
              {!isSuccessPage && canRetry && (
                <p
                  style={{
                    margin: "8px auto 0",
                    maxWidth: "560px",
                    fontSize: "13px",
                    color: "#64776a",
                    lineHeight: 1.5,
                  }}
                >
                  No amount has been confirmed for this order (Razorpay test mode does not debit real money). If an online bank or UPI debit occurred right before a failure, Retry Payment checks Razorpay automatically or Razorpay/your bank auto-refunds to the original source within 5–7 business days.
                </p>
              )}
            </div>

            {error && (
              <div className="gl-payres-error-box" role="alert">
                {error}
              </div>
            )}

            <div className="gl-payres-meta-grid">
              <div className="gl-payres-meta-box">
                <span className="gl-payres-meta-label">Order ID</span>
                <span className="gl-payres-meta-val">{order.number}</span>
              </div>
              <div className="gl-payres-meta-box">
                <span className="gl-payres-meta-label">Order Status</span>
                <span className="gl-payres-meta-val">{order.status}</span>
              </div>
              <div className="gl-payres-meta-box">
                <span className="gl-payres-meta-label">Payment Method</span>
                <span className="gl-payres-meta-val">
                  {order.payment?.method === "razorpay"
                    ? "Razorpay Online"
                    : order.payment?.method === "wallet"
                    ? "GreenLeaf Wallet"
                    : "Cash on Delivery"}
                </span>
              </div>
              <div className="gl-payres-meta-box">
                <span className="gl-payres-meta-label">Total Payable</span>
                <span className="gl-payres-meta-val">{formatINR(order.total)}</span>
              </div>
            </div>

            {order.payment?.gatewayPaymentId && (
              <p style={{ fontSize: "13px", color: "#64776a", marginTop: 0 }}>
                Razorpay Transaction ID: <strong>{order.payment.gatewayPaymentId}</strong>
              </p>
            )}

            <div className="gl-payres-items">
              <strong style={{ display: "block", marginBottom: "8px", fontSize: "14px" }}>
                Ordered Items
              </strong>
              {(order.items || []).map((item, idx) => (
                <div key={`${item.product}-${idx}`} className="gl-payres-item-row">
                  <span>
                    {item.name} × {item.quantity}
                  </span>
                  <strong>{formatINR((Math.round((item.unitAmount || 0) * 100) * (item.quantity || 0)) / 100)}</strong>
                </div>
              ))}
              <div
                className="gl-payres-item-row"
                style={{ color: "#64776a", borderTop: "1px solid #e2e9df", marginTop: "6px", paddingTop: "8px" }}
              >
                <span>Subtotal</span>
                <span>
                  {formatINR(
                    order.subtotal ??
                      (order.items || []).reduce(
                        (sumPaise, i) => sumPaise + Math.round((i.unitAmount || 0) * 100) * (i.quantity || 0),
                        0
                      ) / 100
                  )}
                </span>
              </div>
              {Number(order.discount || order.coupon?.discount || 0) > 0 && (
                <div className="gl-payres-item-row" style={{ color: "#214c34", fontWeight: 600 }}>
                  <span>Discount{order.coupon?.code ? ` (${order.coupon.code})` : ""}</span>
                  <span>-{formatINR(order.discount || order.coupon?.discount)}</span>
                </div>
              )}
              <div className="gl-payres-item-row" style={{ color: "#64776a" }}>
                <span>Shipping</span>
                <span>{Number(order.shipping || 0) === 0 ? "FREE" : formatINR(order.shipping)}</span>
              </div>
              <div className="gl-payres-item-row" style={{ color: "#64776a" }}>
                <span>GST (5%)</span>
                <span>{formatINR(order.tax || 0)}</span>
              </div>
            </div>

            <div className="gl-payres-actions">
              {!isSuccessPage && canRetry && (
                <button
                  type="button"
                  onClick={handleRetryPayment}
                  disabled={busy}
                  className="gl-payres-btn-primary"
                >
                  {busy ? "Opening Razorpay..." : "Retry Payment Now"}
                </button>
              )}

              {!isSuccessPage && canRetry && (
                <button
                  type="button"
                  onClick={handleCancelPendingOrder}
                  disabled={busy}
                  className="gl-payres-btn-danger"
                >
                  Cancel Order
                </button>
              )}

              {isSuccessPage && (
                <button
                  type="button"
                  onClick={handleDownloadInvoice}
                  disabled={busy}
                  className="gl-payres-btn-primary"
                >
                  {busy ? "Preparing PDF..." : "Download PDF Invoice"}
                </button>
              )}

              <a href={`/orders/${order._id}`} className="gl-payres-btn-secondary">
                View Order Details
              </a>
              <a href="/shop" className="gl-payres-btn-secondary">
                Continue Shopping
              </a>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
