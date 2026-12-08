import { clearAuthStorage } from "./auth.js";
import { invalidateClientCache } from "./cachedFetch.js";

export function performSignOutCleanup({ redirectTo = "/login" } = {}) {
  invalidateClientCache();
  clearAuthStorage();
  if (typeof window !== "undefined") {
    try {
      sessionStorage.removeItem("greenleafJustLoggedIn");
      sessionStorage.removeItem("greenleafWelcomeUser");
    } catch {}
    if (redirectTo) window.location.replace(redirectTo);
  }
}
