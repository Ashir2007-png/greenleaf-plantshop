const clients = new Set();
const cleanupByClient = new WeakMap();

export function streamCatalogEvents(req, res) {
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  res.write(": connected\n\n");
  res.flush?.();
  clients.add(res);

  let heartbeat;
  const cleanup = () => {
    clearInterval(heartbeat);
    clients.delete(res);
    cleanupByClient.delete(res);
  };
  cleanupByClient.set(res, cleanup);

  heartbeat = setInterval(() => {
    try {
      res.write(": heartbeat\n\n");
      res.flush?.();
    } catch {
      cleanup();
      try { res.end?.(); } catch {}
    }
  }, 25000);
  req.on("close", cleanup);
  res.on?.("close", cleanup);
}

export function broadcastCatalogChange() {
  for (const client of clients) {
    try {
      client.write("event: catalog-changed\ndata: {}\n\n");
      client.flush?.();
    } catch {
      cleanupByClient.get(client)?.();
      try { client.end?.(); } catch {}
    }
  }
}

export function closeAllCatalogEventStreams() {
  for (const client of Array.from(clients)) {
    cleanupByClient.get(client)?.();
    try { client.end?.(); } catch {}
  }
}
