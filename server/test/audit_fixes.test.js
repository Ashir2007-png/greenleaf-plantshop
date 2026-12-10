import assert from "node:assert/strict";
import { createHash, createHmac, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";

import Address from "../models/Address.js";
import Cart from "../models/Cart.js";
import Category from "../models/Category.js";
import Coupon from "../models/Coupon.js";
import EmailChange from "../models/EmailChange.js";
import Offer from "../models/Offer.js";
import Order from "../models/Order.js";
import PasswordReset from "../models/PasswordReset.js";
import PendingRegistration from "../models/PendingRegistration.js";
import Product from "../models/Product.js";
import User from "../models/User.js";
import Wallet from "../models/Wallet.js";
import Wishlist from "../models/Wishlist.js";

import adminRoutes from "../routes/adminRoutes.js";
import authRoutes from "../routes/authRoutes.js";
import couponRoutes from "../routes/couponRoutes.js";
import orderRoutes from "../routes/orderRoutes.js";
import productRoutes from "../routes/productRoutes.js";
import walletRoutes from "../routes/walletRoutes.js";
import wishlistRoutes from "../routes/wishlistRoutes.js";
import { saveBase64ImageLocally } from "../utils/localUpload.js";
import { ensureGatewayOrderOnPendingOrder, processRazorpayRefund } from "../utils/orderService.js";
import { applyOfferToProduct } from "../utils/catalog.js";
import { googleAuth } from "../controllers/googleAuthController.js";

const mongoUri = process.env.GREENLEAF_ORDERS_TEST_URI || "mongodb://127.0.0.1:27017";

function signWebhook(body, secret) {
  return createHmac("sha256", secret).update(JSON.stringify(body)).digest("hex");
}

function signPayment(orderId, paymentId, secret) {
  return createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest("hex");
}

test("Audit fixes regression suite: security, payments, concurrency, rounding, IST dates & cleanup", async (t) => {
  const dbName = `greenleaf_audit_fixes_${randomUUID().replaceAll("-", "")}`;
  await mongoose.connect(mongoUri, { dbName, serverSelectionTimeoutMS: 5000 });
  t.after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  process.env.JWT_SECRET = "audit-fixes-jwt-secret";
  process.env.RAZORPAY_KEY_ID = "rzp_test_audit";
  process.env.RAZORPAY_KEY_SECRET = "audit-rzp-secret";
  process.env.RAZORPAY_WEBHOOK_SECRET = "audit-webhook-secret";
  process.env.GOOGLE_CLIENT_ID = "audit-google-client.apps.googleusercontent.com";

  await Promise.all([
    Address.init(),
    Cart.init(),
    Category.init(),
    Coupon.init(),
    EmailChange.init(),
    Offer.init(),
    Order.init(),
    PasswordReset.init(),
    PendingRegistration.init(),
    Product.init(),
    User.init(),
    Wallet.init(),
    Wishlist.init(),
  ]);

  const app = express();
  app.use(express.json({ verify: (req, _res, buf) => { req.rawBody = buf; } }));
  app.use("/auth", authRoutes);
  app.use("/admin", adminRoutes);
  app.use("/coupons", couponRoutes);
  app.use("/orders", orderRoutes);
  app.use("/products", productRoutes);
  app.use("/wallet", walletRoutes);
  app.use("/wishlist", wishlistRoutes);

  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    listener.once("error", reject);
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;

  const [customer, otherCustomer, admin] = await User.create([
    { name: "Audit Customer", email: "audit-cust@greenleaf.test", password: "Password@123", role: "customer" },
    { name: "Other Customer", email: "other-cust@greenleaf.test", password: "Password@123", role: "customer" },
    { name: "Audit Admin", email: "audit-admin@greenleaf.test", password: "Password@123", role: "admin" },
  ]);

  const address = await Address.create({
    userId: customer._id,
    fullName: "Audit Customer",
    phone: "9876543210",
    addressLine1: "12 Garden Lane",
    city: "Kochi",
    state: "Kerala",
    postalCode: "682001",
    country: "India",
    isDefault: true,
  });

  const request = async (urlPath, { user = customer, tokenOverride = null, method = "GET", body, headers = {} } = {}) => {
    const token = tokenOverride ?? (user
      ? jwt.sign({ userId: user._id, role: user.role, tokenVersion: user.tokenVersion || 0 }, process.env.JWT_SECRET, { expiresIn: "1h" })
      : null);
    const res = await fetch(`${origin}${urlPath}`, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        "Content-Type": "application/json",
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const contentType = res.headers.get("content-type") ?? "";
    const value = contentType.includes("json") ? await res.json() : await res.text();
    return { status: res.status, value };
  };

  // --- Issue 1 & 3: Wallet top-up purpose/ownership & webhook recovery ---
  const networkFetch = globalThis.fetch;
  let mockRzpPayments = {};
  let mockRzpOrders = {};
  let mockRzpRefunds = {};
  let mockOrderLookupFailIds = new Set();
  let mockRefundFetchFailIds = new Set();
  let mockCaptureShouldSucceed = true;
  let refundKeysSeen = [];
  let refundShouldFail = false;

  t.mock.method(globalThis, "fetch", async (url, options = {}) => {
    const urlStr = String(url);
    if (urlStr.startsWith("https://oauth2.googleapis.com/tokeninfo")) {
      const parsedUrl = new URL(urlStr);
      const tokenVal = parsedUrl.searchParams.get("access_token");
      const idTokenVal = parsedUrl.searchParams.get("id_token");
      if (idTokenVal) {
        const futureExp = String(Math.floor(Date.now() / 1000) + 3600);
        const pastExp = String(Math.floor(Date.now() / 1000) - 60);
        if (idTokenVal === "id_wrong_iss") {
          return Response.json({ aud: process.env.GOOGLE_CLIENT_ID, iss: "https://evil.example", exp: futureExp, sub: "g-id-1", email: "id1@greenleaf.test", email_verified: true });
        }
        if (idTokenVal === "id_missing_iss") {
          return Response.json({ aud: process.env.GOOGLE_CLIENT_ID, exp: futureExp, sub: "g-id-1", email: "id1@greenleaf.test", email_verified: true });
        }
        if (idTokenVal === "id_expired") {
          return Response.json({ aud: process.env.GOOGLE_CLIENT_ID, iss: "https://accounts.google.com", exp: pastExp, sub: "g-id-1", email: "id1@greenleaf.test", email_verified: true });
        }
        if (idTokenVal === "id_wrong_aud") {
          return Response.json({ aud: "other-client.apps.googleusercontent.com", iss: "https://accounts.google.com", exp: futureExp, sub: "g-id-1", email: "id1@greenleaf.test", email_verified: true });
        }
        if (idTokenVal === "id_valid_new") {
          return Response.json({ aud: process.env.GOOGLE_CLIENT_ID, iss: "https://accounts.google.com", exp: futureExp, sub: "g-id-new", email: "idnew@greenleaf.test", email_verified: "true", name: "ID Token User" });
        }
        if (idTokenVal === "id_existing_pw") {
          return Response.json({ aud: process.env.GOOGLE_CLIENT_ID, iss: "accounts.google.com", exp: futureExp, sub: "g-id-pw", email: "id-pw@greenleaf.test", email_verified: true, name: "ID PW User" });
        }
        return Response.json({ error: "invalid_token" }, { status: 400 });
      }
      if (tokenVal === "wrong_audience_token") {
        return Response.json({ aud: "other-client.apps.googleusercontent.com", expires_in: 3600, sub: "g-sub-1", email: "g@greenleaf.test" });
      }
      if (tokenVal === "valid_audience_token") {
        return Response.json({ aud: process.env.GOOGLE_CLIENT_ID, expires_in: 3600, sub: "g-sub-1", email: "g@greenleaf.test" });
      }
      if (tokenVal === "relink_token") {
        return Response.json({ aud: process.env.GOOGLE_CLIENT_ID, expires_in: 3600, sub: "g-sub-different", email: "g@greenleaf.test" });
      }
      if (tokenVal === "existing_pw_user_token") {
        return Response.json({ aud: process.env.GOOGLE_CLIENT_ID, expires_in: 3600, sub: "g-sub-pw-1", email: "pw-cust@greenleaf.test" });
      }
      if (tokenVal === "admin_email_token") {
        return Response.json({ aud: process.env.GOOGLE_CLIENT_ID, expires_in: 3600, sub: "g-sub-admin", email: "audit-admin@greenleaf.test" });
      }
      if (tokenVal === "renamed_email_token") {
        return Response.json({ aud: process.env.GOOGLE_CLIENT_ID, expires_in: 3600, sub: "g-sub-1", email: "g-renamed@greenleaf.test" });
      }
      return Response.json({ error: "invalid_token" }, { status: 400 });
    }
    if (urlStr === "https://www.googleapis.com/oauth2/v3/userinfo") {
      const auth = options.headers?.Authorization || "";
      if (auth.includes("valid_audience_token") || auth.includes("wrong_audience_token")) {
        return Response.json({ sub: "g-sub-1", email: "g@greenleaf.test", email_verified: true, name: "Google User" });
      }
      if (auth.includes("relink_token")) {
        return Response.json({ sub: "g-sub-different", email: "g@greenleaf.test", email_verified: true, name: "Attacker" });
      }
      if (auth.includes("existing_pw_user_token")) {
        return Response.json({ sub: "g-sub-pw-1", email: "pw-cust@greenleaf.test", email_verified: true, name: "PW Customer" });
      }
      if (auth.includes("admin_email_token")) {
        return Response.json({ sub: "g-sub-admin", email: "audit-admin@greenleaf.test", email_verified: true, name: "Fake Admin" });
      }
      if (auth.includes("renamed_email_token")) {
        return Response.json({ sub: "g-sub-1", email: "g-renamed@greenleaf.test", email_verified: true, name: "Google User" });
      }
      return Response.json({ error: "unauthorized" }, { status: 401 });
    }

    if (!urlStr.startsWith("https://api.razorpay.com/v1/")) {
      return networkFetch(url, options);
    }

    const rzpPath = new URL(urlStr).pathname;
    if (rzpPath === "/v1/orders") {
      const id = `order_mock${randomUUID().replaceAll("-", "").slice(0, 8)}`;
      const parsedBody = JSON.parse(options.body || "{}");
      mockRzpOrders[id] = { id, amount: parsedBody.amount, currency: parsedBody.currency || "INR", notes: parsedBody.notes || {} };
      return Response.json(mockRzpOrders[id]);
    }
    if (rzpPath.startsWith("/v1/orders/") && rzpPath.endsWith("/payments")) {
      const oid = rzpPath.split("/")[3];
      const items = Object.values(mockRzpPayments).filter((p) => p.order_id === oid);
      return Response.json({ items });
    }
    if (rzpPath.startsWith("/v1/orders/")) {
      const oid = rzpPath.split("/")[3];
      if (mockOrderLookupFailIds.has(oid)) {
        return Response.json({ error: { description: "Temporary Razorpay order lookup outage" } }, { status: 502 });
      }
      return Response.json(mockRzpOrders[oid] || { id: oid, notes: {} });
    }
    if (rzpPath.startsWith("/v1/refunds/")) {
      const rid = rzpPath.split("/")[3];
      if (mockRefundFetchFailIds.has(rid)) {
        return Response.json({ error: { description: "Temporary Razorpay refund lookup outage" } }, { status: 502 });
      }
      return Response.json(mockRzpRefunds[rid] || { id: rid, status: "pending" });
    }
    if (rzpPath.endsWith("/capture")) {
      const pid = rzpPath.split("/")[3];
      if (!mockCaptureShouldSucceed) {
        return Response.json({ error: { description: "Capture unavailable" } }, { status: 502 });
      }
      if (mockRzpPayments[pid]) {
        mockRzpPayments[pid].status = "captured";
      }
      return Response.json(mockRzpPayments[pid]);
    }
    if (rzpPath.endsWith("/refund")) {
      refundKeysSeen.push(options.headers?.["X-Refund-Idempotency"]);
      if (refundShouldFail) {
        return Response.json({ error: { description: "Gateway refund error" } }, { status: 502 });
      }
      const pid = rzpPath.split("/")[3];
      return Response.json({ id: "rfnd_audit123", payment_id: pid, amount: mockRzpPayments[pid]?.amount || 52500, status: "pending" });
    }
    if (rzpPath.startsWith("/v1/payments/")) {
      const pid = rzpPath.split("/")[3];
      return Response.json(mockRzpPayments[pid] || { id: pid, status: "failed" });
    }
    throw new Error(`Unexpected Razorpay path ${rzpPath}`);
  });

  // 1a. Reject wallet top-up verify when payment belongs to a regular order (wrong notes.type)
  mockRzpOrders.order_regular01 = { id: "order_regular01", amount: 50000, currency: "INR", notes: { type: "order", orderId: "123" } };
  mockRzpPayments.pay_regular01 = { id: "pay_regular01", order_id: "order_regular01", amount: 50000, currency: "INR", status: "captured" };
  const wrongPurposeRes = await request("/wallet/verify-topup", {
    method: "POST",
    body: {
      orderId: "order_regular01",
      paymentId: "pay_regular01",
      signature: signPayment("order_regular01", "pay_regular01", process.env.RAZORPAY_KEY_SECRET),
      amount: 500,
    },
  });
  assert.equal(wrongPurposeRes.status, 400);
  assert.match(wrongPurposeRes.value.message, /not a valid wallet top-up/i);

  // 1b. Reject wallet top-up verify when notes.userId belongs to another user
  mockRzpOrders.order_otheruser = {
    id: "order_otheruser",
    amount: 50000,
    currency: "INR",
    notes: { type: "wallet_topup", userId: String(otherCustomer._id) },
  };
  mockRzpPayments.pay_otheruser = { id: "pay_otheruser", order_id: "order_otheruser", amount: 50000, currency: "INR", status: "captured" };
  const wrongOwnerRes = await request("/wallet/verify-topup", {
    method: "POST",
    body: {
      orderId: "order_otheruser",
      paymentId: "pay_otheruser",
      signature: signPayment("order_otheruser", "pay_otheruser", process.env.RAZORPAY_KEY_SECRET),
      amount: 500,
    },
  });
  assert.equal(wrongOwnerRes.status, 403);

  // 3. Webhook recovers wallet top-up when Order doc does not exist (and is idempotent)
  mockRzpOrders.order_topuprec = {
    id: "order_topuprec",
    amount: 75000,
    currency: "INR",
    notes: { type: "wallet_topup", userId: String(customer._id) },
  };
  mockRzpPayments.pay_topuprec = {
    id: "pay_topuprec",
    order_id: "order_topuprec",
    amount: 75000,
    currency: "INR",
    status: "captured",
  };
  const topupWebhookBody = {
    event: "payment.captured",
    payload: { payment: { entity: mockRzpPayments.pay_topuprec } },
  };
  const webhookRecover1 = await request("/orders/razorpay-webhook", {
    user: null,
    method: "POST",
    body: topupWebhookBody,
    headers: { "X-Razorpay-Signature": signWebhook(topupWebhookBody, process.env.RAZORPAY_WEBHOOK_SECRET) },
  });
  assert.equal(webhookRecover1.status, 200);
  assert.equal(webhookRecover1.value.walletTopupRecovered, true);
  assert.equal((await Wallet.findOne({ user: customer._id })).balance, 750);

  // Replay webhook must NOT double-credit
  await request("/orders/razorpay-webhook", {
    user: null,
    method: "POST",
    body: topupWebhookBody,
    headers: { "X-Razorpay-Signature": signWebhook(topupWebhookBody, process.env.RAZORPAY_WEBHOOK_SECRET) },
  });
  assert.equal((await Wallet.findOne({ user: customer._id })).balance, 750);

  // --- Issue 7: Google accessToken audience check & no silent relinking ---
  const wrongAudRes = await request("/auth/google", { user: null, method: "POST", body: { accessToken: "wrong_audience_token" } });
  assert.equal(wrongAudRes.status, 401);

  const validGoogleRes = await request("/auth/google", { user: null, method: "POST", body: { accessToken: "valid_audience_token" } });
  assert.equal(validGoogleRes.status, 200);
  assert.ok(validGoogleRes.value.token);

  const relinkRes = await request("/auth/google", { user: null, method: "POST", body: { accessToken: "relink_token" } });
  assert.equal(relinkRes.status, 403);
  const gUserAfter = await User.findOne({ email: "g@greenleaf.test" });
  assert.equal(gUserAfter.googleId, "g-sub-1");

  // --- Issue 9: Google-only user password login returns 401 (never 500) ---
  const googlePassLogin = await request("/auth/login", {
    user: null,
    method: "POST",
    body: { email: "g@greenleaf.test", password: "SomePassword@123" },
  });
  assert.equal(googlePassLogin.status, 401);

  // --- Issue 8: Token invalidation on password change ---
  const loginRes = await request("/auth/login", {
    user: null,
    method: "POST",
    body: { email: "audit-cust@greenleaf.test", password: "Password@123" },
  });
  assert.equal(loginRes.status, 200);
  const oldToken = loginRes.value.token;

  const meBefore = await request("/auth/me", { tokenOverride: oldToken });
  assert.equal(meBefore.status, 200);

  const pwChangeRes = await request("/auth/change-password", {
    tokenOverride: oldToken,
    method: "PATCH",
    body: { currentPassword: "Password@123", newPassword: "NewPassword@456" },
  });
  assert.equal(pwChangeRes.status, 200);

  const meAfter = await request("/auth/me", { tokenOverride: oldToken });
  assert.equal(meAfter.status, 401);

  // --- Issue 9b: Email change verify no currentEmail leak & no false success on replay ---
  const rawEmailToken = "a".repeat(64);
  const emailTokenHash = createHash("sha256").update(rawEmailToken).digest("hex");
  await EmailChange.create({
    userId: otherCustomer._id,
    newEmail: "new-other@greenleaf.test",
    tokenHash: emailTokenHash,
    expiresAt: new Date(Date.now() + 600_000),
    verified: false,
  });

  const badEmailVerify = await request("/auth/verify-email-change", {
    user: null,
    method: "POST",
    body: { userId: String(otherCustomer._id), token: "wrongtoken" },
  });
  assert.equal(badEmailVerify.status, 400);
  assert.equal(badEmailVerify.value.currentEmail, undefined);

  const okEmailVerify = await request("/auth/verify-email-change", {
    user: null,
    method: "POST",
    body: { userId: String(otherCustomer._id), token: rawEmailToken },
  });
  assert.equal(okEmailVerify.status, 200);
  assert.equal(okEmailVerify.value.email, "new-other@greenleaf.test");

  // Replaying same link must fail with 400 (no false success)
  const replayEmailVerify = await request("/auth/verify-email-change", {
    user: null,
    method: "POST",
    body: { userId: String(otherCustomer._id), token: rawEmailToken },
  });
  assert.equal(replayEmailVerify.status, 400);

  // --- Issue 15: Unicode Malayalam profile name & non-destructive token verification on failure ---
  const refreshedCustomer = await User.findById(customer._id);
  const malayalamProfileRes = await request("/auth/me", {
    user: refreshedCustomer,
    method: "PATCH",
    body: { name: "അശ്വിൻ എം.പി." },
  });
  assert.equal(malayalamProfileRes.status, 200);
  assert.equal(malayalamProfileRes.value.user.name, "അശ്വിൻ എം.പി.");

  // Reset password token preserved if user not found / save fails
  const nonExistentId = new mongoose.Types.ObjectId();
  const rawResetTok = "b".repeat(64);
  await PasswordReset.create({
    userId: nonExistentId,
    tokenHash: createHash("sha256").update(rawResetTok).digest("hex"),
    expiresAt: new Date(Date.now() + 600_000),
  });
  const missingUserReset = await request("/auth/reset-password", {
    user: null,
    method: "POST",
    body: { userId: String(nonExistentId), token: rawResetTok, newPassword: "ValidPass@123" },
  });
  assert.equal(missingUserReset.status, 400);
  assert.ok(await PasswordReset.findOne({ userId: nonExistentId }));

  // --- Issue 14: Deleted coupon reuse, IST end-of-day dates, active coupons exclude exhausted ---
  const todayIst = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const createCouponRes = await request("/admin/coupons", {
    user: admin,
    method: "POST",
    body: { code: "REUSE20", discountType: "percentage", discountValue: 20, expiryDate: todayIst, usageLimit: 1 },
  });
  assert.equal(createCouponRes.status, 201);
  // Expiry must be end-of-day IST (~18:29:59.999Z), strictly after UTC midnight
  const createdExp = new Date(createCouponRes.value.coupon.expiryDate);
  assert.equal(createdExp.getUTCHours(), 18);
  assert.equal(createdExp.getUTCMinutes(), 29);

  // Soft delete coupon and recreate with the SAME code
  const delCouponRes = await request(`/admin/coupons/${createCouponRes.value.coupon._id}`, {
    user: admin,
    method: "DELETE",
  });
  assert.equal(delCouponRes.status, 200);

  const recreateCouponRes = await request("/admin/coupons", {
    user: admin,
    method: "POST",
    body: { code: "REUSE20", discountType: "percentage", discountValue: 25, expiryDate: todayIst, usageLimit: 2 },
  });
  assert.equal(recreateCouponRes.status, 201);

  // Create exhausted coupon and verify /coupons/active excludes it
  await Coupon.create({
    code: "EXHAUSTED10",
    discountType: "flat",
    discountValue: 50,
    startDate: new Date(Date.now() - 60_000),
    expiryDate: new Date(Date.now() + 86_400_000),
    usageLimit: 1,
    usedCount: 1,
    isActive: true,
  });
  const activeCouponsRes = await request("/coupons/active", { user: null });
  assert.equal(activeCouponsRes.status, 200);
  assert.ok(!activeCouponsRes.value.coupons.some((c) => c.code === "EXHAUSTED10"));
  assert.ok(activeCouponsRes.value.coupons.some((c) => c.code === "REUSE20"));

  // --- Issue 12 & 13: Rounding parity (250 * 0.85 = 212.5 -> 213), ₹0 offer, wishlist offers, pagination clamp ---
  const category = await Category.create({ name: "Audit Plants" });
  const bankerProd = await Product.create({
    name: "Banker Rounding Fern",
    category: category._id,
    description: "Tests half-up rounding parity",
    price: 250,
    stock: 10,
    images: ["fern.jpg"],
    isPublished: true,
  });
  const freeOfferProd = await Product.create({
    name: "Zero Price Offer Plant",
    category: category._id,
    description: "Tests ₹0 offer price rounding",
    price: 4,
    stock: 10,
    images: ["free.jpg"],
    isPublished: true,
  });
  await Offer.create([
    {
      title: "15% Fern Sale",
      offerType: "product",
      product: bankerProd._id,
      discountPercentage: 15,
      startDate: new Date(Date.now() - 60_000),
      endDate: new Date(Date.now() + 86_400_000),
      isActive: true,
    },
    {
      title: "90% Promo",
      offerType: "product",
      product: freeOfferProd._id,
      discountPercentage: 90,
      startDate: new Date(Date.now() - 60_000),
      endDate: new Date(Date.now() + 86_400_000),
      isActive: true,
    },
  ]);

  // Rounding parity: 250 * 0.85 = 212.5 -> 213 in BOTH catalog.js AND MongoDB aggregation minPrice filter!
  assert.equal(applyOfferToProduct(bankerProd, { discountPercentage: 15 }).effectivePrice, 213);
  const priceFilteredRes = await request("/products?minPrice=213&maxPrice=213", { user: null });
  assert.equal(priceFilteredRes.status, 200);
  assert.equal(priceFilteredRes.value.total, 1);
  assert.equal(priceFilteredRes.value.products[0].effectivePrice, 213);

  // Pagination clamp: requesting page=99 when total=2 & limit=1 must return page=2 with 1 product!
  const clampedPageRes = await request("/products?page=99&limit=1", { user: null });
  assert.equal(clampedPageRes.status, 200);
  assert.equal(clampedPageRes.value.page, 2);
  assert.equal(clampedPageRes.value.totalPages, 2);
  assert.equal(clampedPageRes.value.products.length, 1);

  // Wishlist includes active offers and ₹0 effectivePrice
  await Wishlist.create({ user: refreshedCustomer._id, products: [bankerProd._id, freeOfferProd._id] });
  const wishlistRes = await request("/wishlist", { user: refreshedCustomer });
  assert.equal(wishlistRes.status, 200);
  const wishBanker = wishlistRes.value.items.find((i) => String(i._id) === String(bankerProd._id));
  const wishFree = wishlistRes.value.items.find((i) => String(i._id) === String(freeOfferProd._id));
  assert.equal(wishBanker.effectivePrice, 213);
  assert.equal(wishBanker.activeOffer.discountPercentage, 15);
  assert.equal(wishFree.effectivePrice, 0);

  // --- Issue 5: Admin product edit & Quick Stock concurrency guard ---
  const currentVersion = bankerProd.__v;
  await Product.updateOne({ _id: bankerProd._id }, { $inc: { stock: -1, __v: 1 } });
  const staleStockRes = await request(`/admin/products/${bankerProd._id}/stock`, {
    user: admin,
    method: "PATCH",
    body: { stock: 20, expectedVersion: currentVersion },
  });
  assert.equal(staleStockRes.status, 409);

  const staleEditRes = await request(`/admin/products/${bankerProd._id}`, {
    user: admin,
    method: "PUT",
    body: { name: "Updated Fern", stock: 20, expectedVersion: currentVersion },
  });
  assert.equal(staleEditRes.status, 409);

  // Editing description without stock does not overwrite concurrent stock
  const descOnlyEditRes = await request(`/admin/products/${bankerProd._id}`, {
    user: admin,
    method: "PUT",
    body: { description: "Updated botanical description" },
  });
  assert.equal(descOnlyEditRes.status, 200);
  assert.equal((await Product.findById(bankerProd._id)).stock, 9);

  // --- Issue 10b: Coupon NOT held on Pending Razorpay order creation ---
  const couponCheckoutOrder = await request("/orders", {
    user: refreshedCustomer,
    method: "POST",
    body: {
      addressId: String(address._id),
      paymentMethod: "razorpay",
      checkoutKey: randomUUID(),
      couponCode: "REUSE20",
      buyNow: true,
      productId: String(bankerProd._id),
      quantity: 1,
    },
  });
  assert.equal(couponCheckoutOrder.status, 201);
  assert.equal(couponCheckoutOrder.value.order.status, "Pending");
  // Coupon usedCount must still be 0 while order is Pending
  assert.equal((await Coupon.findOne({ code: "REUSE20" })).usedCount, 0);

  // --- Issue 6a: Pending payment retry auto-captures authorized payment ---
  const rzpOrderId = couponCheckoutOrder.value.razorpay.orderId;
  const authPayId = "pay_authcapture01";
  mockRzpPayments[authPayId] = {
    id: authPayId,
    order_id: rzpOrderId,
    amount: Math.round(couponCheckoutOrder.value.order.total * 100),
    currency: "INR",
    status: "authorized",
  };
  const retryCaptureRes = await request(`/orders/${couponCheckoutOrder.value.order._id}/retry-payment`, {
    user: refreshedCustomer,
    method: "POST",
  });
  assert.equal(retryCaptureRes.status, 200);
  assert.equal(retryCaptureRes.value.alreadyPaid, true);
  assert.equal(retryCaptureRes.value.order.status, "Confirmed");
  assert.equal((await Coupon.findOne({ code: "REUSE20" })).usedCount, 1);

  // --- Issue 6b: Unpublished product cannot be confirmed during paid order confirmation ---
  const draftProd = await Product.create({
    name: "Soon To Be Unpublished",
    category: category._id,
    description: "Draft test",
    price: 500,
    stock: 5,
    images: ["draft.jpg"],
    isPublished: true,
  });
  const pendingDraftOrder = await request("/orders", {
    user: refreshedCustomer,
    method: "POST",
    body: {
      addressId: String(address._id),
      paymentMethod: "razorpay",
      checkoutKey: randomUUID(),
      buyNow: true,
      productId: String(draftProd._id),
      quantity: 1,
    },
  });
  assert.equal(pendingDraftOrder.status, 201);
  await Product.updateOne({ _id: draftProd._id }, { $set: { isPublished: false } });
  const draftPayId = "pay_draftpay01";
  const draftRzpOrderId = pendingDraftOrder.value.razorpay.orderId;
  mockRzpPayments[draftPayId] = {
    id: draftPayId,
    order_id: draftRzpOrderId,
    amount: Math.round(pendingDraftOrder.value.order.total * 100),
    currency: "INR",
    status: "captured",
  };
  const verifyDraftRes = await request(`/orders/${pendingDraftOrder.value.order._id}/verify-payment`, {
    user: refreshedCustomer,
    method: "POST",
    body: {
      razorpay_order_id: draftRzpOrderId,
      razorpay_payment_id: draftPayId,
      razorpay_signature: signPayment(draftRzpOrderId, draftPayId, process.env.RAZORPAY_KEY_SECRET),
    },
  });
  assert.equal(verifyDraftRes.status, 409);
  const cancelledDraftOrder = await Order.findById(pendingDraftOrder.value.order._id);
  assert.equal(cancelledDraftOrder.status, "Cancelled");
  assert.equal(cancelledDraftOrder.payment.status, "paid");

  // --- Issue 6c: ₹0 pending order retry deducts stock transactionally with rollback ---
  const itemA = await Product.create({ name: "Zero Item A", category: category._id, description: "Item A", price: 100, stock: 5, images: ["a.jpg"], isPublished: true });
  const itemB = await Product.create({ name: "Zero Item B", category: category._id, description: "Item B", price: 100, stock: 0, images: ["b.jpg"], isPublished: true });
  const pendingZeroOrder = await Order.create({
    number: "GL-ZERO-ROLLBACK-1",
    user: refreshedCustomer._id,
    checkoutKey: randomUUID(),
    customer: { name: refreshedCustomer.name, email: refreshedCustomer.email },
    address: { fullName: "Audit", phone: "9876543210", addressLine1: "12 St", city: "Kochi", state: "Kerala", postalCode: "682001", country: "India" },
    items: [
      { product: itemA._id, name: itemA.name, quantity: 2, unitAmount: 0 },
      { product: itemB._id, name: itemB.name, quantity: 1, unitAmount: 0 },
    ],
    subtotal: 0,
    discount: 0,
    shipping: 0,
    tax: 0,
    total: 0,
    status: "Pending",
    stockHeld: false,
    payment: { method: "razorpay", status: "pending" },
  });
  await assert.rejects(() => ensureGatewayOrderOnPendingOrder(pendingZeroOrder), /Insufficient stock/i);
  // Item A stock MUST be rolled back to 5!
  assert.equal((await Product.findById(itemA._id)).stock, 5);
  assert.equal((await Order.findById(pendingZeroOrder._id)).status, "Cancelled");

  // --- Issue 4: Refund retry uses deterministic idempotency key (no Date.now) ---
  refundKeysSeen = [];
  refundShouldFail = true;
  const refundOrder = await Order.create({
    number: "GL-IDEMP-REFUND-1",
    user: refreshedCustomer._id,
    checkoutKey: randomUUID(),
    customer: { name: refreshedCustomer.name, email: refreshedCustomer.email },
    address: { fullName: "Audit", phone: "9876543210", addressLine1: "12 St", city: "Kochi", state: "Kerala", postalCode: "682001", country: "India" },
    items: [{ product: bankerProd._id, name: bankerProd.name, quantity: 1, unitAmount: 500 }],
    subtotal: 500,
    discount: 0,
    shipping: 0,
    tax: 25,
    total: 525,
    status: "Cancelled",
    payment: { method: "razorpay", status: "paid", gatewayPaymentId: "pay_idemp1", refundStatus: "failed" },
  });
  await processRazorpayRefund(refundOrder._id, admin._id, "admin");
  await new Promise((r) => setTimeout(r, 15));
  await processRazorpayRefund(refundOrder._id, admin._id, "admin");
  assert.equal(refundKeysSeen.length, 2);
  assert.equal(refundKeysSeen[0], refundKeysSeen[1]);

  // --- Issue 2: Webhook does not swallow unhandled 409 conflict & late payment on cancelled order initiates refund ---
  refundShouldFail = false;
  const lateCancelOrder = await Order.create({
    number: "GL-LATE-CANCEL-1",
    user: refreshedCustomer._id,
    checkoutKey: randomUUID(),
    customer: { name: refreshedCustomer.name, email: refreshedCustomer.email },
    address: { fullName: "Audit", phone: "9876543210", addressLine1: "12 St", city: "Kochi", state: "Kerala", postalCode: "682001", country: "India" },
    items: [{ product: bankerProd._id, name: bankerProd.name, quantity: 1, unitAmount: 500 }],
    subtotal: 500,
    discount: 0,
    shipping: 0,
    tax: 25,
    total: 525,
    status: "Cancelled",
    payment: { method: "razorpay", status: "void", gatewayOrderId: "order_latecancel1" },
  });
  const lateWebhookPayload = {
    event: "payment.captured",
    payload: {
      payment: {
        entity: { id: "pay_latecancel1", order_id: "order_latecancel1", amount: 52500, currency: "INR", status: "captured" },
      },
    },
  };
  const lateWhRes = await request("/orders/razorpay-webhook", {
    user: null,
    method: "POST",
    body: lateWebhookPayload,
    headers: { "X-Razorpay-Signature": signWebhook(lateWebhookPayload, process.env.RAZORPAY_WEBHOOK_SECRET) },
  });
  assert.equal(lateWhRes.status, 200);
  const updatedLateCancel = await Order.findById(lateCancelOrder._id);
  assert.equal(updatedLateCancel.payment.status, "paid");
  assert.equal(updatedLateCancel.payment.refundStatus, "processing");

  // --- Issue 16a: Admin user deletion protects wallet balance & transaction history ---
  await Cart.create({ user: otherCustomer._id, items: [{ product: bankerProd._id, quantity: 1 }] });
  await Wallet.create({
    user: otherCustomer._id,
    balance: 250,
    transactions: [{ amount: 250, type: "credit", source: "wallet_topup", description: "Topup ₹250" }],
  });
  const delWithBalanceRes = await request(`/admin/users/${otherCustomer._id}`, { user: admin, method: "DELETE" });
  assert.equal(delWithBalanceRes.status, 409);
  assert.ok(await User.findById(otherCustomer._id));
  const preservedWallet = await Wallet.findOne({ user: otherCustomer._id });
  assert.equal(preservedWallet.balance, 250);
  assert.equal(preservedWallet.transactions.length, 1);

  // User with 0 balance & existing transaction history can be deleted while preserving wallet history
  await Wallet.updateOne({ user: otherCustomer._id }, { $set: { balance: 0 } });
  const delZeroBalWithHistRes = await request(`/admin/users/${otherCustomer._id}`, { user: admin, method: "DELETE" });
  assert.equal(delZeroBalWithHistRes.status, 200);
  assert.equal(delZeroBalWithHistRes.value.walletHistoryPreserved, true);
  assert.equal(await User.findById(otherCustomer._id), null);
  assert.equal(await Cart.findOne({ user: otherCustomer._id }), null);
  assert.equal((await Wallet.findOne({ user: otherCustomer._id })).transactions.length, 1);

  // User with empty wallet (0 balance, 0 transactions) cleans up empty wallet too
  const emptyWalletUser = await User.create({ name: "Empty Wallet User", email: "empty-wallet@greenleaf.test", password: "Password@123" });
  await Wallet.create({ user: emptyWalletUser._id, balance: 0, transactions: [] });
  await Cart.create({ user: emptyWalletUser._id, items: [{ product: bankerProd._id, quantity: 1 }] });
  const delEmptyWalletRes = await request(`/admin/users/${emptyWalletUser._id}`, { user: admin, method: "DELETE" });
  assert.equal(delEmptyWalletRes.status, 200);
  assert.equal(await Wallet.findOne({ user: emptyWalletUser._id }), null);
  assert.equal(await Cart.findOne({ user: emptyWalletUser._id }), null);

  // --- Issue 15b: verifyRegistrationOtp preserves PendingRegistration on transient User.insertMany failure and succeeds on retry ---
  const regOtp = "654321";
  const regEmail = "transient-reg@greenleaf.test";
  const regOtpHash = createHmac("sha256", process.env.JWT_SECRET)
    .update("registration:" + regEmail + ":" + regOtp)
    .digest("hex");
  const pendingReg = await PendingRegistration.create({
    name: "അനിൽ കുമാർ",
    email: regEmail,
    passwordHash: "hashed-pw-placeholder",
    otpHash: regOtpHash,
    expiresAt: new Date(Date.now() + 300_000),
    attempts: 0,
    lastSentAt: new Date(),
  });
  let failInsertOnce = true;
  const origInsertMany = User.insertMany.bind(User);
  t.mock.method(User, "insertMany", async (...args) => {
    if (failInsertOnce) {
      failInsertOnce = false;
      throw new Error("Simulated transient DB write failure");
    }
    return origInsertMany(...args);
  });
  const firstVerifyReg = await request("/auth/verify-registration", {
    user: null,
    method: "POST",
    body: { registrationId: String(pendingReg._id), otp: regOtp },
  });
  assert.equal(firstVerifyReg.status, 500);
  const preservedPending = await PendingRegistration.findById(pendingReg._id);
  assert.ok(preservedPending, "PendingRegistration must not be deleted on transient DB failure");
  assert.equal(preservedPending.processingUntil, null);

  const retryVerifyReg = await request("/auth/verify-registration", {
    user: null,
    method: "POST",
    body: { registrationId: String(pendingReg._id), otp: regOtp },
  });
  assert.equal(retryVerifyReg.status, 201);
  assert.equal(retryVerifyReg.value.user.name, "അനിൽ കുമാർ");
  assert.equal(await PendingRegistration.findById(pendingReg._id), null);

  // --- Issue 1c: verifyTopupPayment rejects non-string / invalid paymentId ---
  const badTopupParamRes = await request("/wallet/verify-topup", {
    user: refreshedCustomer,
    method: "POST",
    body: { orderId: "order_1", paymentId: { $ne: "" }, signature: "sig", amount: 100 },
  });
  assert.equal(badTopupParamRes.status, 400);

  // --- Issue 6d: ₹0 pending order retry checks coupon limits & rolls back on coupon conflict ---
  const zeroPendingCouponOrder = await Order.create({
    number: "GL-ZERO-COUPON-1",
    user: refreshedCustomer._id,
    checkoutKey: randomUUID(),
    customer: { name: refreshedCustomer.name, email: refreshedCustomer.email },
    address: { fullName: "Audit", phone: "9876543210", addressLine1: "12 St", city: "Kochi", state: "Kerala", postalCode: "682001", country: "India" },
    items: [{ product: itemA._id, name: itemA.name, quantity: 1, unitAmount: 0 }],
    subtotal: 0,
    discount: 0,
    coupon: { code: "EXHAUSTED10", discount: 0 },
    shipping: 0,
    tax: 0,
    total: 0,
    status: "Pending",
    stockHeld: false,
    payment: { method: "razorpay", status: "pending" },
  });
  await assert.rejects(() => ensureGatewayOrderOnPendingOrder(zeroPendingCouponOrder), /no longer available/i);
  assert.equal((await Product.findById(itemA._id)).stock, 5);
  assert.equal((await Order.findById(zeroPendingCouponOrder._id)).status, "Cancelled");

  // --- Issue 17: localUpload returns relative /uploads path without localhost fallback ---
  const prevServerBase = process.env.SERVER_BASE_URL;
  delete process.env.SERVER_BASE_URL;
  const tinyPngBase64 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const uploadedUrl = await saveBase64ImageLocally(tinyPngBase64, "test-audit");
  process.env.SERVER_BASE_URL = prevServerBase;
  assert.ok(uploadedUrl.startsWith("/uploads/test-audit/"));
  assert.ok(!uploadedUrl.includes("localhost"));
  const savedFilePath = path.resolve(process.cwd(), uploadedUrl.replace(/^\//, ""));
  await fs.unlink(savedFilePath).catch(() => {});
  await fs.rmdir(path.dirname(savedFilePath)).catch(() => {});

  // --- Round 2 Fixes ---
  // R2-1a: Spoofed paymentEntity.notes cannot override server-created orderEntity.notes in verifyTopupPayment
  const custWalletBeforeSpoof = (await Wallet.findOne({ user: refreshedCustomer._id }))?.balance || 0;
  mockRzpOrders.order_spoofreg1 = {
    id: "order_spoofreg1",
    amount: 50000,
    currency: "INR",
    notes: { orderId: "some_order_id", orderNumber: "GL-999" },
  };
  mockRzpPayments.pay_spoofreg1 = {
    id: "pay_spoofreg1",
    order_id: "order_spoofreg1",
    amount: 50000,
    currency: "INR",
    status: "captured",
    notes: { type: "wallet_topup", userId: String(refreshedCustomer._id) },
  };
  const spoofVerifyRes = await request("/wallet/verify-topup", {
    user: refreshedCustomer,
    method: "POST",
    body: {
      orderId: "order_spoofreg1",
      paymentId: "pay_spoofreg1",
      signature: signPayment("order_spoofreg1", "pay_spoofreg1", process.env.RAZORPAY_KEY_SECRET),
      amount: 500,
    },
  });
  assert.equal(spoofVerifyRes.status, 400);
  assert.equal((await Wallet.findOne({ user: refreshedCustomer._id })).balance, custWalletBeforeSpoof);

  // R2-1b: Spoofed paymentEntity.notes cannot trigger wallet top-up in webhook, and failed order lookup returns error (not 200)
  const spoofWebhookBody = {
    event: "payment.captured",
    payload: { payment: { entity: mockRzpPayments.pay_spoofreg1 } },
  };
  const spoofWebhookRes = await request("/orders/razorpay-webhook", {
    user: null,
    method: "POST",
    body: spoofWebhookBody,
    headers: { "X-Razorpay-Signature": signWebhook(spoofWebhookBody, process.env.RAZORPAY_WEBHOOK_SECRET) },
  });
  assert.equal(spoofWebhookRes.status, 200);
  assert.equal(spoofWebhookRes.value.walletTopupRecovered, undefined);
  assert.equal((await Wallet.findOne({ user: refreshedCustomer._id })).balance, custWalletBeforeSpoof);

  mockOrderLookupFailIds.add("order_faillookup1");
  mockRzpPayments.pay_faillookup1 = {
    id: "pay_faillookup1",
    order_id: "order_faillookup1",
    amount: 40000,
    currency: "INR",
    status: "captured",
  };
  const failLookupWebhookBody = {
    event: "payment.captured",
    payload: { payment: { entity: mockRzpPayments.pay_faillookup1 } },
  };
  const failLookupWebhookRes = await request("/orders/razorpay-webhook", {
    user: null,
    method: "POST",
    body: failLookupWebhookBody,
    headers: { "X-Razorpay-Signature": signWebhook(failLookupWebhookBody, process.env.RAZORPAY_WEBHOOK_SECRET) },
  });
  assert.ok(failLookupWebhookRes.status >= 500, `Expected 5xx when Razorpay order lookup fails, got ${failLookupWebhookRes.status}`);

  // R2-2a: Replayed capture event on already-refunded Cancelled order must NOT revert payment.status back to "paid"
  const refundedCancelOrder = await Order.create({
    number: "GL-REFUNDED-REPLAY-1",
    user: refreshedCustomer._id,
    checkoutKey: randomUUID(),
    customer: { name: refreshedCustomer.name, email: refreshedCustomer.email },
    address: { fullName: "Audit", phone: "9876543210", addressLine1: "12 St", city: "Kochi", state: "Kerala", postalCode: "682001", country: "India" },
    items: [{ product: bankerProd._id, name: bankerProd.name, quantity: 1, unitAmount: 500 }],
    subtotal: 500,
    discount: 0,
    shipping: 0,
    tax: 25,
    total: 525,
    status: "Cancelled",
    payment: {
      method: "razorpay",
      status: "refunded",
      gatewayOrderId: "order_refundedreplay1",
      gatewayPaymentId: "pay_refundedreplay1",
      gatewayRefundId: "rfnd_refundedreplay1",
      refundStatus: "processed",
    },
  });
  const replayCaptureWebhook = {
    event: "payment.captured",
    payload: {
      payment: {
        entity: { id: "pay_refundedreplay1", order_id: "order_refundedreplay1", amount: 52500, currency: "INR", status: "captured" },
      },
    },
  };
  const replayCaptureRes = await request("/orders/razorpay-webhook", {
    user: null,
    method: "POST",
    body: replayCaptureWebhook,
    headers: { "X-Razorpay-Signature": signWebhook(replayCaptureWebhook, process.env.RAZORPAY_WEBHOOK_SECRET) },
  });
  assert.equal(replayCaptureRes.status, 200);
  const afterReplayCancel = await Order.findById(refundedCancelOrder._id);
  assert.equal(afterReplayCancel.payment.status, "refunded");
  assert.equal(afterReplayCancel.payment.refundStatus, "processed");

  // R2-2b: Temporary error checking existing refund status must NOT mark refundStatus="failed" or trigger a new refund on retry
  refundKeysSeen = [];
  refundShouldFail = false;
  const inProgressRefundOrder = await Order.create({
    number: "GL-INPROG-REFUND-1",
    user: refreshedCustomer._id,
    checkoutKey: randomUUID(),
    customer: { name: refreshedCustomer.name, email: refreshedCustomer.email },
    address: { fullName: "Audit", phone: "9876543210", addressLine1: "12 St", city: "Kochi", state: "Kerala", postalCode: "682001", country: "India" },
    items: [{ product: bankerProd._id, name: bankerProd.name, quantity: 1, unitAmount: 500 }],
    subtotal: 500,
    discount: 0,
    shipping: 0,
    tax: 25,
    total: 525,
    status: "Cancelled",
    payment: {
      method: "razorpay",
      status: "paid",
      gatewayPaymentId: "pay_inprog1",
      gatewayRefundId: "rfnd_inprog1",
      refundStatus: "processing",
    },
  });
  mockRefundFetchFailIds.add("rfnd_inprog1");
  const firstCheck = await processRazorpayRefund(inProgressRefundOrder._id, admin._id, "admin");
  assert.equal(firstCheck.payment.refundStatus, "processing");
  assert.equal(refundKeysSeen.length, 0);

  mockRefundFetchFailIds.delete("rfnd_inprog1");
  mockRzpRefunds.rfnd_inprog1 = { id: "rfnd_inprog1", payment_id: "pay_inprog1", amount: 52500, status: "processed" };
  const secondCheck = await processRazorpayRefund(inProgressRefundOrder._id, admin._id, "admin");
  assert.equal(secondCheck.payment.refundStatus, "processed");
  assert.equal(secondCheck.payment.status, "refunded");
  assert.equal(refundKeysSeen.length, 0, "Retry must check existing refund instead of sending a new refund request");

  // R2-3: Deleting and recreating a coupon code must NOT allow old pending order to consume new coupon's quota
  const oldFlashCouponRes = await request("/admin/coupons", {
    user: admin,
    method: "POST",
    body: { code: "FLASH50", discountType: "flat", discountValue: 50, minOrderAmount: 100, expiryDate: todayIst, usageLimit: 1 },
  });
  assert.equal(oldFlashCouponRes.status, 201);
  const oldPendingCouponOrderRes = await request("/orders", {
    user: refreshedCustomer,
    method: "POST",
    body: {
      addressId: String(address._id),
      paymentMethod: "razorpay",
      checkoutKey: randomUUID(),
      couponCode: "FLASH50",
      buyNow: true,
      productId: String(bankerProd._id),
      quantity: 1,
    },
  });
  assert.equal(oldPendingCouponOrderRes.status, 201);
  const oldPendingRzpOrderId = oldPendingCouponOrderRes.value.razorpay.orderId;

  await request(`/admin/coupons/${oldFlashCouponRes.value.coupon._id}`, { user: admin, method: "DELETE" });
  const newFlashCouponRes = await request("/admin/coupons", {
    user: admin,
    method: "POST",
    body: { code: "FLASH50", discountType: "flat", discountValue: 50, minOrderAmount: 100, expiryDate: todayIst, usageLimit: 1 },
  });
  assert.equal(newFlashCouponRes.status, 201);

  mockRzpPayments.pay_flash50 = {
    id: "pay_flash50",
    order_id: oldPendingRzpOrderId,
    amount: Math.round(oldPendingCouponOrderRes.value.order.total * 100),
    currency: "INR",
    status: "captured",
  };
  const verifyOldCouponRes = await request(`/orders/${oldPendingCouponOrderRes.value.order._id}/verify-payment`, {
    user: refreshedCustomer,
    method: "POST",
    body: {
      razorpay_order_id: oldPendingRzpOrderId,
      razorpay_payment_id: "pay_flash50",
      razorpay_signature: signPayment(oldPendingRzpOrderId, "pay_flash50", process.env.RAZORPAY_KEY_SECRET),
    },
  });
  assert.equal(verifyOldCouponRes.status, 409);
  const newFlashCouponAfter = await Coupon.findById(newFlashCouponRes.value.coupon._id);
  assert.equal(newFlashCouponAfter.usedCount, 0, "New coupon quota must not be consumed by old pending order");

  // R2-4: Stock-adjustment API requires expectedVersion for relative delta adjustments and prevents double-apply on retry
  const stockProd = await Product.findById(bankerProd._id);
  const stockBefore = stockProd.stock;
  const verBefore = stockProd.__v;

  const missingVerDeltaRes = await request(`/admin/products/${bankerProd._id}/stock`, {
    user: admin,
    method: "PATCH",
    body: { delta: 5 },
  });
  assert.equal(missingVerDeltaRes.status, 400);
  assert.equal((await Product.findById(bankerProd._id)).stock, stockBefore);

  const emptyVerDeltaRes = await request(`/admin/products/${bankerProd._id}/stock`, {
    user: admin,
    method: "PATCH",
    body: { delta: 5, expectedVersion: "" },
  });
  assert.equal(emptyVerDeltaRes.status, 400);

  const firstDeltaRes = await request(`/admin/products/${bankerProd._id}/stock`, {
    user: admin,
    method: "PATCH",
    body: { delta: 5, expectedVersion: verBefore },
  });
  assert.equal(firstDeltaRes.status, 200);
  assert.equal(firstDeltaRes.value.product.stock, stockBefore + 5);

  const retryDeltaRes = await request(`/admin/products/${bankerProd._id}/stock`, {
    user: admin,
    method: "PATCH",
    body: { delta: 5, expectedVersion: verBefore },
  });
  assert.equal(retryDeltaRes.status, 409);
  assert.equal((await Product.findById(bankerProd._id)).stock, stockBefore + 5);

  // R2-5: Google login does not silently link existing password or admin accounts by email alone, and identifies linked users by sub
  const pwUser = await User.create({
    name: "PW Customer",
    email: "pw-cust@greenleaf.test",
    password: "PwUserPass@123",
    role: "customer",
  });
  const silentLinkRes = await request("/auth/google", {
    user: null,
    method: "POST",
    body: { accessToken: "existing_pw_user_token" },
  });
  assert.equal(silentLinkRes.status, 409);
  assert.equal((await User.findById(pwUser._id)).googleId, null);

  const adminLinkRes = await request("/auth/google", {
    user: null,
    method: "POST",
    body: { accessToken: "admin_email_token" },
  });
  assert.equal(adminLinkRes.status, 403);
  assert.equal((await User.findById(admin._id)).googleId, null);

  // Returning Google user with same sub (g-sub-1) logs in even if email in Google changed
  const renamedEmailRes = await request("/auth/google", {
    user: null,
    method: "POST",
    body: { accessToken: "renamed_email_token" },
  });
  assert.equal(renamedEmailRes.status, 200);
  assert.equal(renamedEmailRes.value.user.email, "g@greenleaf.test");

  // Explicit password confirmation links customer account cleanly
  const confirmedLinkRes = await request("/auth/google", {
    user: null,
    method: "POST",
    body: { accessToken: "existing_pw_user_token", linkPassword: "PwUserPass@123" },
  });
  assert.equal(confirmedLinkRes.status, 200);
  assert.equal((await User.findById(pwUser._id)).googleId, "g-sub-pw-1");

  // R2-5b: Google id_token (credential) fallback validates iss, aud, exp, and prevents email-only linking
  const invokeGoogleAuth = async (body) => {
    let statusCode = 200;
    let payload = null;
    const res = {
      status(code) {
        statusCode = code;
        return this;
      },
      json(data) {
        payload = data;
        return this;
      },
    };
    await googleAuth({ body }, res);
    return { status: statusCode, value: payload };
  };

  for (const badCred of ["id_wrong_iss", "id_missing_iss", "id_expired", "id_wrong_aud"]) {
    const badCredRes = await invokeGoogleAuth({ credential: badCred });
    assert.equal(badCredRes.status, 401, `Expected 401 for ${badCred}`);
  }
  const validIdCredRes = await invokeGoogleAuth({ credential: "id_valid_new" });
  assert.equal(validIdCredRes.status, 200);
  assert.equal((await User.findOne({ email: "idnew@greenleaf.test" })).googleId, "g-id-new");

  const idPwUser = await User.create({ name: "ID PW User", email: "id-pw@greenleaf.test", password: "IdPwUser@123", role: "customer" });
  const idEmailLinkRes = await invokeGoogleAuth({ credential: "id_existing_pw" });
  assert.equal(idEmailLinkRes.status, 409);
  assert.equal((await User.findById(idPwUser._id)).googleId, null);

  // R2-6: Wallet & Stock strict edge-case checks
  mockRzpOrders.order_missingid = { notes: { type: "wallet_topup", userId: String(refreshedCustomer._id) } };
  mockRzpPayments.pay_missingid = { id: "pay_missingid", order_id: "order_missingid", amount: 25000, currency: "INR", status: "captured" };
  const missingIdRes = await request("/wallet/verify-topup", {
    user: refreshedCustomer,
    method: "POST",
    body: {
      orderId: "order_missingid",
      paymentId: "pay_missingid",
      signature: signPayment("order_missingid", "pay_missingid", process.env.RAZORPAY_KEY_SECRET),
      amount: 250,
    },
  });
  assert.equal(missingIdRes.status, 400);

  mockRzpOrders.order_amtmiss = { id: "order_amtmiss", amount: 10000, currency: "INR", notes: { type: "wallet_topup", userId: String(refreshedCustomer._id) } };
  mockRzpPayments.pay_amtmiss = { id: "pay_amtmiss", order_id: "order_amtmiss", amount: 25000, currency: "INR", status: "captured" };
  const amtMismatchRes = await request("/wallet/verify-topup", {
    user: refreshedCustomer,
    method: "POST",
    body: {
      orderId: "order_amtmiss",
      paymentId: "pay_amtmiss",
      signature: signPayment("order_amtmiss", "pay_amtmiss", process.env.RAZORPAY_KEY_SECRET),
      amount: 250,
    },
  });
  assert.equal(amtMismatchRes.status, 400);

  // Webhook with mismatched payload.order.entity.id cannot spoof wallet_topup notes over server order
  const balBeforeSpoofOrder = (await Wallet.findOne({ user: refreshedCustomer._id })).balance;
  mockRzpOrders.order_realorder2 = { id: "order_realorder2", amount: 30000, currency: "INR", notes: { orderId: "real_order_id" } };
  mockRzpPayments.pay_realorder2 = { id: "pay_realorder2", order_id: "order_realorder2", amount: 30000, currency: "INR", status: "captured" };
  const mismatchedOrderWebhook = {
    event: "order.paid",
    payload: {
      payment: { entity: mockRzpPayments.pay_realorder2 },
      order: { entity: { id: "order_spoofed_other", notes: { type: "wallet_topup", userId: String(refreshedCustomer._id) } } },
    },
  };
  const mismatchedOrderWhRes = await request("/orders/razorpay-webhook", {
    user: null,
    method: "POST",
    body: mismatchedOrderWebhook,
    headers: { "X-Razorpay-Signature": signWebhook(mismatchedOrderWebhook, process.env.RAZORPAY_WEBHOOK_SECRET) },
  });
  assert.equal(mismatchedOrderWhRes.status, 200);
  assert.equal(mismatchedOrderWhRes.value.walletTopupRecovered, undefined);
  assert.equal((await Wallet.findOne({ user: refreshedCustomer._id })).balance, balBeforeSpoofOrder);

  // Stock API rejects non-numeric expectedVersion types
  const badVerTypeRes = await request(`/admin/products/${bankerProd._id}/stock`, {
    user: admin,
    method: "PATCH",
    body: { stock: 99, expectedVersion: true },
  });
  assert.equal(badVerTypeRes.status, 400);
});
