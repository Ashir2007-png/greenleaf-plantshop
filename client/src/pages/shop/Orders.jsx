import { useCallback, useEffect, useRef, useState } from "react";
import useOrderUpdates from "../../hooks/useOrderUpdates.js";
import useDebouncedSearch from "../../hooks/useDebouncedSearch.js";
import Header from "../../components/common/Header.jsx";
import Modal from "../../components/common/Modal.jsx";
import { ORDERS_API, WALLET_API } from "../../config/api.js";
import { DEFAULT_PRODUCT_IMAGE } from "../../config/cloudinaryAssets.js";
import { notifyWalletUpdated } from "../../utils/cachedFetch.js";
import {
  apiFetch,
  downloadOrderInvoicePdf,
  formatINR,
  formatOrderDate,
  getItemActiveQuantity,
  getOrderRefundBreakdown,
  getOrderRefundedAmount,
  getStatusTone,
  launchRazorpayForOrder,
  ORDER_STATUSES,
  TRACKING_STEPS,
} from "../../utils/orders.js";
import "./Orders.css";

function readOrdersFilterFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const parsedPage = Number(params.get("page"));
  return {
    search: params.get("search") || "",
    status: params.get("status") || "all",
    page: Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1,
  };
}

function returnedQuantities(order) {
  const items = order?.items || [];
  const quantities = items.map(() => 0);
  const history = order?.returnHistory || [];
  const decisions = history.length ? history : order?.returnRequest?.status === "approved" ? [order.returnRequest] : [];
  decisions.filter((request) => request.status === "approved").forEach((request) => {
    if (!request.items?.length) {
      items.forEach((item, index) => { quantities[index] = getItemActiveQuantity(item); });
      return;
    }
    request.items.forEach(({ itemIndex, quantity }) => {
      if (quantities[itemIndex] !== undefined) quantities[itemIndex] += Number(quantity) || 0;
    });
  });
  return quantities;
}

export default function Orders({ orderId = null }) {
  const initialFilterState = readOrdersFilterFromUrl();
  const [orders, setOrders] = useState([]);
  const [total, setTotal] = useState(0);
  const [allOrdersCount, setAllOrdersCount] = useState(0);
  const [page, setPage] = useState(initialFilterState.page);
  const [totalPages, setTotalPages] = useState(1);
  const [activeSearch, setActiveSearch] = useState(initialFilterState.search);
  const {
    value: searchInput,
    update: setSearchInput,
    replace: replaceSearchInput,
    cancel: cancelSearch,
  } = useDebouncedSearch((nextSearch) => {
    if (nextSearch === activeSearch) return;
    setActiveSearch(nextSearch);
    setPage(1);
  }, initialFilterState.search);
  const [statusFilter, setStatusFilter] = useState(initialFilterState.status);

  const [order, setOrder] = useState(null);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");

  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelError, setCancelError] = useState("");
  const [itemCancelTarget, setItemCancelTarget] = useState(null);
  const [itemCancelQty, setItemCancelQty] = useState(1);
  const [itemCancelReason, setItemCancelReason] = useState("");
  const [itemCancelError, setItemCancelError] = useState("");
  const [itemCancelIdempKey, setItemCancelIdempKey] = useState("");
  const [walletSummary, setWalletSummary] = useState(null);
  const [returnTarget, setReturnTarget] = useState(null);
  const [returnReason, setReturnReason] = useState("");
  const [returnError, setReturnError] = useState("");
  const [returnQuantities, setReturnQuantities] = useState({});
  const requestRef = useRef(0);
  const abortControllerRef = useRef(null);
  const pendingRefreshRef = useRef(false);
  const initialReadRef = useRef(null);
  const refreshLiveOrderRef = useRef(null);

  const loadOrdersList = useCallback(async ({ background = false } = {}) => {
    const requestId = ++requestRef.current;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;
    if (!background) {
      setLoading(true);
      setError("");
    }
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: "8",
        status: statusFilter,
        search: activeSearch,
      });
      const data = await apiFetch(`${ORDERS_API}?${params.toString()}`, {
        signal: controller.signal,
      });
      if (requestId !== requestRef.current) return;
      setOrders(data.orders || []);
      setTotal(data.total || 0);
      setAllOrdersCount(data.allOrdersCount ?? data.total ?? 0);
      setTotalPages(data.totalPages || 1);
      if (typeof data.page === "number" && data.page !== page) setPage(data.page);
    } catch (err) {
      if (err?.name === "AbortError") return;
      if (!background && requestId === requestRef.current) setError(err.message || "Could not load your orders");
    } finally {
      if (requestId === requestRef.current) setLoading(false);
    }
  }, [page, statusFilter, activeSearch]);

  const loadWalletSummary = useCallback(async (signal) => {
    try {
      const data = await apiFetch(`${WALLET_API}?limit=3`, { signal });
      if (!signal?.aborted && data?.success) {
        setWalletSummary({
          balance: Math.round((Number(data.balance) || 0) * 100) / 100,
          currency: data.currency || "INR",
          transactions: Array.isArray(data.transactions) ? data.transactions : [],
        });
      }
    } catch {}
  }, []);

  const loadOrderDetail = useCallback(async ({ background = false } = {}) => {
    if (!orderId) return;
    const requestId = ++requestRef.current;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;
    if (!background) {
      setLoading(true);
      setError("");
    }
    const walletRequest = loadWalletSummary(controller.signal);
    try {
      const data = await apiFetch(`${ORDERS_API}/${encodeURIComponent(orderId)}`, {
        signal: controller.signal,
      });
      if (requestId !== requestRef.current) return;
      setOrder(data.order);
    } catch (err) {
      if (err?.name === "AbortError") return;
      if (!background && requestId === requestRef.current) setError(err.message || "Could not load order details");
    } finally {
      if (requestId === requestRef.current) setLoading(false);
      await walletRequest;
    }
  }, [orderId, loadWalletSummary]);

  useEffect(() => {
    if (orderId) return;
    const params = new URLSearchParams();
    if (activeSearch) params.set("search", activeSearch);
    if (statusFilter && statusFilter !== "all") params.set("status", statusFilter);
    if (page > 1) params.set("page", String(page));
    const query = params.toString();
    const nextUrl = query ? `/orders?${query}` : "/orders";
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    if (currentUrl !== nextUrl) {
      window.history.replaceState({}, "", nextUrl);
    }
  }, [orderId, activeSearch, statusFilter, page]);

  useEffect(() => {
    if (orderId) {
      cancelSearch();
      return;
    }
    function handlePopState() {
      const next = readOrdersFilterFromUrl();
      replaceSearchInput(next.search);
      setActiveSearch(next.search);
      setStatusFilter(next.status);
      setPage(next.page);
    }
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [orderId, cancelSearch, replaceSearchInput]);

  useEffect(() => {
    const requestId = ++requestRef.current;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const initialRead = { needsCatchUp: false };
    initialReadRef.current = initialRead;

    async function syncOrders() {
      const walletRequest = orderId ? loadWalletSummary(controller.signal) : null;
      try {
        if (orderId) {
          const data = await apiFetch(`${ORDERS_API}/${encodeURIComponent(orderId)}`, {
            signal: controller.signal,
          });
          if (requestId !== requestRef.current) return;
          setError("");
          setOrder(data.order);
        } else {
          const params = new URLSearchParams({
            page: String(page),
            limit: "8",
            status: statusFilter,
            search: activeSearch,
          });
          const data = await apiFetch(`${ORDERS_API}?${params.toString()}`, {
            signal: controller.signal,
          });
          if (requestId !== requestRef.current) return;
          setError("");
          setOrders(data.orders || []);
          setTotal(data.total || 0);
          setAllOrdersCount(data.allOrdersCount ?? data.total ?? 0);
          setTotalPages(data.totalPages || 1);
          if (typeof data.page === "number" && data.page !== page) setPage(data.page);
        }
      } catch (err) {
        if (err?.name === "AbortError") return;
        if (requestId === requestRef.current) {
          setError(err.message || (orderId ? "Could not load order details" : "Could not load your orders"));
        }
      } finally {
        if (requestId === requestRef.current) setLoading(false);
        await walletRequest;
        if (initialReadRef.current === initialRead) {
          initialReadRef.current = null;
          if (initialRead.needsCatchUp && requestId === requestRef.current) {
            refreshLiveOrderRef.current?.();
          }
        }
      }
    }

    syncOrders();
    return () => {
      requestRef.current += 1;
      initialReadRef.current = null;
      controller.abort();
    };
  }, [orderId, page, statusFilter, activeSearch, loadWalletSummary]);

  const refreshLiveOrder = useCallback((reason) => {
    if (reason === "initial-connect" && initialReadRef.current) {
      // A read begun before SSE connected may miss an update. Let it paint before catching up.
      initialReadRef.current.needsCatchUp = true;
      return;
    }
    if (busy) {
      pendingRefreshRef.current = true;
      return;
    }
    if (orderId) loadOrderDetail({ background: true });
    else loadOrdersList({ background: true });
  }, [busy, orderId, loadOrderDetail, loadOrdersList]);

  useEffect(() => {
    refreshLiveOrderRef.current = refreshLiveOrder;
  }, [refreshLiveOrder]);

  useOrderUpdates(refreshLiveOrder);

  useEffect(() => {
    if (!busy && pendingRefreshRef.current) {
      pendingRefreshRef.current = false;
      refreshLiveOrder();
    }
  }, [busy, refreshLiveOrder]);

  async function handleDownloadInvoice(targetOrder) {
    if (!targetOrder?._id || busy) return;
    setBusy(true);
    setError("");
    try {
      await downloadOrderInvoicePdf(targetOrder._id, targetOrder.number);
    } catch (err) {
      setError(err.message || "Could not download PDF invoice");
    } finally {
      setBusy(false);
    }
  }

  async function handleRetryPayment(targetOrder) {
    if (!targetOrder?._id || busy) return;
    setBusy(true);
    setError("");
    setFeedback("");
    try {
      const data = await apiFetch(`${ORDERS_API}/${targetOrder._id}/retry-payment`, {
        method: "POST",
      });

      if (data.alreadyPaid) {
        setFeedback("Payment already completed! Your order is confirmed.");
        if (orderId) await loadOrderDetail();
        else await loadOrdersList();
        setBusy(false);
        return;
      }

      if (data.processing || !data.razorpay) {
        setFeedback(data.processing ? "Payment confirmation is pending. Check again shortly." : "This order is no longer awaiting payment.");
        if (orderId) await loadOrderDetail();
        else await loadOrdersList();
        setBusy(false);
        return;
      }

      await launchRazorpayForOrder({
        order: data.order || targetOrder,
        razorpayData: data.razorpay,
        onVerified: (verifiedOrder) => {
          window.location.assign(`/payment/success?orderId=${verifiedOrder._id}`);
        },
        onFailed: (reason) => {
          setError(reason || "Payment attempt failed. You can try again.");
          setBusy(false);
          if (orderId) loadOrderDetail();
          else loadOrdersList();
        },
      });
    } catch (err) {
      setError(err.message || "Could not initiate payment retry");
      if (err?.status === 409 || err?.status === 404) {
        if (orderId) await loadOrderDetail();
        else await loadOrdersList();
      }
      setBusy(false);
    }
  }

  async function handleConfirmCancel() {
    if (!cancelTarget || busy) return;
    setBusy(true);
    setCancelError("");
    setError("");
    setFeedback("");
    try {
      const data = await apiFetch(`${ORDERS_API}/${cancelTarget._id}/cancel`, {
        method: "POST",
        body: { reason: cancelReason.trim() },
      });
      setCancelTarget(null);
      setCancelReason("");
      setFeedback(data.message || "Order cancelled successfully.");
      if (orderId) {
        requestRef.current += 1;
        abortControllerRef.current?.abort();
        setOrder(data.order);
        await loadWalletSummary();
        notifyWalletUpdated();
      } else {
        await loadOrdersList();
        notifyWalletUpdated();
      }
    } catch (err) {
      setCancelError(err.message || "Could not cancel order");
      if (err?.status === 409) {
        if (orderId) await loadOrderDetail();
        else await loadOrdersList();
      }
    } finally {
      setBusy(false);
    }
  }

  function openItemCancelModal(targetOrder, item) {
    const activeQty = getItemActiveQuantity(item);
    if (activeQty <= 0) return;
    const key =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `ic-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    setItemCancelTarget({ order: targetOrder, item, activeQty });
    setItemCancelQty(activeQty);
    setItemCancelReason("");
    setItemCancelError("");
    setItemCancelIdempKey(key);
  }

  async function handleConfirmItemCancel() {
    if (!itemCancelTarget?.order?._id || !itemCancelTarget?.item?._id || busy) return;
    setBusy(true);
    setItemCancelError("");
    setError("");
    setFeedback("");
    try {
      const data = await apiFetch(
        `${ORDERS_API}/${itemCancelTarget.order._id}/items/${itemCancelTarget.item._id}/cancel`,
        {
          method: "POST",
          headers: {
            "Idempotency-Key": itemCancelIdempKey,
          },
          body: {
            quantity: Number(itemCancelQty),
            expectedCancelledQuantity: Number(itemCancelTarget.item.cancelledQuantity || 0),
            reason: itemCancelReason.trim(),
          },
        }
      );
      setItemCancelTarget(null);
      setItemCancelReason("");
      setFeedback(data.message || "Order item cancelled.");
      if (orderId) {
        requestRef.current += 1;
        abortControllerRef.current?.abort();
        setOrder(data.order);
      } else {
        await loadOrdersList();
      }
      if (data.wallet) {
        setWalletSummary({
          balance: Math.round((Number(data.wallet.balance) || 0) * 100) / 100,
          currency: data.wallet.currency || "INR",
          transactions: Array.isArray(data.wallet.transactions) ? data.wallet.transactions : [],
        });
        notifyWalletUpdated(data.wallet);
      } else {
        await loadWalletSummary();
        notifyWalletUpdated();
      }
    } catch (err) {
      setItemCancelError(err.message || "Could not cancel order item");
      if (err?.status === 409) {
        if (orderId) await loadOrderDetail();
        else await loadOrdersList();
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmReturn() {
    if (!returnTarget || busy) return;
    const clean = returnReason.trim();
    const items = Object.entries(returnQuantities)
      .map(([itemIndex, quantity]) => ({ itemIndex: Number(itemIndex), quantity: Number(quantity) }))
      .filter((item) => item.quantity > 0);
    if (!items.length) {
      setReturnError("Choose at least one item to return.");
      return;
    }
    if (clean.length < 5) {
      setReturnError("Please enter a return reason of at least 5 characters.");
      return;
    }
    setBusy(true);
    setReturnError("");
    setError("");
    setFeedback("");
    try {
      const data = await apiFetch(`${ORDERS_API}/${returnTarget._id}/return`, {
        method: "POST",
        body: { reason: clean, items },
      });
      setReturnTarget(null);
      setReturnReason("");
      setReturnQuantities({});
      setFeedback(data.message || "Return request submitted.");
      if (orderId) {
        requestRef.current += 1;
        setOrder(data.order);
      } else {
        await loadOrdersList();
      }
    } catch (err) {
      setReturnError(err.message || "Could not submit return request");
      if (err?.status === 409) {
        if (orderId) await loadOrderDetail();
        else await loadOrdersList();
      }
    } finally {
      setBusy(false);
    }
  }

  function handleSearchSubmit(e) {
    e.preventDefault();
    cancelSearch();
    setFeedback("");
    setPage(1);
    const trimmed = searchInput.trim();
    if (page === 1 && trimmed === activeSearch) {
      loadOrdersList();
    } else {
      setActiveSearch(trimmed);
    }
  }

  function handleClearSearch() {
    setFeedback("");
    setSearchInput("");
    setPage(1);
    setActiveSearch("");
  }

  function openReturnRequest(targetOrder, itemIndex = null) {
    setReturnReason("");
    setReturnError("");
    setReturnQuantities(itemIndex === null ? {} : { [itemIndex]: 1 });
    setReturnTarget(targetOrder);
  }

  if (orderId) {
    const activeStepIndex = order ? TRACKING_STEPS.indexOf(order.status) : -1;
    const trackerFillPercent =
      activeStepIndex > 0
        ? Math.min(100, (activeStepIndex / (TRACKING_STEPS.length - 1)) * 100)
        : 0;
    const canCancel = order && ["Pending", "Confirmed"].includes(order.status);
    const returned = returnedQuantities(order);
    const refundNeedsAttention = order?.payment?.method === "razorpay" &&
      (order.returnHistory || []).some((request) => request.status === "approved" &&
        ["pending", "processing", "failed", "manual"].includes(request.refundStatus));
    const canReturn = order && order.status === "Delivered" && order.returnRequest?.status !== "requested" && !refundNeedsAttention &&
      order.items.some((item, index) => getItemActiveQuantity(item) > returned[index]);
    const returnUnavailableReason = order?.status !== "Delivered"
      ? "Available after delivery"
      : order.returnRequest?.status === "requested"
      ? "Available after your current return request is reviewed"
      : refundNeedsAttention
      ? "Available after the previous refund is resolved"
      : "";
    const canRetry =
      order &&
      order.status === "Pending" &&
      order.payment?.method === "razorpay" &&
      ["pending", "failed"].includes(order.payment?.status);
    const payStatus = (order?.payment?.status || "unpaid").toLowerCase();

    return (
      <div className="gl-orders-page">
        <Header activeNav="orders" />

        <main className="gl-orders-main">
          <div className="gl-cart-breadcrumbs">
            <a href="/" className="gl-cart-bc-link">Home</a>
            <span className="gl-cart-bc-sep">/</span>
            <a href="/orders" className="gl-cart-bc-link">My Orders</a>
            <span className="gl-cart-bc-sep">/</span>
            <span className="gl-cart-bc-current">{order?.number || "Order Details"}</span>
          </div>

          {error && (
            <div
              style={{
                background: "#fef2f2",
                border: "1px solid #fecaca",
                color: "#b91c1c",
                padding: "12px 14px",
                borderRadius: "10px",
                marginBottom: "16px",
                fontWeight: 600,
              }}
              role="alert"
            >
              {error}
            </div>
          )}

          {feedback && (
            <div
              style={{
                background: "#edf3e9",
                border: "1px solid #c1d4b8",
                color: "#47764d",
                padding: "12px 14px",
                borderRadius: "10px",
                marginBottom: "16px",
                fontWeight: 600,
              }}
              role="status"
            >
              {feedback}
            </div>
          )}

          {loading ? (
            <div className="gl-order-panel">Loading order details...</div>
          ) : !order ? (
            <div className="gl-order-panel">
              <h2 style={{ marginTop: 0 }}>{error ? "Could Not Load Order" : "Order Not Found"}</h2>
              <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                {error && (
                  <button type="button" onClick={() => loadOrderDetail()} className="gl-order-btn primary">
                    Retry
                  </button>
                )}
                <a href="/orders" className="gl-order-btn primary">Back to My Orders</a>
              </div>
            </div>
          ) : (
            <>
              <div className="gl-order-detail-hero">
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                    <h1 className="gl-orders-title">
                      Order {order.number}
                    </h1>
                    <span className={`gl-status-chip gl-status-${getStatusTone(order.status)}`}>
                      {order.status}
                    </span>
                  </div>
                  <div className="gl-orders-sub">
                    <span>Placed on {formatOrderDate(order.createdAt, true)}</span>
                    <span>·</span>
                    <span>
                      {order.payment?.method === "razorpay"
                        ? "Razorpay Online"
                        : order.payment?.method === "wallet"
                        ? "GreenLeaf Wallet"
                        : "Cash on Delivery"}
                    </span>
                  </div>
                </div>

                <div className="gl-orders-action-group">
                  <a href="/orders" className="gl-order-btn">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="19" y1="12" x2="5" y2="12" />
                      <polyline points="12 19 5 12 12 5" />
                    </svg>
                    All Orders
                  </a>

                  {canRetry && (
                    <button
                      type="button"
                      className="gl-order-btn primary"
                      onClick={() => handleRetryPayment(order)}
                      disabled={busy}
                    >
                      {busy ? "Opening Razorpay..." : "Retry Payment"}
                    </button>
                  )}

                  <button
                    type="button"
                    className="gl-order-btn primary"
                    onClick={() => handleDownloadInvoice(order)}
                    disabled={busy}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                      <polyline points="7 10 12 15 17 10" />
                      <line x1="12" y1="15" x2="12" y2="3" />
                    </svg>
                    Download PDF Invoice
                  </button>

                  {canCancel && (
                    <button
                      type="button"
                      className="gl-order-btn danger"
                      onClick={() => {
                        setCancelReason("");
                        setCancelError("");
                        setCancelTarget(order);
                      }}
                      disabled={busy}
                    >
                      Cancel Order
                    </button>
                  )}

                  {canReturn && (
                    <button
                      type="button"
                      className="gl-order-btn"
                      onClick={() => openReturnRequest(order)}
                      disabled={busy}
                    >
                      Request Return
                    </button>
                  )}
                </div>
              </div>

              <section className="gl-order-panel">
                <h2 className="gl-order-panel-title">
                  <span>Order Tracking</span>
                  <span style={{ fontSize: "12.5px", fontWeight: 600, color: "#64776a" }}>
                    {order.deliveredAt
                      ? `Delivered ${formatOrderDate(order.deliveredAt)}`
                      : order.cancelledAt
                      ? `Cancelled ${formatOrderDate(order.cancelledAt)}`
                      : `Current Stage: ${order.status}`}
                  </span>
                </h2>
                {order.status === "Cancelled" || order.status === "Returned" ? (
                  <div
                    style={{
                      padding: "14px 16px",
                      borderRadius: "12px",
                      background: order.status === "Cancelled" ? "#fef2f2" : "#faf5ff",
                      border: `1px solid ${order.status === "Cancelled" ? "#fecaca" : "#e9d5ff"}`,
                      color: order.status === "Cancelled" ? "#991b1b" : "#6b21a8",
                      fontSize: "14px",
                      fontWeight: 600,
                    }}
                  >
                    {order.status === "Cancelled"
                      ? `Order Cancelled${order.cancellationReason ? ` — Reason: ${order.cancellationReason}` : ""}`
                      : `Order Returned${order.returnRequest?.reason ? ` — Reason: ${order.returnRequest.reason}` : ""}`}
                  </div>
                ) : (
                  <div className="gl-tracker-wrap">
                    <div className="gl-tracker-line" aria-hidden="true">
                      <div
                        className="gl-tracker-line-fill"
                        style={{ width: `${trackerFillPercent}%` }}
                      />
                    </div>
                    <div className="gl-tracker">
                      {TRACKING_STEPS.map((step, idx) => {
                        const done = activeStepIndex >= idx;
                        const current = activeStepIndex === idx;
                        return (
                          <div
                            key={step}
                            className={`gl-tracker-step ${done ? "done" : ""} ${current ? "current" : ""}`}
                            aria-current={current ? "step" : undefined}
                          >
                            <div className="gl-tracker-dot">{done ? "✓" : idx + 1}</div>
                            <div className="gl-tracker-label">{step}</div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {refundNeedsAttention && (
                  <p className="gl-return-notice">Another return can be requested once the previous refund has been resolved.</p>
                )}
                {order.returnRequest?.status && (order.returnRequest.status === "requested" || !order.returnHistory?.length) && (
                  <div
                    style={{
                      marginTop: "14px",
                      padding: "12px 14px",
                      borderRadius: "10px",
                      background: "#f5f6f0",
                      border: "1px solid #e2e9df",
                      fontSize: "13.5px",
                    }}
                  >
                    <strong>Return Request ({order.returnRequest.status.toUpperCase()}):</strong>{" "}
                    {order.returnRequest.reason}
                    {order.returnRequest.status === "approved" && order.returnRequest.refundAmount != null && (
                      <div>
                        Refund amount: {formatINR(order.returnRequest.refundAmount)}
                        {order.returnRequest.refundDestination === "wallet"
                          ? " → GreenLeaf Wallet"
                          : order.returnRequest.refundDestination === "razorpay"
                          ? " → Razorpay"
                          : ""}
                      </div>
                    )}
                    {order.returnRequest.items?.length > 0 && (
                      <div className="gl-return-request-items">
                        {order.returnRequest.items.map(({ itemIndex, quantity }) => (
                          <div key={itemIndex}>
                            {order.items[itemIndex]?.name || "Item"} × {quantity}
                          </div>
                        ))}
                      </div>
                    )}
                    {order.returnRequest.adminNote && (
                      <div style={{ marginTop: "4px", color: "#64776a" }}>
                        Admin Note: {order.returnRequest.adminNote}
                      </div>
                    )}
                  </div>
                )}
                {order.returnHistory?.length > 0 && (
                  <div className="gl-return-history">
                    <strong>Return history</strong>
                    {order.returnHistory.slice().reverse().map((request, index) => (
                      <div className="gl-return-history-entry" key={`${request.requestedAt || "return"}-${index}`}>
                        <strong>{request.status?.toUpperCase()}</strong> · {request.reason}
                        {request.items?.length > 0 && request.items.map(({ itemIndex, quantity }) => (
                          <div key={itemIndex}>{order.items[itemIndex]?.name || "Item"} × {quantity}</div>
                        ))}
                        {request.status === "approved" && request.refundAmount != null && (
                          <div>
                            Refund amount: {formatINR(request.refundAmount)}
                            {request.refundDestination === "wallet"
                              ? " → GreenLeaf Wallet"
                              : request.refundDestination === "razorpay"
                              ? " → Razorpay"
                              : ""}
                            {request.refundStatus ? ` · ${request.refundStatus}` : ""}
                          </div>
                        )}
                        {request.adminNote && <div>Admin note: {request.adminNote}</div>}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <div className="gl-order-detail-grid">
                <div>
                  <section className="gl-order-panel">
                    <h2 className="gl-order-panel-title">
                      <span>Items ordered ({order.items.length})</span>
                    </h2>
                    <div className="gl-checkout-items-list">
                      {order.items.map((item, idx) => {
                        const cancelledQty = Math.min(
                          Number(item.quantity) || 0,
                          Math.max(0, Number(item.cancelledQuantity) || 0)
                        );
                        const activeQty = getItemActiveQuantity(item);
                        const activeLineTotal =
                          (Math.round((item.unitAmount || 0) * 100) * activeQty) / 100;
                        const origLineTotal =
                          (Math.round((item.unitAmount || 0) * 100) * (item.quantity || 0)) / 100;
                        const canCancelLine = canCancel && activeQty > 0 && Boolean(item._id);
                        return (
                          <div key={`${item._id || item.product}-${idx}`} className="gl-checkout-item-row">
                            <a
                              href={`/product/${item.product}`}
                              className="gl-checkout-item-thumb-link"
                            >
                              <img
                                src={item.image || DEFAULT_PRODUCT_IMAGE}
                                alt={item.name}
                                className="gl-checkout-item-thumb"
                                onError={(e) => {
                                  e.currentTarget.onerror = null;
                                  e.currentTarget.src = DEFAULT_PRODUCT_IMAGE;
                                }}
                              />
                            </a>
                            <div className="gl-checkout-item-info">
                              <a
                                href={`/product/${item.product}`}
                                className="gl-checkout-item-name"
                              >
                                {item.name}
                              </a>
                              <div className="gl-checkout-item-meta">
                                <span className="gl-order-qty-pill">
                                  {cancelledQty > 0
                                    ? `Active Qty: ${activeQty} / ${item.quantity}`
                                    : `Qty: ${item.quantity}`}
                                </span>
                                <span>{formatINR(item.unitAmount)} each</span>
                                {cancelledQty > 0 && (
                                  <span className="gl-item-cancelled-badge">
                                    Cancelled x{cancelledQty}
                                  </span>
                                )}
                              </div>
                              {Number(item.refundAmount || 0) > 0 && (
                                <div className="gl-item-refund-badge">
                                  Refunded {formatINR(item.refundAmount)} to{" "}
                                  {item.refundDestination === "razorpay" ? "Razorpay" : "Wallet"}
                                </div>
                              )}
                              {returned[idx] > 0 && (
                                <div className="gl-return-item-status">
                                  Returned: {returned[idx]} of {activeQty || item.quantity}
                                </div>
                              )}
                              {order.returnRequest?.status === "requested" && (() => {
                                const pending = order.returnRequest.items?.find((entry) => entry.itemIndex === idx)?.quantity ??
                                  (!order.returnRequest.items?.length ? activeQty : 0);
                                return pending > 0 ? <div className="gl-return-item-status">Return requested: {pending}</div> : null;
                              })()}
                              {(canCancelLine || (!["Cancelled", "Returned"].includes(order.status) && activeQty > returned[idx])) && (
                                <div className="gl-return-item-action">
                                  {order.status === "Delivered" && activeQty > returned[idx] && (
                                    <a
                                      href={`/product/${item.product}#product-reviews`}
                                      className="gl-order-review-btn"
                                    >
                                      &#9733; Rate &amp; Review
                                    </a>
                                  )}
                                  {canCancelLine && (
                                    <button
                                      type="button"
                                      className="gl-cancel-item-button"
                                      onClick={() => openItemCancelModal(order, item)}
                                      disabled={busy}
                                      aria-label={`Cancel ${item.name}`}
                                    >
                                      Cancel Item
                                    </button>
                                  )}
                                  {!["Pending", "Confirmed"].includes(order.status) &&
                                    !["Cancelled", "Returned"].includes(order.status) &&
                                    activeQty > returned[idx] && (
                                      <>
                                        <button
                                          type="button"
                                          className="gl-return-item-button"
                                          onClick={() => openReturnRequest(order, idx)}
                                          disabled={!canReturn || busy}
                                          aria-label={`Return ${item.name}`}
                                        >
                                          Return this item
                                        </button>
                                        {returnUnavailableReason && (
                                          <span className="gl-return-item-reason">{returnUnavailableReason}</span>
                                        )}
                                      </>
                                    )}
                                </div>
                              )}
                            </div>
                            <div className="gl-checkout-item-total">
                              {cancelledQty > 0 && origLineTotal > activeLineTotal ? (
                                <>
                                  <div>{formatINR(activeLineTotal)}</div>
                                  <div style={{ fontSize: "11.5px", color: "#94a3b8", textDecoration: "line-through", fontWeight: 500 }}>
                                    {formatINR(origLineTotal)}
                                  </div>
                                </>
                              ) : (
                                formatINR(activeLineTotal)
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>

                  <section className="gl-order-panel">
                    <h2 className="gl-order-panel-title">Order &amp; Payment History</h2>
                    <div className="gl-history-list">
                      {(order.history || [])
                        .slice()
                        .reverse()
                        .map((entry, idx) => (
                          <div key={idx} className="gl-history-item">
                            <div className="gl-history-event">
                              {entry.details || entry.event}
                            </div>
                            <div className="gl-history-meta">
                              {formatOrderDate(entry.date, true)} · {entry.actorRole || "system"}
                            </div>
                          </div>
                        ))}
                    </div>
                  </section>
                </div>

                <div>
                  <section className="gl-order-panel">
                    <h2 className="gl-order-panel-title">Payment &amp; Totals</h2>
                    <div className="gl-summary-rows">
                      {Number(order.originalTotal || 0) > Number(order.total || 0) && (
                        <div className="gl-summary-row" style={{ color: "#64776a" }}>
                          <span>Original Order Total</span>
                          <strong>{formatINR(order.originalTotal)}</strong>
                        </div>
                      )}
                      <div className="gl-summary-row">
                        <span>Subtotal</span>
                        <strong>{formatINR(order.subtotal)}</strong>
                      </div>
                      {Number(order.discount ?? order.coupon?.discount ?? 0) > 0 && (
                        <div className="gl-summary-row discount" style={{ color: "#214c34" }}>
                          <span>Discount{order.coupon?.code ? ` (${order.coupon.code})` : ""}</span>
                          <strong>-{formatINR(order.discount ?? order.coupon?.discount)}</strong>
                        </div>
                      )}
                      <div className="gl-summary-row">
                        <span>Shipping</span>
                        <strong className={order.shipping === 0 ? "free-ship" : ""}>
                          {order.shipping === 0 ? "FREE" : formatINR(order.shipping)}
                        </strong>
                      </div>
                      <div className="gl-summary-row">
                        <span>GST (5%)</span>
                        <strong>{formatINR(order.tax)}</strong>
                      </div>
                      <div className="gl-summary-total-row">
                        <span className="gl-total-label">Total Payable</span>
                        <span className="gl-total-price">{formatINR(order.total)}</span>
                      </div>
                      {(() => {
                        const { walletRefunded, gatewayRefunded, totalRefunded } =
                          getOrderRefundBreakdown(order);
                        if (totalRefunded <= 0) return null;
                        if (walletRefunded > 0 && gatewayRefunded > 0) {
                          return (
                            <>
                              <div className="gl-summary-row" style={{ color: "#16533c", fontWeight: 600 }}>
                                <span>Refunded to Wallet</span>
                                <strong>{formatINR(walletRefunded)}</strong>
                              </div>
                              <div className="gl-summary-row" style={{ color: "#16533c", fontWeight: 600 }}>
                                <span>Refunded via Razorpay</span>
                                <strong>{formatINR(gatewayRefunded)}</strong>
                              </div>
                              <div className="gl-summary-row" style={{ color: "#16533c", fontWeight: 700 }}>
                                <span>Total Refunded</span>
                                <strong>{formatINR(totalRefunded)}</strong>
                              </div>
                            </>
                          );
                        }
                        if (walletRefunded > 0) {
                          return (
                            <>
                              <div className="gl-summary-row" style={{ color: "#16533c", fontWeight: 700 }}>
                                <span>Refunded to Wallet</span>
                                <strong>{formatINR(walletRefunded)}</strong>
                              </div>
                              {totalRefunded > walletRefunded && (
                                <div className="gl-summary-row" style={{ color: "#16533c", fontWeight: 700 }}>
                                  <span>Total Refunded</span>
                                  <strong>{formatINR(totalRefunded)}</strong>
                                </div>
                              )}
                            </>
                          );
                        }
                        return (
                          <div className="gl-summary-row" style={{ color: "#16533c", fontWeight: 700 }}>
                            <span>Total Refunded</span>
                            <strong>{formatINR(totalRefunded)}</strong>
                          </div>
                        );
                      })()}
                    </div>

                    {walletSummary && (
                      <div className="gl-wallet-inline-box" data-testid="order-wallet-summary">
                        <div className="gl-wallet-inline-head">
                          <span style={{ fontSize: "12.5px", fontWeight: 700, color: "#16533c" }}>
                            GreenLeaf Wallet Balance
                          </span>
                          <strong style={{ fontSize: "14px", color: "#14532d" }}>
                            {formatINR(walletSummary.balance)}
                          </strong>
                        </div>
                        {walletSummary.transactions.slice(0, 3).map((tx, txIdx) => (
                          <div key={tx._id || txIdx} className="gl-wallet-inline-tx">
                            <span style={{ color: "#475569", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {tx.description || (tx.type === "credit" ? "Wallet Credit" : "Wallet Debit")}
                            </span>
                            <strong style={{ color: tx.type === "credit" ? "#15803d" : "#b91c1c", flexShrink: 0 }}>
                              {tx.type === "credit" ? "+" : "-"}{formatINR(tx.amount)}
                            </strong>
                          </div>
                        ))}
                        <div style={{ marginTop: "6px", textAlign: "right" }}>
                          <a href="/wallet" style={{ fontSize: "12px", fontWeight: 700, color: "#214c34" }}>
                            View Full Wallet History →
                          </a>
                        </div>
                      </div>
                    )}

                    <div className="gl-order-meta-divider">
                      <div className="gl-order-meta-line">
                        <span>Payment Method</span>
                        <strong>
                          {order.payment?.method === "razorpay"
                            ? "Online (Razorpay)"
                            : order.payment?.method === "wallet"
                            ? "GreenLeaf Wallet"
                            : "Cash on Delivery"}
                        </strong>
                      </div>
                      <div className="gl-order-meta-line">
                        <span>Payment Status</span>
                        <span className={`gl-pay-chip ${payStatus}`}>
                          {payStatus.toUpperCase()}
                        </span>
                      </div>
                      {order.payment?.gatewayPaymentId && (
                        <div className="gl-order-meta-line">
                          <span>Transaction ID</span>
                          <span className="gl-order-code-chip">{order.payment.gatewayPaymentId}</span>
                        </div>
                      )}
                      {order.payment?.refundStatus && (
                        <div className="gl-order-meta-line">
                          <span>Refund Status</span>
                          <span className="gl-pay-chip refunded">
                            {order.payment.refundStatus.toUpperCase()}
                            {order.payment.gatewayRefundId ? ` (${order.payment.gatewayRefundId})` : ""}
                          </span>
                        </div>
                      )}
                      {order.refundLedger?.filter((refund) => refund.kind === "duplicate_capture").map((refund) => (
                        <div key={refund.gatewayPaymentId} className="gl-order-meta-line">
                          <span>Additional payment refund to Razorpay</span>
                          <strong>{formatINR(refund.amount)} · {refund.gatewayRefundStatus}</strong>
                        </div>
                      ))}
                      {order.payment?.status === "failed" && order.payment?.lastFailureReason && (
                        <div className="gl-order-meta-line" style={{ alignItems: "flex-start" }}>
                          <span>Failure Reason</span>
                          <span style={{ color: "#b91c1c", fontWeight: 600, textAlign: "right", maxWidth: "65%" }}>
                            {order.payment.lastFailureReason}
                          </span>
                        </div>
                      )}
                    </div>
                  </section>

                  <section className="gl-order-panel">
                    <h2 className="gl-order-panel-title">Delivery Address</h2>
                    <div className="gl-order-address-card">
                      <div className="gl-order-address-name">{order.address?.fullName}</div>
                      <div>{order.address?.addressLine1}</div>
                      {order.address?.addressLine2 && <div>{order.address.addressLine2}</div>}
                      <div>
                        {order.address?.city}, {order.address?.state} — {order.address?.postalCode}
                      </div>
                      <div>{order.address?.country}</div>
                      {order.address?.phone && (
                        <div className="gl-order-phone-pill">
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                          </svg>
                          {order.address.phone}
                        </div>
                      )}
                    </div>
                  </section>
                </div>
              </div>
            </>
          )}
        </main>

        <Modal
          isOpen={Boolean(cancelTarget)}
          onClose={() => !busy && setCancelTarget(null)}
          title={`Cancel Order ${cancelTarget?.number || ""}?`}
          subtitle="Cancel this order before it is shipped. Any applicable refund will be initiated."
          type="danger"
          confirmText={busy ? "Cancelling..." : "Confirm Cancellation"}
          cancelText="Keep Order"
          onConfirm={handleConfirmCancel}
          isLoading={busy}
        >
          <div>
            <label htmlFor="cancel-reason-input" style={{ fontSize: "13px", fontWeight: 700 }}>
              Cancellation Reason (Optional)
            </label>
            <textarea
              id="cancel-reason-input"
              className="gl-modal-textarea"
              placeholder="e.g., Changed delivery plans or ordered by mistake..."
              value={cancelReason}
              onChange={(e) => {
                setCancelReason(e.target.value);
                if (cancelError) setCancelError("");
              }}
              maxLength={300}
            />
            {cancelError && (
              <p style={{ color: "#dc2626", fontSize: "12.5px", fontWeight: 600, margin: "6px 0 0" }} role="alert">
                {cancelError}
              </p>
            )}
          </div>
        </Modal>

        <Modal
          isOpen={Boolean(itemCancelTarget)}
          onClose={() => !busy && setItemCancelTarget(null)}
          title={`Cancel "${itemCancelTarget?.item?.name || "Item"}"?`}
          subtitle={
            itemCancelTarget?.order?.payment?.status === "paid"
              ? "Eligible refund for this item will be credited immediately to your GreenLeaf Wallet."
              : "This order has not been paid yet, so no wallet refund applies."
          }
          type="danger"
          confirmText={busy ? "Cancelling..." : "Confirm Item Cancellation"}
          cancelText="Keep Item"
          onConfirm={handleConfirmItemCancel}
          isLoading={busy}
        >
          <div>
            {itemCancelTarget && itemCancelTarget.activeQty > 1 && (
              <div style={{ marginBottom: "12px" }}>
                <label htmlFor="item-cancel-qty" style={{ fontSize: "13px", fontWeight: 700, display: "block", marginBottom: "4px" }}>
                  Quantity to Cancel (of {itemCancelTarget.activeQty} active)
                </label>
                <select
                  id="item-cancel-qty"
                  className="gl-form-input"
                  style={{ width: "100%", padding: "8px 10px", borderRadius: "8px", border: "1px solid #cbd5e1" }}
                  value={itemCancelQty}
                  disabled={busy}
                  onChange={(e) => setItemCancelQty(Number(e.target.value))}
                >
                  {Array.from({ length: itemCancelTarget.activeQty }, (_, i) => i + 1).map((q) => (
                    <option key={q} value={q}>
                      {q} {q === itemCancelTarget.activeQty ? "(All active units)" : ""}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <label htmlFor="item-cancel-reason-input" style={{ fontSize: "13px", fontWeight: 700 }}>
              Cancellation Reason (Optional)
            </label>
            <textarea
              id="item-cancel-reason-input"
              className="gl-modal-textarea"
              placeholder="e.g., Ordered extra quantity or changed mind on this item..."
              value={itemCancelReason}
              onChange={(e) => {
                setItemCancelReason(e.target.value);
                if (itemCancelError) setItemCancelError("");
              }}
              maxLength={300}
            />
            {itemCancelError && (
              <p style={{ color: "#dc2626", fontSize: "12.5px", fontWeight: 600, margin: "6px 0 0" }} role="alert">
                {itemCancelError}
              </p>
            )}
          </div>
        </Modal>

        <Modal
          isOpen={Boolean(returnTarget)}
          onClose={() => !busy && setReturnTarget(null)}
          title={`Request Return for ${returnTarget?.number || ""}`}
          subtitle="Choose the items and quantities you want to return, then tell us why."
          type="warning"
          confirmText={busy ? "Submitting..." : "Submit Return Request"}
          cancelText="Close"
          onConfirm={handleConfirmReturn}
          isLoading={busy}
          maxWidth="560px"
        >
          <div>
            <div className="gl-return-select-label">Items to return</div>
            <div className="gl-return-select-list">
              {returnTarget?.items.map((item, index) => {
                const available = Math.max(0, getItemActiveQuantity(item) - returnedQuantities(returnTarget)[index]);
                return (
                  <div className="gl-return-select-item" key={`${item.product}-${index}`}>
                    <div>
                      <strong>{item.name}</strong>
                      <span>{available} of {item.quantity} available to return</span>
                    </div>
                    <label>
                      <span className="gl-return-quantity-label">Quantity for {item.name}</span>
                      <select
                        value={returnQuantities[index] || 0}
                        disabled={busy || available === 0}
                        onChange={(e) => {
                          setReturnQuantities((current) => ({ ...current, [index]: Number(e.target.value) }));
                          setReturnError("");
                        }}
                      >
                        {Array.from({ length: available + 1 }, (_, quantity) => (
                          <option value={quantity} key={quantity}>{quantity}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                );
              })}
            </div>
            <p className="gl-return-refund-help">Eligible return refunds are credited to your GreenLeaf Wallet (calculated from the original amount paid, including discount, tax, and shipping) once approved.</p>
            <label htmlFor="return-reason-input" style={{ fontSize: "13px", fontWeight: 700 }}>
              Return Reason (Required) *
            </label>
            <textarea
              id="return-reason-input"
              className="gl-modal-textarea"
              placeholder="Describe the issue with your delivered plant or planter (min 5 characters)..."
              value={returnReason}
              onChange={(e) => {
                setReturnReason(e.target.value);
                if (returnError) setReturnError("");
              }}
              maxLength={500}
            />
            {returnError && (
              <p role="alert" style={{ color: "#dc2626", fontSize: "12.5px", fontWeight: 600, margin: "6px 0 0" }}>
                {returnError}
              </p>
            )}
          </div>
        </Modal>
      </div>
    );
  }

  return (
    <div className="gl-orders-page">
      <Header activeNav="orders" />

      <main className="gl-orders-main">
        <div className="gl-cart-breadcrumbs">
          <a href="/" className="gl-cart-bc-link">Home</a>
          <span className="gl-cart-bc-sep">/</span>
          <span className="gl-cart-bc-current">My Orders</span>
        </div>

        <div className="gl-orders-header">
          <div>
            <h1 className="gl-orders-title">My Orders</h1>
            <p className="gl-orders-sub">
              Track shipments, retry pending payments, download PDF invoices, and manage returns.
            </p>
          </div>
          <a href="/shop" className="gl-order-btn primary">
            Continue Shopping
          </a>
        </div>

        <div className="gl-orders-toolbar">
          <form onSubmit={handleSearchSubmit} className="gl-orders-search-form">
            <input
              type="text"
              className="gl-orders-search-input"
              placeholder="Search by Order ID (e.g. GL-...) or plant name..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
            <button type="submit" className="gl-order-btn primary">
              Search
            </button>
            {(searchInput || activeSearch) && (
              <button type="button" className="gl-order-btn" onClick={handleClearSearch}>
                Clear
              </button>
            )}
          </form>

          <div className="gl-orders-filter-row">
            <button
              type="button"
              className={`gl-orders-pill ${statusFilter === "all" ? "active" : ""}`}
              onClick={() => {
                setFeedback("");
                setStatusFilter("all");
                setPage(1);
              }}
            >
              All ({statusFilter === "all" && !activeSearch ? total : allOrdersCount})
            </button>
            {ORDER_STATUSES.map((st) => (
              <button
                key={st}
                type="button"
                className={`gl-orders-pill ${statusFilter === st ? "active" : ""}`}
                onClick={() => {
                  setFeedback("");
                  setStatusFilter(st);
                  setPage(1);
                }}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div
            style={{
              background: "#fef2f2",
              border: "1px solid #fecaca",
              color: "#b91c1c",
              padding: "12px 14px",
              borderRadius: "10px",
              marginBottom: "16px",
              fontWeight: 600,
            }}
            role="alert"
          >
            {error}
          </div>
        )}

        {feedback && (
          <div
            style={{
              background: "#edf3e9",
              border: "1px solid #c1d4b8",
              color: "#47764d",
              padding: "12px 14px",
              borderRadius: "10px",
              marginBottom: "16px",
              fontWeight: 600,
            }}
            role="status"
          >
            {feedback}
          </div>
        )}

        {loading ? (
          <div className="gl-order-panel">Loading your orders...</div>
        ) : error && orders.length === 0 ? (
          <div className="gl-order-panel" style={{ textAlign: "center", padding: "40px 20px" }}>
            <h2 style={{ marginTop: 0 }}>Could Not Load Orders</h2>
            <p style={{ color: "#64776a" }}>{error}</p>
            <button
              type="button"
              onClick={() => loadOrdersList()}
              className="gl-order-btn primary"
              style={{ marginTop: "8px" }}
            >
              Try Again
            </button>
          </div>
        ) : orders.length === 0 ? (
          <div className="gl-order-panel" style={{ textAlign: "center", padding: "40px 20px" }}>
            <h2 style={{ marginTop: 0 }}>No Orders Found</h2>
            <p style={{ color: "#64776a" }}>
              {activeSearch || statusFilter !== "all"
                ? "Try adjusting your search query or status filter."
                : "You haven't placed any orders yet."}
            </p>
            <a href="/shop" className="gl-order-btn primary" style={{ display: "inline-block", marginTop: "8px" }}>
              Explore Plant Catalog
            </a>
          </div>
        ) : (
          <div className="gl-orders-list">
            {orders.map((ord) => {
              const canRetry =
                ord.status === "Pending" &&
                ord.payment?.method === "razorpay" &&
                ["pending", "failed"].includes(ord.payment?.status);
              const listPayStatus = (ord.payment?.status || "unpaid").toLowerCase();
              return (
                <article key={ord._id} className="gl-order-card">
                  <div className="gl-order-card-top">
                    <div>
                      <span className="gl-order-num">{ord.number}</span>
                      <span className="gl-order-date">
                        Placed {formatOrderDate(ord.createdAt, true)}
                      </span>
                    </div>

                    <div className="gl-order-badges">
                      <span className={`gl-pay-chip ${listPayStatus}`}>
                        {ord.payment?.method === "razorpay"
                          ? "Razorpay"
                          : ord.payment?.method === "wallet"
                          ? "Wallet"
                          : "COD"} ·{" "}
                        {listPayStatus.toUpperCase()}
                      </span>
                      {ord.returnRequest?.status && (
                        <span className="gl-pay-chip">
                          Return: {ord.returnRequest.status}
                        </span>
                      )}
                      <span className={`gl-status-chip gl-status-${getStatusTone(ord.status)}`}>
                        {ord.status}
                      </span>
                    </div>
                  </div>

                  <div className="gl-order-card-body">
                    <div className="gl-order-items-preview">
                      {ord.items.slice(0, 3).map((item, idx) => {
                        const cancelledQty = Number(item.cancelledQuantity || 0);
                        const activeQty = getItemActiveQuantity(item);
                        return (
                          <div key={`${item._id || item.product}-${idx}`}>
                            <strong>{item.name}</strong> × {activeQty > 0 ? activeQty : item.quantity}
                            {cancelledQty > 0 && (
                              <span style={{ marginLeft: "6px", color: "#b91c1c", fontSize: "12px", fontWeight: 700 }}>
                                ({cancelledQty} cancelled)
                              </span>
                            )}
                          </div>
                        );
                      })}
                      {ord.items.length > 3 && (
                        <div style={{ color: "#64776a", fontSize: "12.5px" }}>
                          +{ord.items.length - 3} more item(s)
                        </div>
                      )}
                      {getOrderRefundedAmount(ord) > 0 && (
                        <div style={{ color: "#16533c", fontSize: "12.5px", fontWeight: 700, marginTop: "4px" }}>
                          Refunded: {formatINR(getOrderRefundedAmount(ord))}
                        </div>
                      )}
                    </div>

                    <div className="gl-order-card-right">
                      <span className="gl-order-total-amt">{formatINR(ord.total)}</span>
                      {canRetry && (
                        <button
                          type="button"
                          className="gl-order-btn primary"
                          onClick={() => handleRetryPayment(ord)}
                          disabled={busy}
                        >
                          Retry Payment
                        </button>
                      )}
                      {ord.status === "Delivered" && ord.items?.[0]?.product && (
                        <a
                          href={
                            ord.items.length === 1
                              ? `/product/${ord.items[0].product}#product-reviews`
                              : `/orders/${ord._id}`
                          }
                          className="gl-order-btn"
                        >
                          &#9733; Rate
                        </a>
                      )}
                      <button
                        type="button"
                        className="gl-order-btn"
                        onClick={() => handleDownloadInvoice(ord)}
                        disabled={busy}
                      >
                        PDF Invoice
                      </button>
                      <a href={`/orders/${ord._id}`} className="gl-order-btn primary">
                        View Details
                      </a>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {totalPages > 1 && (
          <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: "12px", marginTop: "22px" }}>
            <button
              type="button"
              className="gl-order-btn"
              disabled={Math.min(page, totalPages) <= 1}
              onClick={() => setPage((p) => Math.max(1, Math.min(p, totalPages) - 1))}
            >
              ← Previous
            </button>
            <span style={{ fontSize: "13.5px", fontWeight: 700 }}>
              Page {Math.min(page, totalPages)} of {totalPages}
            </span>
            <button
              type="button"
              className="gl-order-btn"
              disabled={Math.min(page, totalPages) >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next →
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
