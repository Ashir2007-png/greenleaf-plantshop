import { claimStartupCatalogRequest, invalidateStartupCatalogRequests } from "./catalogStartup.js";

const inFlight = new Map();
const cache = new Map();
let cacheGeneration = 0;

export async function cachedFetch(url, options = {}, ttlMs = 0) {
  const method = (options.method || "GET").toUpperCase();

  if (method !== "GET") {
    if (url.includes("/cart")) invalidateClientCache("/cart");
    if (url.includes("/wishlist")) invalidateClientCache("/wishlist");
    if (url.includes("/auth/me")) invalidateClientCache("/auth/me");
    if (url.includes("/products") || url.includes("/categories")) {
      invalidateClientCache("/products");
      invalidateClientCache("/categories");
    }
    return fetch(url, options);
  }

  const authHeader = options.headers?.Authorization || options.headers?.authorization || "";
  const cacheKey = `${url}::${authHeader}`;
  const now = Date.now();
  const generation = cacheGeneration;

  if (ttlMs > 0 && cache.has(cacheKey)) {
    const entry = cache.get(cacheKey);
    if (now - entry.time < ttlMs && now < entry.expiresAt) {
      return entry.response.clone();
    }
    cache.delete(cacheKey);
  }

  if (inFlight.has(cacheKey)) {
    const response = await inFlight.get(cacheKey);
    return response.clone();
  }

  const fetchPromise = (async () => {
    try {
      const fetchOptions = url.includes("/products") || url.includes("/categories")
        ? { ...options, cache: "no-store" }
        : options;
      const startup = authHeader || Object.keys(options).length ? null : claimStartupCatalogRequest(url);
      const response = (startup && await startup) || await fetch(url, fetchOptions);
      if (response.ok && ttlMs > 0 && generation === cacheGeneration) {
        const expires = url.includes("/products") ? Date.parse(response.headers?.get?.("Expires")) : NaN;
        cache.set(cacheKey, {
          time: Date.now(),
          expiresAt: Number.isFinite(expires) ? expires : Infinity,
          response: response.clone(),
        });
        if (cache.size > 150) {
          const oldestKey = cache.keys().next().value;
          cache.delete(oldestKey);
        }
      }
      return response;
    } finally {
      if (inFlight.get(cacheKey) === fetchPromise) inFlight.delete(cacheKey);
    }
  })();

  inFlight.set(cacheKey, fetchPromise);
  const response = await fetchPromise;
  return response.clone();
}

export function invalidateClientCache(urlPattern) {
  cacheGeneration += 1;
  invalidateStartupCatalogRequests(urlPattern);
  if (!urlPattern) {
    cache.clear();
    inFlight.clear();
    return;
  }
  for (const k of cache.keys()) {
    if (k.includes(urlPattern)) {
      cache.delete(k);
    }
  }
  for (const k of inFlight.keys()) {
    if (k.includes(urlPattern)) inFlight.delete(k);
  }
}

export function notifyCountsUpdated(detail = {}) {
  if (typeof window === "undefined") return;
  if (detail.cartCount !== undefined || detail.refreshCart) {
    invalidateClientCache("/cart");
  }
  if (detail.wishlistCount !== undefined || detail.refreshWishlist) {
    invalidateClientCache("/wishlist");
  }
  window.dispatchEvent(new CustomEvent("greenleaf-counts-updated", { detail }));
}

export function notifyWalletUpdated(wallet = null) {
  if (typeof window === "undefined") return;
  invalidateClientCache("/wallet");
  invalidateClientCache("/orders");
  try {
    localStorage.setItem(
      "greenleaf_wallet_sync",
      JSON.stringify({ ts: Date.now(), balance: wallet?.balance ?? null })
    );
  } catch {}
  window.dispatchEvent(new CustomEvent("greenleaf-wallet-updated", { detail: wallet }));
}
