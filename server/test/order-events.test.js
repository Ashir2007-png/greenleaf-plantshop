import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import {
  broadcastOrderChange,
  closeAllOrderEventStreams,
  emitAdminOrderEvent,
  streamAdminOrderEvents,
  streamOrderEvents,
} from "../utils/orderEvents.js";

function listener(userId) {
  const req = new EventEmitter();
  req.user = { _id: userId };
  const res = new EventEmitter();
  res.chunks = [];
  res.set = (headers) => { res.headers = headers; };
  res.flushHeaders = () => {};
  res.flush = () => {};
  res.write = (chunk) => res.chunks.push(chunk);
  res.end = () => res.emit("close");
  streamOrderEvents(req, res);
  return { req, res };
}

test("order signals reach only the owner, including multiple tabs, and clean up on disconnect", (t) => {
  const owner = listener("owner");
  const otherTab = listener("owner");
  const stranger = listener("other");
  t.after(() => [owner, otherTab, stranger].forEach(({ res }) => res.end()));
  assert.equal(owner.res.headers["Content-Type"], "text/event-stream");
  assert.equal(owner.res.headers["X-Accel-Buffering"], "no");
  broadcastOrderChange("owner");
  assert.equal(owner.res.chunks.at(-1), "event: order-changed\ndata: {}\n\n");
  assert.equal(otherTab.res.chunks.length, 2);
  assert.equal(stranger.res.chunks.length, 1);
  owner.req.emit("close");
  broadcastOrderChange("owner");
  assert.equal(owner.res.chunks.length, 2);
  assert.equal(otherTab.res.chunks.length, 3);
});

test("a broken order listener cannot fail an admin update", (t) => {
  const { res } = listener("broken");
  t.after(() => res.end());
  res.write = () => { throw new Error("closed socket"); };
  res.end = () => { throw new Error("closed socket"); };
  assert.doesNotThrow(() => broadcastOrderChange("broken"));
  res.write = () => assert.fail("Closed listener was retained");
  assert.doesNotThrow(() => broadcastOrderChange("broken"));
  res.end = () => {};
});

test("closeAllOrderEventStreams ends all open user streams and clears listeners", () => {
  const first = listener("user-1");
  const second = listener("user-2");
  let ended = 0;
  first.res.on("close", () => { ended += 1; });
  second.res.on("close", () => { ended += 1; });

  closeAllOrderEventStreams();
  assert.equal(ended, 2);

  broadcastOrderChange("user-1");
  broadcastOrderChange("user-2");
  assert.equal(first.res.chunks.length, 1);
  assert.equal(second.res.chunks.length, 1);
});

test("admin order notification stream receives saved alerts and cleans up on shutdown", async (t) => {
  const req = new EventEmitter();
  const res = new EventEmitter();
  res.chunks = [];
  res.set = (headers) => { res.headers = headers; };
  res.flushHeaders = () => {};
  res.flush = () => {};
  res.write = (chunk) => res.chunks.push(chunk);
  res.end = () => res.emit("close");
  streamAdminOrderEvents(req, res);
  t.after(() => res.end());

  const savedEvents = [];
  async function saveNotification(event) {
    const saved = { ...event, _id: `alert-${savedEvents.length + 1}` };
    savedEvents.push(saved);
    return { toObject: () => saved };
  }
  await emitAdminOrderEvent({
    type: "order_placed",
    order: {
      _id: "ord-101",
      number: "GL-20261204-101",
      customer: { name: "Ashir", email: "ashir@example.com" },
      total: 1499,
      items: [{ quantity: 2 }],
      status: "Confirmed",
      payment: { method: "cod" },
    },
  }, saveNotification);

  await emitAdminOrderEvent({
    type: "return_requested",
    order: {
      _id: "ord-101",
      number: "GL-20261204-101",
      customer: { name: "Ashir", email: "ashir@example.com" },
      total: 1499,
      returnRequest: { refundAmount: 750 },
      items: [{ quantity: 2 }],
      status: "Delivered",
    },
    reason: "Damaged leaf on delivery",
  }, saveNotification);

  assert.equal(res.chunks.length, 3);
  const placedFrame = res.chunks[1];
  const returnFrame = res.chunks[2];
  assert.ok(placedFrame.startsWith("event: admin-order-event\ndata: "));
  const placedPayload = JSON.parse(placedFrame.split("data: ")[1]);
  assert.equal(placedPayload.id, savedEvents[0]._id);
  assert.equal(placedPayload.read, false);
  assert.equal(placedPayload.type, "order_placed");
  assert.equal(placedPayload.customerName, "Ashir");
  assert.equal(placedPayload.orderNumber, "GL-20261204-101");
  assert.equal(placedPayload.total, 1499);
  assert.equal(placedPayload.itemsCount, 2);

  const returnPayload = JSON.parse(returnFrame.split("data: ")[1]);
  assert.equal(returnPayload.type, "return_requested");
  assert.equal(returnPayload.refundAmount, 750);
  assert.equal(returnPayload.reason, "Damaged leaf on delivery");

  closeAllOrderEventStreams();
  await emitAdminOrderEvent({
    type: "order_cancelled",
    order: { _id: "ord-102", number: "GL-20261204-102", total: 500 },
  }, saveNotification);
  assert.equal(res.chunks.length, 3);
  assert.equal(savedEvents.length, 3, "Offline admins can load the alert later");
});
