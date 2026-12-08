import { useEffect, useState, useCallback, useRef } from "react";
import "./Shop.css";
import Header from "../../components/common/Header.jsx";

import {
  CART_API,
  CATEGORIES_API,
  PRODUCTS_API,
  WISHLIST_API,
} from "../../config/api.js";
import { cachedFetch, notifyCountsUpdated } from "../../utils/cachedFetch.js";
import { navigateTo } from "../../utils/navigation.js";
import { formatINR } from "../../utils/orders.js";
import useCatalogUpdates from "../../hooks/useCatalogUpdates.js";
import { getAuthToken, getStoredUser } from "../../utils/auth.js";
import { DEFAULT_PRODUCT_IMAGE, optimizeCloudinaryUrl } from "../../config/cloudinaryAssets.js";

function readShopStateFromUrl() {
  const urlParams = new URLSearchParams(window.location.search);
  const parsedPage = Number(urlParams.get("page"));
  return {
    search: urlParams.get("q") || urlParams.get("search") || "",
    category: urlParams.get("category") || "",
    sortBy: urlParams.get("sort") || urlParams.get("sortBy") || "newest",
    minPrice: urlParams.get("minPrice") || "",
    maxPrice: urlParams.get("maxPrice") || "",
    page: Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1,
  };
}

export default function Shop() {
  const catalogRevision = useCatalogUpdates();
  const productRequestRef = useRef(0);
  const prevCatalogRevisionRef = useRef(catalogRevision);
  const toastTimeoutRef = useRef(null);
  const addingTimeoutRef = useRef(null);
  const initialState = readShopStateFromUrl();

  const [categories, setCategories] = useState([]);
  const [products, setProducts] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(initialState.page);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState(initialState.search);
  const [selectedCategory, setSelectedCategory] = useState(initialState.category);
  const [sortBy, setSortBy] = useState(initialState.sortBy);
  const [minPrice, setMinPrice] = useState(initialState.minPrice);
  const [maxPrice, setMaxPrice] = useState(initialState.maxPrice);
  const [appliedMinPrice, setAppliedMinPrice] = useState(initialState.minPrice);
  const [appliedMaxPrice, setAppliedMaxPrice] = useState(initialState.maxPrice);

  const [wishlistIds, setWishlistIds] = useState(new Set());
  const [cartProductIds, setCartProductIds] = useState(new Set());
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [hoveredIds, setHoveredIds] = useState(() => new Set());
  const [toastMessage, setToastMessage] = useState("");
  const [addingId, setAddingId] = useState(null);

  const markCardHovered = useCallback((id) => {
    setHoveredIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  const token = getAuthToken();
  const isAdmin = getStoredUser()?.role === "admin";

  const showToast = useCallback((msg) => {
    if (toastTimeoutRef.current) {
      clearTimeout(toastTimeoutRef.current);
    }
    setToastMessage(msg);
    toastTimeoutRef.current = setTimeout(() => {
      setToastMessage("");
      toastTimeoutRef.current = null;
    }, 2800);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
      if (addingTimeoutRef.current) clearTimeout(addingTimeoutRef.current);
    };
  }, []);

  useEffect(() => {
    function handleShopSearch(e) {
      setSearch(e.detail?.query ?? "");
      setPage(1);
    }
    function handlePopState() {
      if (window.location.pathname !== "/shop") return;
      const next = readShopStateFromUrl();
      setSearch(next.search);
      setSelectedCategory(next.category);
      setSortBy(next.sortBy);
      setMinPrice(next.minPrice);
      setMaxPrice(next.maxPrice);
      setAppliedMinPrice(next.minPrice);
      setAppliedMaxPrice(next.maxPrice);
      setPage(next.page);
    }
    window.addEventListener("greenleaf-shop-search", handleShopSearch);
    window.addEventListener("popstate", handlePopState);
    window.addEventListener("greenleaf-navigate", handlePopState);
    return () => {
      window.removeEventListener("greenleaf-shop-search", handleShopSearch);
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener("greenleaf-navigate", handlePopState);
    };
  }, []);

  useEffect(() => {
    const params = new URLSearchParams();
    if (search.trim()) params.set("q", search.trim());
    if (selectedCategory) params.set("category", selectedCategory);
    if (appliedMinPrice) params.set("minPrice", appliedMinPrice);
    if (appliedMaxPrice) params.set("maxPrice", appliedMaxPrice);
    if (sortBy && sortBy !== "newest") params.set("sort", sortBy);
    if (page > 1) params.set("page", String(page));
    const queryString = params.toString();
    const nextUrl = queryString ? `/shop?${queryString}` : "/shop";
    const currentUrl = `${window.location.pathname}${window.location.search}`;
    if (currentUrl !== nextUrl) {
      window.history.replaceState({}, "", nextUrl);
    }
  }, [search, selectedCategory, appliedMinPrice, appliedMaxPrice, sortBy, page]);

  useEffect(() => {
    async function loadCategories() {
      try {
        const res = await cachedFetch(CATEGORIES_API, {}, 60000);
        if (res.ok) {
          const data = await res.json();
          setCategories(data.categories || []);
        }
      } catch {}
    }
    loadCategories();
  }, []);

  useEffect(() => {
    if (!token) return;
    async function loadWishlist() {
      try {
        const res = await cachedFetch(
          WISHLIST_API,
          { headers: { Authorization: `Bearer ${token}` } },
          8000
        );
        if (res.ok) {
          const data = await res.json();
          const ids = new Set((data.items || []).map((p) => p._id));
          setWishlistIds(ids);
        }
      } catch {}
    }
    loadWishlist();
  }, [token]);

  const fetchProducts = useCallback(async ({ background = false } = {}) => {
    const request = ++productRequestRef.current;
    if (!background) {
      setLoading(true);
    }
    try {
      const params = new URLSearchParams();
      if (search.trim()) {
        params.set("q", search.trim());
      }
      if (selectedCategory) params.set("category", selectedCategory);
      if (appliedMinPrice) params.set("minPrice", appliedMinPrice);
      if (appliedMaxPrice) params.set("maxPrice", appliedMaxPrice);
      params.set("sort", sortBy);
      params.set("page", String(page));
      params.set("limit", "12");

      const res = await cachedFetch(`${PRODUCTS_API}?${params.toString()}`, {}, 30000);
      if (res.ok) {
        const data = await res.json();
        if (request !== productRequestRef.current) return;
        setProducts(data.products || []);
        setTotal(data.total || 0);
        setTotalPages(data.totalPages || 1);
        if (typeof data.page === "number" && data.page !== page) {
          setPage(data.page);
        }
        if (data.availableCategories && data.availableCategories.length > 0) {
          setCategories(data.availableCategories);
        }
      }
    } catch {
      if (request === productRequestRef.current && !background) setProducts([]);
    } finally {
      if (request === productRequestRef.current) setLoading(false);
    }
  }, [search, selectedCategory, appliedMinPrice, appliedMaxPrice, sortBy, page]);

  useEffect(() => {
    const isCatalogOnlyRefresh = prevCatalogRevisionRef.current !== catalogRevision;
    prevCatalogRevisionRef.current = catalogRevision;
    fetchProducts({ background: isCatalogOnlyRefresh });
    return () => {
      productRequestRef.current += 1;
    };
  }, [fetchProducts, catalogRevision]);

  function handleCategoryChange(catId) {
    setSelectedCategory(catId);
    setPage(1);
  }

  function handleApplyPriceFilter(e) {
    e.preventDefault();
    setAppliedMinPrice(minPrice);
    setAppliedMaxPrice(maxPrice);
    setPage(1);
  }

  function handlePricePreset(minVal, maxVal) {
    setMinPrice(minVal);
    setMaxPrice(maxVal);
    setAppliedMinPrice(minVal);
    setAppliedMaxPrice(maxVal);
    setPage(1);
  }

  function handleResetFilters() {
    setSearch("");
    setSelectedCategory("");
    setMinPrice("");
    setMaxPrice("");
    setAppliedMinPrice("");
    setAppliedMaxPrice("");
    setSortBy("newest");
    setPage(1);
  }

  async function handleToggleWishlist(e, productId) {
    e.stopPropagation();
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
        body: JSON.stringify({ productId }),
      });

      if (res.ok) {
        const data = await res.json();
        setWishlistIds((prev) => {
          const next = new Set(prev);
          if (data.isWishlisted) {
            next.add(productId);
          } else {
            next.delete(productId);
          }
          return next;
        });
        notifyCountsUpdated({
          ...(typeof data.count === "number" ? { wishlistCount: data.count } : { refreshWishlist: true }),
        });
        showToast(data.message || (data.isWishlisted ? "Saved to Wishlist" : "Removed from Wishlist"));
      }
    } catch {
      showToast("Error updating wishlist");
    }
  }

  useEffect(() => {
    if (!token) return;
    let active = true;

    async function loadCartIds() {
      try {
        const res = await cachedFetch(
          CART_API,
          { headers: { Authorization: `Bearer ${token}` } },
          4000
        );
        if (res.ok) {
          const data = await res.json();
          if (active) {
            const ids = new Set(
              (data.items || []).map((item) => String(item.product?._id || item.product))
            );
            setCartProductIds(ids);
          }
        }
      } catch {}
    }

    loadCartIds();

    function onCountsUpdate(e) {
      if (e.detail?.refreshCart) {
        loadCartIds();
      }
    }

    window.addEventListener("greenleaf-counts-updated", onCountsUpdate);
    return () => {
      active = false;
      window.removeEventListener("greenleaf-counts-updated", onCountsUpdate);
    };
  }, [token]);

  async function handleAddToCart(e, product) {
    e.stopPropagation();
    if (!token) {
      navigateTo("/login");
      return;
    }

    if (cartProductIds.has(product._id)) {
      navigateTo("/cart");
      return;
    }

    setAddingId(product._id);
    try {
      const res = await fetch(`${CART_API}/add`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ productId: product._id, quantity: 1 }),
      });

      const data = await res.json();
      if (res.ok) {
        setCartProductIds((prev) => new Set([...prev, product._id]));
        showToast(`Added ${product.name} to Cart!`);
        const wasWishlisted = wishlistIds.has(product._id);
        if (wasWishlisted) {
          setWishlistIds((prev) => {
            const next = new Set(prev);
            next.delete(product._id);
            return next;
          });
        }
        notifyCountsUpdated({
          ...(typeof data.itemsCount === "number" ? { cartCount: data.itemsCount } : { refreshCart: true }),
          ...(wasWishlisted ? { refreshWishlist: true } : {}),
        });
      } else {
        if (res.status === 400 && data.message?.includes("already in your cart")) {
          setCartProductIds((prev) => new Set([...prev, product._id]));
        }
        showToast(data.message || "Failed to add to cart");
      }
    } catch {
      showToast("Error adding item to cart");
    } finally {
      if (addingTimeoutRef.current) clearTimeout(addingTimeoutRef.current);
      addingTimeoutRef.current = setTimeout(() => {
        setAddingId(null);
        addingTimeoutRef.current = null;
      }, 600);
    }
  }

  const activeCategoryObj = categories.find((c) => c._id === selectedCategory);
  const activePricePreset =
    appliedMinPrice === "" && appliedMaxPrice === "1000"
      ? "under-1000"
      : appliedMinPrice === "1000" && appliedMaxPrice === "2000"
      ? "1000-2000"
      : appliedMinPrice === "2000" && appliedMaxPrice === ""
      ? "above-2000"
      : appliedMinPrice === "" && appliedMaxPrice === ""
      ? "all"
      : "custom";

  const activeFilterCount =
    (selectedCategory ? 1 : 0) +
    (search ? 1 : 0) +
    (appliedMinPrice || appliedMaxPrice ? 1 : 0);

  return (
    <div className="gl-shop-container">
      <Header initialSearch={search} activeNav="shop" />

      <div className="gl-shop-breadcrumbs-wrap">
        <div className="gl-shop-breadcrumbs">
          <a href="/" className="gl-hero-breadcrumb-link">Home</a>
          <span className="gl-hero-breadcrumb-sep">/</span>
          <a href="/shop" className="gl-hero-breadcrumb-link">Shop</a>
          {activeCategoryObj && (
            <>
              <span className="gl-hero-breadcrumb-sep">/</span>
              <span className="gl-hero-breadcrumb-current">{activeCategoryObj.name}</span>
            </>
          )}
        </div>
      </div>

      <div className="gl-shop-layout">
        <div className="gl-shop-mobile-filter-bar">
          <button
            type="button"
            className={`gl-shop-mobile-filter-toggle ${mobileFiltersOpen ? "is-open" : ""}`}
            onClick={() => setMobileFiltersOpen((prev) => !prev)}
            aria-expanded={mobileFiltersOpen}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
            </svg>
            <span>{mobileFiltersOpen ? "Hide Filters" : "Filters & Price"}</span>
            {activeFilterCount > 0 && (
              <span className="gl-shop-mobile-filter-count">{activeFilterCount}</span>
            )}
          </button>

          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="gl-shop-reset-btn"
            >
              Reset All
            </button>
          )}
        </div>

        <aside className={`gl-shop-sidebar ${mobileFiltersOpen ? "is-mobile-open" : ""}`}>
          <div className="gl-shop-filter-header">
            <div className="gl-filter-title-wrap">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                style={{ width: "18px", height: "18px", color: "#214c34" }}
                aria-hidden="true"
              >
                <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" />
              </svg>
              <h2 className="gl-shop-filter-title">Filters</h2>
            </div>
            {(selectedCategory || search || appliedMinPrice || appliedMaxPrice) && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="gl-shop-reset-btn"
              >
                Reset All
              </button>
            )}
          </div>

          <fieldset className="gl-shop-filter-group gl-category-filter">
            <legend className="gl-shop-filter-label">Categories</legend>
            <label className="gl-category-option">
              <input
                type="radio"
                name="shop-category"
                checked={!selectedCategory}
                onChange={() => handleCategoryChange("")}
              />
              <span>All Products</span>
            </label>
            {categories.map((category) => (
              <label className="gl-category-option" key={category._id}>
                <input
                  type="radio"
                  name="shop-category"
                  checked={selectedCategory === category._id}
                  onChange={() => handleCategoryChange(category._id)}
                />
                <span>{category.name}</span>
                {category.count !== undefined && (
                  <span className="gl-category-count">{category.count}</span>
                )}
              </label>
            ))}
          </fieldset>

          <div className="gl-shop-filter-group">
            <span className="gl-shop-filter-label">Price Filter</span>

            <div className="gl-price-presets">
              <button
                type="button"
                className={`gl-price-chip ${activePricePreset === "all" ? "active" : ""}`}
                onClick={() => handlePricePreset("", "")}
              >
                All Prices
              </button>
              <button
                type="button"
                className={`gl-price-chip ${activePricePreset === "under-1000" ? "active" : ""}`}
                onClick={() => handlePricePreset("", "1000")}
              >
                Under ₹1,000
              </button>
              <button
                type="button"
                className={`gl-price-chip ${activePricePreset === "1000-2000" ? "active" : ""}`}
                onClick={() => handlePricePreset("1000", "2000")}
              >
                ₹1,000 – ₹2,000
              </button>
              <button
                type="button"
                className={`gl-price-chip ${activePricePreset === "above-2000" ? "active" : ""}`}
                onClick={() => handlePricePreset("2000", "")}
              >
                Above ₹2,000
              </button>
            </div>

            <form onSubmit={handleApplyPriceFilter} className="gl-custom-price-form">
              <div className="gl-shop-price-inputs">
                <div className="gl-price-input-wrapper">
                  <span className="gl-currency-prefix">₹</span>
                  <input
                    type="number"
                    placeholder="Min"
                    value={minPrice}
                    onChange={(e) => setMinPrice(e.target.value)}
                    className="gl-shop-price-input"
                    min="0"
                  />
                </div>
                <span className="gl-price-sep">–</span>
                <div className="gl-price-input-wrapper">
                  <span className="gl-currency-prefix">₹</span>
                  <input
                    type="number"
                    placeholder="Max"
                    value={maxPrice}
                    onChange={(e) => setMaxPrice(e.target.value)}
                    className="gl-shop-price-input"
                    min="0"
                  />
                </div>
              </div>
              <button type="submit" className="gl-shop-price-apply-btn">
                Apply Custom Range
              </button>
            </form>
          </div>
        </aside>

        <main className="gl-shop-content">
          <div className="gl-shop-top-controls">
            <div className="gl-shop-count-info">
              {loading ? (
                <div className="gl-count-shimmer">Loading products...</div>
              ) : (
                <div className="gl-count-text">
                  Showing <strong>{products.length}</strong> of <strong>{total}</strong> products
                  {search && <span className="gl-search-term-badge"> matching &ldquo;{search}&rdquo;</span>}
                </div>
              )}
            </div>

            <div className="gl-shop-sort-wrap">
              <label htmlFor="shop-sort" className="gl-shop-sort-label">
                Sort by
              </label>
              <select
                id="shop-sort"
                value={sortBy}
                onChange={(e) => {
                  setSortBy(e.target.value);
                  setPage(1);
                }}
                className="gl-shop-sort-select"
              >
                <option value="newest">Newest Arrivals</option>
                <option value="price-low">Price: Low to High</option>
                <option value="price-high">Price: High to Low</option>
                <option value="name-asc">Name: A to Z</option>
                <option value="name-desc">Name: Z to A</option>
              </select>
            </div>
          </div>

          {loading ? (
            <div className="gl-shop-products-grid">
              {[...Array(6)].map((_, idx) => (
                <div key={idx} className="gl-product-skeleton">
                  <div className="gl-skeleton-img" />
                  <div className="gl-skeleton-body">
                    <div className="gl-skeleton-line short" />
                    <div className="gl-skeleton-line title" />
                    <div className="gl-skeleton-line price" />
                  </div>
                </div>
              ))}
            </div>
          ) : products.length === 0 ? (
            <div className="gl-shop-empty">
              <div className="gl-empty-icon-wrap">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  className="gl-shop-empty-icon"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
              </div>
              <h3 className="gl-shop-empty-title">No products found</h3>
              <p className="gl-shop-empty-desc">
                We couldn&apos;t find any plants matching your active criteria. Try broadening your
                price filters or clearing your search term.
              </p>
              <button
                type="button"
                onClick={handleResetFilters}
                className="gl-reset-filters-btn"
              >
                Reset All Filters
              </button>
            </div>
          ) : (
            <>
              <div className="gl-shop-products-grid">
                {products.map((p, idx) => {
                  const isWishlisted = wishlistIds.has(p._id);
                  const finalPrice =
                    typeof p.effectivePrice === "number"
                      ? p.effectivePrice
                      : typeof p.discountPrice === "number" &&
                          p.discountPrice > 0 &&
                          p.discountPrice < p.price
                      ? p.discountPrice
                      : p.price;
                  const hasDiscount = finalPrice < p.price;
                  const discountPercent =
                    hasDiscount && p.price > 0
                      ? Math.round(((p.price - finalPrice) / p.price) * 100)
                      : 0;
                  const primaryImg =
                    p.images && p.images[0]
                      ? p.images[0]
                      : DEFAULT_PRODUCT_IMAGE;
                  const secondaryImg = p.images && p.images.length > 1 ? p.images[1] : null;
                  const showSecondary = Boolean(secondaryImg && hoveredIds.has(p._id));

                  return (
                    <article
                      key={p._id}
                      className="gl-product-card"
                      onMouseEnter={() => secondaryImg && markCardHovered(p._id)}
                      onFocus={() => secondaryImg && markCardHovered(p._id)}
                      onClick={() => navigateTo(`/product/${p._id}`)}
                    >
                      <div className="gl-product-img-wrap">
                        <img
                          src={optimizeCloudinaryUrl(primaryImg, { width: 600 })}
                          alt={p.name}
                          className={`gl-product-img gl-product-img-main ${
                            showSecondary ? "has-secondary" : ""
                          }`}
                          loading={idx < 4 ? "eager" : "lazy"}
                          fetchPriority={idx < 4 ? "high" : "auto"}
                          decoding="async"
                          onError={(e) => {
                            e.currentTarget.onerror = null;
                            e.currentTarget.src = DEFAULT_PRODUCT_IMAGE;
                          }}
                        />

                        {showSecondary && (
                          <img
                            src={secondaryImg}
                            alt={`${p.name} lifestyle`}
                            className="gl-product-img gl-product-img-hover"
                            loading="lazy"
                            decoding="async"
                            onError={(e) => {
                              e.currentTarget.style.display = "none";
                            }}
                          />
                        )}

                        {!isAdmin && (
                          <button
                            type="button"
                            className={`gl-product-wish-btn ${isWishlisted ? "active" : ""}`}
                            onClick={(e) => handleToggleWishlist(e, p._id)}
                            title={isWishlisted ? "Remove from Wishlist" : "Save to Wishlist"}
                            aria-label={isWishlisted ? "Remove from Wishlist" : "Save to Wishlist"}
                          >
                            <svg
                              viewBox="0 0 24 24"
                              fill={isWishlisted ? "currentColor" : "none"}
                              stroke="currentColor"
                              strokeWidth="2.2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              style={{ width: "18px", height: "18px" }}
                              aria-hidden="true"
                            >
                              <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                            </svg>
                          </button>
                        )}

                        {discountPercent > 0 && (
                          <span className="gl-product-discount-pill">
                            Save {discountPercent}%
                          </span>
                        )}

                        <span
                          className={`gl-product-stock-tag ${
                            p.stock > 0 ? "in-stock" : "out-stock"
                          }`}
                        >
                          <span className="gl-stock-dot" />
                          {p.stock > 0 ? "In Stock" : "Sold Out"}
                        </span>
                      </div>

                      <div className="gl-product-body">
                        <div className="gl-product-meta-row">
                          <span className="gl-product-category">
                            {p.category?.name || "Product"}
                          </span>
                          <div className="gl-rating-pill">
                            <svg viewBox="0 0 24 24" style={{ width: "11px", height: "11px", fill: "#eab308" }} aria-hidden="true">
                              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                            </svg>
                            <span className="gl-score">
                              {Number(p.reviews || 0) > 0 && Number(p.rating || 0) > 0
                                ? `${Number(p.rating).toFixed(1)} (${p.reviews})`
                                : "New"}
                            </span>
                          </div>
                        </div>

                        <h3 className="gl-product-name">{p.name}</h3>

                        {p.highlights && p.highlights.length > 0 && (
                          <div className="gl-product-highlights">
                            {p.highlights.slice(0, 2).map((h, i) => (
                              <span key={i} className="gl-product-highlight-pill">
                                {h}
                              </span>
                            ))}
                          </div>
                        )}

                        <div className="gl-product-footer">
                          <div className="gl-product-price-wrap">
                            <span className="gl-product-price">
                              {formatINR(finalPrice)}
                            </span>
                            {hasDiscount && (
                              <span className="gl-product-original-price">
                                {formatINR(p.price)}
                              </span>
                            )}
                          </div>

                          {!isAdmin ? (
                            cartProductIds.has(p._id) ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  navigateTo("/cart");
                                }}
                                className="gl-product-add-cart-btn added"
                                title="Already in cart - view cart"
                              >
                                <svg
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2.2"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  style={{ width: "16px", height: "16px" }}
                                >
                                  <polyline points="20 6 9 17 4 12" />
                                </svg>
                                <span>Go to Cart</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={p.stock <= 0 || addingId === p._id}
                                onClick={(e) => handleAddToCart(e, p)}
                                className={`gl-product-add-cart-btn ${
                                  addingId === p._id ? "added" : ""
                                }`}
                              >
                                {addingId === p._id ? (
                                  <>
                                    <svg
                                      viewBox="0 0 24 24"
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="2.5"
                                      style={{ width: "16px", height: "16px" }}
                                    >
                                      <polyline points="20 6 9 17 4 12" />
                                    </svg>
                                    <span>Added!</span>
                                  </>
                                ) : (
                                  <>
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
                                      <circle cx="9" cy="21" r="1" />
                                      <circle cx="20" cy="21" r="1" />
                                      <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
                                    </svg>
                                    <span>Add to Cart</span>
                                  </>
                                )}
                              </button>
                            )
                          ) : (
                            <a
                              href="/admin/products"
                              onClick={(e) => e.stopPropagation()}
                              className="gl-product-add-cart-btn"
                              style={{ background: "#214c34", textDecoration: "none" }}
                              title="Manage this product in Admin"
                            >
                              <svg
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2.2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                style={{ width: "15px", height: "15px" }}
                              >
                                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                              </svg>
                              <span>Manage</span>
                            </a>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>

              {totalPages > 1 && (
                <div className="gl-shop-pagination">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="gl-shop-page-btn nav-btn"
                  >
                    ← Previous
                  </button>

                  <div className="gl-pagination-numbers">
                    {[...Array(totalPages)].map((_, idx) => {
                      const pageNum = idx + 1;
                      return (
                        <button
                          key={pageNum}
                          type="button"
                          className={`gl-shop-page-btn ${pageNum === page ? "active" : ""}`}
                          onClick={() => setPage(pageNum)}
                        >
                          {pageNum}
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="gl-shop-page-btn nav-btn"
                  >
                    Next →
                  </button>
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {toastMessage && (
        <div className="gl-shop-toast">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            style={{ width: "18px", height: "18px", color: "#4ade80" }}
            aria-hidden="true"
          >
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
            <polyline points="22 4 12 14.01 9 11.01" />
          </svg>
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
