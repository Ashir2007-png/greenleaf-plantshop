import test from "node:test";
import assert from "node:assert/strict";
import {
  subscribeToAdminOrderEvents,
  subscribeToOrderUpdates,
  subscribeToUserNotifications,
} from "../src/utils/orderUpdates.js";

test("authenticated order stream handles split events and revalidates after reconnect", async (t) => {
  let connections = 0;
  const updates = [];
  let stream;
  let signal;
  let resolveUpdates;
  const received = new Promise((resolve) => { resolveUpdates = resolve; });
  const timeout = setTimeout(() => resolveUpdates("timeout"), 1500);
  t.after(() => clearTimeout(timeout));
  const encoder = new TextEncoder();
  const stop = subscribeToOrderUpdates({
    url: "/orders/events",
    getToken: () => "test-token",
    retryDelay: 5,
    fetcher: async (url, options) => {
      assert.equal(url, "/orders/events");
      assert.equal(options.headers.Authorization, "Bearer test-token");
      signal = options.signal;
      connections += 1;
      return new Response(new ReadableStream({
        start(controller) {
          stream = controller;
          if (connections === 1) {
            controller.enqueue(encoder.encode(": heartbeat\r\n\r\nevent: order-cha"));
            controller.enqueue(encoder.encode("nged\r\ndata: {}\r\n\r\n"));
            controller.close();
          }
        },
      }), { headers: { "Content-Type": "text/event-stream" } });
    },
    onUpdate(reason) {
      updates.push(reason);
      if (updates.length === 3) resolveUpdates("updated");
    },
  });
  t.after(stop);
  assert.equal(await received, "updated");
  assert.equal(connections, 2);
  assert.deepEqual(updates, ["initial-connect", "event", "reconnect"]);
  stop();
  assert.equal(signal.aborted, true);
  stream.close();
});

test("order stream stops on expired credentials and never sends token in the URL", async () => {
  let requests = 0;
  let resolveRequest;
  const requested = new Promise((resolve) => { resolveRequest = resolve; });
  const stop = subscribeToOrderUpdates({
    url: "/orders/events",
    getToken: () => "secret",
    fetcher: async (url) => {
      assert.equal(url.includes("secret"), false);
      requests += 1;
      resolveRequest();
      return new Response(null, { status: 401 });
    },
    onUpdate() { assert.fail("Unauthorized stream must not update"); },
  });
  await requested;
  await new Promise((resolve) => setTimeout(resolve, 15));
  stop();
  assert.equal(requests, 1);
});

test("customer order updates and notifications share one stream and release it after the last listener", { timeout: 1500 }, async (t) => {
  let requests = 0;
  let updates = 0;
  let signal;
  let readerController;
  let resolveNotification;
  const notified = new Promise((resolve) => { resolveNotification = resolve; });
  const encoder = new TextEncoder();
  const options = {
    url: "/api/orders/events",
    getToken: () => "shared-customer-token",
    fetcher: async (_url, request) => {
      requests += 1;
      signal = request.signal;
      return new Response(new ReadableStream({
        start(controller) {
          readerController = controller;
          controller.enqueue(encoder.encode('event: order-changed\ndata: {}\n\nevent: order-notification\ndata: {"_id":"fixture"}\n\n'));
        },
      }), { headers: { "Content-Type": "text/event-stream" } });
    },
  };
  const stopUpdates = subscribeToOrderUpdates({ ...options, onUpdate: () => { updates += 1; } });
  const stopNotifications = subscribeToUserNotifications({ ...options, onNotification: resolveNotification });
  t.after(() => { stopUpdates(); stopNotifications(); });
  assert.deepEqual(await notified, { _id: "fixture" });
  assert.equal(updates, 2);
  assert.equal(requests, 1);
  stopUpdates();
  assert.equal(signal.aborted, false);
  stopNotifications();
  assert.equal(signal.aborted, true);
  readerController.close();
});

test("joining an established customer stream relies on the page's own initial read", { timeout: 1500 }, async (t) => {
  let readerController;
  let connected;
  let resolveUpdate;
  const initialConnect = new Promise((resolve) => { connected = resolve; });
  const updated = new Promise((resolve) => { resolveUpdate = resolve; });
  const reasons = [];
  const options = {
    url: "/api/orders/events",
    getToken: () => "shared-established-token",
    fetcher: async () => new Response(new ReadableStream({
      start(controller) { readerController = controller; },
    }), { headers: { "Content-Type": "text/event-stream" } }),
  };
  const stopFirst = subscribeToOrderUpdates({ ...options, onUpdate: connected });
  t.after(stopFirst);
  assert.equal(await initialConnect, "initial-connect");

  const stopSecond = subscribeToOrderUpdates({
    ...options,
    onUpdate(reason) {
      reasons.push(reason);
      resolveUpdate();
    },
  });
  t.after(stopSecond);
  readerController.enqueue(new TextEncoder().encode("event: order-changed\ndata: {}\n\n"));
  await updated;
  assert.deepEqual(reasons, ["event"]);
  stopSecond();
  stopFirst();
  readerController.close();
});

test("admin order notification stream parses JSON payloads across chunks and triggers onReconnect", async (t) => {
  let connections = 0;
  let reconnects = 0;
  const receivedEvents = [];
  let resolveDone;
  const donePromise = new Promise((resolve) => { resolveDone = resolve; });
  const timeout = setTimeout(() => resolveDone("timeout"), 1500);
  t.after(() => clearTimeout(timeout));
  const encoder = new TextEncoder();

  const stop = subscribeToAdminOrderEvents({
    url: "/api/admin/orders/events",
    getToken: () => "admin-token",
    retryDelay: 5,
    fetcher: async (_url, options) => {
      assert.equal(options.headers.Authorization, "Bearer admin-token");
      connections += 1;
      return new Response(
        new ReadableStream({
          start(controller) {
            if (connections === 1) {
              controller.enqueue(encoder.encode('event: admin-order-event\ndata: {"type":"order_placed",'));
              controller.enqueue(encoder.encode('"customerName":"Ashir","total":1299}\n\n'));
              controller.close();
            } else if (connections === 2) {
              controller.enqueue(encoder.encode('event: admin-order-event\ndata: {"type":"return_requested","customerName":"Ashir","refundAmount":500}\n\n'));
            }
          },
        }),
        { headers: { "Content-Type": "text/event-stream" } }
      );
    },
    onEvent(evt) {
      receivedEvents.push(evt);
      if (receivedEvents.length === 2) resolveDone("ok");
    },
    onReconnect() {
      reconnects += 1;
    },
  });
  t.after(stop);

  assert.equal(await donePromise, "ok");
  assert.equal(reconnects, 1);
  assert.equal(receivedEvents[0].type, "order_placed");
  assert.equal(receivedEvents[0].customerName, "Ashir");
  assert.equal(receivedEvents[1].type, "return_requested");
  assert.equal(receivedEvents[1].refundAmount, 500);
  stop();
});
