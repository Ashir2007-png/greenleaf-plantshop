import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import Category from "../models/Category.js";
import Notification from "../models/Notification.js";
import Order from "../models/Order.js";
import Product from "../models/Product.js";
import Review from "../models/Review.js";
import User from "../models/User.js";
import orderRoutes from "../routes/orderRoutes.js";
import { closeAllOrderEventStreams } from "../utils/orderEvents.js";
import {
  getReviewReminderDelayMs,
  processPendingReviewReminders,
} from "../utils/reviewReminderScheduler.js";

const mongoUri = process.env.GREENLEAF_ORDERS_TEST_URI;

test("delayed review reminder fires after 2 hours for unreviewed kept delivered orders", { skip: !mongoUri }, async (t) => {
  assert.match(mongoUri, /^mongodb:\/\/(127\.0\.0\.1|localhost):\d+(?:\/|$)/);
  const dbName = `greenleaf_review_reminder_test_${randomUUID().replaceAll("-", "")}`;
  await mongoose.connect(mongoUri, { dbName, serverSelectionTimeoutMS: 5000 });
  t.after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  process.env.JWT_SECRET = "isolated-reminder-test-secret";
  delete process.env.REVIEW_REMINDER_DELAY_MINUTES;
  assert.equal(getReviewReminderDelayMs(), 120 * 60 * 1000);

  await Promise.all([
    Order.init(),
    User.init(),
    Product.init(),
    Category.init(),
    Notification.init(),
    Review.init(),
  ]);

  const app = express();
  app.use("/orders", orderRoutes);
  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    listener.once("error", reject);
  });
  t.after(() => {
    closeAllOrderEventStreams();
    server.closeAllConnections?.();
    return new Promise((resolve) => server.close(resolve));
  });

  const [buyerFresh, buyerEligible, buyerReviewed, buyerReturned] = await User.create([
    { name: "Fresh Buyer", email: "fresh@example.test", googleId: "fresh" },
    { name: "Eligible Buyer", email: "eligible@example.test", googleId: "eligible" },
    { name: "Reviewed Buyer", email: "reviewed@example.test", googleId: "reviewed" },
    { name: "Returned Buyer", email: "returned@example.test", googleId: "returned" },
  ]);

  const category = await Category.create({ name: "Outdoor Plants", image: "c.jpg" });
  const product = await Product.create({
    name: "Areca Palm",
    description: "Tall air purifying palm",
    price: 950,
    category: category._id,
    stock: 10,
    images: ["https://res.cloudinary.com/demo/image/upload/v1/sample.jpg"],
    isPublished: true,
    isBlocked: false,
    isDeleted: false,
  });

  const token = jwt.sign(
    { userId: buyerEligible._id, role: "user", tokenVersion: 0 },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );
  const origin = `http://127.0.0.1:${server.address().port}`;
  const controller = new AbortController();
  const sseRes = await fetch(`${origin}/orders/events`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "text/event-stream" },
    signal: controller.signal,
  });
  assert.equal(sseRes.status, 200);

  const sseNotifications = [];
  const sseReader = sseRes.body.getReader();
  const pump = (async () => {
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
              sseNotifications.push(JSON.parse(dataLines.join("\n")));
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
    controller.abort();
    await sseReader.cancel().catch(() => {});
    await pump;
  });

  const now = new Date();
  const thirtyMinutesAgo = new Date(now.getTime() - 30 * 60 * 1000);
  const threeHoursAgo = new Date(now.getTime() - 3 * 60 * 60 * 1000);

  const baseAddr = {
    fullName: "Customer",
    phone: "9999999999",
    addressLine1: "Green Avenue",
    city: "Kochi",
    state: "Kerala",
    postalCode: "682001",
    country: "India",
  };

  const makeOrder = (idx, userDoc, deliveredAt, extra = {}) => ({
    number: `GL-REM-${idx}`,
    user: userDoc._id,
    checkoutKey: `rem-chk-${idx}`,
    customer: { name: userDoc.name, email: userDoc.email },
    address: baseAddr,
    items: [{ product: product._id, name: product.name, image: "a.jpg", quantity: 1, unitAmount: 950 }],
    subtotal: 950,
    discount: 0,
    shipping: 0,
    tax: 0,
    total: 950,
    status: "Delivered",
    deliveredAt,
    payment: { method: "cod", status: "paid" },
    ...extra,
  });

  await Order.create([
    makeOrder(1, buyerFresh, thirtyMinutesAgo),
    makeOrder(2, buyerEligible, threeHoursAgo),
    makeOrder(3, buyerReviewed, threeHoursAgo),
    makeOrder(4, buyerReturned, threeHoursAgo, {
      returnHistory: [
        {
          reason: "Returned item",
          status: "approved",
          requestedAt: new Date(),
          items: [{ itemIndex: 0, quantity: 1 }],
        },
      ],
    }),
  ]);

  await Review.create({
    product: product._id,
    user: buyerReviewed._id,
    rating: 5,
    comment: "Already reviewed this plant earlier!",
  });

  const firstRun = await processPendingReviewReminders({ now });
  assert.equal(firstRun.processed, 3);
  assert.equal(firstRun.sent, 1);

  const secondRun = await processPendingReviewReminders({ now });
  assert.equal(secondRun.processed, 0);
  assert.equal(secondRun.sent, 0);

  await new Promise((r) => setTimeout(r, 120));

  const freshNotifs = await Notification.find({ user: buyerFresh._id }).lean();
  const eligibleNotifs = await Notification.find({ user: buyerEligible._id }).lean();
  const reviewedNotifs = await Notification.find({ user: buyerReviewed._id }).lean();
  const returnedNotifs = await Notification.find({ user: buyerReturned._id }).lean();

  assert.equal(freshNotifs.length, 0);
  assert.equal(eligibleNotifs.length, 1);
  assert.equal(eligibleNotifs[0].type, "review_reminder");
  assert.equal(eligibleNotifs[0].link, `/product/${String(product._id)}#product-reviews`);
  assert.equal(reviewedNotifs.length, 0);
  assert.equal(returnedNotifs.length, 0);

  assert.equal(sseNotifications.length, 1);
  assert.equal(sseNotifications[0].type, "review_reminder");
  assert.equal(sseNotifications[0].link, `/product/${String(product._id)}#product-reviews`);
});
