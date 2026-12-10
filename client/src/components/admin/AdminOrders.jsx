import { useCallback, useEffect, useRef, useState } from "react";
import { ADMIN_ORDERS_API } from "../../config/api.js";
import useDebouncedSearch from "../../hooks/useDebouncedSearch.js";
import {
  ADMIN_NEXT_TRANSITIONS,
  downloadOrderInvoicePdf,
  formatINR,
  formatOrderDate,
  getItemActiveQuantity,
  getOrderRefundBreakdown,
  getStatusTone,
  ORDER_STATUSES,
} from "../../utils/orders.js";
import "./AdminOrders.css";

function ReturnDetails({ request, order }) {
  const items = request.items?.length
    ? request.items
    : order.items.map((item, itemIndex) => ({ itemIndex, quantity: item.quantity }));

  return (
    <>
      <div><strong>Customer reason:</strong> {request.reason}</div>
      <ul className="gl-admin-return-items" aria-label="Items in return request">
        {items.map(({ itemIndex, quantity }) => (
          <li key={itemIndex}>
            <span>{order.items[itemIndex]?.name || `Item ${itemIndex + 1}`}</span>
            <strong>Qty: {quantity}</strong>
          </li>
        ))}
      </ul>
      {request.refundAmount != null && (
        <div>Refund amount: <strong>{formatINR(request.refundAmount)}</strong></div>
      )}
      {request.refundStatus && (
        <div>
          Refund status: <strong>{request.refundStatus.toUpperCase()}</strong>
          {request.refundDestination === "wallet"
            ? " (GreenLeaf Wallet)"
            : request.refundDestination === "razorpay"
            ? " (Razorpay)"
            : ""}
        </div>
      )}
      {request.adminNote && <div><strong>Admin note:</strong> {request.adminNote}</div>}
    </>
  );
}

export default function AdminOrders({ token, refreshKey = 0, focusOrderId = "", onFocusOrderHandled }) {
  const [orders, setOrders] = useState([]);
  const [stats, setStats] = useState({
    totalOrders: 0,
    pendingOrders: 0,
    confirmedOrders: 0,
    returnRequests: 0,
  });
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);

  const [activeSearch, setActiveSearch] = useState("");
  const { value: searchInput, update: setSearchInput, cancel: cancelSearch } = useDebouncedSearch((nextSearch) => {
    if (nextSearch === activeSearch) return;
    setActiveSearch(nextSearch);
    setPage(1);
  });
  const [statusFilter, setStatusFilter] = useState("all");
  const [sortBy, setSortBy] = useState("newest");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  const [selectedOrder, setSelectedOrder] = useState(null);
  const [modalBusy, setModalBusy] = useState(false);
  const [modalError, setModalError] = useState("");
  const [statusNote, setStatusNote] = useState("");
  const [returnNote, setReturnNote] = useState("");
  const [itemCancelQtyMap, setItemCancelQtyMap] = useState({});
  const toastTimerRef = useRef(null);
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef(null);

  const showToast = useCallback((msg) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(""), 3500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!selectedOrder) return;
    function onKeyDown(e) {
      if (e.key === "Escape" && !modalBusy) {
        setSelectedOrder(null);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedOrder, modalBusy]);

  const fetchOrders = useCallback(
    async (overrideSearch, overridePage) => {
      const requestId = ++requestIdRef.current;
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const controller = new AbortController();
      abortControllerRef.current = controller;
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams({
          page: String(overridePage ?? page),
          limit: "8",
          search: (overrideSearch ?? activeSearch).trim(),
          status: statusFilter,
          sort: sortBy,
        });

        const res = await fetch(`${ADMIN_ORDERS_API}?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (requestId !== requestIdRef.current) return;
        if (!res.ok) {
          throw new Error(data.message || "Could not load orders");
        }
        setOrders(data.orders || []);
        setTotal(data.total || 0);
        setTotalPages(data.totalPages || 1);
        if (data.stats) setStats(data.stats);
      } catch (err) {
        if (err?.name === "AbortError" || requestId !== requestIdRef.current) return;
        setError(err.message || "Could not load orders");
      } finally {
        if (requestId === requestIdRef.current) setLoading(false);
      }
    },
    [token, page, activeSearch, statusFilter, sortBy]
  );

  useEffect(() => {
    const requestId = ++requestIdRef.current;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    async function syncOrders() {
      try {
        const params = new URLSearchParams({
          page: String(page),
          limit: "8",
          search: activeSearch.trim(),
          status: statusFilter,
          sort: sortBy,
        });
        const res = await fetch(`${ADMIN_ORDERS_API}?${params.toString()}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (requestId !== requestIdRef.current) return;
        if (!res.ok) {
          throw new Error(data.message || "Could not load orders");
        }
        setError("");
        setOrders(data.orders || []);
        setTotal(data.total || 0);
        setTotalPages(data.totalPages || 1);
        if (data.stats) setStats(data.stats);
      } catch (err) {
        if (err?.name === "AbortError" || requestId !== requestIdRef.current) return;
        setError(err.message || "Could not load orders");
      } finally {
        if (requestId === requestIdRef.current) setLoading(false);
      }
    }

    syncOrders();
    return () => {
      requestIdRef.current += 1;
      controller.abort();
    };
  }, [token, page, activeSearch, statusFilter, sortBy, refreshKey]);

  const openOrderModal = useCallback(async (orderId) => {
    setModalError("");
    setStatusNote("");
    setReturnNote("");
    try {
      const res = await fetch(`${ADMIN_ORDERS_API}/${orderId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.order) {
        throw new Error(data.message || "Could not load order details");
      }
      setSelectedOrder(data.order);
    } catch (err) {
      setError(err.message || "Could not open order details");
    }
  }, [token]);

  useEffect(() => {
    const queryOrderId =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("orderId")
        : "";
    const targetId = focusOrderId || queryOrderId;
    if (!targetId) return;
    const controller = new AbortController();
    async function syncFocusedOrder() {
      try {
        const res = await fetch(`${ADMIN_ORDERS_API}/${targetId}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        const data = await res.json().catch(() => ({}));
        if (controller.signal.aborted) return;
        if (!res.ok || !data.order) {
          throw new Error(data.message || "Could not load order details");
        }
        setModalError("");
        setStatusNote("");
        setReturnNote("");
        setSelectedOrder(data.order);
        if (focusOrderId) onFocusOrderHandled?.();
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err.message || "Could not open order details");
        }
      }
    }
    syncFocusedOrder();
    return () => controller.abort();
  }, [focusOrderId, onFocusOrderHandled, token]);

  async function handleStatusTransition(targetStatus) {
    if (!selectedOrder || modalBusy) return;
    setModalBusy(true);
    setModalError("");
    try {
      const res = await fetch(`${ADMIN_ORDERS_API}/${selectedOrder._id}/status`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          status: targetStatus,
          reason: statusNote.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || "Could not update order status");
      }
      setSelectedOrder(data.order);
      setStatusNote("");
      showToast(data.message || `Order updated to ${targetStatus}`);
      await fetchOrders();
    } catch (err) {
      setModalError(err.message || "Could not update order status");
    } finally {
      setModalBusy(false);
    }
  }

  async function handleDownloadInvoice() {
    if (!selectedOrder?._id || modalBusy) return;
    setModalBusy(true);
    setModalError("");
    try {
      await downloadOrderInvoicePdf(selectedOrder._id, selectedOrder.number);
    } catch (err) {
      setModalError(err.message || "Could not download PDF invoice");
    } finally {
      setModalBusy(false);
    }
  }

  async function handleReturnDecision(decision) {
    if (!selectedOrder || modalBusy) return;
    setModalBusy(true);
    setModalError("");
    try {
      const res = await fetch(`${ADMIN_ORDERS_API}/${selectedOrder._id}/return`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          decision,
          adminNote: returnNote.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || "Could not process return decision");
      }
      setSelectedOrder(data.order);
      setReturnNote("");
      showToast(data.message || "Return request updated");
      await fetchOrders();
    } catch (err) {
      setModalError(err.message || "Could not process return decision");
    } finally {
      setModalBusy(false);
    }
  }

  async function handleSyncRefund(additionalPaymentId = null) {
    if (!selectedOrder?._id || modalBusy) return;
    setModalBusy(true);
    setModalError("");
    try {
      const res = await fetch(`${ADMIN_ORDERS_API}/${selectedOrder._id}/refund-sync`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          ...(additionalPaymentId && { "Content-Type": "application/json" }),
        },
        ...(additionalPaymentId && { body: JSON.stringify({ additionalPaymentId }) }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || "Could not sync refund status");
      }
      setSelectedOrder(data.order);
      showToast(data.message || "Refund status synced");
      await fetchOrders();
    } catch (err) {
      setModalError(err.message || "Could not sync refund status");
    } finally {
      setModalBusy(false);
    }
  }

  async function handleCancelOrderItem(item, activeQty) {
    if (!selectedOrder?._id || !item?._id || modalBusy) return;
    const cancelQty = Number(itemCancelQtyMap[item._id] ?? activeQty);
    if (!Number.isInteger(cancelQty) || cancelQty < 1 || cancelQty > activeQty) {
      setModalError("Select a valid quantity to cancel.");
      return;
    }
    const expectedCancelledQuantity = Number(item.cancelledQuantity || 0);
    const idempKey = `admin-item-cancel:${expectedCancelledQuantity}:${cancelQty}`;

    setModalBusy(true);
    setModalError("");
    try {
      const res = await fetch(`${ADMIN_ORDERS_API}/${selectedOrder._id}/items/${item._id}/cancel`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempKey,
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          quantity: cancelQty,
          expectedCancelledQuantity,
          reason: statusNote.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || "Could not cancel order item");
      }
      setSelectedOrder(data.order);
      setItemCancelQtyMap((prev) => {
        const next = { ...prev };
        delete next[item._id];
        return next;
      });
      showToast(data.message || "Order item cancelled");
      await fetchOrders();
    } catch (err) {
      setModalError(err.message || "Could not cancel order item");
    } finally {
      setModalBusy(false);
    }
  }

  function handleSearchSubmit(e) {
    e.preventDefault();
    cancelSearch();
    const trimmed = searchInput.trim();
    setPage(1);
    if (page === 1 && trimmed === activeSearch) {
      fetchOrders();
    } else {
      setActiveSearch(trimmed);
    }
  }

  function handleClearSearch() {
    setSearchInput("");
    setActiveSearch("");
    setPage(1);
  }

  const permittedTransitions = selectedOrder
    ? (ADMIN_NEXT_TRANSITIONS[selectedOrder.status] || []).filter((status) => status !== "Returned")
    : [];

  return (
    <div className="gl-admin-page-container">
      <div className="gl-admin-page-header">
        <div>
          <h2 className="gl-admin-page-title">Order &amp; Fulfillment Management</h2>
          <p className="gl-admin-page-sub">
            Review incoming orders, advance permitted shipping stages, and approve or reject return requests.
          </p>
        </div>
      </div>

      <div className="gl-admin-orders-stats">
        <div className="gl-admin-order-stat">
          <span className="gl-admin-order-stat-label">Total Orders</span>
          <span className="gl-admin-order-stat-val">{stats.totalOrders}</span>
        </div>
        <div className="gl-admin-order-stat">
          <span className="gl-admin-order-stat-label">Awaiting Payment</span>
          <span className="gl-admin-order-stat-val" style={{ color: "#b45309" }}>
            {stats.pendingOrders}
          </span>
        </div>
        <div className="gl-admin-order-stat">
          <span className="gl-admin-order-stat-label">Confirmed (Ready to Ship)</span>
          <span className="gl-admin-order-stat-val" style={{ color: "#214c34" }}>
            {stats.confirmedOrders}
          </span>
        </div>
        <div className="gl-admin-order-stat">
          <span className="gl-admin-order-stat-label">Return Requests</span>
          <span className="gl-admin-order-stat-val" style={{ color: "#6b21a8" }}>
            {stats.returnRequests}
          </span>
        </div>
      </div>

      <div className="gl-admin-filter-bar">
        <form onSubmit={handleSearchSubmit} className="gl-admin-search-wrap">
          <svg className="gl-admin-search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            type="text"
            className="gl-admin-search-input"
            placeholder="Search order ID, customer name, email, phone..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
          {(searchInput || activeSearch) && (
            <button
              type="button"
              className="gl-admin-clear-btn"
              onClick={handleClearSearch}
              title="Clear search"
            >
              ✕
            </button>
          )}
          <button type="submit" className="gl-admin-search-btn">
            Search
          </button>
        </form>

        <select
          className="gl-admin-select-filter"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="all">All Statuses</option>
          <option value="return_requested">Return Requests Pending</option>
          {ORDER_STATUSES.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>

        <select
          className="gl-admin-select-filter"
          value={sortBy}
          onChange={(e) => {
            setSortBy(e.target.value);
            setPage(1);
          }}
        >
          <option value="newest">Newest First</option>
          <option value="oldest">Oldest First</option>
          <option value="total_desc">Total: High to Low</option>
          <option value="total_asc">Total: Low to High</option>
        </select>
      </div>

      {toast && (
        <div
          style={{
            background: "#edf3e9",
            border: "1px solid #c1d4b8",
            color: "#47764d",
            padding: "10px 14px",
            borderRadius: "10px",
            fontWeight: 600,
            fontSize: "13.5px",
          }}
        >
          {toast}
        </div>
      )}

      {error && (
        <div className="gl-admin-error-banner" role="alert">
          {error}
        </div>
      )}

      {loading ? (
        <div className="gl-admin-table-loader">
          <div className="gl-auth-guard-spinner" />
          <p>Loading customer orders...</p>
        </div>
      ) : error && orders.length === 0 ? (
        <div className="gl-admin-empty-card">
          <h3>Could not load customer orders</h3>
          <p>{error}</p>
          <button type="button" className="gl-admin-primary-btn" onClick={() => fetchOrders()}>
            Retry
          </button>
        </div>
      ) : orders.length === 0 ? (
        <div className="gl-admin-empty-card">
          <h3>
            {activeSearch || statusFilter !== "all" || sortBy !== "newest"
              ? "No orders match your filters"
              : "No customer orders yet"}
          </h3>
          <p>
            {activeSearch || statusFilter !== "all" || sortBy !== "newest"
              ? "Try clearing the search query or selecting All Statuses."
              : "Customer orders will appear here once placed."}
          </p>
          {(activeSearch || statusFilter !== "all" || sortBy !== "newest") && (
            <button
              type="button"
              className="gl-admin-secondary-btn"
              onClick={() => {
                setSearchInput("");
                setActiveSearch("");
                setStatusFilter("all");
                setSortBy("newest");
                setPage(1);
              }}
            >
              Reset Filters
            </button>
          )}
        </div>
      ) : (
        <div className="gl-admin-table-card">
          <div className="gl-admin-table-wrap">
          <table className="gl-admin-table">
            <thead>
              <tr>
                <th>Order ID</th>
                <th>Date</th>
                <th>Customer</th>
                <th>Payment</th>
                <th>Total</th>
                <th>Status</th>
                <th style={{ textAlign: "right" }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((ord) => (
                <tr key={ord._id}>
                  <td>
                    <div style={{ fontWeight: 800, color: "#183f2b" }}>{ord.number}</div>
                    <div style={{ fontSize: "12px", color: "#64776a" }}>
                      {ord.items?.length || 0} item(s)
                    </div>
                  </td>
                  <td style={{ fontSize: "13px", color: "#64776a" }}>
                    {formatOrderDate(ord.createdAt, true)}
                  </td>
                  <td>
                    <div style={{ fontWeight: 700, fontSize: "13.5px" }}>
                      {ord.customer?.name || ord.address?.fullName || "Customer"}
                    </div>
                    <div style={{ fontSize: "12px", color: "#64776a" }}>
                      {ord.customer?.email || ord.address?.phone}
                    </div>
                  </td>
                  <td>
                    <span className="gl-admin-cat-chip">
                      {ord.payment?.method === "razorpay"
                        ? "Razorpay"
                        : ord.payment?.method === "wallet"
                        ? "Wallet"
                        : "COD"} ·{" "}
                      {(ord.payment?.status || "unpaid").toUpperCase()}
                    </span>
                  </td>
                  <td style={{ fontWeight: 800 }}>{formatINR(ord.total)}</td>
                  <td>
                    <div style={{ display: "flex", flexDirection: "column", gap: "4px", alignItems: "flex-start" }}>
                      <span className={`gl-admin-order-badge status-${getStatusTone(ord.status)}`}>
                        {ord.status}
                      </span>
                      {ord.returnRequest?.status === "requested" && (
                        <span className="gl-admin-order-badge" style={{ background: "#fef3c7", color: "#92400e" }}>
                          Return Requested
                        </span>
                      )}
                    </div>
                  </td>
                  <td style={{ textAlign: "right" }}>
                    <button
                      type="button"
                      className="gl-admin-action-btn btn-edit"
                      onClick={() => openOrderModal(ord._id)}
                    >
                      View &amp; Manage
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>

          {totalPages > 1 && (
            <div className="gl-admin-pagination-footer">
              <span className="gl-admin-pagination-info">
                Page {Math.min(page, totalPages)} of {totalPages} ({total} total orders)
              </span>
              <div className="gl-admin-pagination-controls">
                <button
                  type="button"
                  className="gl-admin-page-nav-btn"
                  disabled={Math.min(page, totalPages) <= 1}
                  onClick={() => setPage((p) => Math.max(1, Math.min(p, totalPages) - 1))}
                >
                  Previous
                </button>
                {Array.from({ length: totalPages }, (_, i) => i + 1).map((num) => (
                  <button
                    key={num}
                    type="button"
                    className={`gl-admin-page-num-btn ${Math.min(page, totalPages) === num ? "active" : ""}`}
                    onClick={() => setPage(num)}
                  >
                    {num}
                  </button>
                ))}
                <button
                  type="button"
                  className="gl-admin-page-nav-btn"
                  disabled={Math.min(page, totalPages) >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {selectedOrder && (
        <div
          className="gl-admin-order-modal-backdrop"
          onClick={() => !modalBusy && setSelectedOrder(null)}
        >
          <div
            className="gl-admin-order-modal"
            role="dialog"
            aria-modal="true"
            aria-label={`Order ${selectedOrder.number}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="gl-admin-order-modal-head">
              <div>
                <h3 style={{ margin: "0 0 4px", fontSize: "20px", color: "#183f2b" }}>
                  Order {selectedOrder.number}
                </h3>
                <div style={{ fontSize: "12.5px", color: "#64776a" }}>
                  Placed {formatOrderDate(selectedOrder.createdAt, true)}
                </div>
              </div>
              <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                <span className={`gl-admin-order-badge status-${getStatusTone(selectedOrder.status)}`}>
                  {selectedOrder.status}
                </span>
                <button
                  type="button"
                  className="gl-admin-secondary-btn"
                  onClick={handleDownloadInvoice}
                  disabled={modalBusy}
                >
                  PDF Invoice
                </button>
                <button
                  type="button"
                  className="gl-admin-secondary-btn"
                  onClick={() => setSelectedOrder(null)}
                  disabled={modalBusy}
                >
                  Close
                </button>
              </div>
            </div>

            {modalError && (
              <div className="gl-admin-error-banner" style={{ marginBottom: "14px" }}>
                {modalError}
              </div>
            )}

            <div className="gl-admin-order-modal-grid">
              <div className="gl-admin-order-box">
                <h4>Customer &amp; Shipping</h4>
                <div>
                  <strong>{selectedOrder.customer?.name || selectedOrder.address?.fullName || "Customer"}</strong>
                  {selectedOrder.customer?.email ? ` (${selectedOrder.customer.email})` : ""}
                </div>
                <div style={{ marginTop: "6px" }}>
                  {selectedOrder.address?.fullName}<br />
                  {selectedOrder.address?.addressLine1}<br />
                  {selectedOrder.address?.addressLine2 ? <>{selectedOrder.address.addressLine2}<br /></> : null}
                  {selectedOrder.address?.city}, {selectedOrder.address?.state} - {selectedOrder.address?.postalCode}<br />
                  {selectedOrder.address?.country ? <>{selectedOrder.address.country}<br /></> : null}
                  Phone: {selectedOrder.address?.phone}
                </div>
              </div>

              <div className="gl-admin-order-box">
                <h4>Payment &amp; Totals</h4>
                <div>
                  Method:{" "}
                  <strong>
                    {selectedOrder.payment?.method === "razorpay"
                      ? "Razorpay"
                      : selectedOrder.payment?.method === "wallet"
                      ? "GreenLeaf Wallet"
                      : "COD"}
                  </strong>{" "}
                  · <strong>{(selectedOrder.payment?.status || "").toUpperCase()}</strong>
                </div>
                {selectedOrder.payment?.gatewayPaymentId && (
                  <div>Payment ID: <code>{selectedOrder.payment.gatewayPaymentId}</code></div>
                )}
                {selectedOrder.payment?.refundStatus && (
                  <div>
                    Refund: <strong>{selectedOrder.payment.refundStatus.toUpperCase()}</strong>
                    {selectedOrder.payment.gatewayRefundId ? ` (${selectedOrder.payment.gatewayRefundId})` : ""}
                  </div>
                )}
                {selectedOrder.payment?.method === "razorpay" &&
                  selectedOrder.payment?.refundStatus &&
                  selectedOrder.payment.refundStatus !== "processed" && (
                    <div style={{ marginTop: "6px" }}>
                      <button
                        type="button"
                        className="gl-admin-secondary-btn"
                        style={{ fontSize: "12px", padding: "4px 10px" }}
                        disabled={modalBusy}
                        onClick={() => handleSyncRefund()}
                      >
                        {modalBusy ? "Syncing..." : "Sync / Retry Razorpay Refund"}
                      </button>
                    </div>
                  )}
                {selectedOrder.refundLedger?.filter((refund) => refund.kind === "duplicate_capture").map((refund) => (
                  <div key={refund.gatewayPaymentId}>
                    Additional payment refund · {formatINR(refund.amount)} · <strong>{refund.gatewayRefundStatus}</strong>
                    {refund.gatewayRefundStatus !== "processed" && (
                      <button
                        type="button"
                        className="gl-admin-secondary-btn"
                        disabled={modalBusy}
                        onClick={() => handleSyncRefund(refund.gatewayPaymentId)}
                      >
                        {modalBusy ? "Syncing..." : "Sync additional refund"}
                      </button>
                    )}
                  </div>
                ))}
                {selectedOrder.payment?.status === "failed" && selectedOrder.payment?.lastFailureReason && (
                  <div style={{ color: "#b91c1c", marginTop: "4px" }}>
                    Failure Reason: {selectedOrder.payment.lastFailureReason}
                  </div>
                )}
                {selectedOrder.status === "Cancelled" && selectedOrder.cancellationReason && (
                  <div style={{ color: "#991b1b", marginTop: "4px" }}>
                    Cancellation Reason: {selectedOrder.cancellationReason}
                  </div>
                )}
                <div style={{ marginTop: "8px", borderTop: "1px solid #dce9e1", paddingTop: "6px" }}>
                  {Number(selectedOrder.originalTotal || 0) > Number(selectedOrder.total || 0) && (
                    <div style={{ color: "#64776a" }}>
                      Original Total: {formatINR(selectedOrder.originalTotal)}
                    </div>
                  )}
                  <div>Subtotal: {formatINR(selectedOrder.subtotal)}</div>
                  {Number(selectedOrder.discount ?? selectedOrder.coupon?.discount ?? 0) > 0 && (
                    <div style={{ color: "#214c34", fontWeight: 600 }}>
                      Discount{selectedOrder.coupon?.code ? ` (${selectedOrder.coupon.code})` : ""}: -{formatINR(selectedOrder.discount ?? selectedOrder.coupon?.discount)}
                    </div>
                  )}
                  <div>
                    Shipping: {Number(selectedOrder.shipping || 0) === 0 ? "FREE" : formatINR(selectedOrder.shipping)} · Tax: {formatINR(selectedOrder.tax)}
                  </div>
                  <div style={{ fontSize: "15px", fontWeight: 800, marginTop: "4px" }}>
                    Total: {formatINR(selectedOrder.total)}
                  </div>
                  {(() => {
                    const { walletRefunded, gatewayRefunded, totalRefunded } =
                      getOrderRefundBreakdown(selectedOrder);
                    if (totalRefunded <= 0) return null;
                    if (walletRefunded > 0 && gatewayRefunded > 0) {
                      return (
                        <div style={{ color: "#214c34", fontWeight: 700, marginTop: "4px" }}>
                          <div>Refunded to Wallet: {formatINR(walletRefunded)}</div>
                          <div>Refunded via Razorpay: {formatINR(gatewayRefunded)}</div>
                          <div>Total Refunded: {formatINR(totalRefunded)}</div>
                        </div>
                      );
                    }
                    if (walletRefunded > 0) {
                      return (
                        <div style={{ color: "#214c34", fontWeight: 700, marginTop: "4px" }}>
                          <div>Refunded to Wallet: {formatINR(walletRefunded)}</div>
                          {totalRefunded > walletRefunded && (
                            <div>Total Refunded: {formatINR(totalRefunded)}</div>
                          )}
                        </div>
                      );
                    }
                    return (
                      <div style={{ color: "#214c34", fontWeight: 700, marginTop: "4px" }}>
                        Total Refunded: {formatINR(totalRefunded)}
                      </div>
                    );
                  })()}
                </div>
              </div>
            </div>

            <div className="gl-admin-order-box" style={{ marginBottom: "16px" }}>
              <h4>Ordered Items</h4>
              {selectedOrder.items.map((item, idx) => {
                const cancelledQty = Math.min(
                  Number(item.quantity) || 0,
                  Math.max(0, Number(item.cancelledQuantity) || 0)
                );
                const activeQty = getItemActiveQuantity(item);
                const activeLineTotal = (Math.round((item.unitAmount || 0) * 100) * activeQty) / 100;
                const canCancelItem =
                  ["Pending", "Confirmed"].includes(selectedOrder.status) &&
                  activeQty > 0 &&
                  Boolean(item._id);
                return (
                  <div
                    key={`${item._id || item.product}-${idx}`}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "12px",
                      flexWrap: "wrap",
                      padding: "8px 0",
                      borderBottom: idx === selectedOrder.items.length - 1 ? "none" : "1px solid #e7f0ea",
                    }}
                  >
                    <div>
                      <div>
                        <strong>{item.name}</strong> × {activeQty}{cancelledQty > 0 ? ` (Orig: ${item.quantity})` : ""} (
                        {formatINR(item.unitAmount)} each)
                      </div>
                      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "4px", fontSize: "12px" }}>
                        {cancelledQty > 0 && (
                          <span style={{ background: "#fef2f2", color: "#b91c1c", padding: "2px 7px", borderRadius: "999px", fontWeight: 700 }}>
                            Cancelled x{cancelledQty}
                          </span>
                        )}
                        {Number(item.refundAmount || 0) > 0 && (
                          <span style={{ background: "#edf3e9", color: "#16533c", padding: "2px 7px", borderRadius: "999px", fontWeight: 700 }}>
                            Refunded {formatINR(item.refundAmount)} →{" "}
                            {item.refundDestination === "razorpay" ? "Razorpay" : "Wallet"}
                          </span>
                        )}
                      </div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      {canCancelItem && (
                        <>
                          {activeQty > 1 && (
                            <select
                              aria-label={`Cancel quantity for ${item.name}`}
                              value={itemCancelQtyMap[item._id] ?? activeQty}
                              disabled={modalBusy}
                              onChange={(e) =>
                                setItemCancelQtyMap((prev) => ({
                                  ...prev,
                                  [item._id]: Number(e.target.value),
                                }))
                              }
                              style={{ padding: "4px 6px", borderRadius: "6px", border: "1px solid #cbd5e1", fontSize: "12px" }}
                            >
                              {Array.from({ length: activeQty }, (_, q) => q + 1).map((q) => (
                                <option key={q} value={q}>
                                  Cancel {q}
                                </option>
                              ))}
                            </select>
                          )}
                          <button
                            type="button"
                            className="gl-admin-action-btn btn-delete"
                            style={{ fontSize: "12px", padding: "4px 10px" }}
                            disabled={modalBusy}
                            onClick={() => handleCancelOrderItem(item, activeQty)}
                          >
                            Cancel Item
                          </button>
                        </>
                      )}
                      <strong>{formatINR(activeLineTotal)}</strong>
                    </div>
                  </div>
                );
              })}
            </div>

            {permittedTransitions.length > 0 && (
              <div className="gl-admin-order-box" style={{ marginBottom: "16px" }}>
                <h4>Update Order Status</h4>
                <input
                  type="text"
                  className="gl-form-input"
                  style={{ width: "100%", marginBottom: "10px", boxSizing: "border-box" }}
                  placeholder="Optional note or cancellation reason..."
                  value={statusNote}
                  maxLength={300}
                  onChange={(e) => setStatusNote(e.target.value)}
                />
                <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                  {permittedTransitions.map((nextSt) => (
                    <button
                      key={nextSt}
                      type="button"
                      disabled={modalBusy}
                      className={nextSt === "Cancelled" ? "gl-admin-action-btn btn-delete" : "gl-admin-primary-btn"}
                      onClick={() => handleStatusTransition(nextSt)}
                    >
                      {modalBusy ? "Updating..." : nextSt === "Cancelled" ? "Cancel Order & Restore Stock" : `Mark as ${nextSt}`}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {selectedOrder.returnRequest?.status && (
              <div
                className="gl-admin-order-box"
                style={{
                  marginBottom: "16px",
                  background: selectedOrder.returnRequest.status === "requested" ? "#fffbeb" : "#f5f6f0",
                }}
              >
                <h4>Return Request ({selectedOrder.returnRequest.status.toUpperCase()})</h4>
                <ReturnDetails request={selectedOrder.returnRequest} order={selectedOrder} />

                {selectedOrder.returnRequest.status === "requested" && (
                  <div style={{ marginTop: "10px" }}>
                    <input
                      type="text"
                      className="gl-form-input"
                      style={{ width: "100%", marginBottom: "10px", boxSizing: "border-box" }}
                      placeholder="Optional admin decision note..."
                      value={returnNote}
                      maxLength={300}
                      onChange={(e) => setReturnNote(e.target.value)}
                    />
                    <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="gl-admin-primary-btn"
                        disabled={modalBusy}
                        onClick={() => handleReturnDecision("approved")}
                      >
                        Approve Selected Items &amp; Restore Stock
                      </button>
                      <button
                        type="button"
                        className="gl-admin-action-btn btn-delete"
                        disabled={modalBusy}
                        onClick={() => handleReturnDecision("rejected")}
                      >
                        Reject Return
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {!!selectedOrder.returnHistory?.length && (
              <div className="gl-admin-order-box" style={{ marginBottom: "16px" }}>
                <h4>Previous Return Requests</h4>
                {selectedOrder.returnHistory.slice().reverse().map((request, index) => (
                  <div className="gl-admin-return-history-entry" key={`${request.requestedAt || "return"}-${index}`}>
                    <strong>{request.status?.toUpperCase()} · {formatOrderDate(request.requestedAt)}</strong>
                    <ReturnDetails request={request} order={selectedOrder} />
                  </div>
                ))}
              </div>
            )}

            <div className="gl-admin-order-box">
              <h4>Order &amp; Payment History</h4>
              {(selectedOrder.history || [])
                .slice()
                .reverse()
                .map((h, i) => (
                  <div key={i} style={{ padding: "5px 0", borderBottom: "1px solid #ebf2ee" }}>
                    <strong>{h.details || h.event}</strong>{" "}
                    <span style={{ color: "#64776a", fontSize: "12px" }}>
                      ({formatOrderDate(h.date, true)} · {h.actorRole || "system"})
                    </span>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
