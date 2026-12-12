import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import "./Cart.css";
import Header from "../../components/common/Header.jsx";
import Modal from "../../components/common/Modal.jsx";
import { CART_API, CATEGORIES_API, WISHLIST_API } from "../../config/api.js";
import { cachedFetch, invalidateClientCache, notifyCountsUpdated } from "../../utils/cachedFetch.js";
import { navigateTo } from "../../utils/navigation.js";
import { formatINR } from "../../utils/orders.js";
import { getCartSummaryAmounts } from "../../utils/cartSummary.js";
import useCatalogUpdates from "../../hooks/useCatalogUpdates.js";
import { clearAuthStorage, getAuthToken } from "../../utils/auth.js";
import { DEFAULT_PRODUCT_IMAGE } from "../../config/cloudinaryAssets.js";

function redirectExpiredSession() {
  clearAuthStorage();
  window.location.replace("/login");
}

export default function Cart() {
  const token = getAuthToken();
  const catalogRevision = useCatalogUpdates(Boolean(token));
  const [cartData, setCartData] = useState(null);
  const [categories, setCategories] = useState([]);
  const [rawSelectedProductIds, setSelectedProductIds] = useState(null);
  const [loading, setLoading] = useState(Boolean(token));
  const [loadError, setLoadError] = useState("");
  const [actionLoading, setActionLoading] = useState(false);
  const [actionItemId, setActionItemId] = useState(null);
  const [pendingQuantities, setPendingQuantities] = useState({});
  const [showClearModal, setShowClearModal] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [toastMessage, setToastMessage] = useState("");
  const toastTimerRef = useRef(null);
  const cartRequestRef = useRef(0);
  const qtyTimersRef = useRef({});
  const pendingQtyRef = useRef({});
  const inFlightCountRef = useRef(0);
  const inFlightQtyPromisesRef = useRef(new Map());
  const latestCartDataRef = useRef(null);
  const hasLoadedCartRef = useRef(false);

  const showToast = useCallback((msg) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToastMessage("");
    }, 2800);
  }, []);

  useEffect(() => {
    const timers = qtyTimersRef.current;
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      Object.values(timers).forEach((timerId) => clearTimeout(timerId));
    };
  }, []);

  const showEmptyCategories = Boolean(token && !loading && !loadError && cartData?.items?.length === 0);

  useEffect(() => {
    if (!showEmptyCategories) return;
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
  }, [showEmptyCategories, catalogRevision]);

  const loadCart = useCallback(async ({ background = false } = {}) => {
    if (!token) {
      setLoading(false);
      return;
    }
    const request = ++cartRequestRef.current;
    if (!background) {
      setLoading(true);
    } else {
      invalidateClientCache("/cart");
    }
    setLoadError("");
    try {
      const res = await cachedFetch(
        CART_API,
        { headers: { Authorization: `Bearer ${token}` } },
        4000
      );
      if (res.status === 401) {
        redirectExpiredSession();
        return;
      }
      const data = await res.json().catch(() => null);
      if (request !== cartRequestRef.current) return;
      if (res.ok && data) {
        hasLoadedCartRef.current = true;
        latestCartDataRef.current = data;
        setCartData(data);
        notifyCountsUpdated({ cartCount: data.itemsCount ?? 0 });
      } else {
        setLoadError(data?.message || "Unable to load your cart");
      }
    } catch {
      if (request === cartRequestRef.current) setLoadError("Unable to load your cart. Please check your connection.");
    } finally {
      if (request === cartRequestRef.current) setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadCart({ background: hasLoadedCartRef.current });
  }, [loadCart, catalogRevision]);

  const selectedProductIds = useMemo(() => {
    if (rawSelectedProductIds === null || !cartData?.items) return rawSelectedProductIds;
    const validIds = new Set(
      cartData.items
        .map((item) => String(item.product?._id || item.product || ""))
        .filter(Boolean)
    );
    return rawSelectedProductIds.filter((id) => validIds.has(id));
  }, [cartData, rawSelectedProductIds]);

  const commitQuantityUpdate = useCallback(
    async (productId, newQty) => {
      const key = String(productId);
      delete pendingQtyRef.current[key];
      cartRequestRef.current += 1;
      inFlightCountRef.current += 1;
      setActionLoading(true);
      setActionItemId(productId);
      const task = (async () => {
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
            return false;
          }
          const data = await res.json().catch(() => ({}));
          if (res.ok) {
            latestCartDataRef.current = data;
            setCartData(data);
            setPendingQuantities((prev) => {
              if (!(key in prev)) return prev;
              const next = { ...prev };
              delete next[key];
              return next;
            });
            notifyCountsUpdated({ cartCount: data.itemsCount ?? 0 });
            return true;
          } else {
            showToast(data.message || "Could not update quantity");
            setPendingQuantities((prev) => {
              if (!(key in prev)) return prev;
              const next = { ...prev };
              delete next[key];
              return next;
            });
            loadCart({ background: true });
            return false;
          }
        } catch {
          showToast("Error updating cart quantity");
          setPendingQuantities((prev) => {
            if (!(key in prev)) return prev;
            const next = { ...prev };
            delete next[key];
            return next;
          });
          loadCart({ background: true });
          return false;
        } finally {
          inFlightQtyPromisesRef.current.delete(key);
          inFlightCountRef.current = Math.max(0, inFlightCountRef.current - 1);
          setActionLoading(inFlightCountRef.current > 0);
          setActionItemId((curr) => (curr === productId ? null : curr));
        }
      })();
      inFlightQtyPromisesRef.current.set(key, task);
      return task;
    },
    [token, showToast, loadCart]
  );

  function handleUpdateQuantity(productId, newQty, immediate = false) {
    if (newQty < 1 || actionLoading) return;
    const key = String(productId);
    const targetItem = (cartData?.items || []).find((item) => {
      const pId = item.product?._id || item.product;
      return String(pId) === key;
    });
    if (!targetItem || !targetItem.product || targetItem.isAvailable === false) {
      showToast("This product is currently unavailable");
      return;
    }
    const currentStock = targetItem.product.stock;
    if (typeof currentStock !== "number" || currentStock <= 0) {
      showToast("This product is currently out of stock");
      return;
    }
    if (newQty > currentStock) {
      showToast(`Only ${currentStock} unit${currentStock === 1 ? "" : "s"} available in stock`);
      return;
    }
    if (newQty > 10) {
      showToast("Maximum 10 units per product");
      return;
    }
    if (qtyTimersRef.current[key]) {
      clearTimeout(qtyTimersRef.current[key]);
      delete qtyTimersRef.current[key];
    }
    if (immediate) {
      delete pendingQtyRef.current[key];
      setPendingQuantities((prev) => {
        if (!(key in prev)) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
      commitQuantityUpdate(productId, newQty);
      return;
    }
    pendingQtyRef.current[key] = newQty;
    setPendingQuantities((prev) => ({ ...prev, [key]: newQty }));
    qtyTimersRef.current[key] = setTimeout(() => {
      delete qtyTimersRef.current[key];
      const latestQty = pendingQtyRef.current[key];
      if (typeof latestQty === "number") {
        commitQuantityUpdate(productId, latestQty);
      }
    }, 300);
  }

  async function handleRemoveItem(productId) {
    if (inFlightCountRef.current > 0) return;
    const key = String(productId);
    if (qtyTimersRef.current[key]) {
      clearTimeout(qtyTimersRef.current[key]);
      delete qtyTimersRef.current[key];
    }
    delete pendingQtyRef.current[key];
    setPendingQuantities((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    cartRequestRef.current += 1;
    inFlightCountRef.current += 1;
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
        latestCartDataRef.current = data;
        setCartData(data);
        notifyCountsUpdated({ cartCount: data.itemsCount ?? 0 });
        showToast("Product removed from cart");
      } else {
        showToast(data.message || "Error removing item");
        loadCart({ background: true });
      }
    } catch {
      showToast("Error removing item");
      loadCart({ background: true });
    } finally {
      inFlightCountRef.current = Math.max(0, inFlightCountRef.current - 1);
      setActionLoading(inFlightCountRef.current > 0);
      setActionItemId(null);
    }
  }

  async function handleMoveToWishlist(productId) {
    if (inFlightCountRef.current > 0) return;
    const key = String(productId);
    if (qtyTimersRef.current[key]) {
      clearTimeout(qtyTimersRef.current[key]);
      delete qtyTimersRef.current[key];
    }
    delete pendingQtyRef.current[key];
    cartRequestRef.current += 1;
    inFlightCountRef.current += 1;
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
        latestCartDataRef.current = cData;
        setCartData(cData);
        notifyCountsUpdated({
          cartCount: cData.itemsCount ?? 0,
          ...(typeof wData.count === "number" ? { wishlistCount: wData.count } : { refreshWishlist: true }),
        });
        showToast("Saved to Wishlist and removed from cart");
      } else {
        showToast(cData.message || "Saved to Wishlist, but could not remove from cart");
        loadCart({ background: true });
      }
    } catch {
      showToast("Error saving to wishlist");
      loadCart({ background: true });
    } finally {
      inFlightCountRef.current = Math.max(0, inFlightCountRef.current - 1);
      setActionLoading(inFlightCountRef.current > 0);
      setActionItemId(null);
    }
  }

  async function handleConfirmClearCart() {
    if (isClearing) return;
    Object.values(qtyTimersRef.current).forEach((timerId) => clearTimeout(timerId));
    qtyTimersRef.current = {};
    pendingQtyRef.current = {};
    setPendingQuantities({});
    cartRequestRef.current += 1;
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
        latestCartDataRef.current = data;
        setCartData(data);
        notifyCountsUpdated({ cartCount: 0 });
        setShowClearModal(false);
        showToast("Cart emptied");
      } else {
        showToast(data.message || "Error clearing cart");
        loadCart({ background: true });
      }
    } catch {
      showToast("Error emptying cart");
      loadCart({ background: true });
    } finally {
      setIsClearing(false);
    }
  }

  const rawItems = cartData?.items || [];
  const productIdOf = (item) => String(item.product?._id || item.product || "");
  const items = rawItems.map((item) => {
    const id = productIdOf(item);
    const pendingQty = pendingQuantities[id];
    if (typeof pendingQty !== "number") {
      return item;
    }
    const prod = item.product;
    const unitPrice =
      typeof prod?.effectivePrice === "number"
        ? prod.effectivePrice
        : prod?.discountPrice && prod.discountPrice > 0 && prod.discountPrice < prod.price
        ? prod.discountPrice
        : prod?.price || 0;
    const itemTotal = Math.round(unitPrice * 100 * pendingQty) / 100;
    return {
      ...item,
      quantity: pendingQty,
      itemTotal,
    };
  });
  const selectedItems = items.filter((item) => selectedProductIds === null || selectedProductIds.includes(productIdOf(item)));
  const selectedIds = selectedItems.map(productIdOf).filter(Boolean);
  const outOfStockItems = selectedItems.filter((item) => {
    const prod = item.product;
    return !prod || typeof prod.stock !== "number" || prod.stock <= 0 || item.isAvailable === false;
  });
  const overStockItems = selectedItems.filter((item) => {
    const prod = item.product;
    return prod && typeof prod.stock === "number" && prod.stock > 0 && item.quantity > prod.stock;
  });
  const hasIssues = selectedItems.some((item) => item.validationMessage) || outOfStockItems.length > 0 || overStockItems.length > 0;
  const isCartEmpty = items.length === 0;

  function toggleProductSelection(productId) {
    setSelectedProductIds((current) => {
      const validIds = new Set(items.map(productIdOf).filter(Boolean));
      const ids = current === null ? items.map(productIdOf) : current.filter((id) => validIds.has(id));
      return ids.includes(productId) ? ids.filter((id) => id !== productId) : [...ids, productId];
    });
  }

  async function handleCheckout() {
    if (!token || selectedIds.length === 0) return;
    const pendingEntries = Object.entries(pendingQtyRef.current);
    for (const [id, qty] of pendingEntries) {
      if (qtyTimersRef.current[id]) {
        clearTimeout(qtyTimersRef.current[id]);
        delete qtyTimersRef.current[id];
      }
      const ok = await commitQuantityUpdate(id, qty);
      if (!ok) return;
    }
    if (inFlightQtyPromisesRef.current.size > 0) {
      const results = await Promise.all(Array.from(inFlightQtyPromisesRef.current.values()));
      if (results.some((ok) => ok === false)) return;
    }
    const freshSelected = (latestCartDataRef.current?.items || []).filter((item) =>
      selectedIds.includes(productIdOf(item))
    );
    const freshOutOfStock = freshSelected.filter((item) => {
      const prod = item.product;
      return !prod || typeof prod.stock !== "number" || prod.stock <= 0 || item.isAvailable === false;
    });
    const freshOverStock = freshSelected.filter((item) => {
      const prod = item.product;
      return prod && typeof prod.stock === "number" && prod.stock > 0 && item.quantity > prod.stock;
    });
    const freshHasIssues =
      freshSelected.some((item) => item.validationMessage) ||
      freshOutOfStock.length > 0 ||
      freshOverStock.length > 0;
    if (freshHasIssues) {
      if (freshOutOfStock.length > 0) {
        showToast("Deselect sold-out items or move them to your wishlist before checkout");
      } else if (freshOverStock.length > 0) {
        showToast("Some item quantities exceed available stock. Adjust quantity to proceed.");
      } else {
        showToast("Please resolve cart stock issues before checkout");
      }
      return;
    }
    inFlightCountRef.current += 1;
    setActionLoading(true);
    try {
      const res = await fetch(`${CART_API}/validate-checkout`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ selectedProductIds: selectedIds }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.isValid) {
        showToast((data && data.message) || "Some items in your cart are no longer available");
        loadCart({ background: true });
      } else {
        sessionStorage.setItem("greenleafSelectedCartProducts", JSON.stringify(selectedIds));
        navigateTo("/checkout?selected=1");
      }
    } catch {
      showToast("Error validating checkout");
      loadCart({ background: true });
    } finally {
      inFlightCountRef.current = Math.max(0, inFlightCountRef.current - 1);
      setActionLoading(inFlightCountRef.current > 0);
    }
  }

  const subtotalPaise = selectedItems.reduce((sum, item) => item.validationMessage ? sum : sum + Math.round((item.itemTotal || 0) * 100), 0);
  const subtotal = subtotalPaise / 100;
  const freeShippingThreshold = cartData?.freeShippingThreshold ?? 999;
  const freeShippingThresholdPaise = Math.round(freeShippingThreshold * 100);
  const shippingFeePaise =
    subtotalPaise > 0 && subtotalPaise < freeShippingThresholdPaise
      ? Math.round((cartData?.standardShippingFee ?? 0) * 100)
      : 0;
  const shippingFee = shippingFeePaise / 100;
  const taxAmountPaise = Math.round(subtotalPaise * (cartData?.taxRate ?? 0));
  const taxAmount = taxAmountPaise / 100;
  const total = (subtotalPaise + shippingFeePaise + taxAmountPaise) / 100;
  const freeShippingProgress = freeShippingThresholdPaise > 0
    ? Math.min(100, Math.round((subtotalPaise / freeShippingThresholdPaise) * 100))
    : 100;
  const remainingForFree = Math.max(0, freeShippingThresholdPaise - subtotalPaise) / 100;
  const { originalSubtotal, totalSavings } = getCartSummaryAmounts({ subtotal, items: selectedItems });
  const taxRatePercent = Math.round((cartData?.taxRate ?? 0) * 10000) / 100;

  if (token && loading) {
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
            <h1 className="gl-cart-title">My Cart</h1>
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
              Sign in to view your cart and complete your order.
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
          <span className="gl-cart-bc-current">Cart</span>
        </div>

        <div className="gl-cart-heading-wrap">
          <div>
            <div className="gl-cart-title-row">
              <h1 className="gl-cart-title">My Cart</h1>
              <span className="gl-cart-count-badge">
                {cartData?.itemsCount || 0} {cartData?.itemsCount === 1 ? "Plant" : "Plants"}
              </span>
            </div>
            <p className="gl-cart-subtitle">
              Review your items before checkout.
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
              <strong>Stock &amp; Availability:</strong> Some selected items are sold out or have limited stock. Deselect them or update their quantities to continue.
            </div>
          </div>
        )}

        {loadError && !cartData ? (
          <div className="gl-cart-empty-card" role="alert">
            <h2 className="gl-cart-empty-title">Unable to Load Your Cart</h2>
            <p className="gl-cart-empty-desc">{loadError}</p>
            <div className="gl-cart-empty-actions">
              <button type="button" onClick={() => loadCart()} className="gl-cart-primary-btn">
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
            <h2 className="gl-cart-empty-title">Your cart is empty</h2>
            <p className="gl-cart-empty-desc">
              Browse the shop to add items to your cart.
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

            {categories.length > 0 && (
              <div className="gl-cart-empty-cats">
                <span className="gl-cart-empty-cat-label">Explore popular collections:</span>
                <div className="gl-cart-cat-pills">
                  {categories.map((cat) => (
                    <a
                      key={cat._id}
                      href={`/shop?category=${encodeURIComponent(cat._id)}`}
                      className="gl-cart-cat-pill"
                    >
                      {cat.name}
                    </a>
                  ))}
                </div>
              </div>
            )}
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
                        ? `Add ${formatINR(remainingForFree)} more for free shipping.`
                        : "You qualify for free shipping."}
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
                <label className="gl-cart-select-all">
                  <input type="checkbox" checked={items.length > 0 && selectedItems.length === items.length} onChange={(e) => setSelectedProductIds(e.target.checked ? items.map(productIdOf) : [])} disabled={actionLoading} />
                  Select all <span>({selectedItems.length} of {items.length} selected)</span>
                </label>
                <div className="gl-cart-card-header">
                  <span className="gl-cart-col-head plant">Product</span>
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
                      : DEFAULT_PRODUCT_IMAGE;
                  const isItemBusy = actionLoading && actionItemId === itemId;

                  return (
                    <article key={itemId} className={`gl-cart-item-row ${isOutOfStock ? "out-of-stock" : ""}`}>
                      <div
                        className="gl-cart-thumb-wrap"
                        onClick={() => prod?._id && navigateTo(`/product/${prod._id}`)}
                      >
                        <img
                          src={img}
                          alt={prod?.name || "Product"}
                          className="gl-cart-thumb-img"
                          onError={(e) => {
                            e.currentTarget.onerror = null;
                            e.currentTarget.src = DEFAULT_PRODUCT_IMAGE;
                          }}
                        />
                      </div>

                      <div className="gl-cart-item-info">
                        <label className="gl-cart-select-item">
                          <input type="checkbox" checked={selectedProductIds === null || selectedProductIds.includes(String(itemId))} onChange={() => toggleProductSelection(String(itemId))} disabled={actionLoading} />
                          Select for checkout
                        </label>
                        <span className="gl-cart-item-cat">
                          {prod?.category?.name || "Product"}
                        </span>
                        <a
                          href={prod?._id ? `/product/${prod._id}` : "#"}
                          className="gl-cart-item-name"
                        >
                          {prod?.name || "Unavailable product"}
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
                              ? "Currently unavailable. Deselect this item to continue."
                              : "Currently sold out. Deselect or move to wishlist to continue."}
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
                            onClick={() => handleUpdateQuantity(itemId, prod.stock, true)}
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
                          {item.validationMessage ? "Not included" : formatINR(lineTotal)}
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
                <p className="gl-cart-selected-count">{selectedItems.length} of {items.length} products selected for checkout</p>

                <div className="gl-summary-rows">
                  <div className="gl-summary-row">
                    <span>Items subtotal</span>
                    <strong>{formatINR(originalSubtotal)}</strong>
                  </div>

                  {selectedItems.some((item) => item.validationMessage) && (
                    <p>Unavailable items are not included in this estimate. Deselect them or update your cart before checkout.</p>
                  )}

                  {totalSavings > 0 && (
                    <div className="gl-summary-row savings">
                      <span>Product Discount</span>
                      <strong className="savings">-{formatINR(totalSavings)}</strong>
                    </div>
                  )}

                  <div className="gl-summary-row">
                    <span>Shipping</span>
                    <strong className={subtotalPaise > 0 && shippingFee === 0 ? "free-ship" : ""}>
                      {subtotalPaise === 0
                        ? formatINR(0)
                        : shippingFee === 0
                        ? "FREE"
                        : formatINR(shippingFee)}
                    </strong>
                  </div>

                  <div className="gl-summary-row">
                    <span>Estimated Tax ({taxRatePercent}% GST)</span>
                    <strong>{formatINR(taxAmount)}</strong>
                  </div>

                  <div className="gl-summary-total-row">
                    <div className="gl-total-label-wrap">
                      <span className="gl-total-label">Estimated Total</span>
                      <span className="gl-total-sublabel">Includes shipping &amp; {taxRatePercent}% GST</span>
                    </div>
                    <span className="gl-total-price">{formatINR(total)}</span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isCartEmpty || selectedIds.length === 0 || hasIssues || actionLoading}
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
                    {actionLoading ? "Checking availability..." : "Proceed to Checkout"}
                  </span>
                </button>

                {selectedIds.length === 0 && <p className="gl-cart-selected-count">Select at least one product to continue.</p>}

                {hasIssues && (
                  <div className="gl-cart-checkout-blocker-alert">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ width: "16px", height: "16px", flexShrink: 0 }}>
                      <circle cx="12" cy="12" r="10" />
                      <line x1="12" y1="8" x2="12" y2="12" />
                      <line x1="12" y1="16" x2="12.01" y2="16" />
                    </svg>
                    <span>
                      {outOfStockItems.length > 0 && overStockItems.length > 0
                        ? "Deselect sold-out items and reduce quantities exceeding stock."
                        : outOfStockItems.length > 0
                        ? "Deselect sold-out items to continue to checkout."
                        : "Reduce quantities to match available stock."}
                    </span>
                  </div>
                )}

              </div>
            </aside>
          </div>
        )}
      </main>

      <Modal
        isOpen={showClearModal}
        onClose={() => setShowClearModal(false)}
        title="Empty your cart?"
        subtitle="Remove all items from your cart? You can also save items to your wishlist."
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
