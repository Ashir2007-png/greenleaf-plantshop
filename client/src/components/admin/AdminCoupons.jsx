import { useState, useEffect, useCallback, useRef } from "react";
import Modal from "../common/Modal.jsx";
import useDebouncedSearch from "../../hooks/useDebouncedSearch.js";
import { ADMIN_COUPONS_API } from "../../config/api.js";
import { getAuthToken } from "../../utils/auth.js";
import "./AdminCoupons.css";

function toIstDateInput(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

export default function AdminCoupons({ refreshKey = 0 }) {
  const [coupons, setCoupons] = useState([]);
  const [stats, setStats] = useState({ totalCoupons: 0, activeCoupons: 0, totalRedeemed: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [activeSearch, setActiveSearch] = useState("");
  const { value: search, update: setSearch } = useDebouncedSearch((nextSearch) => {
    if (nextSearch === activeSearch) return;
    setActiveSearch(nextSearch);
    setPage(1);
  });
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef(null);
  const [status, setStatus] = useState("all");
  const [totalPages, setTotalPages] = useState(1);
  const [showModal, setShowModal] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState(null);
  const [modalLoading, setModalLoading] = useState(false);
  const [modalError, setModalError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [deleteTargetId, setDeleteTargetId] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [feedbackModal, setFeedbackModal] = useState(null);

  const [form, setForm] = useState({
    code: "",
    description: "",
    discountType: "percentage",
    discountValue: "",
    minOrderAmount: "0",
    maxDiscountAmount: "0",
    expiryDate: "",
    usageLimit: "100",
    userUsageLimit: "1",
  });

  const token = typeof window !== "undefined" ? getAuthToken() : null;

  const fetchCoupons = useCallback(async () => {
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
        page: String(page),
        limit: "10",
        ...(activeSearch ? { search: activeSearch } : {}),
        ...(status !== "all" ? { status } : {}),
      });
      const response = await fetch(`${ADMIN_COUPONS_API}?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      });
      const data = await response.json();
      if (requestId !== requestIdRef.current) return;
      if (response.ok && data.success) {
        setCoupons(data.coupons || []);
        setTotalPages(data.pagination?.totalPages || 1);
        if (data.stats) {
          setStats(data.stats);
        }
      } else {
        setError(data.message || "Failed to load coupons");
      }
    } catch (err) {
      if (err?.name === "AbortError" || requestId !== requestIdRef.current) return;
      setError("Network error fetching coupons");
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [token, page, activeSearch, status]);

  useEffect(() => {
    const requestId = ++requestIdRef.current;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    async function syncCoupons() {
      try {
        const params = new URLSearchParams({
          page: String(page),
          limit: "10",
          ...(activeSearch ? { search: activeSearch } : {}),
          ...(status !== "all" ? { status } : {}),
        });
        const response = await fetch(`${ADMIN_COUPONS_API}?${params}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        const data = await response.json();
        if (requestId !== requestIdRef.current) return;
        if (response.ok && data.success) {
          setError("");
          setCoupons(data.coupons || []);
          setTotalPages(data.pagination?.totalPages || 1);
          if (data.stats) {
            setStats(data.stats);
          }
        } else {
          setError(data.message || "Failed to load coupons");
        }
      } catch (err) {
        if (err?.name === "AbortError" || requestId !== requestIdRef.current) return;
        setError("Network error fetching coupons");
      } finally {
        if (requestId === requestIdRef.current) setLoading(false);
      }
    }

    syncCoupons();
    return () => {
      requestIdRef.current += 1;
      controller.abort();
    };
  }, [token, page, activeSearch, status, refreshKey]);

  function handleOpenCreate() {
    setEditingCoupon(null);
    setForm({
      code: "",
      description: "",
      discountType: "percentage",
      discountValue: "",
      minOrderAmount: "0",
      maxDiscountAmount: "0",
      expiryDate: "",
      usageLimit: "100",
      userUsageLimit: "1",
    });
    setModalError("");
    setFieldErrors({});
    setShowModal(true);
  }

  function handleOpenEdit(c) {
    setEditingCoupon(c);
    const exp = toIstDateInput(c.expiryDate);
    setForm({
      code: c.code,
      description: c.description || "",
      discountType: c.discountType,
      discountValue: String(c.discountValue),
      minOrderAmount: String(c.minOrderAmount || 0),
      maxDiscountAmount: String(c.maxDiscountAmount || 0),
      expiryDate: exp,
      usageLimit: String(c.usageLimit || 100),
      userUsageLimit: String(c.userUsageLimit || 1),
    });
    setModalError("");
    setFieldErrors({});
    setShowModal(true);
  }

  function updateField(name, value) {
    setForm((prev) => ({ ...prev, [name]: value }));
    setFieldErrors((prev) => {
      if (!Object.keys(prev).length) return prev;
      const next = { ...prev };
      delete next[name];
      if (["discountType", "discountValue", "maxDiscountAmount"].includes(name)) {
        delete next.minOrderAmount;
        delete next.discountValue;
      }
      if (name === "usageLimit") {
        delete next.userUsageLimit;
      }
      return next;
    });
  }

  function validateCouponForm() {
    const nextErrors = {};
    const code = String(form.code || "").trim();
    const hasDiscount = String(form.discountValue ?? "").trim() !== "";
    const discountVal = Number(form.discountValue);
    const hasMinOrder = String(form.minOrderAmount ?? "").trim() !== "";
    const minOrderVal = hasMinOrder ? Number(form.minOrderAmount) : 0;
    const hasMaxDiscount = String(form.maxDiscountAmount ?? "").trim() !== "";
    const maxDiscountVal = hasMaxDiscount ? Number(form.maxDiscountAmount) : 0;
    const totalLimit = Number(form.usageLimit);
    const perUserLimit = Number(form.userUsageLimit);

    if (!editingCoupon && !code) {
      nextErrors.code = "Coupon code is required.";
    }
    if (!hasDiscount || !Number.isFinite(discountVal) || discountVal <= 0) {
      nextErrors.discountValue = "Enter a valid discount value greater than 0.";
    } else if (form.discountType === "percentage" && discountVal > 90) {
      nextErrors.discountValue = "Percentage discount cannot exceed 90%.";
    } else if (form.discountType === "flat" && discountVal > 50000) {
      nextErrors.discountValue = "Flat discount cannot exceed ₹50,000.";
    }
    if (hasMinOrder && (!Number.isFinite(minOrderVal) || minOrderVal < 0)) {
      nextErrors.minOrderAmount = "Minimum purchase amount must be 0 or more.";
    } else if (form.discountType === "flat" && Number.isFinite(discountVal) && discountVal > 0) {
      if (!hasMinOrder || minOrderVal <= discountVal) {
        nextErrors.minOrderAmount = "Minimum purchase amount must be greater than the discount amount.";
      }
    } else if (
      form.discountType === "percentage" &&
      Number.isFinite(maxDiscountVal) &&
      maxDiscountVal > 0 &&
      minOrderVal <= maxDiscountVal
    ) {
      nextErrors.minOrderAmount = "Minimum purchase amount must be greater than the maximum discount cap.";
    }
    if (form.discountType === "percentage" && hasMaxDiscount && (!Number.isFinite(maxDiscountVal) || maxDiscountVal < 0)) {
      nextErrors.maxDiscountAmount = "Maximum discount cap must be 0 or more.";
    }
    if (!form.expiryDate) {
      nextErrors.expiryDate = "Expiry date is required.";
    }
    if (!Number.isSafeInteger(totalLimit) || totalLimit < 1) {
      nextErrors.usageLimit = "Total usage limit must be a whole number of at least 1.";
    }
    if (!Number.isSafeInteger(perUserLimit) || perUserLimit < 1) {
      nextErrors.userUsageLimit = "Limit per customer must be a whole number of at least 1.";
    } else if (!nextErrors.usageLimit && perUserLimit > totalLimit) {
      nextErrors.userUsageLimit = "Limit per customer cannot exceed total usage limit.";
    }
    return nextErrors;
  }

  async function handleToggleStatus(couponId) {
    try {
      const res = await fetch(`${ADMIN_COUPONS_API}/${couponId}/toggle`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        fetchCoupons();
      } else {
        const data = await res.json();
        setFeedbackModal({
          title: "Status Update Failed",
          subtitle: data.message || "Failed to update coupon status",
          type: "danger",
        });
      }
    } catch {
      setFeedbackModal({
        title: "Network Error",
        subtitle: "Could not update coupon status due to network error",
        type: "danger",
      });
    }
  }

  function requestDelete(couponId) {
    setDeleteTargetId(couponId);
  }

  async function confirmDelete() {
    if (!deleteTargetId) return;
    setDeleting(true);
    try {
      const res = await fetch(`${ADMIN_COUPONS_API}/${deleteTargetId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setDeleteTargetId(null);
        fetchCoupons();
      } else {
        const data = await res.json();
        setDeleteTargetId(null);
        setFeedbackModal({
          title: "Delete Failed",
          subtitle: data.message || "Failed to delete coupon",
          type: "danger",
        });
      }
    } catch {
      setDeleteTargetId(null);
      setFeedbackModal({
        title: "Network Error",
        subtitle: "Could not delete coupon due to network error",
        type: "danger",
      });
    } finally {
      setDeleting(false);
    }
  }

  async function handleFormSubmit(e) {
    e.preventDefault();
    setModalError("");

    const validationErrors = validateCouponForm();
    setFieldErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    setModalLoading(true);
    try {
      const url = editingCoupon
        ? `${ADMIN_COUPONS_API}/${editingCoupon._id}`
        : ADMIN_COUPONS_API;
      const method = editingCoupon ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(form),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setShowModal(false);
        fetchCoupons();
      } else {
        setModalError(data.message || "Operation failed");
      }
    } catch {
      setModalError("Network error submitting coupon");
    } finally {
      setModalLoading(false);
    }
  }

  const [currentTime] = useState(() => Date.now());
  const totalCouponsCount = stats.totalCoupons || coupons.length;
  const activeCount = stats.activeCoupons ?? coupons.filter((c) => c.isActive && new Date(c.expiryDate).getTime() > currentTime).length;
  const totalRedeemed = stats.totalRedeemed ?? coupons.reduce((sum, c) => sum + (c.usedCount || 0), 0);

  return (
    <div className="gl-admin-coupons-page">
      <div className="gl-admin-stats-row">
        <div className="gl-admin-stat-card">
          <div className="gl-admin-stat-title">Total Coupons</div>
          <div className="gl-admin-stat-value">{totalCouponsCount}</div>
        </div>
        <div className="gl-admin-stat-card">
          <div className="gl-admin-stat-title">Active Now</div>
          <div className="gl-admin-stat-value" style={{ color: "#47764d" }}>
            {activeCount}
          </div>
        </div>
        <div className="gl-admin-stat-card">
          <div className="gl-admin-stat-title">Total Redemptions</div>
          <div className="gl-admin-stat-value" style={{ color: "#1e3a8a" }}>
            {totalRedeemed}
          </div>
        </div>
      </div>

      <div className="gl-admin-toolbar">
        <div className="gl-admin-toolbar-left">
          <input
            type="text"
            placeholder="Search coupon code or description..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="gl-admin-search-input"
          />
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className="gl-admin-select"
          >
            <option value="all">All Status</option>
            <option value="active">Active</option>
            <option value="expired">Expired</option>
            <option value="disabled">Disabled</option>
          </select>
        </div>

        <button type="button" className="gl-admin-btn-primary" onClick={handleOpenCreate}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
          Create Coupon
        </button>
      </div>

      {error && <div style={{ color: "#dc2626" }}>{error}</div>}

      <div className="gl-admin-table-wrap">
        <table className="gl-admin-table">
          <thead>
            <tr>
              <th>Coupon Code</th>
              <th>Discount</th>
              <th>Min Order</th>
              <th>Expiry</th>
              <th>Usage (Used/Limit)</th>
              <th>Active</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan="7" style={{ textAlign: "center", padding: "30px" }}>
                  Loading botanical coupons...
                </td>
              </tr>
            ) : coupons.length === 0 ? (
              <tr>
                <td colSpan="7" style={{ textAlign: "center", padding: "40px", color: "#718177" }}>
                  No coupons found. Click "Create Coupon" to launch your first promotional discount.
                </td>
              </tr>
            ) : (
              coupons.map((c) => {
                const isExpired = new Date(c.expiryDate).getTime() < currentTime;
                return (
                  <tr key={c._id}>
                    <td>
                      <span className="gl-admin-code-badge">{c.code}</span>
                      {c.description && (
                        <div style={{ fontSize: "0.78rem", color: "#718177", marginTop: "3px" }}>
                          {c.description}
                        </div>
                      )}
                    </td>
                    <td>
                      <strong>
                        {c.discountType === "percentage"
                          ? `${c.discountValue}% OFF`
                          : `₹${c.discountValue} FLAT`}
                      </strong>
                      {c.discountType === "percentage" && c.maxDiscountAmount > 0 && (
                        <span style={{ fontSize: "0.75rem", color: "#718177", display: "block" }}>
                          Up to ₹{c.maxDiscountAmount}
                        </span>
                      )}
                    </td>
                    <td>₹{c.minOrderAmount || 0}</td>
                    <td>
                      <span style={{ color: isExpired ? "#dc2626" : "inherit" }}>
                        {new Date(c.expiryDate).toLocaleDateString("en-IN", {
                          timeZone: "Asia/Kolkata",
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}
                      </span>
                      {isExpired && (
                        <span style={{ fontSize: "0.72rem", color: "#dc2626", display: "block" }}>
                          Expired
                        </span>
                      )}
                    </td>
                    <td>
                      {c.usedCount || 0} / {c.usageLimit}
                    </td>
                    <td>
                      <label className="gl-admin-toggle-switch">
                        <input
                          type="checkbox"
                          checked={c.isActive}
                          onChange={() => handleToggleStatus(c._id)}
                        />
                        <span className="gl-admin-toggle-slider" />
                      </label>
                    </td>
                    <td>
                      <div className="gl-admin-action-btn-group">
                        <button
                          type="button"
                          className="gl-admin-icon-btn"
                          title="Edit Coupon"
                          onClick={() => handleOpenEdit(c)}
                        >
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          className="gl-admin-icon-btn danger"
                          title="Delete Coupon"
                          onClick={() => requestDelete(c._id)}
                        >
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                            <polyline points="3 6 5 6 21 6" />
                            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                          </svg>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="gl-admin-pagination-footer">
          <span className="gl-admin-pagination-info">
            Page {Math.min(page, totalPages)} of {totalPages}
          </span>
          <div className="gl-admin-pagination-controls">
            <button
              type="button"
              className="gl-admin-page-nav-btn"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </button>
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((num) => (
              <button
                key={num}
                type="button"
                className={`gl-admin-page-num-btn ${page === num ? "active" : ""}`}
                onClick={() => setPage(num)}
              >
                {num}
              </button>
            ))}
            <button
              type="button"
              className="gl-admin-page-nav-btn"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Next
            </button>
          </div>
        </div>
      )}

      {showModal && (
        <div className="gl-admin-modal-overlay" onClick={() => setShowModal(false)}>
          <div className="gl-admin-modal" onClick={(e) => e.stopPropagation()}>
            <div className="gl-admin-modal-header">
              <h3 className="gl-admin-modal-title">
                {editingCoupon ? `Edit Coupon: ${editingCoupon.code}` : "Create New Coupon"}
              </h3>
              <button
                type="button"
                className="gl-admin-icon-btn"
                onClick={() => setShowModal(false)}
              >
                ✕
              </button>
            </div>

            {modalError && (
              <div style={{ color: "#dc2626", marginBottom: "16px", fontSize: "0.88rem" }}>
                {modalError}
              </div>
            )}

            <form onSubmit={handleFormSubmit} noValidate>
              <div className="gl-admin-form-grid">
                <div className="gl-admin-form-group">
                  <label className="gl-admin-form-label">Coupon Code *</label>
                  <input
                    type="text"
                    disabled={Boolean(editingCoupon)}
                    value={form.code}
                    onChange={(e) => updateField("code", e.target.value.toUpperCase())}
                    placeholder="e.g. MONSTERA20"
                    className={`gl-admin-form-input${fieldErrors.code ? " is-invalid" : ""}`}
                    aria-invalid={Boolean(fieldErrors.code)}
                  />
                  {fieldErrors.code && (
                    <span className="gl-admin-field-error" role="alert">{fieldErrors.code}</span>
                  )}
                </div>

                <div className="gl-admin-form-group">
                  <label className="gl-admin-form-label">Discount Type *</label>
                  <select
                    value={form.discountType}
                    onChange={(e) => updateField("discountType", e.target.value)}
                    className="gl-admin-form-input"
                  >
                    <option value="percentage">Percentage (%)</option>
                    <option value="flat">Flat Amount (₹)</option>
                  </select>
                </div>

                <div className="gl-admin-form-group">
                  <label className="gl-admin-form-label">
                    Discount Value {form.discountType === "percentage" ? "(%)" : "(₹)"} *
                  </label>
                  <input
                    type="number"
                    value={form.discountValue}
                    onChange={(e) => updateField("discountValue", e.target.value)}
                    placeholder={form.discountType === "percentage" ? "15" : "200"}
                    className={`gl-admin-form-input${fieldErrors.discountValue ? " is-invalid" : ""}`}
                    aria-invalid={Boolean(fieldErrors.discountValue)}
                  />
                  {fieldErrors.discountValue && (
                    <span className="gl-admin-field-error" role="alert">{fieldErrors.discountValue}</span>
                  )}
                </div>

                <div className="gl-admin-form-group">
                  <label className="gl-admin-form-label">
                    Min Purchase Amount (₹){form.discountType === "flat" ? " *" : ""}
                  </label>
                  <input
                    type="number"
                    value={form.minOrderAmount}
                    onChange={(e) => updateField("minOrderAmount", e.target.value)}
                    placeholder={form.discountType === "flat" && Number(form.discountValue) > 0 ? String(Number(form.discountValue) + 100) : "499"}
                    className={`gl-admin-form-input${fieldErrors.minOrderAmount ? " is-invalid" : ""}`}
                    aria-invalid={Boolean(fieldErrors.minOrderAmount)}
                  />
                  {fieldErrors.minOrderAmount && (
                    <span className="gl-admin-field-error" role="alert">{fieldErrors.minOrderAmount}</span>
                  )}
                </div>

                {form.discountType === "percentage" && (
                  <div className="gl-admin-form-group">
                    <label className="gl-admin-form-label">Max Discount Cap (₹)</label>
                    <input
                      type="number"
                      value={form.maxDiscountAmount}
                      onChange={(e) => updateField("maxDiscountAmount", e.target.value)}
                      placeholder="0 for unlimited"
                      className={`gl-admin-form-input${fieldErrors.maxDiscountAmount ? " is-invalid" : ""}`}
                      aria-invalid={Boolean(fieldErrors.maxDiscountAmount)}
                    />
                    {fieldErrors.maxDiscountAmount && (
                      <span className="gl-admin-field-error" role="alert">{fieldErrors.maxDiscountAmount}</span>
                    )}
                  </div>
                )}

                <div className="gl-admin-form-group">
                  <label className="gl-admin-form-label">Expiry Date *</label>
                  <input
                    type="date"
                    value={form.expiryDate}
                    onChange={(e) => updateField("expiryDate", e.target.value)}
                    className={`gl-admin-form-input${fieldErrors.expiryDate ? " is-invalid" : ""}`}
                    aria-invalid={Boolean(fieldErrors.expiryDate)}
                  />
                  {fieldErrors.expiryDate && (
                    <span className="gl-admin-field-error" role="alert">{fieldErrors.expiryDate}</span>
                  )}
                </div>

                <div className="gl-admin-form-group">
                  <label className="gl-admin-form-label">Total Usage Limit</label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={form.usageLimit}
                    onChange={(e) => updateField("usageLimit", e.target.value)}
                    className={`gl-admin-form-input${fieldErrors.usageLimit ? " is-invalid" : ""}`}
                    aria-invalid={Boolean(fieldErrors.usageLimit)}
                  />
                  {fieldErrors.usageLimit && (
                    <span className="gl-admin-field-error" role="alert">{fieldErrors.usageLimit}</span>
                  )}
                </div>

                <div className="gl-admin-form-group">
                  <label className="gl-admin-form-label">Limit Per Customer</label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={form.userUsageLimit}
                    onChange={(e) => updateField("userUsageLimit", e.target.value)}
                    className={`gl-admin-form-input${fieldErrors.userUsageLimit ? " is-invalid" : ""}`}
                    aria-invalid={Boolean(fieldErrors.userUsageLimit)}
                  />
                  {fieldErrors.userUsageLimit && (
                    <span className="gl-admin-field-error" role="alert">{fieldErrors.userUsageLimit}</span>
                  )}
                </div>

                <div className="gl-admin-form-group full">
                  <label className="gl-admin-form-label">Description</label>
                  <input
                    type="text"
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    placeholder="e.g. 20% off on all indoor plants above ₹999"
                    className="gl-admin-form-input"
                  />
                </div>
              </div>

              <div className="gl-admin-modal-actions">
                <button
                  type="button"
                  className="gl-admin-btn-secondary"
                  onClick={() => setShowModal(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="gl-admin-btn-primary"
                  disabled={modalLoading}
                >
                  {modalLoading ? "Saving..." : editingCoupon ? "Save Changes" : "Create Coupon"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <Modal
        isOpen={Boolean(deleteTargetId)}
        onClose={() => !deleting && setDeleteTargetId(null)}
        title="Delete Coupon"
        subtitle="Are you sure you want to delete this coupon? This action cannot be undone."
        type="danger"
        confirmText="Delete Coupon"
        cancelText="Cancel"
        onConfirm={confirmDelete}
        isLoading={deleting}
      />

      <Modal
        isOpen={Boolean(feedbackModal)}
        onClose={() => setFeedbackModal(null)}
        title={feedbackModal?.title}
        subtitle={feedbackModal?.subtitle}
        type={feedbackModal?.type || "info"}
        cancelText="Okay"
      />
    </div>
  );
}
