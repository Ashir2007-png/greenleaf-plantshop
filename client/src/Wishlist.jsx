import { useEffect, useState, useCallback } from "react";
import "./Wishlist.css";
import "./Shop.css";
import Header from "./components/Header.jsx";

import { API_BASE } from "./config/api.js";

export default function Wishlist() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionLoadingId, setActionLoadingId] = useState(null);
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
      const res = await fetch(`${API_BASE}/wishlist`, {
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
      const res = await fetch(`${API_BASE}/wishlist/remove/${productId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.ok) {
        setItems(data.items || []);
        showToast("Specimen removed from Wishlist");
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
      const res = await fetch(`${API_BASE}/wishlist/move-to-cart/${productId}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (res.ok) {
        setItems((prev) => prev.filter((p) => p._id !== productId));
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

  if (loading) {
    return (
      <div className="gl-wishlist-page">
        <Header activeNav="wishlist" />
        <div className="gl-wishlist-main">
          <div className="gl-shop-empty">
            <p>Loading your saved wishlist...</p>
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
          <div className="gl-shop-empty">
            <h2 className="gl-shop-empty-title">Please Sign In</h2>
            <p className="gl-shop-empty-desc">
              Sign in to view and curate your GreenLeaf botanical wishlist.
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

  return (
    <div className="gl-wishlist-page">
      <Header activeNav="wishlist" />

      <main className="gl-wishlist-main">
        <div className="gl-wishlist-header">
          <h1 className="gl-wishlist-title">My Botanical Wishlist</h1>
          <p className="gl-wishlist-subtitle">
            Saved living houseplants and botanical decor curated for your sanctuary.
          </p>
        </div>

        {items.length === 0 ? (
          <div className="gl-shop-empty">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              className="gl-shop-empty-icon"
              aria-hidden="true"
            >
              <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
            </svg>
            <h2 className="gl-shop-empty-title">Your Wishlist is Empty</h2>
            <p className="gl-shop-empty-desc">
              Discover unique specimens in our catalog and tap the heart icon to
              save them for later.
            </p>
            <a
              href="/shop"
              className="gl-product-add-cart-btn"
              style={{ display: "inline-flex", textDecoration: "none" }}
            >
              Explore Living Foliage
            </a>
          </div>
        ) : (
          <div className="gl-wishlist-grid">
            {items.map((p) => {
              const finalPrice = p.discountPrice || p.price;
              const img =
                p.images && p.images[0]
                  ? p.images[0]
                  : "/catalog/products/monstera-deliciosa.jpg";

              return (
                <article key={p._id} className="gl-wishlist-card">
                  <div
                    className="gl-wishlist-img-wrap"
                    onClick={() => (window.location.href = `/product/${p._id}`)}
                  >
                    <img src={img} alt={p.name} className="gl-wishlist-img" />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleRemove(p._id);
                      }}
                      className="gl-wishlist-remove-btn"
                      title="Remove from wishlist"
                      disabled={actionLoadingId === p._id}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        style={{ width: "16px", height: "16px" }}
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
                      {p.discountPrice && p.discountPrice < p.price && (
                        <span className="gl-wishlist-original">
                          ₹{p.price.toLocaleString()}
                        </span>
                      )}
                    </div>

                    <span
                      className={`gl-wishlist-stock-tag ${
                        p.stock > 0 ? "in-stock" : "out-stock"
                      }`}
                    >
                      {p.stock > 0
                        ? `In Stock (${p.stock} available)`
                        : "Out of Stock"}
                    </span>

                    <button
                      type="button"
                      disabled={p.stock <= 0 || actionLoadingId === p._id}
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
                        {p.stock > 0 ? "Move to Cart" : "Out of Stock"}
                      </span>
                    </button>
                  </div>
                </article>
              );
            })}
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
