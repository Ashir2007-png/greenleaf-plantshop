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
    const refresh = () => onUpdateRef.current();
    const stop = subscribeToOrderUpdates({
      url: `${ORDERS_API}/events`,
      getToken: getAuthToken,
      onUpdate: refresh,
    });
    const handleVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", handleVisible);
    return () => {
      stop();
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", handleVisible);
    };
  }, []);
}
