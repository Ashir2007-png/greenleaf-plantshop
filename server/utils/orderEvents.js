const clientsByUser = new Map();
const cleanupByClient = new WeakMap();

export function streamOrderEvents(req, res) {
  const userId = String(req.user._id);
  const clients = clientsByUser.get(userId) || new Set();
  clientsByUser.set(userId, clients);

  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "private, no-store, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  res.write(": connected\n\n");
  res.flush?.();
  clients.add(res);

  let heartbeat;
  let expiry;
  const cleanup = () => {
    clearInterval(heartbeat);
    clearTimeout(expiry);
    clients.delete(res);
    cleanupByClient.delete(res);
    if (!clients.size && clientsByUser.get(userId) === clients) clientsByUser.delete(userId);
  };
  cleanupByClient.set(res, cleanup);
  heartbeat = setInterval(() => {
    try {
      res.write(": heartbeat\n\n");
      res.flush?.();
    } catch {
      cleanup();
      res.end();
    }
  }, 25000);
  expiry = setTimeout(() => {
    cleanup();
    res.end();
  }, 5 * 60 * 1000);
  req.on("close", cleanup);
  res.on("close", cleanup);
}

export function broadcastOrderChange(userId) {
  if (!userId) return;
  const clients = clientsByUser.get(String(userId));
  if (!clients) return;
  for (const client of clients) {
    try {
      client.write("event: order-changed\ndata: {}\n\n");
      client.flush?.();
    } catch {
      cleanupByClient.get(client)?.();
      try { client.end(); } catch {}
    }
  }
}

export function closeAllOrderEventStreams() {
  for (const clients of Array.from(clientsByUser.values())) {
    for (const client of Array.from(clients)) {
      cleanupByClient.get(client)?.();
      try { client.end?.(); } catch {}
    }
  }
}
