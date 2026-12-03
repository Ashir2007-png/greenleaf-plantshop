import test from "node:test";
import assert from "node:assert/strict";
import { subscribeToOrderUpdates } from "../src/utils/orderUpdates.js";

test("authenticated order stream handles split events and revalidates after reconnect", async (t) => {
  let connections = 0;
  let updates = 0;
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
    onUpdate() {
      updates += 1;
      if (updates === 3) resolveUpdates("updated");
    },
  });
  t.after(stop);
  assert.equal(await received, "updated");
  assert.equal(connections, 2);
  assert.equal(updates, 3);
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
