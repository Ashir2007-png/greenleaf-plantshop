import { useEffect, useState, useCallback, useMemo } from "react";
import "./Wishlist.css";
import Header from "../../components/common/Header.jsx";
import Modal from "../../components/common/Modal.jsx";
import { WISHLIST_API } from "../../config/api.js";
import { notifyCountsUpdated } from "../../utils/cachedFetch.js";

export default function Wishlist() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [isClearingAll, setIsClearingAll] = useState(false);
  const [isMovingAll, setIsMovingAll] = useState(false);
  const [showClearModal, setShowClearModal] = useState(false);
  const [toastMessage, setToastMessage] = useState("");

  const token =
    localStorage.getItem("greenleafToken") ||
    sessionStorage.getItem("greenleafToken") ||
    localStorage.getItem("token") ||
    sessionStorage.getItem("token");

  const showToast = useCallback((msg) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage("");
    }, 2800);
  }, []);

  const loadWishlist = useCallback(async () => {
    if (!token) {
      setLoading(false);
      return;
    }
    try {
      const res = await fetch(WISHLIST_API, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setItems(data.items || []);
      }
    } catch {
      showToast("Unable to fetch wishlist");
    } finally {
      setLoading(false);
    }
  }, [token, showToast]);

  useEffect(() => {
    loadWishlist();
  }, [loadWishlist]);

  async function handleRemove(productId) {
    if (actionLoadingId) return;
    setActionLoadingId(productId);
    try {
      const res = await fetch(`${WISHLIST_API}/remove/${productId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.ok) {
        setItems(data.items || []);
        notifyCountsUpdated({
          wishlistCount: typeof data.count === "number" ? data.count : (data.items || []).length,
        });
        showToast("Specimen removed from Wishlist");
      } else {
        showToast(data.message || "Could not remove item");
      }
    } catch {
      showToast("Error removing item");
    } finally {
      setActionLoadingId(null);
    }
  }

  async function handleMoveToCart(productId) {
    if (actionLoadingId) return;
    setActionLoadingId(productId);
    try {
      const res = await fetch(`${WISHLIST_API}/move-to-cart/${productId}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.ok) {
        setItems((prev) => prev.filter((p) => p._id !== productId));
        notifyCountsUpdated({
          wishlistCount: typeof data.count === "number" ? data.count : undefined,
          refreshWishlist: typeof data.count !== "number",
          refreshCart: true,
        });
        showToast("Moved specimen to Botanical Cart!");
      } else {
        showToast(data.message || "Failed to move item to cart");
      }
    } catch {
      showToast("Error moving item to cart");
    } finally {
      setActionLoadingId(null);
    }
  }

  async function handleMoveAllToCart() {
    if (isMovingAll || !inStockCount) return;
    setIsMovingAll(true);
    try {
      const res = await fetch(`${WISHLIST_API}/move-all-to-cart`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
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
      }
    } catch {
      showToast("Error moving items to cart");
    } finally {
      setIsMovingAll(false);
    }
  }

  async function handleConfirmClearWishlist() {
    if (isClearingAll) return;
    setIsClearingAll(true);
    try {
      const res = await fetch(`${WISHLIST_API}/clear`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setItems([]);
        notifyCountsUpdated({ wishlistCount: 0 });
        setShowClearModal(false);
        showToast("Wishlist has been cleared");
      } else {
        const data = await res.json();
        showToast(data.message || "Could not clear wishlist");
      }
    } catch {
      showToast("Error clearing wishlist");
    } finally {
      setIsClearingAll(false);
    }
  }

  const { inStockCount, totalValue, totalSavings } = useMemo(() => {
    let inStock = 0;
    let value = 0;
    let savings = 0;
    for (const p of items) {
      if (p.stock > 0) inStock += 1;
      const finalPrice = p.discountPrice || p.price;
      value += finalPrice;
      if (p.discountPrice && p.discountPrice < p.price) {
        savings += p.price - p.discountPrice;
      }
    }
    return { inStockCount: inStock, totalValue: value, totalSavings: savings };
  }, [items]);

  if (loading) {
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
            <h1 className="gl-wishlist-title">My Botanical Wishlist</h1>
            <p className="gl-wishlist-subtitle">Curating your saved living sanctuary...</p>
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
            <h2 className="gl-wishlist-guest-title">Save Your Favorite Botanicals</h2>
            <p className="gl-wishlist-guest-desc">
              Sign in to your GreenLeaf account to curate your personal plant sanctuary, sync your saved specimens across devices, and receive seasonal care reminders.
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
                Explore Botanical Catalog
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
              <h1 className="gl-wishlist-title">My Botanical Wishlist</h1>
              <span className="gl-wishlist-count-badge">
                {items.length} {items.length === 1 ? "Specimen" : "Specimens"}
              </span>
            </div>
            <p className="gl-wishlist-subtitle">
              Saved living houseplants and organic nursery selections curated for your sanctuary.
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
                title="Clear all saved specimens"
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
              <span className="gl-wishlist-stat-label">Total Curated Value</span>
              <span className="gl-wishlist-stat-val">₹{totalValue.toLocaleString()}</span>
            </div>
            {totalSavings > 0 && (
              <div className="gl-wishlist-stat-item">
                <span className="gl-wishlist-stat-label">Catalog Savings</span>
                <span className="gl-wishlist-stat-val savings">Save ₹{totalSavings.toLocaleString()}</span>
              </div>
            )}
            <div className="gl-wishlist-stat-item">
              <span className="gl-wishlist-stat-label">Stock Status</span>
              <span className="gl-wishlist-stat-val stock">
                {inStockCount === items.length
                  ? "All specimens in stock"
                  : `${inStockCount} of ${items.length} specimens ready to ship`}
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
            <h2 className="gl-wishlist-empty-title">Your Botanical Sanctuary is Empty</h2>
            <p className="gl-wishlist-empty-desc">
              You haven&rsquo;t saved any living houseplants yet. Browse our hand-picked nursery collection and tap the heart icon on any specimen to curate your personal wish list.
            </p>
            <div className="gl-wishlist-empty-actions">
              <a href="/shop" className="gl-wishlist-primary-btn">
                <span>Explore Plant Catalog</span>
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

            <div className="gl-wishlist-empty-cats">
              <span className="gl-wishlist-empty-cat-label">Explore by category:</span>
              <div className="gl-wishlist-cat-pills">
                <a href="/shop?category=6afc33c5a24983b2fed0eb8c" className="gl-wishlist-cat-pill">
                  Indoor Plants
                </a>
                <a href="/shop?category=6afc33c5a24983b2fed0eb8d" className="gl-wishlist-cat-pill">
                  Outdoor Plants
                </a>
                <a href="/shop?category=6afc33c5a24983b2fed0eb8e" className="gl-wishlist-cat-pill">
                  Succulents &amp; Cacti
                </a>
                <a href="/shop?category=6afc33c5a24983b2fed0eb8f" className="gl-wishlist-cat-pill">
                  Pots &amp; Planters
                </a>
              </div>
            </div>
          </div>
        ) : (
          <div className="gl-wishlist-grid">
            {items.map((p) => {
              const finalPrice = p.discountPrice || p.price;
              const hasDiscount = p.discountPrice && p.discountPrice < p.price;
              const discountPercent = hasDiscount
                ? Math.round(((p.price - p.discountPrice) / p.price) * 100)
                : 0;
              const img =
                p.images && p.images[0]
                  ? p.images[0]
                  : "/catalog/products/monstera-deliciosa.jpg";
              const isActionLoading = actionLoadingId === p._id;

              return (
                <article key={p._id} className="gl-wishlist-card">
                  <div
                    className="gl-wishlist-img-wrap"
                    onClick={() => (window.location.href = `/product/${p._id}`)}
                  >
                    <img
                      src={img}
                      alt={p.name}
                      className="gl-wishlist-img"
                      loading="lazy"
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
                      {p.category?.name || "Botanical Specimen"}
                    </span>

                    <h3
                      className="gl-wishlist-name"
                      onClick={() => (window.location.href = `/product/${p._id}`)}
                    >
                      {p.name}
                    </h3>

                    <div className="gl-wishlist-price-wrap">
                      <span className="gl-wishlist-price">
                        ₹{finalPrice.toLocaleString()}
                      </span>
                      {hasDiscount && (
                        <>
                          <span className="gl-wishlist-original">
                            ₹{p.price.toLocaleString()}
                          </span>
                          <span className="gl-wishlist-save-chip">
                            Save ₹{(p.price - p.discountPrice).toLocaleString()}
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

        <section className="gl-wishlist-perks-section">
          <div className="gl-wishlist-perk-card">
            <div className="gl-wishlist-perk-icon">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="1" y="3" width="15" height="13" />
                <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
                <circle cx="5.5" cy="18.5" r="2.5" />
                <circle cx="18.5" cy="18.5" r="2.5" />
              </svg>
            </div>
            <div>
              <h4 className="gl-wishlist-perk-title">Eco-Safe Plant Transit</h4>
              <p className="gl-wishlist-perk-desc">
                Insulated, climate-controlled packaging keeps roots moist and leaves pristine on arrival.
              </p>
            </div>
          </div>

          <div className="gl-wishlist-perk-card">
            <div className="gl-wishlist-perk-icon">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
              </svg>
            </div>
            <div>
              <h4 className="gl-wishlist-perk-title">30-Day Living Guarantee</h4>
              <p className="gl-wishlist-perk-desc">
                If your plant displays stress or struggles to adjust, we provide a free replacement or refund.
              </p>
            </div>
          </div>

          <div className="gl-wishlist-perk-card">
            <div className="gl-wishlist-perk-icon">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              </svg>
            </div>
            <div>
              <h4 className="gl-wishlist-perk-title">Direct Horticultural Advice</h4>
              <p className="gl-wishlist-perk-desc">
                Free guidance on repotting, sunlight, and humidity from our greenhouse botanists anytime.
              </p>
            </div>
          </div>
        </section>
      </main>

      <Modal
        isOpen={showClearModal}
        onClose={() => setShowClearModal(false)}
        title="Clear Wishlist?"
        subtitle="Are you sure you want to remove all saved botanical specimens from your wishlist? This action cannot be undone."
        type="warning"
        confirmText={isClearingAll ? "Clearing..." : "Yes, Clear Wishlist"}
        cancelText="Keep My Saved Plants"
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
