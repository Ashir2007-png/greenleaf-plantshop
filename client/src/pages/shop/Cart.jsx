import { useEffect, useState, useCallback, useRef } from "react";
import "./Cart.css";
import Header from "../../components/common/Header.jsx";
import Modal from "../../components/common/Modal.jsx";
import { CART_API, WISHLIST_API } from "../../config/api.js";
import { notifyCountsUpdated } from "../../utils/cachedFetch.js";
import { formatINR } from "../../utils/orders.js";

function redirectExpiredSession() {
  localStorage.removeItem("greenleafToken");
  sessionStorage.removeItem("greenleafToken");
  localStorage.removeItem("token");
  sessionStorage.removeItem("token");
  localStorage.removeItem("greenleafUser");
  sessionStorage.removeItem("greenleafUser");
  window.location.replace("/login");
}

export default function Cart() {
  const [cartData, setCartData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [actionLoading, setActionLoading] = useState(false);
  const [actionItemId, setActionItemId] = useState(null);
  const [showClearModal, setShowClearModal] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [toastMessage, setToastMessage] = useState("");
  const toastTimerRef = useRef(null);

  const token =
    localStorage.getItem("greenleafToken") ||
    sessionStorage.getItem("greenleafToken") ||
    localStorage.getItem("token") ||
    sessionStorage.getItem("token");

  const showToast = useCallback((msg) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToastMessage("");
    }, 2800);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const loadCart = useCallback(async () => {
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError("");
    try {
      const res = await fetch(CART_API, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        redirectExpiredSession();
        return;
      }
      const data = await res.json().catch(() => null);
      if (res.ok && data) {
        setCartData(data);
        notifyCountsUpdated({ cartCount: data.itemsCount ?? 0 });
      } else {
        setLoadError(data?.message || "Unable to fetch botanical cart");
      }
    } catch {
      setLoadError("Unable to fetch botanical cart. Please check your connection.");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadCart();
  }, [loadCart]);

  async function handleUpdateQuantity(productId, newQty) {
    if (newQty < 1 || actionLoading) return;
    const targetItem = (cartData?.items || []).find((item) => {
      const pId = item.product?._id || item.product;
      return String(pId) === String(productId);
    });
    if (!targetItem || !targetItem.product || targetItem.isAvailable === false) {
      showToast("This botanical specimen is currently unavailable");
      return;
    }
    const currentStock = targetItem.product.stock;
    if (typeof currentStock !== "number" || currentStock <= 0) {
      showToast("This botanical specimen is currently out of stock");
      return;
    }
    if (newQty > currentStock) {
      showToast(`Only ${currentStock} unit${currentStock === 1 ? "" : "s"} available in stock`);
      return;
    }
    if (newQty > 10) {
      showToast("Maximum 10 units per plant specimen");
      return;
    }
    setActionLoading(true);
    setActionItemId(productId);
    try {
      const res = await fetch(`${CART_API}/item/${productId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ quantity: newQty }),
      });
      if (res.status === 401) {
        redirectExpiredSession();
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setCartData(data);
        notifyCountsUpdated({ cartCount: data.itemsCount ?? 0, refreshCart: true });
      } else {
        showToast(data.message || "Could not update quantity");
      }
    } catch {
      showToast("Error updating cart quantity");
    } finally {
      setActionLoading(false);
      setActionItemId(null);
    }
  }

  async function handleRemoveItem(productId) {
    if (actionLoading) return;
    setActionLoading(true);
    setActionItemId(productId);
    try {
      const res = await fetch(`${CART_API}/item/${productId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        redirectExpiredSession();
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setCartData(data);
        notifyCountsUpdated({ cartCount: data.itemsCount ?? 0, refreshCart: true });
        showToast("Specimen removed from cart");
      } else {
        showToast(data.message || "Error removing item");
      }
    } catch {
      showToast("Error removing item");
    } finally {
      setActionLoading(false);
      setActionItemId(null);
    }
  }

  async function handleMoveToWishlist(productId) {
    if (actionLoading) return;
    setActionLoading(true);
    setActionItemId(productId);
    try {
      const wRes = await fetch(WISHLIST_API, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ productId }),
      });
      if (wRes.status === 401) {
        redirectExpiredSession();
        return;
      }
      const wData = await wRes.json().catch(() => ({}));
      if (!wRes.ok) {
        showToast(wData.message || "Could not save to wishlist");
        return;
      }

      const cRes = await fetch(`${CART_API}/item/${productId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (cRes.status === 401) {
        redirectExpiredSession();
        return;
      }
      const cData = await cRes.json().catch(() => ({}));
      if (cRes.ok) {
        setCartData(cData);
        notifyCountsUpdated({
          cartCount: cData.itemsCount ?? 0,
          ...(typeof wData.count === "number" ? { wishlistCount: wData.count } : { refreshWishlist: true }),
        });
        showToast("Saved to Wishlist and removed from cart");
      } else {
        showToast(cData.message || "Saved to Wishlist, but could not remove from cart");
      }
    } catch {
      showToast("Error saving to wishlist");
    } finally {
      setActionLoading(false);
      setActionItemId(null);
    }
  }

  async function handleConfirmClearCart() {
    if (isClearing) return;
    setIsClearing(true);
    try {
      const res = await fetch(`${CART_API}/clear`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        redirectExpiredSession();
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setCartData(data);
        notifyCountsUpdated({ cartCount: 0, refreshCart: true });
        setShowClearModal(false);
        showToast("Botanical cart emptied");
      } else {
        showToast(data.message || "Error clearing cart");
      }
    } catch {
      showToast("Error emptying cart");
    } finally {
      setIsClearing(false);
    }
  }

  const items = cartData?.items || [];
  const outOfStockItems = items.filter((item) => {
    const prod = item.product;
    return !prod || typeof prod.stock !== "number" || prod.stock <= 0 || item.isAvailable === false;
  });
  const overStockItems = items.filter((item) => {
    const prod = item.product;
    return prod && typeof prod.stock === "number" && prod.stock > 0 && item.quantity > prod.stock;
  });
  const outOfStockIssues = cartData?.outOfStockIssues || [];
  const hasIssues = outOfStockIssues.length > 0 || outOfStockItems.length > 0 || overStockItems.length > 0;
  const isCartEmpty = items.length === 0;

  async function handleCheckout() {
    if (!token || !cartData || !cartData.items || cartData.items.length === 0) return;
    if (hasIssues) {
      if (outOfStockItems.length > 0) {
        showToast("Please remove or move sold-out specimens to wishlist before checkout");
      } else if (overStockItems.length > 0) {
        showToast("Some item quantities exceed available stock. Adjust quantity to proceed.");
      } else {
        showToast("Please resolve cart stock issues before checkout");
      }
      return;
    }
    setActionLoading(true);
    try {
      const res = await fetch(`${CART_API}/validate-checkout`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.isValid) {
        showToast((data && data.message) || "Some items in your cart are no longer available");
        if (data && Array.isArray(data.items)) {
          setCartData(data);
        } else {
          await loadCart();
        }
      } else {
        window.location.assign("/checkout");
      }
    } catch {
      showToast("Error validating checkout");
    } finally {
      setActionLoading(false);
    }
  }

  const subtotal = cartData?.subtotal || 0;
  const shippingFee = cartData?.shippingFee ?? (cartData?.shipping ?? 0);
  const taxAmount = cartData?.tax ?? 0;
  const total = cartData?.total || 0;
  const freeShippingThreshold = cartData?.freeShippingThreshold || 999;
  const freeShippingProgress = Math.min(
    100,
    Math.round((subtotal / freeShippingThreshold) * 100)
  );
  const remainingForFree = Math.max(0, freeShippingThreshold - subtotal);
  let totalSavings = 0;
  for (const item of items) {
    const prod = item.product;
    if (prod?.discountPrice && prod.discountPrice > 0 && prod.discountPrice < prod.price) {
      totalSavings += (prod.price - prod.discountPrice) * item.quantity;
    }
  }

  if (loading) {
    return (
      <div className="gl-cart-page">
        <Header activeNav="cart" />
        <div className="gl-cart-main">
          <div className="gl-cart-breadcrumbs">
            <span className="gl-cart-bc-item">Home</span>
            <span className="gl-cart-bc-sep">/</span>
            <span className="gl-cart-bc-current">Cart</span>
          </div>
          <div className="gl-cart-heading-wrap">
            <h1 className="gl-cart-title">My Botanical Cart</h1>
            <p className="gl-cart-subtitle">Reviewing your living plants...</p>
          </div>
          <div className="gl-cart-skeleton-layout">
            <div className="gl-cart-skeleton-card">
              {[1, 2, 3].map((n) => (
                <div key={n} className="gl-cart-skeleton-row">
                  <div className="gl-cart-skeleton-thumb" />
                  <div className="gl-cart-skeleton-info">
                    <div className="gl-cart-skeleton-line short" />
                    <div className="gl-cart-skeleton-line medium" />
                    <div className="gl-cart-skeleton-line price" />
                  </div>
                  <div className="gl-cart-skeleton-actions" />
                </div>
              ))}
            </div>
            <div className="gl-cart-skeleton-summary" />
          </div>
        </div>
      </div>
    );
  }

  if (!token) {
    return (
      <div className="gl-cart-page">
        <Header activeNav="cart" />
        <div className="gl-cart-main">
          <div className="gl-cart-breadcrumbs">
            <a href="/" className="gl-cart-bc-link">Home</a>
            <span className="gl-cart-bc-sep">/</span>
            <span className="gl-cart-bc-current">Cart</span>
          </div>
          <div className="gl-cart-guest-card">
            <div className="gl-cart-guest-icon-wrap">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
                <line x1="3" y1="6" x2="21" y2="6" />
                <path d="M16 10a4 4 0 0 1-8 0" />
              </svg>
            </div>
            <h2 className="gl-cart-guest-title">Sign In to View Your Cart</h2>
            <p className="gl-cart-guest-desc">
              Sign in to your GreenLeaf account to retrieve your reserved botanical specimens, complete checkout, and organize delivery to your sanctuary.
            </p>
            <div className="gl-cart-guest-actions">
              <a href="/login" className="gl-cart-primary-btn">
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
              <a href="/register" className="gl-cart-secondary-btn">
                Create Free Account
              </a>
              <a href="/shop" className="gl-cart-ghost-btn">
                Browse Plant Catalog
              </a>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="gl-cart-page">
      <Header activeNav="cart" />

      <main className="gl-cart-main">
        <div className="gl-cart-breadcrumbs">
          <a href="/" className="gl-cart-bc-link">Home</a>
          <span className="gl-cart-bc-sep">/</span>
          <a href="/shop" className="gl-cart-bc-link">Shop</a>
          <span className="gl-cart-bc-sep">/</span>
          <span className="gl-cart-bc-current">Botanical Cart</span>
        </div>

        <div className="gl-cart-heading-wrap">
          <div>
            <div className="gl-cart-title-row">
              <h1 className="gl-cart-title">My Botanical Cart</h1>
              <span className="gl-cart-count-badge">
                {cartData?.itemsCount || 0} {cartData?.itemsCount === 1 ? "Plant" : "Plants"}
              </span>
            </div>
            <p className="gl-cart-subtitle">
              Carefully chosen houseplants and botanical accessories prepared for climate-safe packaging.
            </p>
          </div>

          {!isCartEmpty && (
            <div className="gl-cart-header-actions">
              <a href="/shop" className="gl-cart-continue-link">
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
                  <line x1="19" y1="12" x2="5" y2="12" />
                  <polyline points="12 19 5 12 12 5" />
                </svg>
                <span>Continue Shopping</span>
              </a>

              <button
                type="button"
                onClick={() => setShowClearModal(true)}
                className="gl-cart-clear-btn"
                disabled={actionLoading}
                title="Clear all plants from cart"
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
                  <polyline points="3 6 5 6 21 6" />
                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                </svg>
                <span>Empty Cart</span>
              </button>
            </div>
          )}
        </div>

        {hasIssues && (
          <div className="gl-cart-alert-bar">
            <div className="gl-cart-alert-icon">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
            </div>
            <div className="gl-cart-alert-text">
              <strong>Stock &amp; Availability Notice:</strong> One or more specimens in your cart have stock limitations or are sold out. Adjust your quantities below to unlock checkout.
            </div>
          </div>
        )}

        {loadError && !cartData ? (
          <div className="gl-cart-empty-card" role="alert">
            <h2 className="gl-cart-empty-title">Unable to Load Your Cart</h2>
            <p className="gl-cart-empty-desc">{loadError}</p>
            <div className="gl-cart-empty-actions">
              <button type="button" onClick={loadCart} className="gl-cart-primary-btn">
                Try Again
              </button>
              <a href="/shop" className="gl-cart-secondary-btn">
                Browse Plant Catalog
              </a>
            </div>
          </div>
        ) : isCartEmpty ? (
          <div className="gl-cart-empty-card">
            <div className="gl-cart-empty-icon-wrap">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
                <line x1="3" y1="6" x2="21" y2="6" />
                <path d="M16 10a4 4 0 0 1-8 0" />
              </svg>
            </div>
            <h2 className="gl-cart-empty-title">Your Botanical Cart is Empty</h2>
            <p className="gl-cart-empty-desc">
              You haven&rsquo;t selected any living foliage or botanical essentials yet. Explore our nursery greenhouse for lush air-purifiers, pet-friendly plants, and ceramic planters.
            </p>
            <div className="gl-cart-empty-actions">
              <a href="/shop" className="gl-cart-primary-btn">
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
              <a href="/wishlist" className="gl-cart-secondary-btn">
                View Saved Wishlist
              </a>
            </div>

            <div className="gl-cart-empty-cats">
              <span className="gl-cart-empty-cat-label">Explore popular collections:</span>
              <div className="gl-cart-cat-pills">
                <a href="/shop?category=6afc33c5a24983b2fed0eb8c" className="gl-cart-cat-pill">
                  Indoor Plants
                </a>
                <a href="/shop?category=6afc33c5a24983b2fed0eb8d" className="gl-cart-cat-pill">
                  Outdoor Plants
                </a>
                <a href="/shop?category=6afc33c5a24983b2fed0eb8e" className="gl-cart-cat-pill">
                  Succulents &amp; Cacti
                </a>
                <a href="/shop?category=6afc33c5a24983b2fed0eb8f" className="gl-cart-cat-pill">
                  Pots &amp; Planters
                </a>
              </div>
            </div>
          </div>
        ) : (
          <div className="gl-cart-layout">
            <div className="gl-cart-left-col">
              <div className="gl-cart-shipping-banner">
                <div className="gl-shipping-banner-text-row">
                  <span className="gl-shipping-banner-title">
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      style={{ width: "18px", height: "18px" }}
                      aria-hidden="true"
                    >
                      <rect x="1" y="3" width="15" height="13" />
                      <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
                      <circle cx="5.5" cy="18.5" r="2.5" />
                      <circle cx="18.5" cy="18.5" r="2.5" />
                    </svg>
                    <span>
                      {remainingForFree > 0
                        ? `Add ${formatINR(remainingForFree)} more to unlock FREE Express Courier!`
                        : "You unlocked FREE Botanical Express Shipping!"}
                    </span>
                  </span>
                  <span className="gl-shipping-progress-percent">
                    {freeShippingProgress}%
                  </span>
                </div>
                <div className="gl-shipping-progress-track">
                  <div
                    className="gl-shipping-progress-bar"
                    style={{ width: `${freeShippingProgress}%` }}
                  />
                </div>
              </div>

              <div className="gl-cart-items-card">
                <div className="gl-cart-card-header">
                  <span className="gl-cart-col-head plant">Botanical Specimen</span>
                  <span className="gl-cart-col-head qty">Quantity</span>
                  <span className="gl-cart-col-head total">Total</span>
                </div>

                {items.map((item) => {
                  const prod = item.product;
                  const itemId = prod?._id || item.product?._id || item.product || item._id;
                  const unitPrice =
                    typeof prod?.effectivePrice === "number"
                      ? prod.effectivePrice
                      : prod?.discountPrice && prod.discountPrice > 0 && prod.discountPrice < prod.price
                      ? prod.discountPrice
                      : prod?.price || 0;
                  const originalPrice = prod?.price || unitPrice;
                  const hasDiscount = originalPrice > unitPrice;
                  const lineTotal =
                    typeof item.itemTotal === "number" ? item.itemTotal : unitPrice * item.quantity;
                  const isOutOfStock = !prod || typeof prod.stock !== "number" || prod.stock <= 0 || item.isAvailable === false;
                  const exceedsStock = !isOutOfStock && prod && typeof prod.stock === "number" && item.quantity > prod.stock;
                  const img =
                    prod?.images && prod.images[0]
                      ? prod.images[0]
                      : "/catalog/products/monstera-deliciosa.jpg";
                  const isItemBusy = actionLoading && actionItemId === itemId;

                  return (
                    <article key={itemId} className={`gl-cart-item-row ${isOutOfStock ? "out-of-stock" : ""}`}>
                      <div
                        className="gl-cart-thumb-wrap"
                        onClick={() => prod?._id && (window.location.href = `/product/${prod._id}`)}
                      >
                        <img
                          src={img}
                          alt={prod?.name || "Plant Specimen"}
                          className="gl-cart-thumb-img"
                          onError={(e) => {
                            e.currentTarget.onerror = null;
                            e.currentTarget.src = "/catalog/products/monstera-deliciosa.jpg";
                          }}
                        />
                      </div>

                      <div className="gl-cart-item-info">
                        <span className="gl-cart-item-cat">
                          {prod?.category?.name || "Botanical Specimen"}
                        </span>
                        <a
                          href={prod?._id ? `/product/${prod._id}` : "#"}
                          className="gl-cart-item-name"
                        >
                          {prod?.name || "Unavailable Specimen"}
                        </a>

                        {prod?.activeOffer && (
                          <div style={{ display: "inline-flex", alignItems: "center", gap: "4px", background: "#fef3c7", color: "#92400e", fontSize: "0.75rem", fontWeight: 700, padding: "2px 8px", borderRadius: "6px", margin: "3px 0 6px", border: "1px dashed #f59e0b" }}>
                            <span>Offer: {prod.activeOffer.title} ({prod.activeOffer.discountPercentage}% OFF)</span>
                          </div>
                        )}

                        <div className="gl-cart-price-line">
                          <span className="gl-cart-unit-price">
                            {formatINR(unitPrice)} each
                          </span>
                          {hasDiscount && (
                            <span className="gl-cart-unit-original">
                              {formatINR(originalPrice)}
                            </span>
                          )}
                        </div>

                        {isOutOfStock ? (
                          <div className="gl-cart-warning-chip danger">
                            {item.isAvailable === false && prod?.stock > 0
                              ? "Currently unavailable. Remove from cart to checkout."
                              : "Currently sold out. Remove or move to wishlist to checkout."}
                          </div>
                        ) : exceedsStock ? (
                          <div className="gl-cart-warning-chip danger">
                            Only {prod?.stock} available in stock. Reduce quantity to proceed.
                          </div>
                        ) : item.validationMessage ? (
                          <div className="gl-cart-warning-chip">
                            {item.validationMessage}
                          </div>
                        ) : prod?.stock && prod.stock <= 5 ? (
                          <div className="gl-cart-stock-notice">
                            Only {prod.stock} left in stock
                          </div>
                        ) : null}

                        {exceedsStock && prod?.stock > 0 && (
                          <button
                            type="button"
                            className="gl-cart-quick-fix-btn"
                            onClick={() => handleUpdateQuantity(itemId, prod.stock)}
                            disabled={actionLoading}
                          >
                            Set to available stock ({prod.stock})
                          </button>
                        )}

                        <div className="gl-cart-item-sub-actions">
                          <button
                            type="button"
                            onClick={() => handleMoveToWishlist(itemId)}
                            disabled={actionLoading}
                            className="gl-cart-wishlist-action"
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
                              <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                            </svg>
                            <span>Save for Later</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => handleRemoveItem(itemId)}
                            disabled={actionLoading}
                            className="gl-cart-remove-action"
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
                              <polyline points="3 6 5 6 21 6" />
                              <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                            </svg>
                            <span>Remove</span>
                          </button>
                        </div>
                      </div>

                      <div className="gl-cart-qty-column">
                        <div className="gl-qty-control">
                          <button
                            type="button"
                            disabled={actionLoading || isOutOfStock || item.quantity <= 1}
                            onClick={() =>
                              handleUpdateQuantity(
                                itemId,
                                exceedsStock && prod?.stock > 0
                                  ? Math.min(item.quantity - 1, prod.stock, 10)
                                  : Math.min(item.quantity - 1, 10)
                              )
                            }
                            className="gl-qty-btn"
                            aria-label="Decrease quantity"
                          >
                            –
                          </button>
                          <span className="gl-qty-display">
                            {isItemBusy ? "…" : item.quantity}
                          </span>
                          <button
                            type="button"
                            disabled={
                              actionLoading ||
                              isOutOfStock ||
                              item.quantity >= Math.min(10, prod?.stock ?? 0)
                            }
                            onClick={() => {
                              if (prod && typeof prod.stock === "number" && item.quantity >= prod.stock) {
                                showToast(`Cannot add more than available stock (${prod.stock} available)`);
                                return;
                              }
                              handleUpdateQuantity(itemId, item.quantity + 1);
                            }}
                            className="gl-qty-btn"
                            aria-label="Increase quantity"
                            title={
                              isOutOfStock
                                ? "Item is out of stock"
                                : item.quantity >= (prod?.stock ?? 0)
                                ? "Maximum available stock reached"
                                : item.quantity >= 10
                                ? "Maximum 10 units allowed"
                                : "Increase quantity"
                            }
                          >
                            +
                          </button>
                        </div>
                      </div>

                      <div className="gl-cart-total-column">
                        <span className="gl-cart-line-total">
                          {formatINR(lineTotal)}
                        </span>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>

            <aside className="gl-cart-right-col">
              <div className="gl-cart-summary-card">
                <h2 className="gl-summary-title">Order Summary</h2>

                <div className="gl-summary-rows">
                  <div className="gl-summary-row">
                    <span>Botanical Subtotal ({cartData?.itemsCount || 0} items)</span>
                    <strong>{formatINR(subtotal)}</strong>
                  </div>

                  {totalSavings > 0 && (
                    <div className="gl-summary-row savings">
                      <span>Catalog Discounts</span>
                      <strong className="savings">-{formatINR(totalSavings)}</strong>
                    </div>
                  )}

                  <div className="gl-summary-row">
                    <span>Express Plant Courier</span>
                    <strong className={shippingFee === 0 ? "free-ship" : ""}>
                      {shippingFee === 0 ? "FREE" : formatINR(shippingFee)}
                    </strong>
                  </div>

                  <div className="gl-summary-row">
                    <span>Estimated Tax (5% GST)</span>
                    <strong>{formatINR(taxAmount)}</strong>
                  </div>

                  <div className="gl-summary-row">
                    <span>Moisture-Locked Eco Packaging</span>
                    <strong className="free-ship">Complimentary</strong>
                  </div>

                  <div className="gl-summary-row">
                    <span>30-Day Living Guarantee</span>
                    <strong className="free-ship">Included</strong>
                  </div>

                  <div className="gl-summary-total-row">
                    <div className="gl-total-label-wrap">
                      <span className="gl-total-label">Estimated Total</span>
                      <span className="gl-total-sublabel">Includes shipping &amp; 5% GST</span>
                    </div>
                    <span className="gl-total-price">{formatINR(total)}</span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isCartEmpty || hasIssues || actionLoading}
                  onClick={handleCheckout}
                  className="gl-checkout-btn"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    style={{ width: "18px", height: "18px" }}
                    aria-hidden="true"
                  >
                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                  </svg>
                  <span>
                    {actionLoading ? "Verifying Inventory..." : "Proceed to Secure Checkout"}
                  </span>
                </button>

                {hasIssues && (
                  <div className="gl-cart-checkout-blocker-alert">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ width: "16px", height: "16px", flexShrink: 0 }}>
                      <circle cx="12" cy="12" r="10" />
                      <line x1="12" y1="8" x2="12" y2="12" />
                      <line x1="12" y1="16" x2="12.01" y2="16" />
                    </svg>
                    <span>
                      {outOfStockItems.length > 0 && overStockItems.length > 0
                        ? "Checkout is disabled: remove sold-out items and reduce quantities exceeding stock."
                        : outOfStockItems.length > 0
                        ? "Checkout is disabled: remove sold-out specimens to proceed."
                        : "Checkout is disabled: reduce quantities to available nursery stock to proceed."}
                    </span>
                  </div>
                )}

                <div className="gl-cart-security-badge">
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    style={{ width: "16px", height: "16px", color: "#166534" }}
                    aria-hidden="true"
                  >
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  </svg>
                  <span>256-Bit SSL Encrypted Botanical Checkout</span>
                </div>
              </div>

              <div className="gl-cart-support-card">
                <div className="gl-support-card-item">
                  <div className="gl-support-icon">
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
                    <strong>30-Day Freshness Guarantee</strong>
                    <p>Free plant replacement if stressed on arrival.</p>
                  </div>
                </div>

                <div className="gl-support-card-item">
                  <div className="gl-support-icon">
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
                    <strong>Horticultural Care Advice</strong>
                    <p>Direct watering &amp; lighting guidance anytime.</p>
                  </div>
                </div>
              </div>
            </aside>
          </div>
        )}
      </main>

      <Modal
        isOpen={showClearModal}
        onClose={() => setShowClearModal(false)}
        title="Empty your botanical cart?"
        subtitle="Are you sure you want to remove all live plants from your cart? You can also save individual specimens to your wishlist for later."
        type="warning"
        confirmText={isClearing ? "Emptying..." : "Yes, Empty Cart"}
        cancelText="Keep My Plants"
        onConfirm={handleConfirmClearCart}
        isLoading={isClearing}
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
