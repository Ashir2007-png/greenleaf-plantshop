const clientsByUser = new Map();
const cleanupByClient = new WeakMap();
const adminClients = new Set();
const adminCleanupByClient = new WeakMap();
let adminEventSeq = 0;

function registerSseStream(req, res, clientSet, cleanupMap, onRemove) {
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "private, no-store, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  res.write(": connected\n\n");
  res.flush?.();
  clientSet.add(res);

  let heartbeat;
  let expiry;
  const cleanup = () => {
    clearInterval(heartbeat);
    clearTimeout(expiry);
    clientSet.delete(res);
    cleanupMap.delete(res);
    onRemove?.();
  };
  cleanupMap.set(res, cleanup);
  heartbeat = setInterval(() => {
    try {
      res.write(": heartbeat\n\n");
      res.flush?.();
    } catch {
      cleanup();
      try { res.end(); } catch {}
    }
  }, 25000);
  expiry = setTimeout(() => {
    cleanup();
    try { res.end(); } catch {}
  }, 5 * 60 * 1000);
  req.on("close", cleanup);
  res.on("close", cleanup);
}

export function streamOrderEvents(req, res) {
  const userId = String(req.user._id);
  const clients = clientsByUser.get(userId) || new Set();
  clientsByUser.set(userId, clients);

  registerSseStream(req, res, clients, cleanupByClient, () => {
    if (!clients.size && clientsByUser.get(userId) === clients) clientsByUser.delete(userId);
  });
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

export function broadcastUserNotification(userId, payload) {
  if (!userId || !payload) return;
  const clients = clientsByUser.get(String(userId));
  if (!clients) return;
  const frame = `event: order-notification\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of Array.from(clients)) {
    try {
      client.write(frame);
      client.flush?.();
    } catch {
      cleanupByClient.get(client)?.();
      try { client.end(); } catch {}
    }
  }
}

export function streamAdminOrderEvents(req, res) {
  registerSseStream(req, res, adminClients, adminCleanupByClient);
}

export function broadcastAdminOrderEvent(payload) {
  if (!payload || !adminClients.size) return;
  const frame = `event: admin-order-event\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of Array.from(adminClients)) {
    try {
      client.write(frame);
      client.flush?.();
    } catch {
      adminCleanupByClient.get(client)?.();
      try { client.end(); } catch {}
    }
  }
}

export function emitAdminOrderEvent({ type, order, reason = "" } = {}) {
  if (!type || !order) return;
  adminEventSeq += 1;
  const items = Array.isArray(order.items) ? order.items : [];
  const itemsCount = items.reduce((sum, item) => sum + Number(item?.quantity || 1), 0);
  broadcastAdminOrderEvent({
    id: `${Date.now()}-${adminEventSeq}`,
    type,
    orderId: String(order._id || order.id || ""),
    orderNumber: order.number || String(order._id || ""),
    customerName: order.customer?.name || order.address?.fullName || "Customer",
    customerEmail: order.customer?.email || "",
    total: Number(order.total || 0),
    refundAmount: Number(order.returnRequest?.refundAmount ?? 0),
    itemsCount,
    status: order.status || "",
    paymentMethod: order.payment?.method || "",
    reason: typeof reason === "string" ? reason.trim() : "",
    createdAt: new Date().toISOString(),
  });
}

export function closeAllOrderEventStreams() {
  for (const clients of Array.from(clientsByUser.values())) {
    for (const client of Array.from(clients)) {
      cleanupByClient.get(client)?.();
      try { client.end?.(); } catch {}
    }
  }
  for (const client of Array.from(adminClients)) {
    adminCleanupByClient.get(client)?.();
    try { client.end?.(); } catch {}
  }
}
