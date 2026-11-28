import { useEffect, useState } from "react";
import "./Header.css";
import GreenLeafLogo from "./GreenLeafLogo.jsx";
import { AUTH_API, CART_API, WISHLIST_API } from "../../config/api.js";
import { cachedFetch, invalidateClientCache } from "../../utils/cachedFetch.js";

export default function Header({ initialSearch = "", activeNav = "" }) {
  const [searchTerm, setSearchTerm] = useState(initialSearch);
  const [cartCount, setCartCount] = useState(0);
  const [wishlistCount, setWishlistCount] = useState(0);
  const [imgError, setImgError] = useState(false);
  const [currentUser, setCurrentUser] = useState(() => {
    try {
      const stored =
        localStorage.getItem("greenleafUser") ||
        sessionStorage.getItem("greenleafUser");
      if (stored) {
        return JSON.parse(stored);
      }
    } catch {}
    return null;
  });

  const token =
    typeof window !== "undefined"
      ? localStorage.getItem("greenleafToken") ||
        sessionStorage.getItem("greenleafToken") ||
        localStorage.getItem("token") ||
        sessionStorage.getItem("token")
      : null;

  useEffect(() => {
    if (!token) return;

    async function loadUserData() {
      try {
        const [userRes, cartRes, wishRes] = await Promise.all([
          cachedFetch(
            `${AUTH_API}/me`,
            { headers: { Authorization: `Bearer ${token}` } },
            15000
          ).catch(() => null),
          cachedFetch(
            CART_API,
            { headers: { Authorization: `Bearer ${token}` } },
            4000
          ).catch(() => null),
          cachedFetch(
            WISHLIST_API,
            { headers: { Authorization: `Bearer ${token}` } },
            8000
          ).catch(() => null),
        ]);

        if (userRes && userRes.ok) {
          const userData = await userRes.json();
          if (userData.user) {
            setCurrentUser(userData.user);
            localStorage.setItem("greenleafUser", JSON.stringify(userData.user));
          }
        }

        if (cartRes && cartRes.ok) {
          const cartData = await cartRes.json();
          const count =
            cartData.itemsCount ||
            (cartData.cart?.items || []).reduce((acc, item) => acc + item.quantity, 0) ||
            0;
          setCartCount(count);
        }
        if (wishRes && wishRes.ok) {
          const wishData = await wishRes.json();
          setWishlistCount(wishData.items?.length || 0);
        }
      } catch {}
    }

    loadUserData();
  }, [token]);

  useEffect(() => {
    function handleCountsUpdate(event) {
      const detail = event?.detail || {};
      if (typeof detail.cartCount === "number") {
        setCartCount(detail.cartCount);
      }
      if (typeof detail.wishlistCount === "number") {
        setWishlistCount(detail.wishlistCount);
      }
      if (token && detail.refreshWishlist) {
        fetch(WISHLIST_API, { headers: { Authorization: `Bearer ${token}` } })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (data && Array.isArray(data.items)) {
              setWishlistCount(data.items.length);
            }
          })
          .catch(() => {});
      }
      if (token && detail.refreshCart) {
        fetch(CART_API, { headers: { Authorization: `Bearer ${token}` } })
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (data) {
              setCartCount(data.itemsCount || 0);
            }
          })
          .catch(() => {});
      }
    }

    window.addEventListener("greenleaf-counts-updated", handleCountsUpdate);
    return () => window.removeEventListener("greenleaf-counts-updated", handleCountsUpdate);
  }, [token]);

  function handleSearchSubmit(e) {
    e.preventDefault();
    const query = searchTerm.trim();
    if (query) {
      window.location.href = `/shop?search=${encodeURIComponent(query)}`;
    } else {
      window.location.href = "/shop";
    }
  }

  function handleLogout() {
    invalidateClientCache();
    localStorage.removeItem("greenleafToken");
    sessionStorage.removeItem("greenleafToken");
    localStorage.removeItem("token");
    sessionStorage.removeItem("token");
    localStorage.removeItem("greenleafUser");
    sessionStorage.removeItem("greenleafUser");
    window.location.href = "/login";
  }

  const avatarSrc =
    currentUser?.profileImage ||
    currentUser?.photo ||
    currentUser?.avatar ||
    currentUser?.picture ||
    "";

  return (
    <>
      <div className="gl-store-topbar">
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
        <span>
          Free express shipping on plant orders over ₹999 · 30-Day Plant Guarantee
        </span>
      </div>

      <header className="gl-store-header">
        <div className="gl-store-header-inner">
          <a href="/" className="gl-store-brand">
            <GreenLeafLogo className="gl-store-brand-logo" />
          </a>

          <form onSubmit={handleSearchSubmit} className="gl-store-search-form">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="gl-store-search-icon"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              type="text"
              placeholder="Search plants, succulents, pots..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="gl-store-search-input"
            />
          </form>

          <nav className="gl-store-nav">
            <a
              href="/"
              className={`gl-store-nav-link ${
                activeNav === "home" ? "active" : ""
              }`}
            >
              Home
            </a>
            <a
              href="/shop"
              className={`gl-store-nav-link ${
                activeNav === "shop" ? "active" : ""
              }`}
            >
              Shop
            </a>
            <a href="/#categories" className="gl-store-nav-link">
              Categories
            </a>
            <a href="/#why-cultivate" className="gl-store-nav-link">
              Why Us
            </a>

            {token && currentUser?.role !== "admin" && (
              <a
                href="/orders"
                className={`gl-store-nav-link ${
                  activeNav === "orders" ? "active" : ""
                }`}
              >
                Orders
              </a>
            )}

            {currentUser && currentUser.role !== "admin" && (
              <a
                href="/wallet"
                className={`gl-store-nav-link ${
                  activeNav === "wallet" ? "active" : ""
                }`}
                title="GreenLeaf Wallet"
              >
                Wallet
              </a>
            )}

            {currentUser?.role !== "admin" && (
              <a
                href="/wishlist"
                className={`gl-store-action-btn gl-store-wishlist-btn ${
                  activeNav === "wishlist" ? "active" : ""
                }`}
                title="Saved Wishlist"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill={wishlistCount > 0 ? "currentColor" : "none"}
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ width: "16px", height: "16px" }}
                  aria-hidden="true"
                >
                  <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                </svg>
                <span>Wishlist</span>
                {wishlistCount > 0 && (
                  <span className="gl-store-badge">{wishlistCount}</span>
                )}
              </a>
            )}

            {currentUser?.role !== "admin" && (
              <a
                href="/cart"
                className={`gl-store-action-btn gl-store-cart-btn ${
                  activeNav === "cart" ? "active" : ""
                }`}
                title="Botanical Cart"
              >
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
                  <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
                  <line x1="3" y1="6" x2="21" y2="6" />
                  <path d="M16 10a4 4 0 0 1-8 0" />
                </svg>
                <span>Cart</span>
                <span className="gl-store-badge">{cartCount}</span>
              </a>
            )}

            {currentUser?.role === "admin" && (
              <a href="/admin" className="gl-store-nav-link">
                Admin Panel
              </a>
            )}

            {token ? (
              <div className="gl-store-account-wrap">
                <a
                  href="/profile"
                  className={`gl-store-account-btn ${
                    activeNav === "profile" ? "active" : ""
                  }`}
                  title="My Account"
                >
                  <div className="gl-store-avatar">
                    {avatarSrc && !imgError ? (
                      <img
                        src={avatarSrc}
                        alt={currentUser.name || "Member"}
                        className="gl-store-avatar-img"
                        onError={() => setImgError(true)}
                      />
                    ) : (
                      <span>
                        {currentUser?.name
                          ? currentUser.name.trim()[0].toUpperCase()
                          : "M"}
                      </span>
                    )}
                  </div>
                  <span className="gl-store-account-name">
                    {currentUser?.name ? currentUser.name.split(" ")[0] : "Profile"}
                  </span>
                </a>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="gl-store-logout-btn"
                  title="Sign Out"
                >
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
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                    <polyline points="16 17 21 12 16 7" />
                    <line x1="21" y1="12" x2="9" y2="12" />
                  </svg>
                </button>
              </div>
            ) : (
              <div className="gl-store-auth-btns">
                <a href="/login" className="gl-store-login-btn">
                  Login
                </a>
                <a href="/register" className="gl-store-register-btn">
                  Register
                </a>
              </div>
            )}
          </nav>
        </div>
      </header>
    </>
  );
}
