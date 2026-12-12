export function subscribeToOrderStream({
  url,
  getToken,
  eventName: targetEvent = "order-changed",
  onEvent,
  onConnect,
  onDisconnect,
  fetcher = fetch,
  retryDelay = 1000,
}) {
  const controller = new AbortController();
  let retryTimer;
  let resumeRetry;

  const connect = async () => {
    let delay = retryDelay;
    let connections = 0;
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
        connections += 1;
        onConnect?.(connections);
        delay = retryDelay;
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let currentEvent = "";
        let dataLines = [];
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
                if (currentEvent && (!targetEvent || currentEvent === targetEvent)) {
                  let parsed = {};
                  if (dataLines.length > 0) {
                    try {
                      parsed = JSON.parse(dataLines.join("\n"));
                    } catch {
                      parsed = {};
                    }
                  }
                  onEvent?.(parsed, currentEvent);
                }
                currentEvent = "";
                dataLines = [];
              } else if (line.startsWith("event:")) {
                currentEvent = line.slice(6).trim();
              } else if (line.startsWith("data:")) {
                dataLines.push(line.slice(5).trimStart());
              }
            }
          }
        } finally {
          reader.releaseLock();
          onDisconnect?.();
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

const userStreams = new WeakMap();

function subscribeToUserOrderStream({ url, getToken, eventName, onEvent, onConnect, notifyOnJoin = true, fetcher, retryDelay }) {
  const token = getToken();
  if (!token) return () => {};

  if (!userStreams.has(fetcher)) userStreams.set(fetcher, new Map());
  const streams = userStreams.get(fetcher);
  const key = JSON.stringify([url, token]);
  const subscription = { eventName, onEvent, onConnect };
  let stream = streams.get(key);

  if (stream) {
    stream.subscribers.add(subscription);
    if (notifyOnJoin && stream.connected) onConnect?.(stream.connections);
  } else {
    const subscribers = new Set([subscription]);
    stream = { subscribers, connections: 0, connected: false, stop: null };
    streams.set(key, stream);
    stream.stop = subscribeToOrderStream({
      url,
      getToken: () => getToken() === token ? token : null,
      eventName: null,
      onConnect: (connections) => {
        stream.connections = connections;
        stream.connected = true;
        for (const listener of subscribers) listener.onConnect?.(connections);
      },
      onDisconnect: () => { stream.connected = false; },
      onEvent: (event, type) => {
        for (const listener of subscribers) {
          if (listener.eventName === type) listener.onEvent?.(event);
        }
      },
      fetcher,
      retryDelay,
    });
  }

  return () => {
    if (!stream.subscribers.delete(subscription) || stream.subscribers.size) return;
    streams.delete(key);
    stream.stop();
  };
}

export function subscribeToOrderUpdates({ url, getToken, onUpdate, fetcher = fetch, retryDelay = 1000 }) {
  return subscribeToUserOrderStream({
    url,
    getToken,
    eventName: "order-changed",
    // The page's own initial read catches up when it joins an established stream.
    notifyOnJoin: false,
    onConnect: (connections) => onUpdate?.(connections === 1 ? "initial-connect" : "reconnect"),
    onEvent: () => onUpdate?.("event"),
    fetcher,
    retryDelay,
  });
}

export function subscribeToAdminOrderEvents({
  url,
  getToken,
  onEvent,
  onConnect,
  onReconnect,
  fetcher = fetch,
  retryDelay = 1000,
}) {
  return subscribeToOrderStream({
    url,
    getToken,
    eventName: "admin-order-event",
    onConnect: (connections) => {
      onConnect?.();
      if (connections > 1) onReconnect?.();
    },
    onEvent,
    fetcher,
    retryDelay,
  });
}

export function subscribeToUserNotifications({
  url,
  getToken,
  onNotification,
  onReconnect,
  fetcher = fetch,
  retryDelay = 1000,
}) {
  return subscribeToUserOrderStream({
    url,
    getToken,
    eventName: "order-notification",
    onConnect: (connections) => {
      if (connections > 1) onReconnect?.();
    },
    onEvent: onNotification,
    fetcher,
    retryDelay,
  });
}
