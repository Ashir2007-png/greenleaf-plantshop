export function getAuthToken() {
  return (
    localStorage.getItem("greenleafToken") ||
    sessionStorage.getItem("greenleafToken") ||
    localStorage.getItem("token") ||
    sessionStorage.getItem("token")
  );
}

export function getStoredUser() {
  const raw =
    localStorage.getItem("greenleafUser") ||
    sessionStorage.getItem("greenleafUser");
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function clearAuthStorage() {
  localStorage.removeItem("greenleafToken");
  sessionStorage.removeItem("greenleafToken");
  localStorage.removeItem("token");
  sessionStorage.removeItem("token");
  localStorage.removeItem("greenleafUser");
  sessionStorage.removeItem("greenleafUser");
}

export function syncStoredUser(updates) {
  if (typeof window === "undefined" || !updates || typeof updates !== "object") return null;
  const existing = getStoredUser() || {};
  const merged = { ...existing, ...updates };
  const serialized = JSON.stringify(merged);
  const useSession =
    !localStorage.getItem("greenleafUser") &&
    !localStorage.getItem("greenleafToken") &&
    (Boolean(sessionStorage.getItem("greenleafUser")) || Boolean(sessionStorage.getItem("greenleafToken")));
  if (useSession) {
    sessionStorage.setItem("greenleafUser", serialized);
  } else {
    localStorage.setItem("greenleafUser", serialized);
    if (sessionStorage.getItem("greenleafUser")) {
      sessionStorage.setItem("greenleafUser", serialized);
    }
  }
  return merged;
}

function decodeJwtPayload(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const decoded =
      typeof atob === "function"
        ? atob(padded)
        : Buffer.from(padded, "base64").toString("utf8");
    return JSON.parse(decoded);
  } catch {
    return null;
  }
}

export function isTokenUsable(token) {
  if (!token) return false;
  const payload = decodeJwtPayload(token);
  if (!payload || typeof payload.exp !== "number") {
    return false;
  }
  return payload.exp * 1000 > Date.now();
}

export function getAuthRedirectPath() {
  const token = getAuthToken();
  if (!isTokenUsable(token)) {
    return null;
  }
  const user = getStoredUser();
  if (user?.role === "admin") {
    return "/admin";
  }
  return "/";
}

export function getSafeAuthRedirect() {
  if (typeof window === "undefined") return null;
  const { origin, search } = window.location;
  const redirect = new URLSearchParams(search).get("redirect");
  if (!redirect?.startsWith("/") || redirect.startsWith("//")) return null;

  try {
    const target = new URL(redirect, origin);
    const path = target.pathname.replace(/\/+$/, "") || "/";
    if (target.origin !== origin || path.startsWith("/api/") ||
        ["/login", "/admin/login", "/register", "/api"].includes(path)) {
      return null;
    }
    return `${target.pathname}${target.search}${target.hash}`;
  } catch {
    return null;
  }
}

export function getSignedInPath(role) {
  const redirect = getSafeAuthRedirect();
  if (role === "admin") {
    return redirect?.startsWith("/admin/") ? redirect : "/admin";
  }
  return redirect || "/";
}
