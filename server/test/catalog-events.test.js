import http from "node:http";
import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import express from "express";
import {
  getCatalogGeneration,
  invalidateCatalogCache,
  setCachedActiveOffersEntry,
} from "../services/catalogCache.js";
import {
  broadcastCatalogChange,
  closeAllCatalogEventStreams,
  streamCatalogEvents,
} from "../utils/catalogEvents.js";

test("catalog listeners receive change signals and are removed on disconnect", () => {
  const request = new EventEmitter();
  const chunks = [];
  let headers;
  let flushes = 0;
  const response = {
    set(value) { headers = value; },
    flushHeaders() {},
    write(value) { chunks.push(value); },
    flush() { flushes += 1; },
  };

  streamCatalogEvents(request, response);
  assert.equal(headers["Content-Type"], "text/event-stream");
  assert.equal(headers["X-Accel-Buffering"], "no");
  broadcastCatalogChange();
  assert.equal(chunks.at(-1), "event: catalog-changed\ndata: {}\n\n");
  assert.equal(flushes, 2);

  request.emit("close");
  broadcastCatalogChange();
  assert.equal(chunks.length, 2);
});

test("a broken listener cannot fail a catalog update", () => {
  const request = new EventEmitter();
  let writes = 0;
  const response = {
    set() {},
    flushHeaders() {},
    write() { if (++writes > 1) throw new Error("disconnected"); },
  };
  streamCatalogEvents(request, response);
  assert.doesNotThrow(broadcastCatalogChange);
  request.emit("close");
});

test("an offer transition refreshes connected catalog viewers", (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1000 });
  const request = new EventEmitter();
  const chunks = [];
  streamCatalogEvents(request, {
    set() {},
    flushHeaders() {},
    write(chunk) { chunks.push(chunk); },
  });
  t.after(() => {
    request.emit("close");
    invalidateCatalogCache();
  });

  setCachedActiveOffersEntry({
    generation: getCatalogGeneration(),
    snapshot: { offers: [], offerTransitionAt: 3000 },
  });
  t.mock.timers.tick(1999);
  assert.deepEqual(chunks, [": connected\n\n"]);
  t.mock.timers.tick(1);
  assert.equal(chunks.at(-1), "event: catalog-changed\ndata: {}\n\n");
});

test("closeAllCatalogEventStreams closes active SSE connections so HTTP server shuts down immediately", async (t) => {
  const app = express();
  app.get("/events", streamCatalogEvents);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  const req = http.get(`http://127.0.0.1:${port}/events`);
  t.after(() => {
    req.destroy();
    closeAllCatalogEventStreams();
    server.closeAllConnections?.();
    server.close();
  });

  await new Promise((resolve, reject) => {
    req.on("error", reject);
    req.on("response", (res) => {
      res.once("data", resolve);
    });
  });

  closeAllCatalogEventStreams();
  server.closeAllConnections?.();
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Server close hung on open SSE stream")), 1000);
    server.close(() => {
      clearTimeout(timer);
      resolve();
    });
  });
});
