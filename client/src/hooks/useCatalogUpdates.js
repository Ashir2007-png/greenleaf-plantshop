import { useEffect, useState } from "react";
import { PRODUCTS_API } from "../config/api.js";
import { invalidateClientCache, notifyCountsUpdated } from "../utils/cachedFetch.js";

export default function useCatalogUpdates(enabled = true) {
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!enabled || typeof EventSource === "undefined") return;
    const source = new EventSource(`${PRODUCTS_API}/events`);
    let hasOpened = false;

    const refresh = () => {
      invalidateClientCache("/products");
      invalidateClientCache("/categories");
      notifyCountsUpdated({ refreshCart: true, refreshWishlist: true });
      setRevision((current) => current + 1);
    };

    const handleOpen = () => {
      if (!hasOpened) {
        hasOpened = true;
        return;
      }
      refresh();
    };

    source.addEventListener("open", handleOpen);
    source.addEventListener("catalog-changed", refresh);
    return () => source.close();
  }, [enabled]);

  return revision;
}
