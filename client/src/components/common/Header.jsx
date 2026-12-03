import { useEffect, useRef, useState } from "react";
import "./Header.css";
import GreenLeafLogo from "./GreenLeafLogo.jsx";
import { AUTH_API, CART_API, WISHLIST_API } from "../../config/api.js";
import { cachedFetch, invalidateClientCache } from "../../utils/cachedFetch.js";
import { navigateTo } from "../../utils/navigation.js";
import useDebouncedValue from "../../hooks/useDebouncedValue.js";
import {
  clearAuthStorage,
  getAuthToken,
  getStoredUser,
  isTokenUsable,
  syncStoredUser,
} from "../../utils/auth.js";

export default function Header({ initialSearch = "", activeNav = "" }) {
  const [searchTerm, setSearchTerm] = useState(initialSearch);
  const debouncedSearch = useDebouncedValue(searchTerm, 350);
  const hasTypedSearchRef = useRef(false);
  const lastEmittedSearchRef = useRef(null);
  const [cartCount, setCartCount] = useState(0);
  const [wishlistCount, setWishlistCount] = useState(0);
  const [imgError, setImgError] = useState(false);

  const rawToken = typeof window !== "undefined" ? getAuthToken() : null;
  const token = isTokenUsable(rawToken) ? rawToken : null;
  const [currentUser, setCurrentUser] = useState(() => (token ? getStoredUser() : null));

  useEffect(() => {
    if (rawToken && !token) {
      clearAuthStorage();
    }
  }, [rawToken, token]);

  useEffect(() => {
    if (lastEmittedSearchRef.current !== null && initialSearch === lastEmittedSearchRef.current) {
      lastEmittedSearchRef.current = null;
      return;
    }
    lastEmittedSearchRef.current = null;
    setSearchTerm(initialSearch);
    hasTypedSearchRef.current = false;
  }, [initialSearch]);

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      window.location.pathname !== "/shop" ||
      !hasTypedSearchRef.current
    ) {
      return;
    }
    const query = debouncedSearch.trim();
    lastEmittedSearchRef.current = query;
    window.dispatchEvent(
      new CustomEvent("greenleaf-shop-search", {
        detail: { query },
      })
    );
  }, [debouncedSearch]);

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

        if (userRes && (userRes.status === 401 || userRes.status === 403)) {
          clearAuthStorage();
          setCurrentUser(null);
          setCartCount(0);
          setWishlistCount(0);
          return;
        }

        if (userRes && userRes.ok) {
          const userData = await userRes.json();
          if (userData.user) {
            setCurrentUser(userData.user);
            syncStoredUser(userData.user);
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
        cachedFetch(WISHLIST_API, { headers: { Authorization: `Bearer ${token}` } }, 8000)
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (data && Array.isArray(data.items)) {
              setWishlistCount(data.items.length);
            }
          })
          .catch(() => {});
      }
      if (token && detail.refreshCart) {
        cachedFetch(CART_API, { headers: { Authorization: `Bearer ${token}` } }, 4000)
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
    if (window.location.pathname === "/shop") {
      hasTypedSearchRef.current = false;
      lastEmittedSearchRef.current = query;
      window.dispatchEvent(
        new CustomEvent("greenleaf-shop-search", { detail: { query } })
      );
      return;
    }
    if (query) {
      navigateTo(`/shop?q=${encodeURIComponent(query)}`);
    } else {
      navigateTo("/shop");
    }
  }

  function handleLogout() {
    invalidateClientCache();
    clearAuthStorage();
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
              aria-label="Search products"
              placeholder="Search plants, succulents, pots..."
              value={searchTerm}
              onChange={(e) => {
                hasTypedSearchRef.current = true;
                setSearchTerm(e.target.value);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") e.currentTarget.blur();
              }}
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
                title="Cart"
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
