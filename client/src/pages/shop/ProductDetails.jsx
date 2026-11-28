import { useEffect, useState, useCallback, useRef } from "react";
import "./ProductDetails.css";
import "./Shop.css";
import Header from "../../components/common/Header.jsx";

import { PRODUCTS_API, CART_API, WISHLIST_API } from "../../config/api.js";
import { cachedFetch, notifyCountsUpdated } from "../../utils/cachedFetch.js";

export default function ProductDetails({ productId: propProductId }) {
  let productId = propProductId;
  if (!productId) {
    const parts = window.location.pathname.split("/product/");
    if (parts.length > 1) {
      productId = parts[1].replace(/\/$/, "");
    }
  }

  const [product, setProduct] = useState(null);
  const [related, setRelated] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [redirectCountdown, setRedirectCountdown] = useState(3);

  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [isWishlisted, setIsWishlisted] = useState(false);
  const [isInCart, setIsInCart] = useState(false);
  const [toastMessage, setToastMessage] = useState("");
  const [addingToCart, setAddingToCart] = useState(false);
  const [buyingNow, setBuyingNow] = useState(false);

  const [isZooming, setIsZooming] = useState(false);
  const [zoomPos, setZoomPos] = useState({ x: 50, y: 50 });
  const imageRef = useRef(null);

  const token =
    localStorage.getItem("greenleafToken") ||
    sessionStorage.getItem("greenleafToken") ||
    localStorage.getItem("token") ||
    sessionStorage.getItem("token");

  const isAdmin = (() => {
    try {
      const raw =
        localStorage.getItem("greenleafUser") ||
        sessionStorage.getItem("greenleafUser");
      return raw ? JSON.parse(raw).role === "admin" : false;
    } catch {
      return false;
    }
  })();

  const showToast = useCallback((msg) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage("");
    }, 2800);
  }, []);

  useEffect(() => {
    if (!productId) {
      setError("Product identifier missing");
      setLoading(false);
      return;
    }

    async function loadProduct() {
      setLoading(true);
      setError(null);
      try {
        const res = await cachedFetch(`${PRODUCTS_API}/${productId}`, {}, 20000);
        if (!res.ok) {
          setError("This specimen is no longer available in our collection.");
          setProduct(null);
        } else {
          const data = await res.json();
          setProduct(data.product);
          setRelated(data.relatedProducts || []);
          setActiveImageIndex(0);
          setQuantity(1);
        }
      } catch {
        setError("Failed to load specimen details.");
      } finally {
        setLoading(false);
      }
    }

    loadProduct();
  }, [productId]);

  useEffect(() => {
    if (!loading && (error || !product)) {
      if (redirectCountdown <= 0) {
        window.location.replace("/shop");
        return;
      }
      const timer = setTimeout(() => {
        setRedirectCountdown((prev) => prev - 1);
      }, 1000);
      return () => clearTimeout(timer);
    }
  }, [loading, error, product, redirectCountdown]);

  useEffect(() => {
    if (!token || !productId) return;
    async function checkWishlist() {
      try {
        const res = await cachedFetch(
          WISHLIST_API,
          { headers: { Authorization: `Bearer ${token}` } },
          8000
        );
        if (res.ok) {
          const data = await res.json();
          const found = (data.items || []).some((p) => p._id === productId);
          setIsWishlisted(found);
        }
      } catch {}
    }
    checkWishlist();
  }, [token, productId]);

  function handleMouseMove(e) {
    if (!imageRef.current) return;
    const { left, top, width, height } = imageRef.current.getBoundingClientRect();
    const x = ((e.clientX - left) / width) * 100;
    const y = ((e.clientY - top) / height) * 100;
    setZoomPos({
      x: Math.max(0, Math.min(100, x)),
      y: Math.max(0, Math.min(100, y)),
    });
  }

  async function handleToggleWishlist() {
    if (!token) {
      window.location.href = "/login";
      return;
    }

    try {
      const res = await fetch(`${WISHLIST_API}/toggle`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ productId: product._id }),
      });

      if (res.ok) {
        const data = await res.json();
        setIsWishlisted(data.isWishlisted);
        notifyCountsUpdated({
          ...(typeof data.count === "number" ? { wishlistCount: data.count } : { refreshWishlist: true }),
        });
        showToast(
          data.isWishlisted
            ? "Saved to your Wishlist!"
            : "Removed from Wishlist"
        );
      } else {
        const data = await res.json().catch(() => ({}));
        showToast(data.message || "Could not update wishlist");
      }
    } catch {
      showToast("Could not update wishlist");
    }
  }

  useEffect(() => {
    if (!token || !productId) return;
    let active = true;

    async function checkCartStatus() {
      try {
        const res = await fetch(CART_API, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = await res.json();
          if (active) {
            const inCart = (data.items || []).some(
              (item) => String(item.product?._id || item.product) === String(productId)
            );
            setIsInCart(inCart);
          }
        }
      } catch {}
    }

    checkCartStatus();

    function onCountsUpdate(e) {
      if (e.detail?.refreshCart || e.detail?.cartCount !== undefined) {
        checkCartStatus();
      }
    }

    window.addEventListener("greenleaf-counts-updated", onCountsUpdate);
    return () => {
      active = false;
      window.removeEventListener("greenleaf-counts-updated", onCountsUpdate);
    };
  }, [token, productId]);

  async function handleAddToCart() {
    if (!token) {
      window.location.href = `/login?redirect=${encodeURIComponent(window.location.pathname)}`;
      return;
    }

    if (isInCart) {
      window.location.href = "/cart";
      return;
    }

    if (product.stock <= 0) {
      showToast("Specimen is currently sold out");
      return;
    }

    setAddingToCart(true);
    try {
      const res = await fetch(`${CART_API}/add`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ productId: product._id, quantity }),
      });

      const data = await res.json();
      if (res.ok) {
        setIsInCart(true);
        showToast(`Added ${quantity} ${product.name} to Cart!`);
        const wasWishlisted = isWishlisted;
        if (wasWishlisted) {
          setIsWishlisted(false);
        }
        notifyCountsUpdated({
          ...(typeof data.itemsCount === "number" ? { cartCount: data.itemsCount } : { refreshCart: true }),
          refreshCart: true,
          ...(wasWishlisted ? { refreshWishlist: true } : {}),
        });
      } else {
        if (res.status === 400 && data.message?.includes("already in your cart")) {
          setIsInCart(true);
        }
        showToast(data.message || "Failed to add to cart");
      }
    } catch {
      showToast("Error adding item to cart");
    } finally {
      setAddingToCart(false);
    }
  }

  function handleBuyNow() {
    const buyNowCheckoutUrl = `/checkout?buyNow=1&productId=${product._id}&quantity=${quantity}`;
    if (!token) {
      window.location.href = `/login?redirect=${encodeURIComponent(buyNowCheckoutUrl)}`;
      return;
    }

    if (product.stock <= 0) {
      showToast("Specimen is currently sold out");
      return;
    }

    setBuyingNow(true);
    window.location.href = buyNowCheckoutUrl;
  }

  if (loading) {
    return (
      <div className="gl-details-container">
        <Header activeNav="shop" />
        <div className="gl-details-main">
          <div className="gl-shop-empty">
            <p>Loading botanical specimen...</p>
          </div>
        </div>
      </div>
    );
  }

  if (error || !product) {
    return (
      <div className="gl-details-container">
        <Header activeNav="shop" />
        <div className="gl-details-main">
          <div className="gl-details-error">
            <h2 className="gl-shop-empty-title">Specimen Unavailable</h2>
            <p className="gl-shop-empty-desc">
              {error || "The plant you are looking for is currently not available."}
            </p>
            <p style={{ color: "#64748b", fontSize: "0.95rem", margin: "12px 0 20px" }}>
              Redirecting you to the plant catalog in {redirectCountdown} second{redirectCountdown === 1 ? "" : "s"}...
            </p>
            <a
              href="/shop"
              onClick={(e) => {
                e.preventDefault();
                window.location.replace("/shop");
              }}
              className="gl-product-add-cart-btn"
              style={{ display: "inline-flex", textDecoration: "none" }}
            >
              Return to Plant Catalog Now
            </a>
          </div>
        </div>
      </div>
    );
  }

  const images =
    product.images && product.images.length > 0
      ? product.images
      : ["/catalog/products/monstera-deliciosa.jpg"];
  const currentImg = images[activeImageIndex] || images[0];

  const discountPercent =
    product.discountPrice && product.discountPrice < product.price
      ? Math.round(((product.price - product.discountPrice) / product.price) * 100)
      : 0;
  const finalPrice = product.discountPrice || product.price;
  const maxBuyable = Math.min(10, product.stock);

  return (
    <div className="gl-details-container">
      <Header activeNav="shop" />

      <main className="gl-details-main">
        <div className="gl-breadcrumbs">
          <a href="/">Home</a>
          <span className="gl-breadcrumbs-sep">/</span>
          <a href="/shop">Shop</a>
          <span className="gl-breadcrumbs-sep">/</span>
          {product.category?.name && (
            <>
              <a href={`/shop?category=${product.category._id}`}>
                {product.category.name}
              </a>
              <span className="gl-breadcrumbs-sep">/</span>
            </>
          )}
          <span className="gl-breadcrumbs-current">{product.name}</span>
        </div>

        <section className="gl-details-grid">
          <div className="gl-gallery-wrap">
            <div
              ref={imageRef}
              className="gl-gallery-main-view"
              onMouseEnter={() => setIsZooming(true)}
              onMouseLeave={() => setIsZooming(false)}
              onMouseMove={handleMouseMove}
            >
              <img
                src={currentImg}
                alt={product.name}
                className="gl-gallery-main-img"
              />
              {isZooming && (
                <div
                  className="gl-zoom-result"
                  style={{
                    backgroundImage: `url(${currentImg})`,
                    backgroundPosition: `${zoomPos.x}% ${zoomPos.y}%`,
                    backgroundSize: "220%",
                  }}
                />
              )}
            </div>

            {images.length > 1 && (
              <div className="gl-gallery-thumbs">
                {images.map((img, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setActiveImageIndex(idx)}
                    className={`gl-gallery-thumb-btn ${
                      activeImageIndex === idx ? "active" : ""
                    }`}
                  >
                    <img src={img} alt={`${product.name} thumbnail ${idx + 1}`} />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="gl-details-info">
            <span className="gl-details-category-pill">
              {product.category?.name || "Botanical Specimen"}
            </span>
            <h1 className="gl-details-title">{product.name}</h1>

            {product.activeOffer && (
              <div style={{ display: "inline-flex", alignItems: "center", gap: "6px", background: "#fef3c7", color: "#92400e", fontSize: "0.82rem", fontWeight: 700, padding: "5px 12px", borderRadius: "8px", margin: "6px 0 12px", border: "1px dashed #f59e0b" }}>
                <span>Offer: {product.activeOffer.title} ({product.activeOffer.discountPercentage}% OFF)</span>
              </div>
            )}

            <div className="gl-details-pricing">
              <span className="gl-details-price">
                ₹{finalPrice.toLocaleString()}
              </span>
              {product.discountPrice && product.discountPrice < product.price && (
                <>
                  <span className="gl-details-original">
                    ₹{product.price.toLocaleString()}
                  </span>
                  <span className="gl-details-discount">
                    Save {discountPercent}%
                  </span>
                </>
              )}
            </div>

            <div className="gl-details-stock-status">
              <span
                className={`gl-stock-dot ${
                  product.stock > 0 ? "in-stock" : "out-stock"
                }`}
              />
              {product.stock > 0 ? (
                <span style={{ color: "#166534" }}>
                  In Stock ({product.stock} specimens available)
                </span>
              ) : (
                <span style={{ color: "#b91c1c" }}>
                  Currently Out of Stock
                </span>
              )}
            </div>

            {product.highlights && product.highlights.length > 0 && (
              <div className="gl-details-highlights">
                {product.highlights.map((h, i) => (
                  <span key={i} className="gl-details-highlight-chip">
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                    <span>{h}</span>
                  </span>
                ))}
              </div>
            )}

            <h3 className="gl-details-desc-title">Specimen Overview</h3>
            <p className="gl-details-description">{product.description}</p>

            <div className="gl-details-actions">
              {!isAdmin ? (
                <>
                  {product.stock > 0 && !isInCart && (
                    <div className="gl-qty-control">
                      <button
                        type="button"
                        onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                        disabled={quantity <= 1 || addingToCart || buyingNow}
                        className="gl-qty-btn"
                        aria-label="Decrease quantity"
                      >
                        –
                      </button>
                      <span className="gl-qty-display">{quantity}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setQuantity((q) => Math.min(maxBuyable, q + 1))
                        }
                        disabled={quantity >= maxBuyable || addingToCart || buyingNow}
                        className="gl-qty-btn"
                        aria-label="Increase quantity"
                      >
                        +
                      </button>
                    </div>
                  )}

                  {isInCart ? (
                    <button
                      type="button"
                      onClick={() => {
                        window.location.href = "/cart";
                      }}
                      className="gl-btn-add-cart gl-btn-go-cart"
                      title="Already in cart - view cart"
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
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                      <span>Go to Cart</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={product.stock <= 0 || addingToCart || buyingNow}
                      onClick={handleAddToCart}
                      className="gl-btn-add-cart"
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
                        <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
                        <line x1="3" y1="6" x2="21" y2="6" />
                        <path d="M16 10a4 4 0 0 1-8 0" />
                      </svg>
                      <span>
                        {product.stock > 0
                          ? addingToCart
                            ? "Adding..."
                            : "Add to Cart"
                          : "Out of Stock"}
                      </span>
                    </button>
                  )}

                  {product.stock > 0 && (
                    <button
                      type="button"
                      disabled={buyingNow || addingToCart}
                      onClick={handleBuyNow}
                      className="gl-btn-buy-now"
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
                        <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
                      </svg>
                      <span>{buyingNow ? "Proceeding..." : "Buy Now"}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleToggleWishlist}
                    className={`gl-btn-wishlist ${isWishlisted ? "active" : ""}`}
                    title={
                      isWishlisted ? "Remove from Wishlist" : "Save to Wishlist"
                    }
                  >
                    <svg
                      viewBox="0 0 24 24"
                      fill={isWishlisted ? "currentColor" : "none"}
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      style={{ width: "20px", height: "20px" }}
                      aria-hidden="true"
                    >
                      <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                    </svg>
                  </button>
                </>
              ) : (
                <a
                  href="/admin/products"
                  className="gl-btn-add-cart"
                  style={{ textDecoration: "none", background: "#1b4d36" }}
                  title="Manage this specimen in Admin Panel"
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
                    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                  </svg>
                  <span>Manage Specimen in Admin</span>
                </a>
              )}
            </div>

            <div className="gl-details-perks">
              <div className="gl-perk-item">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  aria-hidden="true"
                >
                  <rect x="1" y="3" width="15" height="13" />
                  <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
                  <circle cx="5.5" cy="18.5" r="2.5" />
                  <circle cx="18.5" cy="18.5" r="2.5" />
                </svg>
                <span>Protected climate-controlled courier packaging</span>
              </div>
              <div className="gl-perk-item">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  aria-hidden="true"
                >
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                </svg>
                <span>30-Day Healthy Plant Guarantee or free replacement</span>
              </div>
            </div>
          </div>
        </section>

        {related.length > 0 && (
          <section className="gl-related-section">
            <h2 className="gl-related-title">Complementary Botanical Specimens</h2>
            <div className="gl-shop-products-grid">
              {related.map((rp) => {
                const rpDiscount =
                  rp.discountPrice && rp.discountPrice < rp.price
                    ? Math.round(((rp.price - rp.discountPrice) / rp.price) * 100)
                    : 0;
                const rpPrice = rp.discountPrice || rp.price;
                const rpImg =
                  rp.images && rp.images[0]
                    ? rp.images[0]
                    : "/catalog/products/monstera-deliciosa.jpg";

                return (
                  <article
                    key={rp._id}
                    className="gl-product-card"
                    onClick={() => (window.location.href = `/product/${rp._id}`)}
                  >
                    <div className="gl-product-img-wrap">
                      <img
                        src={rpImg}
                        alt={rp.name}
                        className="gl-product-img"
                        loading="lazy"
                      />
                      {rpDiscount > 0 && (
                        <span className="gl-product-discount-pill">
                          -{rpDiscount}%
                        </span>
                      )}
                    </div>
                    <div className="gl-product-body">
                      <span className="gl-product-category">
                        {rp.category?.name || "Botanical Specimen"}
                      </span>
                      <h3 className="gl-product-name">{rp.name}</h3>
                      <div className="gl-product-footer">
                        <span className="gl-product-price">
                          ₹{rpPrice.toLocaleString()}
                        </span>
                        <span
                          style={{
                            fontSize: "12px",
                            fontWeight: 600,
                            color: rp.stock > 0 ? "#166534" : "#b91c1c",
                          }}
                        >
                          {rp.stock > 0 ? "In Stock" : "Sold Out"}
                        </span>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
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
