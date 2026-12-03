export function subscribeToOrderUpdates({ url, getToken, onUpdate, fetcher = fetch, retryDelay = 1000 }) {
  const controller = new AbortController();
  let retryTimer;
  let resumeRetry;

  const connect = async () => {
    let delay = retryDelay;
    while (!controller.signal.aborted) {
      try {
        const token = getToken();
        if (!token) return;
        const response = await fetcher(url, {
          headers: { Authorization: `Bearer ${token}`, Accept: "text/event-stream" },
          cache: "no-store",
          signal: controller.signal,
        });
        if (response.status === 401 || response.status === 403) return;
        if (!response.ok || !response.body || !response.headers.get("content-type")?.includes("text/event-stream")) {
          await response.body?.cancel();
          throw new Error("Could not connect to order updates");
        }
        if (controller.signal.aborted) {
          await response.body.cancel();
          return;
        }
        onUpdate();
        delay = retryDelay;
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let eventName = "";
        try {
          while (!controller.signal.aborted) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            let newline;
            while ((newline = buffer.indexOf("\n")) !== -1) {
              const line = buffer.slice(0, newline).replace(/\r$/, "");
              buffer = buffer.slice(newline + 1);
              if (!line) {
                if (eventName === "order-changed") onUpdate();
                eventName = "";
              } else if (line.startsWith("event:")) {
                eventName = line.slice(6).trim();
              }
            }
          }
        } finally {
          reader.releaseLock();
        }
      } catch {
        if (controller.signal.aborted) return;
      }
      if (controller.signal.aborted) return;
      await new Promise((resolve) => {
        resumeRetry = resolve;
        retryTimer = setTimeout(resolve, delay);
      });
      delay = Math.min(delay * 2, 30000);
    }
  };

  connect();
  return () => {
    controller.abort();
    clearTimeout(retryTimer);
    resumeRetry?.();
  };
}
