export function resolvePublicApiOrigin(configuredUrl, browserLocation) {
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

export function readShopStateFromSearch(query) {
  const params = new URLSearchParams(query);
  const parsedPage = Number(params.get("page"));
  return {
    search: params.get("q") || params.get("search") || "",
    category: params.get("category") || "",
    sortBy: params.get("sort") || params.get("sortBy") || "newest",
    minPrice: params.get("minPrice") || "",
    maxPrice: params.get("maxPrice") || "",
    page: Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1,
  };
}

export function shopProductsQuery({ search, category, sortBy, minPrice, maxPrice, page }) {
  const params = new URLSearchParams();
  if (search.trim()) params.set("q", search.trim());
  if (category) params.set("category", category);
  if (minPrice) params.set("minPrice", minPrice);
  if (maxPrice) params.set("maxPrice", maxPrice);
  params.set("sort", sortBy);
  params.set("page", String(page));
  params.set("limit", "12");
  return params.toString();
}

// This function and its three dependencies are serialized into the HTML head by Vite.
export function startCatalogRequests(browser, configuredOrigin, resolveOrigin, readShopState, buildShopQuery) {
  const pathname = browser.location.pathname.replace(/\/+$/, "") || "/";
  if (pathname !== "/" && pathname !== "/shop") return;
  const apiBase = resolveOrigin(configuredOrigin, browser.location) + "/api";
  const urls = pathname === "/"
    ? [apiBase + "/categories", apiBase + "/products?limit=24&sort=newest"]
    : [apiBase + "/products?" + buildShopQuery(readShopState(browser.location.search))];
  const requests = new Map();
  for (const url of urls) {
    requests.set(url, {
      startedAt: Date.now(),
      response: browser.fetch(url, { cache: "no-store", priority: "low" }).catch(() => null),
    });
  }
  browser.greenLeafCatalogStartup = requests;
}

export function claimStartupCatalogRequest(url) {
  const requests = globalThis.window?.greenLeafCatalogStartup;
  const entry = requests?.get(url);
  requests?.delete(url);
  if (!entry || Date.now() - entry.startedAt >= 30_000) return null;
  return entry.response.then((response) => {
    if (!response?.ok) return null;
    const expires = Date.parse(response.headers.get("Expires"));
    return Number.isFinite(expires) && Date.now() >= expires ? null : response;
  });
}

export function invalidateStartupCatalogRequests(urlPattern) {
  const requests = globalThis.window?.greenLeafCatalogStartup;
  if (!requests) return;
  if (!urlPattern) {
    requests.clear();
    return;
  }
  for (const url of requests.keys()) {
    if (url.includes(urlPattern)) requests.delete(url);
  }
}
