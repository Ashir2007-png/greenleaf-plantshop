import { useEffect, useRef } from "react";
import { ORDERS_API } from "../config/api.js";
import { getAuthToken } from "../utils/orders.js";
import { subscribeToOrderUpdates } from "../utils/orderUpdates.js";

export default function useOrderUpdates(onUpdate) {
  const onUpdateRef = useRef(onUpdate);
  useEffect(() => {
    onUpdateRef.current = onUpdate;
  }, [onUpdate]);

  useEffect(() => {
    const refresh = (reason) => onUpdateRef.current(reason);
    const handleFocus = () => refresh("focus");
    const stop = subscribeToOrderUpdates({
      url: `${ORDERS_API}/events`,
      getToken: getAuthToken,
      onUpdate: refresh,
    });
    const handleVisible = () => {
      if (document.visibilityState === "visible") handleFocus();
    };
    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisible);
    return () => {
      stop();
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisible);
    };
  }, []);
}
