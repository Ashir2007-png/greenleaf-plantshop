import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import Address from "../models/Address.js";
import Cart from "../models/Cart.js";
import Category from "../models/Category.js";
import Notification from "../models/Notification.js";
import Order from "../models/Order.js";
import Product from "../models/Product.js";
import User from "../models/User.js";
import adminRoutes from "../routes/adminRoutes.js";
import notificationRoutes from "../routes/notificationRoutes.js";
import orderRoutes from "../routes/orderRoutes.js";
import { closeAllOrderEventStreams } from "../utils/orderEvents.js";

const mongoUri = process.env.GREENLEAF_ORDERS_TEST_URI;

function signUser(user) {
  return jwt.sign(
    { userId: user._id, role: user.role || "user", tokenVersion: user.tokenVersion || 0 },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );
}

test("customer order lifecycle creates persistent notifications, streams SSE events and enforces ownership", { skip: !mongoUri }, async (t) => {
  assert.match(mongoUri, /^mongodb:\/\/(127\.0\.0\.1|localhost):\d+(?:\/|$)/);
  const dbName = `greenleaf_notifications_test_${randomUUID().replaceAll("-", "")}`;
  await mongoose.connect(mongoUri, { dbName, serverSelectionTimeoutMS: 5000 });
  t.after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  process.env.JWT_SECRET = "isolated-notifications-test-secret";
  await Promise.all([
    Order.init(),
    User.init(),
    Product.init(),
    Category.init(),
    Cart.init(),
    Address.init(),
    Notification.init(),
  ]);

  const app = express();
  app.use(express.json());
  app.use("/orders", orderRoutes);
  app.use("/admin", adminRoutes);
  app.use("/notifications", notificationRoutes);

  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    listener.once("error", reject);
  });
  t.after(() => {
    closeAllOrderEventStreams();
    server.closeAllConnections?.();
    return new Promise((resolve) => server.close(resolve));
  });

  const origin = `http://127.0.0.1:${server.address().port}`;
  const [customer, otherCustomer, admin] = await User.create([
    { name: "Buyer One", email: "buyer1@example.test", googleId: "buyer1" },
    { name: "Buyer Two", email: "buyer2@example.test", googleId: "buyer2" },
    { name: "Admin One", email: "admin1@example.test", googleId: "admin1", role: "admin" },
  ]);

  const address = await Address.create({
    userId: customer._id,
    fullName: customer.name,
    phone: "9876543210",
    addressLine1: "42 Garden Road",
    city: "Kochi",
    state: "Kerala",
    postalCode: "682001",
    country: "India",
    isDefault: true,
  });

  const category = await Category.create({ name: "Plants", image: "p.jpg" });
  const product = await Product.create({
    name: "Peace Lily",
    description: "Air purifying plant",
    price: 600,
    discountPrice: 500,
    category: category._id,
    stock: 15,
    images: ["https://res.cloudinary.com/demo/image/upload/v1/sample.jpg"],
    isPublished: true,
    isBlocked: false,
    isDeleted: false,
  });

  const streamController = new AbortController();
  t.after(() => streamController.abort());
  const sseRes = await fetch(`${origin}/orders/events`, {
    headers: { Authorization: `Bearer ${signUser(customer)}`, Accept: "text/event-stream" },
    signal: streamController.signal,
  });
  assert.equal(sseRes.status, 200);

  const receivedSseEvents = [];
  const sseReader = sseRes.body.getReader();
  const ssePump = (async () => {
    const decoder = new TextDecoder();
    let buffer = "";
    let currentEvent = "";
    let dataLines = [];
    try {
      while (true) {
        const { value, done } = await sseReader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl;
        while ((nl = buffer.indexOf("\n")) !== -1) {
          const line = buffer.slice(0, nl).replace(/\r$/, "");
          buffer = buffer.slice(nl + 1);
          if (!line) {
            if (currentEvent === "order-notification" && dataLines.length) {
              receivedSseEvents.push(JSON.parse(dataLines.join("\n")));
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
    } catch {}
  })();
  t.after(async () => {
    streamController.abort();
    await sseReader.cancel().catch(() => {});
    await ssePump;
  });

  const callJson = async (url, { method = "GET", user, body } = {}) => {
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (user) headers.Authorization = `Bearer ${signUser(user)}`;
    const res = await fetch(`${origin}${url}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    return { status: res.status, data };
  };

  const placeRes = await callJson("/orders", {
    method: "POST",
    user: customer,
    body: {
      addressId: String(address._id),
      paymentMethod: "cod",
      checkoutKey: randomUUID(),
      buyNow: true,
      productId: String(product._id),
      quantity: 1,
    },
  });
  assert.equal(placeRes.status, 201);
  const orderId = placeRes.data.order._id;

  for (const status of ["Shipped", "Out for Delivery", "Delivered"]) {
    const updateRes = await callJson(`/admin/orders/${orderId}/status`, {
      method: "PATCH",
      user: admin,
      body: { status, reason: `Stage moved to ${status}` },
    });
    assert.equal(updateRes.status, 200);
  }

  const returnReqRes = await callJson(`/orders/${orderId}/return`, {
    method: "POST",
    user: customer,
    body: { reason: "Testing return rejection notification" },
  });
  assert.equal(returnReqRes.status, 200);

  const rejectRes = await callJson(`/admin/orders/${orderId}/return`, {
    method: "PATCH",
    user: admin,
    body: { decision: "rejected", adminNote: "Plant arrived in healthy condition" },
  });
  assert.equal(rejectRes.status, 200);

  await new Promise((r) => setTimeout(r, 150));

  const listRes = await callJson("/notifications", { user: customer });
  assert.equal(listRes.status, 200);
  assert.equal(listRes.data.unreadCount, 5);
  assert.equal(listRes.data.notifications.length, 5);
  assert.deepEqual(
    listRes.data.notifications.map((n) => n.type).reverse(),
    ["order_confirmed", "order_shipped", "order_out_for_delivery", "order_delivered", "return_rejected"]
  );
  assert.ok(receivedSseEvents.length >= 4);

  const targetId = listRes.data.notifications[0]._id;
  const hijackRead = await callJson(`/notifications/${targetId}/read`, {
    method: "PATCH",
    user: otherCustomer,
  });
  assert.equal(hijackRead.status, 404);

  const singleRead = await callJson(`/notifications/${targetId}/read`, {
    method: "PATCH",
    user: customer,
  });
  assert.equal(singleRead.status, 200);
  assert.equal(singleRead.data.unreadCount, 4);

  const readAllRes = await callJson("/notifications/read-all", {
    method: "PATCH",
    user: customer,
  });
  assert.equal(readAllRes.status, 200);
  assert.equal(readAllRes.data.unreadCount, 0);
});
