/**
 * Lightweight client request deduplication and in-memory TTL caching.
 * Prevents redundant parallel network waterfalls when multiple components
 * (e.g. Header, Home, Shop, Wishlist) request the same endpoint on mount.
 */

const inFlight = new Map();
const cache = new Map();

export async function cachedFetch(url, options = {}, ttlMs = 0) {
  const method = (options.method || "GET").toUpperCase();

  // Non-GET requests mutate state, so bypass cache and invalidate related caches
  if (method !== "GET") {
    if (url.includes("/cart")) invalidateClientCache("/cart");
    if (url.includes("/wishlist")) invalidateClientCache("/wishlist");
    if (url.includes("/products") || url.includes("/categories")) {
      invalidateClientCache("/products");
      invalidateClientCache("/categories");
    }
    return fetch(url, options);
  }

  const authHeader = options.headers?.Authorization || options.headers?.authorization || "";
  const cacheKey = `${url}::${authHeader}`;
  const now = Date.now();

  // 1. Check TTL cache
  if (ttlMs > 0 && cache.has(cacheKey)) {
    const entry = cache.get(cacheKey);
    if (now - entry.time < ttlMs) {
      return entry.response.clone();
    }
    cache.delete(cacheKey);
  }

  // 2. Deduplicate identical in-flight requests
  if (inFlight.has(cacheKey)) {
    const response = await inFlight.get(cacheKey);
    return response.clone();
  }

  // 3. Perform network fetch
  const fetchPromise = (async () => {
    try {
      const response = await fetch(url, options);
      if (response.ok && ttlMs > 0) {
        cache.set(cacheKey, { time: now, response: response.clone() });
      }
      return response;
    } finally {
      inFlight.delete(cacheKey);
    }
  })();

  inFlight.set(cacheKey, fetchPromise);
  const response = await fetchPromise;
  return response.clone();
}

export function invalidateClientCache(urlPattern) {
  if (!urlPattern) {
    cache.clear();
    return;
  }
  for (const k of cache.keys()) {
    if (k.includes(urlPattern)) {
      cache.delete(k);
    }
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
