import { useEffect, useLayoutEffect, useRef, useState } from "react";
import "./Home.css";
import "./HomeHero.css";
import HomeHero from "./HomeHero.jsx";
import Header from "../../components/common/Header.jsx";
import {
  AUTH_API,
  CATEGORIES_API,
  PRODUCTS_API,
} from "../../config/api.js";
import { cachedFetch } from "../../utils/cachedFetch.js";
import { formatINR } from "../../utils/orders.js";
import useCatalogUpdates from "../../hooks/useCatalogUpdates.js";
import { getAuthToken, getStoredUser } from "../../utils/auth.js";
import {
  CLOUDINARY_CATEGORY_FALLBACKS,
  CLOUDINARY_PRODUCT_FALLBACKS,
  optimizeCloudinaryUrl,
} from "../../config/cloudinaryAssets.js";

function readWelcomeName() {
  const justLoggedIn = sessionStorage.getItem("greenleafJustLoggedIn") === "true";
  const welcomeParam = new URLSearchParams(window.location.search).get("welcome") === "true";
  if (!justLoggedIn && !welcomeParam) return null;
  return sessionStorage.getItem("greenleafWelcomeUser") || getStoredUser()?.name || "";
}

function mapHomeCategories(categories) {
  return categories.filter((category) => !category.isDeleted).map((category, index) => {
    const fallback = CLOUDINARY_CATEGORY_FALLBACKS[index % CLOUDINARY_CATEGORY_FALLBACKS.length];
    return {
      id: String(category._id),
      _id: String(category._id),
      tag: category.tag || "",
      title: category.name,
      desc: category.description || "Explore products in this category.",
      img: category.image || fallback,
      fallback,
      href: `/shop?category=${category._id}`,
    };
  });
}

function mapHomeProducts(products) {
  const fallbackImgs = CLOUDINARY_PRODUCT_FALLBACKS;
  return products.filter((product) =>
    product?.category && !product.category.isDeleted && product.isPublished &&
    !product.isDeleted && !product.isBlocked && product.stock > 0
  ).map((p, idx) => {
    const fallback = fallbackImgs[idx % fallbackImgs.length];
    const img =
      Array.isArray(p.images) && p.images.length > 0 && p.images[0]
        ? p.images[0]
        : fallback;
    const resolvedPrice =
      typeof p.effectivePrice === "number"
        ? p.effectivePrice
        : typeof p.discountPrice === "number" &&
            p.discountPrice > 0 &&
            p.discountPrice < p.price
        ? p.discountPrice
        : p.price;
    const hasDiscount = resolvedPrice < p.price;
    const traits =
      Array.isArray(p.highlights) && p.highlights.length > 0
        ? p.highlights.slice(0, 2)
        : [];

    const catTags = ["all"];
    const allHighlights = Array.isArray(p.highlights) ? p.highlights.join(" ") : "";
    const textContent = `${p.name} ${p.description || ""} ${allHighlights} ${p.category?.name || ""}`.toLowerCase();
    if (textContent.includes("pet") || textContent.includes("safe")) {
      catTags.push("pet-friendly");
    }
    if (textContent.includes("low") || textContent.includes("light") || textContent.includes("shade")) {
      catTags.push("low-light");
    }
    if (textContent.includes("air") || textContent.includes("purif") || textContent.includes("clean")) {
      catTags.push("air-purifying");
    }

    return {
      id: String(p._id),
      _id: String(p._id),
      name: p.name,
      latin:
        p.latin ||
        (p.category?.name || "") ||
        (p.description ? p.description.split(".")[0].slice(0, 36) : "") ||
        "Plant",
      tag:
        p.tag ||
        (hasDiscount
          ? "Special Price"
          : p.stock < 5
          ? "Limited Stock"
          : ""),
      traits,
      rating: typeof p.rating === "number" && p.rating > 0 ? p.rating : null,
      reviews: typeof p.reviews === "number" && p.reviews > 0 ? p.reviews : 0,
      price: resolvedPrice,
      originalPrice: hasDiscount ? p.price : null,
      categories: catTags,
      img,
      fallback,
      stock: p.stock,
      category: p.category,
    };
  });
}

export default function Home() {
  const catalogRevision = useCatalogUpdates();
  const categoriesLoaded = useRef(false);
  const productsLoaded = useRef(false);
  const [categories, setCategories] = useState([]);
  const [products, setProducts] = useState([]);
  const [loadingCategories, setLoadingCategories] = useState(true);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [activeTab, setActiveTab] = useState("all");
  const [welcomePreference, setWelcomePreference] = useState(readWelcomeName);

  const token = typeof window !== "undefined" ? getAuthToken() : null;

  const [currentUser, setCurrentUser] = useState(() => getStoredUser());
  const showWelcomeNotification = welcomePreference !== null;
  const welcomeFullName = (welcomePreference || currentUser?.name || "Member").trim();
  const welcomeName = welcomeFullName.length <= 18 ? welcomeFullName : welcomeFullName.split(" ")[0];

  useLayoutEffect(() => {
    const shell = document.getElementById?.("greenleaf-home-shell");
    if (!shell) return;
    shell.remove();
    if (window.location.hash === "#categories") {
      document.getElementById("categories")?.scrollIntoView?.();
    }
  }, []);

  useEffect(() => {
    let isMounted = true;

    async function loadCategories() {
      if (!categoriesLoaded.current) setLoadingCategories(true);
      try {
        const response = await cachedFetch(CATEGORIES_API, {}, 60000);
        const data = response.ok ? await response.json() : null;
        if (isMounted && Array.isArray(data?.categories)) {
          setCategories(mapHomeCategories(data.categories));
          categoriesLoaded.current = true;
        }
      } catch {
        // Keep the last successful categories visible during a transient refresh failure.
      } finally {
        if (isMounted) setLoadingCategories(false);
      }
    }

    async function loadProducts() {
      if (!productsLoaded.current) setLoadingProducts(true);
      try {
        const response = await cachedFetch(`${PRODUCTS_API}?limit=24&sort=newest`, {}, 30000);
        const data = response.ok ? await response.json() : null;
        if (isMounted && Array.isArray(data?.products)) {
          setProducts(mapHomeProducts(data.products));
          productsLoaded.current = true;
        }
      } catch {
        // Keep the last successful products visible during a transient refresh failure.
      } finally {
        if (isMounted) setLoadingProducts(false);
      }
    }

    loadCategories();
    loadProducts();
    return () => {
      isMounted = false;
    };
  }, [catalogRevision]);

  useEffect(() => {
    if (!showWelcomeNotification) return;
    sessionStorage.removeItem("greenleafJustLoggedIn");
    sessionStorage.removeItem("greenleafWelcomeUser");
    const timer = setTimeout(() => {
      setWelcomePreference(null);
    }, 5000);
    return () => clearTimeout(timer);
  }, [showWelcomeNotification]);

  useEffect(() => {
    if (!token) return;
    async function loadUserData() {
      try {
        const response = await cachedFetch(
          `${AUTH_API}/me`,
          { headers: { Authorization: `Bearer ${token}` } },
          15000
        ).catch(() => null);

        if (response && response.ok) {
          const data = await response.json();
          if (data.user) {
            setCurrentUser(data.user);
          }
        }
      } catch {}
    }
    loadUserData();
  }, [token]);

  const filteredProducts = products.filter((p) => {
    const pCats = Array.isArray(p.categories) ? p.categories : ["all"];
    const traits = Array.isArray(p.traits) ? p.traits : [];
    const matchesTab =
      activeTab === "all" ||
      pCats.includes(activeTab) ||
      traits.some((t) => t.toLowerCase().includes(activeTab.replace("-", " "))) ||
      (p.category?.name && p.category.name.toLowerCase().includes(activeTab.replace("-", " ")));
    return matchesTab;
  });

  return (
    <div className="gl-home-page">
      <Header activeNav="home" />

      <HomeHero />

      <section id="categories" className="gl-section-container">
        <div className="gl-section-header-row">
          <div>
            <span className="gl-eyebrow">Plant Collections</span>
            <h2 className="gl-section-title">Shop by Category</h2>
            <p className="gl-section-sub">
              Find the perfect plant for every room, lighting condition, and lifestyle.
            </p>
          </div>
          <a href="/shop" className="gl-view-all-link">
            <span>View all plants</span>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ width: "15px", height: "15px" }}
              aria-hidden="true"
            >
              <line x1="5" y1="12" x2="19" y2="12" />
              <polyline points="12 5 19 12 12 19" />
            </svg>
          </a>
        </div>

        {loadingCategories ? (
          <div style={{ textAlign: "center", padding: "48px 0", color: "#64776a" }}>
            <p>Loading categories...</p>
          </div>
        ) : categories.length === 0 ? (
          <div style={{ textAlign: "center", padding: "48px 0", color: "#64776a" }}>
            <p>No categories are currently available.</p>
          </div>
        ) : (
          <div className="gl-category-grid">
            {categories.map((cat) => (
              <a key={cat.id} href={cat.href || "/shop"} className="gl-category-card">
                <div className="gl-category-img-box">
                  <img
                    src={optimizeCloudinaryUrl(cat.img, { width: 600 })}
                    alt={cat.title}
                    className="gl-category-img"
                    loading="lazy"
                    decoding="async"
                    onError={(e) => {
                      e.currentTarget.onerror = null;
                      e.currentTarget.src = cat.fallback;
                    }}
                  />
                  {cat.tag && <span className="gl-category-tag">{cat.tag}</span>}
                </div>
                <div className="gl-category-body">
                  <h3 className="gl-category-title">{cat.title}</h3>
                  <p className="gl-category-desc">{cat.desc}</p>
                </div>
              </a>
            ))}
          </div>
        )}
      </section>

      <section id="popular-plants" className="gl-section-container">
        <div className="gl-section-header-row">
          <div>
            <span className="gl-eyebrow">Available Plants</span>
            <h2 className="gl-section-title">Popular Plants</h2>
            <p className="gl-section-sub">
              Browse plants available in our shop.
            </p>
          </div>

          <div className="gl-filter-tabs">
            {[
              { id: "all", label: "All Plants" },
              { id: "pet-friendly", label: "Pet-Friendly" },
              { id: "low-light", label: "Low Light" },
              { id: "air-purifying", label: "Air Purifying" },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`gl-filter-tab ${activeTab === tab.id ? "active" : ""}`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {loadingProducts ? (
          <div style={{ textAlign: "center", padding: "64px 0", color: "#64776a" }}>
            <p>Loading plants...</p>
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="gl-shop-empty" style={{ padding: "48px 24px", textAlign: "center" }}>
            <h3 className="gl-shop-empty-title" style={{ fontSize: "1.25rem", marginBottom: "8px" }}>
              No Plants Available
            </h3>
            <p className="gl-shop-empty-desc" style={{ color: "#64776a" }}>
              No plants match this selection right now.
            </p>
            <a
              href="/shop"
              className="gl-product-add-cart-btn"
              style={{ display: "inline-flex", textDecoration: "none", marginTop: "16px" }}
            >
              Browse All Plants
            </a>
          </div>
        ) : (
          <div className="gl-products-grid">
            {filteredProducts.map((p) => {
              const productId = String(p.id || p._id);
              return (
                <a
                  key={productId}
                  href={`/product/${productId}`}
                  className="gl-product-card"
                  style={{ textDecoration: "none", color: "inherit" }}
                >
                  <div className="gl-product-img-box">
                    <img
                      src={optimizeCloudinaryUrl(p.img, { width: 600 })}
                      alt={p.name}
                      className="gl-product-img"
                      loading="lazy"
                      decoding="async"
                      onError={(e) => {
                        e.currentTarget.onerror = null;
                        e.currentTarget.src = p.fallback;
                      }}
                    />
                    {p.tag && <span className="gl-product-tag">{p.tag}</span>}
                  </div>

                  <div className="gl-product-body">
                    <div className="gl-product-traits">
                      {(p.traits || []).map((t, traitIdx) => (
                        <span key={traitIdx} className="gl-trait-pill">{t}</span>
                      ))}
                    </div>

                    <h3 className="gl-product-name">{p.name}</h3>
                    <p className="gl-product-latin">{p.latin}</p>

                    {p.rating && (
                      <div className="gl-rating-row">
                        <div className="gl-stars">
                          {[...Array(5)].map((_, i) => (
                            <svg key={i} viewBox="0 0 24 24" aria-hidden="true">
                              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                            </svg>
                          ))}
                        </div>
                        <span className="gl-rating-val">{p.rating}</span>
                        {p.reviews > 0 && <span className="gl-rating-count">({p.reviews})</span>}
                      </div>
                    )}

                    <div className="gl-product-footer">
                      <div className="gl-price-box">
                        <span className="gl-price-current">{formatINR(p.price)}</span>
                        {p.originalPrice && (
                          <span className="gl-price-original">
                            {formatINR(p.originalPrice)}
                          </span>
                        )}
                      </div>

                      <span className="gl-view-product-link">
                        <span>View</span>
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          style={{ width: "13px", height: "13px" }}
                          aria-hidden="true"
                        >
                          <line x1="5" y1="12" x2="19" y2="12" />
                          <polyline points="12 5 19 12 12 19" />
                        </svg>
                      </span>
                    </div>
                  </div>
                </a>
              );
            })}
          </div>
        )}
      </section>



      {showWelcomeNotification && (
        <div
          className="gl-welcome-notif"
          role="status"
          aria-live="polite"
        >
          <div className="gl-welcome-notif-icon" aria-hidden="true">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
              <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
            </svg>
          </div>

          <div className="gl-welcome-notif-text">
            <span className="gl-welcome-notif-title">
              Welcome back, {welcomeName || "Member"}!
            </span>
            <span className="gl-welcome-notif-sub">
              Signed in successfully
            </span>
          </div>

          <button
            type="button"
            className="gl-welcome-notif-close"
            onClick={() => setWelcomePreference(null)}
            aria-label="Dismiss notification"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
      )}
    </div>
  );
}
