import { useEffect, useRef, useState } from "react";
import "./Home.css";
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
import heroInterior from "../../assets/hero-interior.jpg";
import catIndoor from "../../assets/categories/indoor-plants.jpg";
import catOutdoor from "../../assets/categories/outdoor-plants.jpg";
import catSucculents from "../../assets/categories/succulents-cacti.jpg";
import catEssentials from "../../assets/categories/pots-care-essentials.jpg";
import prodMonstera from "../../assets/products/monstera-deliciosa.jpg";
import prodFiddle from "../../assets/products/fiddle-leaf-fig.jpg";
import prodSnake from "../../assets/products/snake-plant.jpg";
import prodCalathea from "../../assets/products/calathea-orbifolia.jpg";
import prodZz from "../../assets/products/zz-plant.jpg";
import prodOlive from "../../assets/products/olive-tree.jpg";
import prodPothos from "../../assets/products/pothos-golden.jpg";
import prodPearls from "../../assets/products/string-of-pearls.jpg";

export default function Home() {
  const catalogRevision = useCatalogUpdates();
  const hasLoadedCatalogRef = useRef(false);
  const [categories, setCategories] = useState([]);
  const [products, setProducts] = useState([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [activeTab, setActiveTab] = useState("all");
  const [showWelcomeNotification, setShowWelcomeNotification] = useState(false);
  const [welcomeName, setWelcomeName] = useState("");

  const token = typeof window !== "undefined" ? getAuthToken() : null;

  const [currentUser, setCurrentUser] = useState(() => getStoredUser());

  useEffect(() => {
    let isMounted = true;
    const isBackground = hasLoadedCatalogRef.current;

    async function loadPublicCatalog() {
      if (!isBackground) {
        setLoadingCatalog(true);
      }
      try {
        const [catRes, prodRes] = await Promise.all([
          cachedFetch(CATEGORIES_API, {}, 60000).catch(() => null),
          cachedFetch(`${PRODUCTS_API}?limit=24&sort=newest`, {}, 30000).catch(() => null),
        ]);

        if (catRes && catRes.ok) {
          const catData = await catRes.json();
          if (Array.isArray(catData.categories)) {
            const activeCats = catData.categories.filter((c) => !c.isDeleted);
            if (isMounted) {
              if (activeCats.length > 0) {
                const fallbackImgs = [catIndoor, catOutdoor, catSucculents, catEssentials];
                const mappedCats = activeCats.map((cat, idx) => ({
                  id: String(cat._id),
                  _id: String(cat._id),
                  tag: cat.tag || "",
                  title: cat.name,
                  desc: cat.description || "Explore products in this category.",
                  img: cat.image || fallbackImgs[idx % fallbackImgs.length],
                  fallback: fallbackImgs[idx % fallbackImgs.length],
                  href: `/shop?category=${cat._id}`,
                }));
                setCategories(mappedCats);
              } else {
                setCategories([]);
              }
            }
          }
        } else if (isMounted && !isBackground) {
          setCategories([]);
        }

        if (prodRes && prodRes.ok) {
          const prodData = await prodRes.json();
          if (Array.isArray(prodData.products)) {
            const activeProds = prodData.products.filter(
              (p) =>
                p &&
                p.category &&
                !p.category.isDeleted &&
                p.isPublished &&
                !p.isDeleted &&
                !p.isBlocked &&
                p.stock > 0
            );
            if (isMounted) {
              if (activeProds.length > 0) {
                const fallbackImgs = [
                  prodMonstera,
                  prodFiddle,
                  prodSnake,
                  prodCalathea,
                  prodZz,
                  prodOlive,
                  prodPothos,
                  prodPearls,
                ];
                const mappedProds = activeProds.map((p, idx) => {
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
                setProducts(mappedProds);
              } else {
                setProducts([]);
              }
            }
          } else if (isMounted && !isBackground) {
            setProducts([]);
          }
        } else if (isMounted && !isBackground) {
          setProducts([]);
        }

        if (isMounted && (catRes?.ok || prodRes?.ok)) {
          hasLoadedCatalogRef.current = true;
        }
      } catch {
        if (isMounted && !isBackground) {
          setCategories([]);
          setProducts([]);
        }
      } finally {
        if (isMounted) setLoadingCatalog(false);
      }
    }

    loadPublicCatalog();

    return () => {
      isMounted = false;
    };
  }, [catalogRevision]);

  useEffect(() => {
    const justLoggedIn =
      sessionStorage.getItem("greenleafJustLoggedIn") === "true";
    const urlParams = new URLSearchParams(window.location.search);
    const welcomeParam = urlParams.get("welcome") === "true";

    if (justLoggedIn || welcomeParam) {
      sessionStorage.removeItem("greenleafJustLoggedIn");
      let name = sessionStorage.getItem("greenleafWelcomeUser") || "";
      sessionStorage.removeItem("greenleafWelcomeUser");

      if (!name) {
        try {
          const saved =
            localStorage.getItem("greenleafUser") ||
            sessionStorage.getItem("greenleafUser");
          if (saved) {
            name = JSON.parse(saved)?.name || "";
          }
        } catch {
          name = "";
        }
      }

      if (!name && currentUser?.name) {
        name = currentUser.name;
      }

      const trimmed = (name || "Member").trim();
      const finalName =
        trimmed.length <= 18 ? trimmed : trimmed.split(" ")[0];
      setWelcomeName(finalName);
      setShowWelcomeNotification(true);
    }
  }, [currentUser]);

  useEffect(() => {
    if (
      showWelcomeNotification &&
      (!welcomeName || welcomeName === "Member") &&
      currentUser?.name
    ) {
      const trimmed = currentUser.name.trim();
      setWelcomeName(trimmed.length <= 18 ? trimmed : trimmed.split(" ")[0]);
    }
  }, [currentUser, showWelcomeNotification, welcomeName]);

  useEffect(() => {
    if (!showWelcomeNotification) return;
    const timer = setTimeout(() => {
      setShowWelcomeNotification(false);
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

      <section className="gl-home-hero">
        <div
          className="gl-hero-card"
          style={{
            backgroundImage: `url("${heroInterior}")`,
          }}
        >
          <div className="gl-hero-overlay" />
          <div className="gl-hero-content">
            <div className="gl-hero-pill">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 10v-5" />
                <path d="M9 7a3 3 0 0 1 6 0" />
                <path d="M5 10h14" />
                <path d="M6.5 10l1.3 9.1a2 2 0 0 0 2 1.7h4.4a2 2 0 0 0 2-1.7l1.3-9.1" />
              </svg>
              <span>PLANTS FOR YOUR HOME</span>
            </div>

            <h1 className="gl-hero-title">
              Bring a little green <br />
              <em>into your home.</em>
            </h1>

            <p className="gl-hero-desc">
              Explore plants and find your favorites for your home.
            </p>

            <div className="gl-hero-actions">
              <a href="/shop" className="gl-hero-btn-primary">
                <span>Shop All Plants</span>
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

              <a href="#categories" className="gl-hero-btn-secondary">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ width: "16px", height: "16px" }}
                  aria-hidden="true"
                >
                  <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
                  <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
                </svg>
                <span>Browse Categories</span>
              </a>
            </div>

          </div>
        </div>
      </section>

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

        {loadingCatalog ? (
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
                    src={cat.img}
                    alt={cat.title}
                    className="gl-category-img"
                    loading="lazy"
                    decoding="async"
                    onError={(e) => {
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

        {loadingCatalog ? (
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
            {filteredProducts.map((p, idx) => {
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
                      src={p.img}
                      alt={p.name}
                      className="gl-product-img"
                      loading={idx < 4 ? "eager" : "lazy"}
                      fetchPriority={idx < 4 ? "high" : "auto"}
                      decoding="async"
                      onError={(e) => {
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
              Welcome back, {welcomeName || "Ashir"}!
            </span>
            <span className="gl-welcome-notif-sub">
              Signed in successfully
            </span>
          </div>

          <button
            type="button"
            className="gl-welcome-notif-close"
            onClick={() => setShowWelcomeNotification(false)}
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
