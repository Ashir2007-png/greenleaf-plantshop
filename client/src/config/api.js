export const API_ORIGIN = (
  import.meta.env?.VITE_API_URL || "http://localhost:5001"
).replace(/\/$/, "");

export const API_BASE = `${API_ORIGIN}/api`;
export const AUTH_API = `${API_BASE}/auth`;
export const ADMIN_API = `${API_BASE}/admin`;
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
