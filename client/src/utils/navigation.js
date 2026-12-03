export function navigateTo(targetUrl, { replace = false } = {}) {
  if (typeof window === "undefined" || !targetUrl) return;
  if (window.history && typeof window.history.pushState === "function") {
    const method = replace ? "replaceState" : "pushState";
    window.history[method]({}, "", targetUrl);
    window.dispatchEvent(new CustomEvent("greenleaf-navigate", { detail: { url: targetUrl } }));
    const hashIndex = targetUrl.indexOf("#");
    if (hashIndex !== -1) {
      const hash = targetUrl.slice(hashIndex + 1);
      if (hash && typeof document !== "undefined" && typeof document.getElementById === "function") {
        setTimeout(() => {
          document.getElementById(hash)?.scrollIntoView?.({ behavior: "smooth" });
        }, 50);
        return;
      }
    }
    if (typeof window.scrollTo === "function") {
      window.scrollTo(0, 0);
    }
    return;
  }
  if (replace) {
    window.location.replace(targetUrl);
  } else {
    window.location.href = targetUrl;
  }
}
