import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import express from "express";
import compression from "compression";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import User from "../models/User.js";
import Order from "../models/Order.js";
import orderRoutes from "../routes/orderRoutes.js";
import adminRoutes from "../routes/adminRoutes.js";
import { emitAdminOrderEvent } from "../utils/orderEvents.js";
import { subscribeToOrderUpdates } from "../../client/src/utils/orderUpdates.js";

const mongoUri = process.env.GREENLEAF_ORDERS_TEST_URI;

test("admin shipping changes update an authenticated customer tracker without refresh", { skip: !mongoUri, timeout: 20000 }, async (t) => {
  assert.match(mongoUri, /^mongodb:\/\/(127\.0\.0\.1|localhost):\d+(?:\/|$)/);
  await mongoose.connect(mongoUri, { dbName: `greenleaf_live_${randomUUID().replaceAll("-", "")}`, serverSelectionTimeoutMS: 5000 });
  t.after(async () => { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });
  process.env.JWT_SECRET = "live-tracking-test-secret";
  const [owner, stranger, admin, otherAdmin] = await User.create([
    { name: "Owner", email: "owner@example.test", googleId: "owner" },
    { name: "Other customer", email: "other@example.test", googleId: "other" },
    { name: "Admin", email: "admin@example.test", googleId: "admin", role: "admin" },
    { name: "Other admin", email: "other-admin@example.test", googleId: "other-admin", role: "admin" },
  ]);
  const order = await Order.create({
    number: `GL-LIVE-${randomUUID()}`, user: owner._id, checkoutKey: randomUUID(),
    items: [{ product: new mongoose.Types.ObjectId(), name: "Plant", quantity: 1, unitAmount: 100 }],
    subtotal: 100, shipping: 99, tax: 5, total: 204, status: "Confirmed", payment: { method: "cod", status: "unpaid" },
  });
  const app = express();
  app.use(compression({ threshold: 1 }));
  app.use(express.json());
  app.use("/orders", orderRoutes);
  app.use("/admin", adminRoutes);
  const server = await new Promise((resolve) => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
  t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const tokenFor = (user) => jwt.sign({ userId: user.id }, process.env.JWT_SECRET, { expiresIn: "1h" });
  assert.equal((await fetch(`${origin}/orders/events`)).status, 401);
  assert.equal((await fetch(`${origin}/orders/${order.id}`, { headers: { Authorization: `Bearer ${tokenFor(stranger)}` } })).status, 403);

  const statuses = [];
  let otherUpdates = 0;
  let backgroundError;
  const stopOwner = subscribeToOrderUpdates({
    url: `${origin}/orders/events`, getToken: () => tokenFor(owner),
    onUpdate() {
      fetch(`${origin}/orders/${order.id}`, { headers: { Authorization: `Bearer ${tokenFor(owner)}` } })
        .then((res) => res.json()).then((data) => statuses.push(data.order.status))
        .catch((error) => { backgroundError = error; });
    },
  });
  const stopOther = subscribeToOrderUpdates({ url: `${origin}/orders/events`, getToken: () => tokenFor(stranger), onUpdate() { otherUpdates += 1; } });
  t.after(() => { stopOwner(); stopOther(); });
  const until = async (condition) => {
    const deadline = Date.now() + 3000;
    while (!condition()) {
      if (backgroundError) throw backgroundError;
      assert.ok(Date.now() < deadline, "Live update did not arrive");
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  };
  await until(() => statuses.includes("Confirmed") && otherUpdates === 1);
  for (const status of ["Shipped", "Out for Delivery", "Delivered"]) {
    const response = await fetch(`${origin}/admin/orders/${order.id}/status`, {
      method: "PATCH", headers: { Authorization: `Bearer ${tokenFor(admin)}`, "Content-Type": "application/json" }, body: JSON.stringify({ status }),
    });
    assert.equal(response.status, 200);
    await until(() => statuses.includes(status));
  }
  assert.deepEqual(statuses, ["Confirmed", "Shipped", "Out for Delivery", "Delivered"]);
  assert.equal(otherUpdates, 1, "Other customers must not receive this order's signals");

  await t.test("admin order alerts and read status survive refresh and are scoped per admin", async () => {
    await emitAdminOrderEvent({ type: "order_placed", order });
    const url = `${origin}/admin/orders/notifications`;
    const headersFor = (user) => ({
      Authorization: `Bearer ${tokenFor(user)}`,
      "Content-Type": "application/json",
    });
    assert.equal((await fetch(url)).status, 401);
    assert.equal((await fetch(url, { headers: headersFor(owner) })).status, 403);
    async function loadNotifications(user) {
      const response = await fetch(url, { headers: headersFor(user) });
      assert.equal(response.status, 200);
      const { notifications } = await response.json();
      return notifications;
    }
    const [notification] = await loadNotifications(admin);
    assert.equal(notification.orderId, order.id);
    assert.equal(notification.read, false);
    assert.equal(Object.hasOwn(notification, "readBy"), false);

    const markRead = (user, ids) => fetch(`${url}/read`, {
      method: "PATCH", headers: headersFor(user), body: JSON.stringify({ ids }),
    });
    assert.equal((await markRead(admin, ["invalid"])).status, 400);
    assert.equal((await markRead(owner, [notification.id])).status, 403);
    assert.equal((await markRead(admin, [notification.id])).status, 200);
    const [reloaded] = await loadNotifications(admin);
    assert.equal(reloaded.id, notification.id);
    assert.equal(reloaded.read, true);
    assert.equal((await loadNotifications(otherAdmin))[0].read, false);
  });
});
