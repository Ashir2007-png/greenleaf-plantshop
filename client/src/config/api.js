export function resolveApiOrigin(
  configuredUrl = import.meta.env?.VITE_API_URL,
  browserLocation = typeof window !== "undefined" ? window.location : null
) {
  const configured = String(configuredUrl || "").trim().replace(/\/$/, "");
  if (browserLocation?.origin) {
    const host = browserLocation.hostname;
    const isLocalBrowser = host === "localhost" || host === "127.0.0.1";
    const isLocalConfig = /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(configured);
    if (!isLocalBrowser && (!configured || isLocalConfig)) {
      return browserLocation.origin;
    }
  }
  return configured || "http://localhost:5001";
}

export const API_ORIGIN = resolveApiOrigin();

export const API_BASE = `${API_ORIGIN}/api`;
export const AUTH_API = `${API_BASE}/auth`;
export const ADMIN_API = `${API_BASE}/admin`;
export const ADMIN_DASHBOARD_API = `${ADMIN_API}/dashboard`;
export const ADMIN_USERS_API = `${ADMIN_API}/users`;
export const ADMIN_CATEGORIES_API = `${ADMIN_API}/categories`;
export const ADMIN_PRODUCTS_API = `${ADMIN_API}/products`;
export const ADDRESSES_API = `${API_BASE}/addresses`;
export const CATEGORIES_API = `${API_BASE}/categories`;
export const PRODUCTS_API = `${API_BASE}/products`;
export const CART_API = `${API_BASE}/cart`;
export const WISHLIST_API = `${API_BASE}/wishlist`;
export const ORDERS_API = `${API_BASE}/orders`;
export const ADMIN_ORDERS_API = `${ADMIN_API}/orders`;
export const WALLET_API = `${API_BASE}/wallet`;
export const COUPONS_API = `${API_BASE}/coupons`;
export const ADMIN_COUPONS_API = `${ADMIN_API}/coupons`;
export const OFFERS_API = `${API_BASE}/offers`;
export const ADMIN_OFFERS_API = `${ADMIN_API}/offers`;
export const REVIEWS_API = `${API_BASE}/reviews`;
export const ADMIN_REVIEWS_API = `${ADMIN_API}/reviews`;
export const ADMIN_ANALYTICS_API = `${ADMIN_API}/analytics`;
export const NOTIFICATIONS_API = `${API_BASE}/notifications`;
