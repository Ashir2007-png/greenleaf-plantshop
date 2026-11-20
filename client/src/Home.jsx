import { useEffect, useState } from "react";
import "./Home.css";
import Header from "./components/Header.jsx";
import GreenLeafLogo from "./GreenLeafLogo";
import {
  AUTH_API,
  CART_API,
  WISHLIST_API,
  CATEGORIES_API,
  PRODUCTS_API,
} from "./config/api.js";
import heroInterior from "./assets/hero-interior.jpg";
import heroFallback from "./assets/admin-sanctuary.jpg";
import catIndoor from "./assets/categories/indoor-plants.jpg";
import catOutdoor from "./assets/categories/outdoor-plants.jpg";
import catSucculents from "./assets/categories/succulents-cacti.jpg";
import catEssentials from "./assets/categories/pots-care-essentials.jpg";
import prodMonstera from "./assets/products/monstera-deliciosa.jpg";
import prodFiddle from "./assets/products/fiddle-leaf-fig.jpg";
import prodSnake from "./assets/products/snake-plant.jpg";
import prodCalathea from "./assets/products/calathea-orbifolia.jpg";
import prodZz from "./assets/products/zz-plant.jpg";
import prodOlive from "./assets/products/olive-tree.jpg";
import prodPothos from "./assets/products/pothos-golden.jpg";
import prodPearls from "./assets/products/string-of-pearls.jpg";

const initialCategories = [
  {
    id: "6afc33c5a24983b2fed0eb8c",
    _id: "6afc33c5a24983b2fed0eb8c",
    tag: "Popular",
    title: "Indoor Plants",
    desc: "Lush Monstera, Ficus, and air-purifying foliage for home spaces.",
    img: catIndoor,
    fallback: catIndoor,
    href: "/shop?category=6afc33c5a24983b2fed0eb8c",
  },
  {
    id: "6afc33c5a24983b2fed0eb8d",
    _id: "6afc33c5a24983b2fed0eb8d",
    tag: "Hardy",
    title: "Outdoor Plants",
    desc: "Olive trees, flowering patio plants, and balcony greens.",
    img: catOutdoor,
    fallback: catOutdoor,
    href: "/shop?category=6afc33c5a24983b2fed0eb8d",
  },
  {
    id: "6afc33c5a24983b2fed0eb8e",
    _id: "6afc33c5a24983b2fed0eb8e",
    tag: "Easy Care",
    title: "Succulents & Cacti",
    desc: "Drought-tolerant specimens that thrive with minimal attention.",
    img: catSucculents,
    fallback: catSucculents,
    href: "/shop?category=6afc33c5a24983b2fed0eb8e",
  },
  {
    id: "6afc33c5a24983b2fed0eb8f",
    _id: "6afc33c5a24983b2fed0eb8f",
    tag: "Essentials",
    title: "Pots & Care Essentials",
    desc: "Ceramic planters, organic potting mix, and botanical food.",
    img: catEssentials,
    fallback: catEssentials,
    href: "/shop?category=6afc33c5a24983b2fed0eb8f",
  },
];

const initialProducts = [
  {
    id: "6afc33c5a24983b2fed0eb90",
    name: "Monstera Deliciosa",
    latin: "Monstera deliciosa",
    tag: "Best Seller",
    traits: ["Medium Light", "Air Purifying"],
    rating: 4.9,
    reviews: 124,
    price: 1499,
    originalPrice: 1899,
    categories: ["all", "best-sellers", "air-purifying"],
    img: prodMonstera,
    fallback: prodMonstera,
  },
  {
    id: "6afc33c5a24983b2fed0eb91",
    name: "Fiddle Leaf Fig",
    latin: "Ficus lyrata",
    tag: "Favorite",
    traits: ["Bright Light", "Floor Plant"],
    rating: 4.8,
    reviews: 97,
    price: 2199,
    originalPrice: 2499,
    categories: ["all", "best-sellers"],
    img: prodFiddle,
    fallback: prodFiddle,
  },
  {
    id: "6afc33c5a24983b2fed0eb92",
    name: "Snake Plant",
    latin: "Dracaena trifasciata",
    tag: "Easy Care",
    traits: ["Low Light", "Air Purifying"],
    rating: 5.0,
    reviews: 211,
    price: 799,
    originalPrice: 999,
    categories: ["all", "best-sellers", "low-light", "air-purifying"],
    img: prodSnake,
    fallback: prodSnake,
  },
  {
    id: "6afc33c5a24983b2fed0eb94",
    name: "Calathea Orbifolia",
    latin: "Goeppertia orbifolia",
    tag: "Pet Friendly",
    traits: ["Medium Light", "Pet Safe"],
    rating: 4.7,
    reviews: 83,
    price: 1399,
    originalPrice: 1599,
    categories: ["all", "pet-friendly"],
    img: prodCalathea,
    fallback: prodCalathea,
  },
  {
    id: "6afc33c5a24983b2fed0eb93",
    name: "ZZ Plant",
    latin: "Zamioculcas zamiifolia",
    tag: "Drought Hardy",
    traits: ["Any Light", "Low Water"],
    rating: 4.9,
    reviews: 190,
    price: 1099,
    originalPrice: 1299,
    categories: ["all", "low-light"],
    img: prodZz,
    fallback: prodZz,
  },
  {
    id: "6afc33c5a24983b2fed0eb95",
    name: "Olive Tree",
    latin: "Olea europaea",
    tag: "Outdoor",
    traits: ["Full Sun", "Mediterranean"],
    rating: 4.8,
    reviews: 67,
    price: 2999,
    originalPrice: 3499,
    categories: ["all", "best-sellers"],
    img: prodOlive,
    fallback: prodOlive,
  },
  {
    id: "6afc33c5a24983b2fed0eb96",
    name: "Pothos Golden",
    latin: "Epipremnum aureum",
    tag: "Trailing Vine",
    traits: ["Fast Growing", "Low Light"],
    rating: 4.9,
    reviews: 154,
    price: 699,
    originalPrice: 899,
    categories: ["all", "low-light", "air-purifying"],
    img: prodPothos,
    fallback: prodPothos,
  },
  {
    id: "6afc33c5a24983b2fed0eb97",
    name: "String of Pearls",
    latin: "Curio rowleyanus",
    tag: "Succulent",
    traits: ["Bright Light", "Hanging Basket"],
    rating: 4.6,
    reviews: 58,
    price: 599,
    originalPrice: 749,
    categories: ["all", "pet-friendly"],
    img: prodPearls,
    fallback: prodPearls,
  },
];

export default function Home() {
  const [categories, setCategories] = useState(initialCategories);
  const [products, setProducts] = useState(initialProducts);
  const [activeTab, setActiveTab] = useState("all");
  const [search] = useState("");
  const [, setCartCount] = useState(0);
  const [wishlist, setWishlist] = useState(new Set());
  const [toastMessage, setToastMessage] = useState("");
  const [showWelcomeNotification, setShowWelcomeNotification] = useState(false);
  const [welcomeName, setWelcomeName] = useState("");
  const [addingId, setAddingId] = useState(null);

  const token =
    typeof window !== "undefined"
      ? localStorage.getItem("greenleafToken") ||
        sessionStorage.getItem("greenleafToken") ||
        localStorage.getItem("token") ||
        sessionStorage.getItem("token")
      : null;

  const [currentUser, setCurrentUser] = useState(() => {
    try {
      const saved =
        localStorage.getItem("greenleafUser") ||
        sessionStorage.getItem("greenleafUser");
      if (saved) {
        return JSON.parse(saved);
      }
    } catch {
      return null;
    }
    return null;
  });

  const [isAdmin, setIsAdmin] = useState(() => {
    try {
      const saved =
        localStorage.getItem("greenleafUser") ||
        sessionStorage.getItem("greenleafUser");
      if (saved) {
        return JSON.parse(saved)?.role === "admin";
      }
    } catch {
      return false;
    }
    return false;
  });

  useEffect(() => {
    let isMounted = true;

    async function loadPublicCatalog() {
      try {
        const catRes = await fetch(CATEGORIES_API);
        if (catRes.ok) {
          const catData = await catRes.json();
          if (Array.isArray(catData.categories)) {
            const activeCats = catData.categories.filter((c) => !c.isDeleted);
            if (isMounted) {
              if (activeCats.length > 0) {
                const fallbackImgs = [catIndoor, catOutdoor, catSucculents, catEssentials];
                const fallbackTags = ["Popular", "Hardy", "Easy Care", "Essentials"];
                const mappedCats = activeCats.map((cat, idx) => ({
                  id: String(cat._id),
                  _id: String(cat._id),
                  tag: cat.tag || fallbackTags[idx % fallbackTags.length],
                  title: cat.name,
                  desc: cat.description || "Lush botanical specimens for home and sanctuary.",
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
        }
      } catch {}

      try {
        const prodRes = await fetch(`${PRODUCTS_API}?limit=24&sort=newest`);
        if (prodRes.ok) {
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
                  const hasDiscount =
                    typeof p.discountPrice === "number" &&
                    p.discountPrice > 0 &&
                    p.discountPrice < p.price;
                  const traits =
                    Array.isArray(p.highlights) && p.highlights.length > 0
                      ? p.highlights.slice(0, 2)
                      : ["Living Foliage", "Air Purifying"];

                  const catTags = ["all"];
                  if (idx < 4) catTags.push("best-sellers");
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
                      (p.category?.name ? `${p.category.name} botanical` : "") ||
                      (p.description ? p.description.split(".")[0].slice(0, 36) : "") ||
                      "Botanical specimen",
                    tag:
                      p.tag ||
                      (hasDiscount
                        ? "Special Price"
                        : p.stock < 5
                        ? "Limited Stock"
                        : "Best Seller"),
                    traits,
                    rating: p.rating || 4.9,
                    reviews: p.reviews || (80 + ((idx * 19) % 120)),
                    price: hasDiscount ? p.discountPrice : p.price,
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
          }
        }
      } catch {}
    }

    loadPublicCatalog();

    return () => {
      isMounted = false;
    };
  }, []);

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
        const response = await fetch(`${AUTH_API}/me`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (response.ok) {
          const data = await response.json();
          if (data.user) {
            setCurrentUser(data.user);
            if (data.user.role === "admin") {
              setIsAdmin(true);
            }
          }
        }
      } catch {}

      try {
        const wRes = await fetch(WISHLIST_API, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (wRes.ok) {
          const wData = await wRes.json();
          const set = new Set((wData.items || []).map((i) => String(i._id || i.id)));
          setWishlist(set);
        }
      } catch {}

      try {
        const cRes = await fetch(CART_API, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (cRes.ok) {
          const cData = await cRes.json();
          const count = (cData.cart?.items || []).reduce((acc, item) => acc + item.quantity, 0);
          setCartCount(count);
        }
      } catch {}
    }
    loadUserData();
  }, [token]);

  async function toggleWishlist(e, id) {
    if (e && e.stopPropagation) e.stopPropagation();
    if (!token) {
      window.location.href = "/login";
      return;
    }

    const productId = String(id);
    try {
      const res = await fetch(`${WISHLIST_API}/toggle`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ productId }),
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setWishlist((prev) => {
          const next = new Set(prev);
          if (data.isWishlisted) {
            next.add(productId);
          } else {
            next.delete(productId);
          }
          return next;
        });
        setToastMessage(
          data.message ||
            (data.isWishlisted ? "Saved to your Wishlist!" : "Removed from Wishlist")
        );
      } else {
        setToastMessage(data.message || "Could not update wishlist");
      }
    } catch {
      setToastMessage("Error updating wishlist");
    } finally {
      setTimeout(() => {
        setToastMessage("");
      }, 2400);
    }
  }

  async function handleAddToCart(e, product) {
    if (e && e.stopPropagation) e.stopPropagation();
    if (!token) {
      window.location.href = "/login";
      return;
    }

    const productId = String(product._id || product.id);
    if (addingId === productId) return;
    setAddingId(productId);
    try {
      const res = await fetch(`${CART_API}/add`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ productId, quantity: 1 }),
      });

      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const count = (data.cart?.items || data.items || []).reduce(
          (acc, item) => acc + item.quantity,
          0
        );
        if (count > 0) {
          setCartCount(count);
        } else {
          setCartCount((c) => c + 1);
        }
        setToastMessage(data.message || `Added ${product.name} to cart!`);

        // Remove from wishlist state if product was in wishlist
        setWishlist((prev) => {
          if (prev.has(productId)) {
            const next = new Set(prev);
            next.delete(productId);
            return next;
          }
          return prev;
        });
      } else {
        setToastMessage(data.message || "Failed to add to cart");
      }
    } catch {
      setToastMessage("Error adding item to cart");
    } finally {
      setAddingId(null);
      setTimeout(() => {
        setToastMessage("");
      }, 2400);
    }
  }

  const filteredProducts = products.filter((p) => {
    const pCats = Array.isArray(p.categories) ? p.categories : ["all"];
    const traits = Array.isArray(p.traits) ? p.traits : [];
    const matchesTab =
      activeTab === "all" ||
      pCats.includes(activeTab) ||
      traits.some((t) => t.toLowerCase().includes(activeTab.replace("-", " "))) ||
      (p.category?.name && p.category.name.toLowerCase().includes(activeTab.replace("-", " ")));
    const matchesSearch =
      !search ||
      p.name?.toLowerCase().includes(search.toLowerCase()) ||
      p.latin?.toLowerCase().includes(search.toLowerCase());
    return matchesTab && matchesSearch;
  });

  return (
    <div className="gl-home-page">
      <Header activeNav="home" />

      <section className="gl-home-hero">
        <div
          className="gl-hero-card"
          style={{
            backgroundImage: `url("${heroInterior}"), url("${heroFallback}")`,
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
              <span>BOTANICAL NURSERY &amp; INTERIOR SANCTUARY</span>
            </div>

            <h1 className="gl-hero-title">
              Bring a little green <br />
              <em>into your home.</em>
            </h1>

            <p className="gl-hero-desc">
              Healthy, hand-picked plants with simple care guides delivered safely to your doorstep in 100% sustainable packaging.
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
                <span>Explore Care Guides</span>
              </a>
            </div>

            <div className="gl-hero-features">
              <div className="gl-hero-feature-item">
                <div className="gl-feature-icon">
                  <svg
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <path d="M1 4h14v11H1z" />
                    <path d="M15 8h4l3 3v4h-7V8z" />
                    <circle cx="5.5" cy="18" r="2.5" />
                    <circle cx="18.5" cy="18" r="2.5" />
                  </svg>
                </div>
                <div className="gl-feature-text">
                  <strong>Guaranteed Healthy</strong>
                  <span>Direct from local greenhouses</span>
                </div>
              </div>

              <div className="gl-hero-feature-item">
                <div className="gl-feature-icon">
                  <svg
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <circle cx="4.5" cy="9.5" r="2.5" />
                    <circle cx="9.5" cy="5.5" r="2.5" />
                    <circle cx="14.5" cy="5.5" r="2.5" />
                    <circle cx="19.5" cy="9.5" r="2.5" />
                    <path d="M12 11c-3.2 0-5.8 2.2-5.8 5 0 2 1.4 3.5 3.8 3.5 1.2 0 1.6-.5 2-.5s.8.5 2 .5c2.4 0 3.8-1.5 3.8-3.5 0-2.8-2.6-5-5.8-5z" />
                  </svg>
                </div>
                <div className="gl-feature-text">
                  <strong>Pet-Friendly Living</strong>
                  <span>Curated non-toxic botanicals</span>
                </div>
              </div>

              <div className="gl-hero-feature-item">
                <div className="gl-feature-icon">
                  <svg
                    viewBox="0 0 24 24"
                    fill="currentColor"
                    aria-hidden="true"
                  >
                    <path d="M12 2C6.48 2 2 6.48 2 12c0 1.82.49 3.53 1.35 5L2 22l5.12-1.32C8.58 21.53 10.24 22 12 22c5.52 0 10-4.48 10-10S17.52 2 12 2zm1 14h-2v-2h2v2zm1.07-5.75-.9.92C12.45 11.9 12 12.5 12 14h-2v-.5c0-1.1.45-2.1 1.17-2.83l1.24-1.26c.37-.36.59-.86.59-1.41 0-1.1-.9-2-2-2s-2 .9-2 2H7c0-2.76 2.24-5 5-5s5 2.24 5 5c0 .88-.36 1.68-.93 2.25z" />
                  </svg>
                </div>
                <div className="gl-feature-text">
                  <strong>Expert Plant Advice</strong>
                  <span>Lifelong horticultural support</span>
                </div>
              </div>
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

        <div className="gl-category-grid">
          {categories.map((cat) => (
            <a key={cat.id} href={cat.href || "/shop"} className="gl-category-card">
              <div className="gl-category-img-box">
                <img
                  src={cat.img}
                  alt={cat.title}
                  className="gl-category-img"
                  onError={(e) => {
                    e.currentTarget.src = cat.fallback;
                  }}
                />
                <span className="gl-category-tag">{cat.tag}</span>
              </div>
              <div className="gl-category-body">
                <h3 className="gl-category-title">{cat.title}</h3>
                <p className="gl-category-desc">{cat.desc}</p>
              </div>
            </a>
          ))}
        </div>
      </section>

      <section id="popular-plants" className="gl-section-container">
        <div className="gl-section-header-row">
          <div>
            <span className="gl-eyebrow">Available Plants</span>
            <h2 className="gl-section-title">Popular Plants</h2>
            <p className="gl-section-sub">
              Fresh, healthy houseplants ready to thrive in and purify your space.
            </p>
          </div>

          <div className="gl-filter-tabs">
            {[
              { id: "all", label: "All Plants" },
              { id: "best-sellers", label: "Best Sellers" },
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

        {filteredProducts.length === 0 ? (
          <div className="gl-shop-empty" style={{ padding: "48px 24px", textAlign: "center" }}>
            <h3 className="gl-shop-empty-title" style={{ fontSize: "1.25rem", marginBottom: "8px" }}>
              No Plants Found
            </h3>
            <p className="gl-shop-empty-desc" style={{ color: "#64748b" }}>
              There are no available botanical specimens matching this collection or search right now.
            </p>
            <a
              href="/shop"
              className="gl-product-add-cart-btn"
              style={{ display: "inline-flex", textDecoration: "none", marginTop: "16px" }}
            >
              Explore Full Catalog
            </a>
          </div>
        ) : (
          <div className="gl-products-grid">
            {filteredProducts.map((p) => {
              const productId = String(p.id || p._id);
              const isLiked = wishlist.has(productId);
              return (
                <div
                  key={productId}
                  className="gl-product-card"
                  onClick={() => {
                    window.location.href = `/product/${productId}`;
                  }}
                  style={{ cursor: "pointer" }}
                >
                  <div className="gl-product-img-box">
                    <img
                      src={p.img}
                      alt={p.name}
                      className="gl-product-img"
                      onError={(e) => {
                        e.currentTarget.src = p.fallback;
                      }}
                    />
                    <span className="gl-product-tag">{p.tag}</span>
                    {!isAdmin && (
                      <button
                        type="button"
                        onClick={(e) => toggleWishlist(e, productId)}
                        className={`gl-wishlist-btn ${isLiked ? "active" : ""}`}
                        aria-label={`Save ${p.name} to wishlist`}
                      >
                        <svg
                          viewBox="0 0 24 24"
                          fill={isLiked ? "currentColor" : "none"}
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                        </svg>
                      </button>
                    )}
                  </div>

                  <div className="gl-product-body">
                    <div className="gl-product-traits">
                      {(p.traits || []).map((t, idx) => (
                        <span key={idx} className="gl-trait-pill">{t}</span>
                      ))}
                    </div>

                    <h3 className="gl-product-name">{p.name}</h3>
                    <p className="gl-product-latin">{p.latin}</p>

                    <div className="gl-rating-row">
                      <div className="gl-stars">
                        {[...Array(5)].map((_, i) => (
                          <svg key={i} viewBox="0 0 24 24" aria-hidden="true">
                            <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                          </svg>
                        ))}
                      </div>
                      <span className="gl-rating-val">{p.rating}</span>
                      <span className="gl-rating-count">({p.reviews})</span>
                    </div>

                    <div className="gl-product-footer">
                      <div className="gl-price-box">
                        <span className="gl-price-current">₹{p.price?.toLocaleString()}</span>
                        {p.originalPrice && (
                          <span className="gl-price-original">
                            ₹{p.originalPrice?.toLocaleString()}
                          </span>
                        )}
                      </div>

                      {!isAdmin && (
                        <button
                          type="button"
                          onClick={(e) => handleAddToCart(e, p)}
                          disabled={addingId === productId}
                          className="gl-add-btn"
                        >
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
                            <line x1="12" y1="5" x2="12" y2="19" />
                            <line x1="5" y1="12" x2="19" y2="12" />
                          </svg>
                          <span>Add</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section id="why-cultivate" className="gl-why-section">
        <div className="gl-why-inner">
          <div className="gl-why-header">
            <span className="gl-why-eyebrow">Our Standards</span>
            <h2 className="gl-why-title">Why Choose GreenLeaf?</h2>
            <p className="gl-why-desc">
              Every plant is hand-selected, inspected for health, and delivered in secure packaging.
            </p>
          </div>

          <div className="gl-why-grid">
            <div className="gl-why-card">
              <div className="gl-why-card-icon">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
                  <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
                </svg>
              </div>
              <h3 className="gl-why-card-title">Nursery Grown</h3>
              <p className="gl-why-card-text">
                Cultivated in nutrient-rich organic soil in professional greenhouses.
              </p>
            </div>

            <div className="gl-why-card">
              <div className="gl-why-card-icon">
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
              <h3 className="gl-why-card-title">30-Day Plant Guarantee</h3>
              <p className="gl-why-card-text">
                If your plant shows stress or fails to adjust, we replace or refund with zero hassle.
              </p>
            </div>

            <div className="gl-why-card">
              <div className="gl-why-card-icon">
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
              <h3 className="gl-why-card-title">Direct Plant Support</h3>
              <p className="gl-why-card-text">
                Fast guidance on watering schedules, lighting, and repotting advice anytime.
              </p>
            </div>
          </div>
        </div>
      </section>

      <footer className="gl-footer">
        <div className="gl-footer-inner">
          <div>
            <a href="/" className="gl-brand">
              <GreenLeafLogo className="gl-brand-logo" />
            </a>
            <p className="gl-footer-desc">
              Simple, healthy plants delivered directly to your home. Ethically grown and carefully packed.
            </p>
          </div>

          <div>
            <h4 className="gl-footer-col-title">Quick Links</h4>
            <ul className="gl-footer-links">
              <li><a href="/" className="gl-footer-link">Home Store</a></li>
              <li><a href="#popular-plants" className="gl-footer-link">All Plants</a></li>
              <li><a href="#categories" className="gl-footer-link">Categories</a></li>
              <li><a href="/profile" className="gl-footer-link">My Account</a></li>
            </ul>
          </div>

          <div>
            <h4 className="gl-footer-col-title">Customer Support</h4>
            <div className="gl-footer-contact-item">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z" />
                <polyline points="22,6 12,13 2,6" />
              </svg>
              <span>support@greenleafplants.com</span>
            </div>
            <div className="gl-footer-contact-item">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
              </svg>
              <span>+1 (800) 456-7890</span>
            </div>
            <div className="gl-footer-contact-item">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
              <span>Mon–Fri: 9:00 AM – 6:00 PM EST</span>
            </div>
          </div>
        </div>

        <div className="gl-footer-bottom">
          <p style={{ margin: 0 }}>
            © 2026 GreenLeaf Plants Inc. All rights reserved.
          </p>
        </div>
      </footer>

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
              Signed in to your sanctuary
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

      {toastMessage && (
        <div className="gl-toast">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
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
