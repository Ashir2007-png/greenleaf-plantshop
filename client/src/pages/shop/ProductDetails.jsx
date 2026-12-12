import { lazy, Suspense, useEffect, useState, useCallback, useRef } from "react";
import "./ProductDetails.css";
import "./Shop.css";
import Header from "../../components/common/Header.jsx";

import { PRODUCTS_API, CART_API, WISHLIST_API } from "../../config/api.js";
import { cachedFetch, notifyCountsUpdated } from "../../utils/cachedFetch.js";
import { navigateTo } from "../../utils/navigation.js";
import { formatINR } from "../../utils/orders.js";
import useCatalogUpdates from "../../hooks/useCatalogUpdates.js";
import { getAuthToken, getStoredUser } from "../../utils/auth.js";
import { DEFAULT_PRODUCT_IMAGE, optimizeCloudinaryUrl } from "../../config/cloudinaryAssets.js";

const ProductReviews = lazy(() => import("../../components/shop/ProductReviews.jsx"));
const REVIEW_HASH = "#product-reviews";
const GALLERY_WIDTHS = [480, 720, 1080, 1440];
const GALLERY_SIZES = "(max-width: 600px) calc(100vw - 58px), (max-width: 900px) calc(100vw - 70px), (max-width: 1280px) calc(50vw - 85px), 555px";

function showGalleryFallback(event, width) {
  const image = event.currentTarget;
  const fallback = optimizeCloudinaryUrl(DEFAULT_PRODUCT_IMAGE, { width });
  image.removeAttribute("srcset");
  if (image.getAttribute("src") !== fallback) image.src = fallback;
}

function DeferredProductReviews({ productId, onSummaryChange }) {
  const sectionRef = useRef(null);
  const [requested, setRequested] = useState(() => typeof window !== "undefined"
    && (window.location.hash === REVIEW_HASH || typeof window.IntersectionObserver !== "function"));

  useEffect(() => {
    function openFromLink() {
      if (window.location.hash === REVIEW_HASH) setRequested(true);
    }

    if (window.location.hash === REVIEW_HASH) {
      sectionRef.current?.scrollIntoView?.({ behavior: "smooth" });
    }
    window.addEventListener("hashchange", openFromLink);
    window.addEventListener("greenleaf-navigate", openFromLink);
    return () => {
      window.removeEventListener("hashchange", openFromLink);
      window.removeEventListener("greenleaf-navigate", openFromLink);
    };
  }, []);

  useEffect(() => {
    if (requested || !sectionRef.current || typeof window.IntersectionObserver !== "function") return;
    const observer = new window.IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        observer.disconnect();
        setRequested(true);
      }
    }, { rootMargin: "0px 0px 120px 0px" });
    observer.observe(sectionRef.current);
    return () => observer.disconnect();
  }, [requested]);

  const fallback = (
    <div className="gl-details-reviews-placeholder">
      <h2>Ratings &amp; Reviews</h2>
      {requested ? (
        <p role="status">Loading reviews...</p>
      ) : (
        <button type="button" className="gl-btn-add-cart" onClick={() => setRequested(true)}>
          Load reviews
        </button>
      )}
    </div>
  );

  return (
    <section id="product-reviews" className="gl-details-reviews-anchor" ref={sectionRef} aria-label="Customer Reviews">
      {requested ? (
        <Suspense fallback={fallback}>
          <ProductReviews productId={productId} onSummaryChange={onSummaryChange} />
        </Suspense>
      ) : fallback}
    </section>
  );
}

export default function ProductDetails({ productId: propProductId }) {
  const catalogRevision = useCatalogUpdates();
  let productId = propProductId;
  if (!productId) {
    const parts = window.location.pathname.split("/product/");
    if (parts.length > 1) {
      productId = parts[1].replace(/\/$/, "");
    }
  }

  const [product, setProduct] = useState(null);
  const [related, setRelated] = useState([]);
  const [loading, setLoading] = useState(Boolean(productId));
  const [rawError, setError] = useState(null);
  const error = !productId ? "Product identifier missing" : rawError;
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
  const toastTimerRef = useRef(null);
  const loadedProductIdRef = useRef(null);

  const token = getAuthToken();
  const isAdmin = getStoredUser()?.role === "admin";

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

  const handleReviewSummaryChange = useCallback((nextSummary) => {
    if (!nextSummary) return;
    setProduct((prev) => {
      if (!prev) return prev;
      const nextRating = Number(nextSummary.rating || 0);
      const nextReviews = Number(nextSummary.totalReviews || 0);
      if (Number(prev.rating || 0) === nextRating && Number(prev.reviews || 0) === nextReviews) {
        return prev;
      }
      return {
        ...prev,
        rating: nextRating,
        reviews: nextReviews,
        ratingBreakdown: nextSummary.breakdown,
      };
    });
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    if (!productId) {
      return;
    }

    const isBackground = loadedProductIdRef.current === productId;

    async function loadProduct() {
      if (!isBackground) {
        loadedProductIdRef.current = null;
        setLoading(true);
        setError(null);
      }
      try {
        const res = await cachedFetch(`${PRODUCTS_API}/${productId}`, {}, 30000);
        if (!active) return;
        if (!res.ok) {
          setError("This product is no longer available.");
          setProduct(null);
        } else {
          const data = await res.json();
          if (!active) return;
          loadedProductIdRef.current = productId;
          setProduct(data.product);
          setRelated(data.relatedProducts || []);
          if (!isBackground) {
            setActiveImageIndex(0);
            setIsZooming(false);
            setQuantity(1);
          } else if (typeof data.product?.stock === "number") {
            const maxAllowed = Math.max(1, Math.min(10, data.product.stock));
            setQuantity((q) => Math.min(q, maxAllowed));
          }
        }
      } catch {
        if (active && !isBackground) setError("Failed to load product details.");
      } finally {
        if (active) setLoading(false);
      }
    }

    loadProduct();
    return () => { active = false; };
  }, [productId, catalogRevision]);

  useEffect(() => {
    if (!loading && (error || !product)) {
      if (redirectCountdown <= 0) {
        navigateTo("/shop", { replace: true });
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
    if (!isZooming) setIsZooming(true);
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
      navigateTo("/login");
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
        const res = await cachedFetch(
          CART_API,
          { headers: { Authorization: `Bearer ${token}` } },
          4000
        );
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
      if (e.detail?.refreshCart) {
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
      navigateTo(`/login?redirect=${encodeURIComponent(window.location.pathname)}`);
      return;
    }

    if (isInCart) {
      navigateTo("/cart");
      return;
    }

    if (product.stock <= 0) {
      showToast("This product is sold out");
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
      navigateTo(`/login?redirect=${encodeURIComponent(buyNowCheckoutUrl)}`);
      return;
    }

    if (product.stock <= 0) {
      showToast("This product is sold out");
      return;
    }

    setBuyingNow(true);
    navigateTo(buyNowCheckoutUrl);
  }

  if (loading) {
    return (
      <div className="gl-details-container">
        <Header activeNav="shop" />
        <div className="gl-details-main">
          <div className="gl-shop-empty">
            <p>Loading product...</p>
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
            <h2 className="gl-shop-empty-title">Product Unavailable</h2>
            <p className="gl-shop-empty-desc">
              {error || "The plant you are looking for is currently not available."}
            </p>
            <p style={{ color: "#64776a", fontSize: "0.95rem", margin: "12px 0 20px" }}>
              Redirecting you to the plant catalog in {redirectCountdown} second{redirectCountdown === 1 ? "" : "s"}...
            </p>
            <a
              href="/shop"
              onClick={(e) => {
                e.preventDefault();
                navigateTo("/shop", { replace: true });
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
      : [DEFAULT_PRODUCT_IMAGE];
  const currentImg = images[activeImageIndex] || images[0];
  const galleryImg = optimizeCloudinaryUrl(currentImg, { width: 720 });
  const gallerySrcSet = galleryImg !== currentImg
    ? GALLERY_WIDTHS.map((width) => `${optimizeCloudinaryUrl(currentImg, { width })} ${width}w`).join(", ")
    : undefined;

  const finalPrice =
    typeof product.effectivePrice === "number"
      ? product.effectivePrice
      : typeof product.discountPrice === "number" &&
          product.discountPrice > 0 &&
          product.discountPrice < product.price
      ? product.discountPrice
      : product.price;
  const hasDiscount = finalPrice < product.price;
  const discountPercent =
    hasDiscount && product.price > 0
      ? Math.round(((product.price - finalPrice) / product.price) * 100)
      : 0;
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
              onMouseLeave={() => setIsZooming(false)}
              onMouseMove={handleMouseMove}
            >
              <img
                src={galleryImg}
                srcSet={gallerySrcSet}
                sizes={gallerySrcSet ? GALLERY_SIZES : undefined}
                alt={product.name}
                className="gl-gallery-main-img"
                fetchPriority="high"
                decoding="async"
                onError={(event) => showGalleryFallback(event, 720)}
              />
              {isZooming && (
                <div
                  className="gl-zoom-result"
                  style={{
                    backgroundImage: `url("${currentImg}")`,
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
                    <img
                      src={optimizeCloudinaryUrl(img, { width: 144 })}
                      alt={`${product.name} thumbnail ${idx + 1}`}
                      loading="lazy"
                      decoding="async"
                      onError={(event) => showGalleryFallback(event, 144)}
                    />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="gl-details-info">
            <span className="gl-details-category-pill">
              {product.category?.name || "Product"}
            </span>
            <h1 className="gl-details-title">{product.name}</h1>

            <a href={REVIEW_HASH} className="gl-details-rating-pill">
              <svg viewBox="0 0 24 24" className="gl-details-rating-star" aria-hidden="true">
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
              </svg>
              {Number(product.reviews || 0) > 0 ? (
                <>
                  <strong>{Number(product.rating || 0).toFixed(1)}</strong>
                  <span>
                    ({product.reviews} {product.reviews === 1 ? "review" : "reviews"})
                  </span>
                </>
              ) : (
                <span>No reviews yet</span>
              )}
            </a>

            {product.activeOffer && (
              <div style={{ display: "inline-flex", alignItems: "center", gap: "6px", background: "#fef3c7", color: "#92400e", fontSize: "0.82rem", fontWeight: 700, padding: "5px 12px", borderRadius: "8px", margin: "6px 0 12px", border: "1px dashed #f59e0b" }}>
                <span>Offer: {product.activeOffer.title} ({product.activeOffer.discountPercentage}% OFF)</span>
              </div>
            )}

            <div className="gl-details-pricing">
              <span className="gl-details-price">
                {formatINR(finalPrice)}
              </span>
              {hasDiscount && (
                <>
                  <span className="gl-details-original">
                    {formatINR(product.price)}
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
                <span style={{ color: "#214c34" }}>
                  In Stock ({product.stock} available)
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

            <h3 className="gl-details-desc-title">Product Description</h3>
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
                        navigateTo("/cart");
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
                  title="Manage this product in Admin Panel"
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
                  <span>Manage Product in Admin</span>
                </a>
              )}
            </div>

          </div>
        </section>

        <DeferredProductReviews
          key={product._id}
          productId={product._id}
          onSummaryChange={handleReviewSummaryChange}
        />

        {related.length > 0 && (
          <section className="gl-related-section">
            <h2 className="gl-related-title">Related Products</h2>
            <div className="gl-shop-products-grid">
              {related.map((rp) => {
                const rpPrice =
                  typeof rp.effectivePrice === "number"
                    ? rp.effectivePrice
                    : typeof rp.discountPrice === "number" &&
                        rp.discountPrice > 0 &&
                        rp.discountPrice < rp.price
                    ? rp.discountPrice
                    : rp.price;
                const rpDiscount =
                  rpPrice < rp.price && rp.price > 0
                    ? Math.round(((rp.price - rpPrice) / rp.price) * 100)
                    : 0;
                const rpImg =
                  rp.images && rp.images[0]
                    ? rp.images[0]
                    : DEFAULT_PRODUCT_IMAGE;

                return (
                  <article
                    key={rp._id}
                    className="gl-product-card"
                    onClick={() => navigateTo(`/product/${rp._id}`)}
                  >
                    <div className="gl-product-img-wrap">
                      <img
                        src={optimizeCloudinaryUrl(rpImg, { width: 480 })}
                        alt={rp.name}
                        className="gl-product-img"
                        loading="lazy"
                        decoding="async"
                        onError={(event) => showGalleryFallback(event, 480)}
                      />
                      {rpDiscount > 0 && (
                        <span className="gl-product-discount-pill">
                          -{rpDiscount}%
                        </span>
                      )}
                    </div>
                    <div className="gl-product-body">
                      <span className="gl-product-category">
                        {rp.category?.name || "Product"}
                      </span>
                      <h3 className="gl-product-name">{rp.name}</h3>
                      <div className="gl-product-footer">
                        <span className="gl-product-price">
                          {formatINR(rpPrice)}
                        </span>
                        <span
                          style={{
                            fontSize: "12px",
                            fontWeight: 600,
                            color: rp.stock > 0 ? "#214c34" : "#b91c1c",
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
