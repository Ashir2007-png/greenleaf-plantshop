import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { broadcastOrderChange, closeAllOrderEventStreams, streamOrderEvents } from "../utils/orderEvents.js";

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
