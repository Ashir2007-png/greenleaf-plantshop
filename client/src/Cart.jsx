import { useEffect, useState, useCallback } from "react";
import "./Cart.css";
import "./Shop.css";
import Header from "./components/Header.jsx";

import { CART_API } from "./config/api.js";

export default function Cart() {
  const [cartData, setCartData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [toastMessage, setToastMessage] = useState("");
  const [checkoutSuccess, setCheckoutSuccess] = useState(false);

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

  const loadCart = useCallback(async () => {
    if (!token) {
      setLoading(false);
      return;
    }
    try {
      const res = await fetch(CART_API, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        setCartData(data);
      }
    } catch {
      showToast("Unable to fetch botanical cart");
    } finally {
      setLoading(false);
    }
  }, [token, showToast]);

  useEffect(() => {
    loadCart();
  }, [loadCart]);

  async function handleUpdateQuantity(productId, newQty) {
    if (newQty < 1 || actionLoading) return;
    setActionLoading(true);
    try {
      const res = await fetch(`${CART_API}/item/${productId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ quantity: newQty }),
      });
      const data = await res.json();
      if (res.ok) {
        setCartData(data);
        setCheckoutSuccess(false);
      } else {
        showToast(data.message || "Could not update quantity");
      }
    } catch {
      showToast("Error updating cart quantity");
    } finally {
      setActionLoading(false);
    }
  }

  async function handleRemoveItem(productId) {
    if (actionLoading) return;
    setActionLoading(true);
    try {
      const res = await fetch(`${CART_API}/item/${productId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.ok) {
        setCartData(data);
        setCheckoutSuccess(false);
        showToast("Specimen removed from cart");
      }
    } catch {
      showToast("Error removing item");
    } finally {
      setActionLoading(false);
    }
  }

  async function handleClearCart() {
    if (actionLoading) return;
    setActionLoading(true);
    try {
      const res = await fetch(`${CART_API}/clear`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.ok) {
        setCartData(data);
        setCheckoutSuccess(false);
        showToast("Botanical cart emptied");
      }
    } catch {
      showToast("Error emptying cart");
    } finally {
      setActionLoading(false);
    }
  }

  async function handleCheckout() {
    if (!token || !cartData || cartData.items.length === 0) return;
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
        setCheckoutSuccess(false);
      } else {
        setCartData(data);
        setCheckoutSuccess(true);
        showToast(data.message || "Cart prices and stock verified");
      }
    } catch {
      showToast("Error validating checkout");
    } finally {
      setActionLoading(false);
    }
  }

  if (loading) {
    return (
      <div className="gl-cart-page">
        <Header activeNav="cart" />
        <div className="gl-cart-main">
          <div className="gl-cart-empty-box">
            <p>Loading your botanical cart...</p>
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
          <div className="gl-cart-empty-box">
            <h2 className="gl-shop-empty-title">Please Sign In</h2>
            <p className="gl-shop-empty-desc">
              Sign in to GreenLeaf to access your botanical cart and saved items.
            </p>
            <a
              href="/login"
              className="gl-product-add-cart-btn"
              style={{ display: "inline-flex", textDecoration: "none" }}
            >
              Sign In to Continue
            </a>
          </div>
        </div>
      </div>
    );
  }

  const items = cartData?.items || [];
  const outOfStockIssues = cartData?.outOfStockIssues || [];
  const hasIssues = outOfStockIssues.length > 0;
  const isCartEmpty = items.length === 0;

  const subtotal = cartData?.subtotal || 0;
  const shippingFee = cartData?.shippingFee ?? (cartData?.shipping ?? 0);
  const total = cartData?.total || 0;
  const freeShippingThreshold = cartData?.freeShippingThreshold || 999;
  const freeShippingProgress = Math.min(
    100,
    Math.round((subtotal / freeShippingThreshold) * 100)
  );
  const remainingForFree = Math.max(0, freeShippingThreshold - subtotal);

  return (
    <div className="gl-cart-page">
      <Header activeNav="cart" />

      <main className="gl-cart-main">
        <div className="gl-cart-heading-wrap">
          <h1 className="gl-cart-title">
            Botanical Cart ({cartData?.itemsCount || 0} specimens)
          </h1>
          {items.length > 0 && (
            <button
              type="button"
              onClick={handleClearCart}
              className="gl-cart-clear-btn"
              disabled={actionLoading}
            >
              Clear Cart
            </button>
          )}
        </div>

        {hasIssues && (
          <div className="gl-cart-alert-bar">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ width: "20px", height: "20px", flexShrink: 0 }}
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
            <div>
              <span>
                Inventory alert: One or more specimens in your cart have experienced stock
                or availability changes. Please review your quantities before proceeding.
              </span>
            </div>
          </div>
        )}

        {checkoutSuccess && (
          <div
            className="gl-cart-alert-bar"
            style={{
              background: "#ecfdf5",
              borderColor: "#a7f3d0",
              color: "#065f46",
            }}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ width: "20px", height: "20px", flexShrink: 0 }}
              aria-hidden="true"
            >
              <polyline points="20 6 9 17 4 12" />
            </svg>
            <div>
              <strong>Order Authorized!</strong> Authoritative stock validated.
              Ready for dispatch to your registered sanctuary address.
            </div>
          </div>
        )}

        {isCartEmpty ? (
          <div className="gl-cart-empty-box">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              className="gl-shop-empty-icon"
              aria-hidden="true"
            >
              <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
              <line x1="3" y1="6" x2="21" y2="6" />
              <path d="M16 10a4 4 0 0 1-8 0" />
            </svg>
            <h2 className="gl-shop-empty-title">Your Botanical Cart is Empty</h2>
            <p className="gl-shop-empty-desc">
              You haven't added any living foliage or botanical essentials yet.
            </p>
            <a
              href="/shop"
              className="gl-product-add-cart-btn"
              style={{ display: "inline-flex", textDecoration: "none" }}
            >
              Explore Plant Collection
            </a>
          </div>
        ) : (
          <div className="gl-cart-layout">
            <div className="gl-cart-items-card">
              {items.map((item) => {
                const prod = item.product;
                const itemId = prod?._id || item.product?._id || item.product || item._id;
                const unitPrice =
                  typeof prod?.effectivePrice === "number"
                    ? prod.effectivePrice
                    : prod?.discountPrice && prod.discountPrice > 0 && prod.discountPrice < prod.price
                    ? prod.discountPrice
                    : prod?.price || 0;
                const lineTotal =
                  typeof item.itemTotal === "number" ? item.itemTotal : unitPrice * item.quantity;
                const isOutOfStock = !prod || prod.stock <= 0;
                const exceedsStock = prod && item.quantity > prod.stock;
                const img =
                  prod?.images && prod.images[0]
                    ? prod.images[0]
                    : "/catalog/products/monstera-deliciosa.jpg";

                return (
                  <div key={itemId} className="gl-cart-item-row">
                    <div
                      className="gl-cart-thumb"
                      onClick={() =>
                        prod?._id && (window.location.href = `/product/${prod._id}`)
                      }
                    >
                      <img src={img} alt={prod?.name || "Product"} />
                    </div>

                    <div className="gl-cart-item-info">
                      <span className="gl-cart-item-cat">
                        {prod?.category?.name || "Botanical Specimen"}
                      </span>
                      <a
                        href={prod?._id ? `/product/${prod._id}` : "#"}
                        className="gl-cart-item-name"
                      >
                        {prod?.name || "Unavailable Product"}
                      </a>
                      <span className="gl-cart-item-unit-price">
                        ₹{unitPrice.toLocaleString()} each
                      </span>

                      {item.validationMessage ? (
                        <span className="gl-cart-stock-warning">
                          {item.validationMessage}
                        </span>
                      ) : isOutOfStock ? (
                        <span className="gl-cart-stock-warning">
                          Currently Sold Out. Remove or wait for restock.
                        </span>
                      ) : exceedsStock ? (
                        <span className="gl-cart-stock-warning">
                          Only {prod?.stock} available. Adjust quantity.
                        </span>
                      ) : null}

                      {exceedsStock && prod?.stock > 0 && (
                        <button
                          type="button"
                          className="gl-cart-adjust-btn"
                          style={{
                            display: "inline-block",
                            marginTop: "6px",
                            fontSize: "0.75rem",
                            color: "#065f46",
                            background: "#d1fae5",
                            border: "1px solid #6ee7b7",
                            borderRadius: "4px",
                            padding: "3px 8px",
                            cursor: "pointer",
                            fontWeight: 600,
                          }}
                          onClick={() => handleUpdateQuantity(itemId, prod.stock)}
                        >
                          Set to available stock ({prod.stock})
                        </button>
                      )}
                    </div>

                    <div className="gl-cart-item-actions">
                      <div className="gl-qty-control">
                        <button
                          type="button"
                          disabled={actionLoading || item.quantity <= 1}
                          onClick={() =>
                            handleUpdateQuantity(
                              itemId,
                              exceedsStock && prod?.stock > 0
                                ? Math.min(item.quantity - 1, prod.stock)
                                : item.quantity - 1
                            )
                          }
                          className="gl-qty-btn"
                        >
                          –
                        </button>
                        <span className="gl-qty-display">{item.quantity}</span>
                        <button
                          type="button"
                          disabled={
                            actionLoading ||
                            isOutOfStock ||
                            item.quantity >= Math.min(10, prod?.stock ?? 0)
                          }
                          onClick={() =>
                            handleUpdateQuantity(itemId, item.quantity + 1)
                          }
                          className="gl-qty-btn"
                        >
                          +
                        </button>
                      </div>

                      <span className="gl-cart-line-total">
                        ₹{lineTotal.toLocaleString()}
                      </span>

                      <button
                        type="button"
                        onClick={() => handleRemoveItem(itemId)}
                        disabled={actionLoading}
                        className="gl-cart-remove-btn"
                        title="Remove specimen"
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
                          <line x1="18" y1="6" x2="6" y2="18" />
                          <line x1="6" y1="6" x2="18" y2="18" />
                        </svg>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="gl-cart-summary-card">
              <h2 className="gl-summary-title">Order Summary</h2>

              <div className="gl-shipping-progress-wrap">
                <p className="gl-shipping-progress-text">
                  {remainingForFree > 0
                    ? `Add ₹${remainingForFree.toLocaleString()} more for FREE Express Courier!`
                    : "You unlocked FREE Botanical Courier Shipping!"}
                </p>
                <div className="gl-shipping-progress-bar">
                  <div
                    className="gl-shipping-progress-fill"
                    style={{ width: `${freeShippingProgress}%` }}
                  />
                </div>
              </div>

              <div className="gl-summary-rows">
                <div className="gl-summary-row">
                  <span>Subtotal ({cartData?.itemsCount || 0} items)</span>
                  <strong>₹{subtotal.toLocaleString()}</strong>
                </div>

                <div className="gl-summary-row">
                  <span>Botanical Courier Shipping</span>
                  <strong>
                    {shippingFee === 0 ? "FREE" : `₹${shippingFee}`}
                  </strong>
                </div>

                <div className="gl-summary-row">
                  <span>Living Plant Guarantee</span>
                  <strong style={{ color: "#166534" }}>Included</strong>
                </div>

                <div className="gl-summary-total-row">
                  <span>Estimated Total</span>
                  <span>₹{total.toLocaleString()}</span>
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
                  {actionLoading ? "Validating Stock..." : "Proceed to Secure Checkout"}
                </span>
              </button>

              {hasIssues && (
                <p className="gl-checkout-disabled-reason">
                  Checkout is disabled until stock issues are resolved.
                </p>
              )}
            </div>
          </div>
        )}
      </main>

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
