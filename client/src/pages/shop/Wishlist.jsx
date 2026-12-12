import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import "./Wishlist.css";
import Header from "../../components/common/Header.jsx";
import Modal from "../../components/common/Modal.jsx";
import { CATEGORIES_API, WISHLIST_API } from "../../config/api.js";
import { cachedFetch, invalidateClientCache, notifyCountsUpdated } from "../../utils/cachedFetch.js";
import { navigateTo } from "../../utils/navigation.js";
import { formatINR } from "../../utils/orders.js";
import useCatalogUpdates from "../../hooks/useCatalogUpdates.js";
import { clearAuthStorage, getAuthToken } from "../../utils/auth.js";
import { DEFAULT_PRODUCT_IMAGE } from "../../config/cloudinaryAssets.js";

function redirectExpiredSession() {
  clearAuthStorage();
  window.location.replace("/login");
}

function getResolvedWishlistPrice(p) {
  if (typeof p?.effectivePrice === "number") return p.effectivePrice;
  if (typeof p?.discountPrice === "number" && p.discountPrice > 0 && p.discountPrice < p.price) {
    return p.discountPrice;
  }
  return p?.price ?? 0;
}

export default function Wishlist() {
  const token = getAuthToken();
  const catalogRevision = useCatalogUpdates(Boolean(token));
  const wishlistRequestRef = useRef(0);
  const toastTimerRef = useRef(null);
  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(Boolean(token));
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [isClearingAll, setIsClearingAll] = useState(false);
  const [isMovingAll, setIsMovingAll] = useState(false);
  const [showClearModal, setShowClearModal] = useState(false);
  const [toastMessage, setToastMessage] = useState("");

  const showToast = useCallback((msg) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    setToastMessage(msg);
    toastTimerRef.current = setTimeout(() => {
      setToastMessage("");
      toastTimerRef.current = null;
    }, 2800);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!token || loading || items.length > 0) return;
    let active = true;
    cachedFetch(CATEGORIES_API, {}, 60000)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && Array.isArray(data?.categories)) {
          setCategories(data.categories.filter((c) => !c.isDeleted).slice(0, 4));
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, [token, loading, items.length, catalogRevision]);

  const loadWishlist = useCallback(async ({ fresh = false } = {}) => {
    if (!token) {
      setLoading(false);
      return;
    }
    if (fresh) {
      invalidateClientCache("/wishlist");
    }
    const request = ++wishlistRequestRef.current;
    try {
      const res = await cachedFetch(
        WISHLIST_API,
        { headers: { Authorization: `Bearer ${token}` } },
        8000
      );
      if (res.status === 401) {
        redirectExpiredSession();
        return;
      }
      if (res.ok) {
        const data = await res.json();
        if (request !== wishlistRequestRef.current) return;
        setItems(data.items || []);
      }
    } catch {
      if (request === wishlistRequestRef.current) showToast("Unable to fetch wishlist");
    } finally {
      if (request === wishlistRequestRef.current) setLoading(false);
    }
  }, [token, showToast]);

  useEffect(() => {
    if (!token) return;
    let active = true;
    const request = ++wishlistRequestRef.current;
    async function initWishlist() {
      try {
        const res = await cachedFetch(
          WISHLIST_API,
          { headers: { Authorization: `Bearer ${token}` } },
          8000
        );
        if (!active) return;
        if (res.status === 401) {
          redirectExpiredSession();
          return;
        }
        if (res.ok) {
          const data = await res.json();
          if (!active || request !== wishlistRequestRef.current) return;
          setItems(data.items || []);
        }
      } catch {
        if (active && request === wishlistRequestRef.current) showToast("Unable to fetch wishlist");
      } finally {
        if (active && request === wishlistRequestRef.current) setLoading(false);
      }
    }
    initWishlist();
    return () => {
      active = false;
    };
  }, [token, catalogRevision, showToast]);

  async function handleRemove(productId) {
    if (actionLoadingId) return;
    wishlistRequestRef.current += 1;
    setActionLoadingId(productId);
    try {
      const res = await fetch(`${WISHLIST_API}/remove/${productId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        redirectExpiredSession();
        return;
      }
      const data = await res.json();
      if (res.ok) {
        setItems(data.items || []);
        notifyCountsUpdated({
          wishlistCount: typeof data.count === "number" ? data.count : (data.items || []).length,
        });
        showToast("Removed from wishlist");
      } else {
        showToast(data.message || "Could not remove item");
        loadWishlist({ fresh: true });
      }
    } catch {
      showToast("Error removing item");
      loadWishlist({ fresh: true });
    } finally {
      setActionLoadingId(null);
    }
  }

  async function handleMoveToCart(productId) {
    if (actionLoadingId) return;
    wishlistRequestRef.current += 1;
    setActionLoadingId(productId);
    try {
      const res = await fetch(`${WISHLIST_API}/move-to-cart/${productId}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        redirectExpiredSession();
        return;
      }
      const data = await res.json();
      if (res.ok) {
        setItems((prev) => prev.filter((p) => p._id !== productId));
        notifyCountsUpdated({
          wishlistCount: typeof data.count === "number" ? data.count : undefined,
          refreshWishlist: typeof data.count !== "number",
          refreshCart: true,
        });
        showToast("Moved to cart!");
      } else {
        showToast(data.message || "Failed to move item to cart");
        loadWishlist({ fresh: true });
      }
    } catch {
      showToast("Error moving item to cart");
      loadWishlist({ fresh: true });
    } finally {
      setActionLoadingId(null);
    }
  }

  async function handleMoveAllToCart() {
    if (isMovingAll || !inStockCount) return;
    wishlistRequestRef.current += 1;
    setIsMovingAll(true);
    try {
      const res = await fetch(`${WISHLIST_API}/move-all-to-cart`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        redirectExpiredSession();
        return;
      }
      const data = await res.json();
      if (res.ok) {
        setItems(data.items || []);
        notifyCountsUpdated({
          wishlistCount: typeof data.count === "number" ? data.count : (data.items || []).length,
          refreshCart: true,
        });
        showToast(data.message || "Moved all available plants to cart!");
      } else {
        showToast(data.message || "Could not move all items to cart");
        loadWishlist({ fresh: true });
      }
    } catch {
      showToast("Error moving items to cart");
      loadWishlist({ fresh: true });
    } finally {
      setIsMovingAll(false);
    }
  }

  async function handleConfirmClearWishlist() {
    if (isClearingAll) return;
    wishlistRequestRef.current += 1;
    setIsClearingAll(true);
    try {
      const res = await fetch(`${WISHLIST_API}/clear`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        redirectExpiredSession();
        return;
      }
      if (res.ok) {
        setItems([]);
        notifyCountsUpdated({ wishlistCount: 0 });
        setShowClearModal(false);
        showToast("Wishlist has been cleared");
      } else {
        const data = await res.json();
        showToast(data.message || "Could not clear wishlist");
        loadWishlist({ fresh: true });
      }
    } catch {
      showToast("Error clearing wishlist");
      loadWishlist({ fresh: true });
    } finally {
      setIsClearingAll(false);
    }
  }

  const { inStockCount, totalValue, totalSavings } = useMemo(() => {
    let inStock = 0;
    let valuePaise = 0;
    let savingsPaise = 0;
    for (const p of items) {
      if (p.stock > 0) inStock += 1;
      const finalPricePaise = Math.round(getResolvedWishlistPrice(p) * 100);
      const originalPricePaise = Math.round((p.price ?? 0) * 100);
      valuePaise += finalPricePaise;
      if (finalPricePaise < originalPricePaise) {
        savingsPaise += originalPricePaise - finalPricePaise;
      }
    }
    return {
      inStockCount: inStock,
      totalValue: valuePaise / 100,
      totalSavings: savingsPaise / 100,
    };
  }, [items]);

  if (token && loading) {
    return (
      <div className="gl-wishlist-page">
        <Header activeNav="wishlist" />
        <div className="gl-wishlist-main">
          <div className="gl-wishlist-header">
            <div className="gl-wishlist-breadcrumbs">
              <span className="gl-wishlist-bc-item">Home</span>
              <span className="gl-wishlist-bc-sep">/</span>
              <span className="gl-wishlist-bc-current">Wishlist</span>
            </div>
            <h1 className="gl-wishlist-title">My Wishlist</h1>
            <p className="gl-wishlist-subtitle">Loading your wishlist...</p>
          </div>
          <div className="gl-wishlist-skeleton-grid">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="gl-wishlist-skeleton-card">
                <div className="gl-wishlist-skeleton-img" />
                <div className="gl-wishlist-skeleton-body">
                  <div className="gl-wishlist-skeleton-line short" />
                  <div className="gl-wishlist-skeleton-line medium" />
                  <div className="gl-wishlist-skeleton-line price" />
                  <div className="gl-wishlist-skeleton-btn" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!token) {
    return (
      <div className="gl-wishlist-page">
        <Header activeNav="wishlist" />
        <div className="gl-wishlist-main">
          <div className="gl-wishlist-breadcrumbs">
            <a href="/" className="gl-wishlist-bc-link">Home</a>
            <span className="gl-wishlist-bc-sep">/</span>
            <span className="gl-wishlist-bc-current">Wishlist</span>
          </div>
          <div className="gl-wishlist-guest-card">
            <div className="gl-wishlist-guest-icon-wrap">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
              </svg>
            </div>
            <h2 className="gl-wishlist-guest-title">Save Your Favorites</h2>
            <p className="gl-wishlist-guest-desc">
              Sign in to save products to your wishlist.
            </p>
            <div className="gl-wishlist-guest-actions">
              <a href="/login" className="gl-wishlist-primary-btn">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ width: "16px", height: "16px" }}
                  aria-hidden="true"
                >
                  <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
                  <polyline points="10 17 15 12 10 7" />
                  <line x1="15" y1="12" x2="3" y2="12" />
                </svg>
                <span>Sign In to Continue</span>
              </a>
              <a href="/register" className="gl-wishlist-secondary-btn">
                Create Free Account
              </a>
              <a href="/shop" className="gl-wishlist-ghost-btn">
                Browse Products
              </a>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="gl-wishlist-page">
      <Header activeNav="wishlist" />

      <main className="gl-wishlist-main">
        <div className="gl-wishlist-breadcrumbs">
          <a href="/" className="gl-wishlist-bc-link">Home</a>
          <span className="gl-wishlist-bc-sep">/</span>
          <a href="/shop" className="gl-wishlist-bc-link">Shop</a>
          <span className="gl-wishlist-bc-sep">/</span>
          <span className="gl-wishlist-bc-current">My Wishlist</span>
        </div>

        <div className="gl-wishlist-header-row">
          <div>
            <div className="gl-wishlist-title-wrap">
              <h1 className="gl-wishlist-title">My Wishlist</h1>
              <span className="gl-wishlist-count-badge">
                {items.length} {items.length === 1 ? "item" : "items"}
              </span>
            </div>
            <p className="gl-wishlist-subtitle">
              Your saved products are here.
            </p>
          </div>

          {items.length > 0 && (
            <div className="gl-wishlist-header-actions">
              <button
                type="button"
                onClick={handleMoveAllToCart}
                disabled={isMovingAll || inStockCount === 0}
                className="gl-wishlist-move-all-btn"
                title={inStockCount === 0 ? "No items in stock to move" : "Move all available plants to cart"}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ width: "16px", height: "16px" }}
                  aria-hidden="true"
                >
                  <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
                  <line x1="3" y1="6" x2="21" y2="6" />
                  <path d="M16 10a4 4 0 0 1-8 0" />
                </svg>
                <span>{isMovingAll ? "Moving All..." : `Move All In-Stock (${inStockCount})`}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowClearModal(true)}
                disabled={isClearingAll}
                className="gl-wishlist-clear-btn"
                title="Clear all saved items"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ width: "15px", height: "15px" }}
                  aria-hidden="true"
                >
                  <polyline points="3 6 5 6 21 6" />
                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                </svg>
                <span>Clear All</span>
              </button>
            </div>
          )}
        </div>

        {items.length > 0 && (
          <div className="gl-wishlist-stats-banner">
            <div className="gl-wishlist-stat-item">
              <span className="gl-wishlist-stat-label">Total Value</span>
              <span className="gl-wishlist-stat-val">{formatINR(totalValue)}</span>
            </div>
            {totalSavings > 0 && (
              <div className="gl-wishlist-stat-item">
                <span className="gl-wishlist-stat-label">Savings</span>
                <span className="gl-wishlist-stat-val savings">Save {formatINR(totalSavings)}</span>
              </div>
            )}
            <div className="gl-wishlist-stat-item">
              <span className="gl-wishlist-stat-label">Stock Status</span>
              <span className="gl-wishlist-stat-val stock">
                {inStockCount === items.length
                  ? "All items in stock"
                  : `${inStockCount} of ${items.length} items in stock`}
              </span>
            </div>
            <a href="/shop" className="gl-wishlist-browse-link">
              <span>Continue Shopping</span>
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ width: "14px", height: "14px" }}
                aria-hidden="true"
              >
                <line x1="5" y1="12" x2="19" y2="12" />
                <polyline points="12 5 19 12 12 19" />
              </svg>
            </a>
          </div>
        )}

        {items.length === 0 ? (
          <div className="gl-wishlist-empty-card">
            <div className="gl-wishlist-empty-icon-wrap">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
              </svg>
            </div>
            <h2 className="gl-wishlist-empty-title">Your Wishlist is Empty</h2>
            <p className="gl-wishlist-empty-desc">
              You haven&rsquo;t saved anything yet. Browse the shop and select the heart icon to save an item.
            </p>
            <div className="gl-wishlist-empty-actions">
              <a href="/shop" className="gl-wishlist-primary-btn">
                <span>Browse Products</span>
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ width: "16px", height: "16px" }}
                  aria-hidden="true"
                >
                  <line x1="5" y1="12" x2="19" y2="12" />
                  <polyline points="12 5 19 12 12 19" />
                </svg>
              </a>
            </div>

            {categories.length > 0 && (
              <div className="gl-wishlist-empty-cats">
                <span className="gl-wishlist-empty-cat-label">Explore by category:</span>
                <div className="gl-wishlist-cat-pills">
                  {categories.map((cat) => (
                    <a
                      key={cat._id}
                      href={`/shop?category=${encodeURIComponent(cat._id)}`}
                      className="gl-wishlist-cat-pill"
                    >
                      {cat.name}
                    </a>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="gl-wishlist-grid">
            {items.map((p) => {
              const finalPrice = getResolvedWishlistPrice(p);
              const hasDiscount = finalPrice < p.price;
              const discountPercent = hasDiscount && p.price > 0
                ? Math.round(((p.price - finalPrice) / p.price) * 100)
                : 0;
              const img =
                p.images && p.images[0]
                  ? p.images[0]
                  : DEFAULT_PRODUCT_IMAGE;
              const isActionLoading = actionLoadingId === p._id;

              return (
                <article key={p._id} className="gl-wishlist-card">
                  <div
                    className="gl-wishlist-img-wrap"
                    onClick={() => navigateTo(`/product/${p._id}`)}
                  >
                    <img
                      src={img}
                      alt={p.name}
                      className="gl-wishlist-img"
                      loading="lazy"
                      decoding="async"
                      onError={(e) => {
                        e.currentTarget.onerror = null;
                        e.currentTarget.src = DEFAULT_PRODUCT_IMAGE;
                      }}
                    />

                    <div className="gl-wishlist-badge-stack">
                      {hasDiscount && (
                        <span className="gl-wishlist-badge-discount">
                          -{discountPercent}%
                        </span>
                      )}
                      {p.stock <= 0 && (
                        <span className="gl-wishlist-badge-stock out">
                          Sold Out
                        </span>
                      )}
                      {p.stock > 0 && p.stock <= 3 && (
                        <span className="gl-wishlist-badge-stock low">
                          Only {p.stock} Left
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRemove(p._id);
                      }}
                      className="gl-wishlist-remove-btn"
                      title="Remove from wishlist"
                      disabled={isActionLoading}
                      aria-label={`Remove ${p.name} from wishlist`}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <line x1="18" y1="6" x2="6" y2="18" />
                        <line x1="6" y1="6" x2="18" y2="18" />
                      </svg>
                    </button>
                  </div>

                  <div className="gl-wishlist-body">
                    <span className="gl-wishlist-cat">
                      {p.category?.name || "Product"}
                    </span>

                    <h3
                      className="gl-wishlist-name"
                      onClick={() => navigateTo(`/product/${p._id}`)}
                    >
                      {p.name}
                    </h3>

                    {p.activeOffer && (
                      <div style={{ display: "inline-flex", alignItems: "center", gap: "4px", background: "#fef3c7", color: "#92400e", fontSize: "0.72rem", fontWeight: 700, padding: "2px 7px", borderRadius: "6px", marginBottom: "6px", border: "1px dashed #f59e0b" }}>
                        <span>Offer: {p.activeOffer.title} ({p.activeOffer.discountPercentage}% OFF)</span>
                      </div>
                    )}

                    <div className="gl-wishlist-price-wrap">
                      <span className="gl-wishlist-price">
                        {formatINR(finalPrice)}
                      </span>
                      {hasDiscount && (
                        <>
                          <span className="gl-wishlist-original">
                            {formatINR(p.price)}
                          </span>
                          <span className="gl-wishlist-save-chip">
                            Save {formatINR((Math.round((p.price ?? 0) * 100) - Math.round(finalPrice * 100)) / 100)}
                          </span>
                        </>
                      )}
                    </div>

                    <div className="gl-wishlist-stock-row">
                      <span
                        className={`gl-wishlist-stock-indicator ${
                          p.stock > 0 ? "in-stock" : "out-stock"
                        }`}
                      />
                      <span
                        className={`gl-wishlist-stock-text ${
                          p.stock > 0 ? "in-stock" : "out-stock"
                        }`}
                      >
                        {p.stock > 0
                          ? `In Stock (${p.stock} available)`
                          : "Temporarily Sold Out"}
                      </span>
                    </div>

                    <div className="gl-wishlist-card-actions">
                      <button
                        type="button"
                        disabled={p.stock <= 0 || isActionLoading}
                        onClick={() => handleMoveToCart(p._id)}
                        className="gl-wishlist-move-btn"
                      >
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          style={{ width: "15px", height: "15px" }}
                          aria-hidden="true"
                        >
                          <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
                          <line x1="3" y1="6" x2="21" y2="6" />
                          <path d="M16 10a4 4 0 0 1-8 0" />
                        </svg>
                        <span>
                          {isActionLoading
                            ? "Updating..."
                            : p.stock > 0
                            ? "Move to Cart"
                            : "Sold Out"}
                        </span>
                      </button>

                      <a
                        href={`/product/${p._id}`}
                        className="gl-wishlist-view-btn"
                        title="View plant details"
                      >
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          style={{ width: "14px", height: "14px" }}
                          aria-hidden="true"
                        >
                          <circle cx="11" cy="11" r="8" />
                          <line x1="21" y1="21" x2="16.65" y2="16.65" />
                        </svg>
                        <span>View</span>
                      </a>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

      </main>

      <Modal
        isOpen={showClearModal}
        onClose={() => setShowClearModal(false)}
        title="Clear Wishlist?"
        subtitle="Remove all items from your wishlist? This cannot be undone."
        type="warning"
        confirmText={isClearingAll ? "Clearing..." : "Yes, Clear Wishlist"}
        cancelText="Keep My Saved Items"
        onConfirm={handleConfirmClearWishlist}
        isLoading={isClearingAll}
      />

      {toastMessage && (
        <div className="gl-shop-toast">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ width: "16px", height: "16px" }}
            aria-hidden="true"
          >
            <polyline points="20 6 9 17 4 12" />
          </svg>
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
