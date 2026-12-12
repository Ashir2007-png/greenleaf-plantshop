import { useState, useEffect, useCallback, useRef } from "react";
import Modal from "../common/Modal.jsx";
import useDebouncedSearch from "../../hooks/useDebouncedSearch.js";
import useDebouncedValue from "../../hooks/useDebouncedValue.js";
import { ADMIN_OFFERS_API, CATEGORIES_API } from "../../config/api.js";
import { getAuthToken } from "../../utils/auth.js";
import "./AdminCoupons.css";
import "./AdminOffers.css";

function toIstDateInput(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

export default function AdminOffers({ token: propToken, refreshKey = 0 }) {
  const [offers, setOffers] = useState([]);
  const [stats, setStats] = useState({ totalOffers: 0, activeOffers: 0, productOffers: 0, categoryOffers: 0 });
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
  const [typeFilter, setTypeFilter] = useState("all");
  const [totalPages, setTotalPages] = useState(1);

  const [productSearch, setProductSearch] = useState("");
  const debouncedProductSearch = useDebouncedValue(productSearch.trim());
  const [productPage, setProductPage] = useState(1);
  const [productResult, setProductResult] = useState(null);
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [availableCategories, setAvailableCategories] = useState([]);

  const [showModal, setShowModal] = useState(false);
  const [editingOffer, setEditingOffer] = useState(null);
  const [modalLoading, setModalLoading] = useState(false);
  const [modalError, setModalError] = useState("");
  const [deleteTargetId, setDeleteTargetId] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [feedbackModal, setFeedbackModal] = useState(null);

  const [form, setForm] = useState({
    title: "",
    offerType: "product",
    discountPercentage: "",
    product: "",
    category: "",
    endDate: "",
  });

  const token = propToken || (typeof window !== "undefined" ? getAuthToken() : null);
  const productQuery = new URLSearchParams({ q: debouncedProductSearch, page: String(productPage) }).toString();
  const productSearchReady = productSearch.trim() === debouncedProductSearch;
  const productResultIsCurrent = productResult?.query === productQuery && productSearchReady;
  const availableProducts = productResultIsCurrent ? productResult.products : [];
  const productOptions = selectedProduct && !availableProducts.some((p) => p._id === selectedProduct._id)
    ? [selectedProduct, ...availableProducts]
    : availableProducts;

  const fetchOffers = useCallback(async () => {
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
        ...(typeFilter !== "all" ? { type: typeFilter } : {}),
      });
      const response = await fetch(`${ADMIN_OFFERS_API}?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      });
      const data = await response.json();
      if (requestId !== requestIdRef.current) return;
      if (response.ok && data.success) {
        setOffers(data.offers || []);
        setTotalPages(data.pagination?.totalPages || 1);
        if (data.stats) {
          setStats(data.stats);
        }
      } else {
        setError(data.message || "Failed to load offers");
      }
    } catch (err) {
      if (err?.name === "AbortError" || requestId !== requestIdRef.current) return;
      setError("Network error fetching offers");
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [token, page, activeSearch, typeFilter]);

  useEffect(() => {
    const requestId = ++requestIdRef.current;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    async function syncOffers() {
      try {
        const params = new URLSearchParams({
          page: String(page),
          limit: "10",
          ...(activeSearch ? { search: activeSearch } : {}),
          ...(typeFilter !== "all" ? { type: typeFilter } : {}),
        });
        const response = await fetch(`${ADMIN_OFFERS_API}?${params}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        const data = await response.json();
        if (requestId !== requestIdRef.current) return;
        if (response.ok && data.success) {
          setError("");
          setOffers(data.offers || []);
          setTotalPages(data.pagination?.totalPages || 1);
          if (data.stats) {
            setStats(data.stats);
          }
        } else {
          setError(data.message || "Failed to load offers");
        }
      } catch (err) {
        if (err?.name === "AbortError" || requestId !== requestIdRef.current) return;
        setError("Network error fetching offers");
      } finally {
        if (requestId === requestIdRef.current) setLoading(false);
      }
    }

    syncOffers();
    return () => {
      requestIdRef.current += 1;
      controller.abort();
    };
  }, [token, page, activeSearch, typeFilter, refreshKey]);

  useEffect(() => {
    if (!showModal || form.offerType !== "product" || !token || !productSearchReady) return;
    const controller = new AbortController();
    async function loadProducts() {
      try {
        const response = await fetch(`${ADMIN_OFFERS_API}/product-options?${productQuery}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || "Could not load offer products");
        if (!controller.signal.aborted) {
          setProductResult({ query: productQuery, products: data.products, hasMore: data.hasMore });
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setProductResult({ query: productQuery, products: [], error: err.message });
        }
      }
    }
    loadProducts();
    return () => controller.abort();
  }, [showModal, form.offerType, productQuery, productSearchReady, token]);

  useEffect(() => {
    if (!showModal || form.offerType !== "category") return;
    const controller = new AbortController();
    fetch(CATEGORIES_API, { signal: controller.signal })
      .then((res) => res.ok ? res.json() : null)
      .then((data) => {
        if (!controller.signal.aborted && data) setAvailableCategories(data.categories || data);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [showModal, form.offerType]);

  function handleOpenCreate() {
    setEditingOffer(null);
    setProductSearch("");
    setProductPage(1);
    setProductResult(null);
    setSelectedProduct(null);
    setForm({
      title: "",
      offerType: "product",
      discountPercentage: "",
      product: "",
      category: availableCategories[0]?._id || "",
      endDate: "",
    });
    setModalError("");
    setShowModal(true);
  }

  function handleOpenEdit(o) {
    setEditingOffer(o);
    setProductSearch("");
    setProductPage(1);
    setProductResult(null);
    setSelectedProduct(o.product?._id ? o.product : null);
    const end = toIstDateInput(o.endDate);
    setForm({
      title: o.title,
      offerType: o.offerType,
      discountPercentage: String(o.discountPercentage),
      product: o.product?._id || o.product || "",
      category: o.category?._id || o.category || "",
      endDate: end,
    });
    setModalError("");
    setShowModal(true);
  }

  async function handleToggleStatus(offerId) {
    try {
      const res = await fetch(`${ADMIN_OFFERS_API}/${offerId}/toggle`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        fetchOffers();
      } else {
        const data = await res.json();
        setFeedbackModal({
          title: "Status Update Failed",
          subtitle: data.message || "Failed to update offer status",
          type: "danger",
        });
      }
    } catch {
      setFeedbackModal({
        title: "Network Error",
        subtitle: "Could not update offer status due to network error",
        type: "danger",
      });
    }
  }

  function requestDelete(offerId) {
    setDeleteTargetId(offerId);
  }

  async function confirmDelete() {
    if (!deleteTargetId) return;
    setDeleting(true);
    try {
      const res = await fetch(`${ADMIN_OFFERS_API}/${deleteTargetId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setDeleteTargetId(null);
        fetchOffers();
      } else {
        const data = await res.json();
        setDeleteTargetId(null);
        setFeedbackModal({
          title: "Delete Failed",
          subtitle: data.message || "Failed to delete offer",
          type: "danger",
        });
      }
    } catch {
      setDeleteTargetId(null);
      setFeedbackModal({
        title: "Network Error",
        subtitle: "Could not delete offer due to network error",
        type: "danger",
      });
    } finally {
      setDeleting(false);
    }
  }

  async function handleFormSubmit(e) {
    e.preventDefault();
    setModalLoading(true);
    setModalError("");
    try {
      const url = editingOffer
        ? `${ADMIN_OFFERS_API}/${editingOffer._id}`
        : ADMIN_OFFERS_API;
      const method = editingOffer ? "PUT" : "POST";

      const payload = {
        title: form.title,
        offerType: form.offerType,
        discountPercentage: form.discountPercentage,
        endDate: form.endDate,
        product: form.offerType === "product" ? form.product : undefined,
        category: form.offerType === "category" ? form.category : undefined,
      };

      const res = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setShowModal(false);
        fetchOffers();
      } else {
        setModalError(data.message || "Operation failed");
      }
    } catch {
      setModalError("Network error submitting offer");
    } finally {
      setModalLoading(false);
    }
  }

  const [currentTime] = useState(() => Date.now());
  const totalOffersCount = stats.totalOffers || offers.length;
  const activeOffers = stats.activeOffers ?? offers.filter((o) => o.isActive && new Date(o.endDate).getTime() > currentTime).length;
  const productOffers = stats.productOffers ?? offers.filter((o) => o.offerType === "product").length;
  const categoryOffers = stats.categoryOffers ?? offers.filter((o) => o.offerType === "category").length;

  return (
    <div className="gl-admin-offers-page">
      <div className="gl-admin-stats-row">
        <div className="gl-admin-stat-card">
          <div className="gl-admin-stat-title">Total Offers</div>
          <div className="gl-admin-stat-value">{totalOffersCount}</div>
        </div>
        <div className="gl-admin-stat-card">
          <div className="gl-admin-stat-title">Active Now</div>
          <div className="gl-admin-stat-value" style={{ color: "#47764d" }}>
            {activeOffers}
          </div>
        </div>
        <div className="gl-admin-stat-card">
          <div className="gl-admin-stat-title">Product Offers</div>
          <div className="gl-admin-stat-value" style={{ color: "#1d4ed8" }}>
            {productOffers}
          </div>
        </div>
        <div className="gl-admin-stat-card">
          <div className="gl-admin-stat-title">Category Offers</div>
          <div className="gl-admin-stat-value" style={{ color: "#be185d" }}>
            {categoryOffers}
          </div>
        </div>
      </div>

      <div className="gl-admin-toolbar">
        <div className="gl-admin-toolbar-left">
          <input
            type="text"
            placeholder="Search offer title..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="gl-admin-search-input"
          />
          <select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value);
              setPage(1);
            }}
            className="gl-admin-select"
          >
            <option value="all">All Offer Types</option>
            <option value="product">Product Offers</option>
            <option value="category">Category Offers</option>
          </select>
        </div>

        <button type="button" className="gl-admin-btn-primary" onClick={handleOpenCreate}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
          Create Offer
        </button>
      </div>

      {error && <div style={{ color: "#dc2626" }}>{error}</div>}

      <div className="gl-admin-table-wrap">
        <table className="gl-admin-table">
          <thead>
            <tr>
              <th>Offer Title</th>
              <th>Type</th>
              <th>Target</th>
              <th>Discount</th>
              <th>End Date</th>
              <th>Active</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan="7" style={{ textAlign: "center", padding: "30px" }}>
                  Loading seasonal botanical offers...
                </td>
              </tr>
            ) : offers.length === 0 ? (
              <tr>
                <td colSpan="7" style={{ textAlign: "center", padding: "40px", color: "#718177" }}>
                  No botanical offers currently created. Click "Create Offer" to launch discounts.
                </td>
              </tr>
            ) : (
              offers.map((o) => {
                const isExpired = new Date(o.endDate).getTime() < currentTime;
                const targetName =
                  o.offerType === "product"
                    ? o.product?.name || "Selected Product"
                    : o.offerType === "category"
                    ? o.category?.name || "Selected Category"
                    : "Referral Program";

                return (
                  <tr key={o._id}>
                    <td>
                      <strong>{o.title}</strong>
                    </td>
                    <td>
                      <span className={`gl-admin-type-badge ${o.offerType}`}>
                        {o.offerType}
                      </span>
                    </td>
                    <td>{targetName}</td>
                    <td>
                      <strong style={{ color: "#47764d" }}>{o.discountPercentage}% OFF</strong>
                    </td>
                    <td>
                      <span style={{ color: isExpired ? "#dc2626" : "inherit" }}>
                        {new Date(o.endDate).toLocaleDateString("en-IN", {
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
                      <label className="gl-admin-toggle-switch">
                        <input
                          type="checkbox"
                          checked={o.isActive}
                          onChange={() => handleToggleStatus(o._id)}
                        />
                        <span className="gl-admin-toggle-slider" />
                      </label>
                    </td>
                    <td>
                      <div className="gl-admin-action-btn-group">
                        <button
                          type="button"
                          className="gl-admin-icon-btn"
                          title="Edit Offer"
                          onClick={() => handleOpenEdit(o)}
                        >
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          className="gl-admin-icon-btn danger"
                          title="Delete Offer"
                          onClick={() => requestDelete(o._id)}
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
                {editingOffer ? `Edit Offer: ${editingOffer.title}` : "Create Promotional Offer"}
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

            <form onSubmit={handleFormSubmit}>
              <div className="gl-admin-form-group">
                <label className="gl-admin-form-label">Offer Title *</label>
                <input
                  type="text"
                  required
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  placeholder="e.g. Monsoon Fiddle-Leaf Sale"
                  className="gl-admin-form-input"
                />
              </div>

              <div className="gl-admin-form-grid">
                <div className="gl-admin-form-group">
                  <label className="gl-admin-form-label">Offer Type *</label>
                  <select
                    value={form.offerType}
                    onChange={(e) => setForm({ ...form, offerType: e.target.value })}
                    className="gl-admin-form-input"
                  >
                    <option value="product">Product Specific</option>
                    <option value="category">Category Wide</option>
                  </select>
                </div>

                <div className="gl-admin-form-group">
                  <label className="gl-admin-form-label">Discount Percentage (%) *</label>
                  <input
                    type="number"
                    min="1"
                    max="90"
                    required
                    value={form.discountPercentage}
                    onChange={(e) => setForm({ ...form, discountPercentage: e.target.value })}
                    placeholder="25"
                    className="gl-admin-form-input"
                  />
                </div>
              </div>

              {form.offerType === "product" && (
                <div className="gl-admin-form-group">
                  <label htmlFor="offer-product-search" className="gl-admin-form-label">Find a product</label>
                  <input
                    id="offer-product-search"
                    type="search"
                    maxLength={120}
                    className="gl-admin-form-input"
                    value={productSearch}
                    onChange={(event) => {
                      setProductSearch(event.target.value);
                      setProductPage(1);
                    }}
                  />
                  <label htmlFor="offer-target-product" className="gl-admin-form-label">Target Plant Product *</label>
                  <select
                    id="offer-target-product"
                    value={form.product}
                    onChange={(event) => {
                      const productId = event.target.value;
                      setSelectedProduct(productOptions.find((p) => p._id === productId) ?? null);
                      setForm((previous) => ({ ...previous, product: productId }));
                    }}
                    className="gl-admin-form-input"
                    required
                  >
                    <option value="">Select a product...</option>
                    {productOptions.map((p) => (
                      <option key={p._id} value={p._id}>
                        {p.name} (₹{p.price})
                      </option>
                    ))}
                  </select>
                  {!productResultIsCurrent && <span role="status">Loading products…</span>}
                  {productResultIsCurrent && productResult.error && <span role="alert">{productResult.error}</span>}
                  {productResultIsCurrent && !productResult.error && !availableProducts.length && (
                    <span role="status">No products found.</span>
                  )}
                  {(productPage > 1 || (productResultIsCurrent && productResult.hasMore)) && (
                    <div className="gl-admin-pagination-controls">
                      <button type="button" className="gl-admin-page-nav-btn" disabled={productPage === 1}
                        onClick={() => setProductPage((previous) => previous - 1)}>
                        Previous products
                      </button>
                      <button type="button" className="gl-admin-page-nav-btn"
                        disabled={!productResultIsCurrent || !productResult.hasMore}
                        onClick={() => setProductPage((previous) => previous + 1)}>
                        Next products
                      </button>
                    </div>
                  )}
                </div>
              )}

              {form.offerType === "category" && (
                <div className="gl-admin-form-group">
                  <label className="gl-admin-form-label">Target Botanical Category *</label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value })}
                    className="gl-admin-form-input"
                    required
                  >
                    <option value="">Select a category...</option>
                    {availableCategories.map((cat) => (
                      <option key={cat._id} value={cat._id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="gl-admin-form-group">
                <label className="gl-admin-form-label">Valid Until (End Date) *</label>
                <input
                  type="date"
                  required
                  value={form.endDate}
                  onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                  className="gl-admin-form-input"
                />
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
                  {modalLoading ? "Saving..." : editingOffer ? "Save Changes" : "Create Offer"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <Modal
        isOpen={Boolean(deleteTargetId)}
        onClose={() => !deleting && setDeleteTargetId(null)}
        title="Delete Offer"
        subtitle="Are you sure you want to delete this offer? This action cannot be undone."
        type="danger"
        confirmText="Delete Offer"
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
