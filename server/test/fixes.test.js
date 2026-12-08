import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import zlib from "node:zlib";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";

import Address from "../models/Address.js";
import Cart from "../models/Cart.js";
import Category from "../models/Category.js";
import Coupon from "../models/Coupon.js";
import Offer from "../models/Offer.js";
import Order from "../models/Order.js";
import PendingRegistration from "../models/PendingRegistration.js";
import Product from "../models/Product.js";
import User from "../models/User.js";
import Wallet from "../models/Wallet.js";

import adminRoutes from "../routes/adminRoutes.js";
import addressRoutes from "../routes/addressRoutes.js";
import authRoutes from "../routes/authRoutes.js";
import orderRoutes from "../routes/orderRoutes.js";
import walletRoutes from "../routes/walletRoutes.js";
import productRoutes from "../routes/productRoutes.js";
import { buildInvoicePdfBuffer } from "../utils/invoicePdf.js";
import { processRazorpayRefund } from "../utils/orderService.js";

const mongoUri = process.env.GREENLEAF_ORDERS_TEST_URI || "mongodb://127.0.0.1:27017";

test("Fixes verification suite: ₹0 orders, refund retries, unicode addresses, wallet security, offers & invoices", async (t) => {
  const dbName = `greenleaf_fixes_test_${randomUUID().replaceAll("-", "")}`;
  await mongoose.connect(mongoUri, { dbName, serverSelectionTimeoutMS: 5000 });
  t.after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  process.env.JWT_SECRET = "fixes-test-jwt-secret";
  process.env.RAZORPAY_KEY_ID = "rzp_test_integration";
  process.env.RAZORPAY_KEY_SECRET = "isolated-payment-test-secret";
  process.env.GOOGLE_CLIENT_ID = "google-client-test-id.apps.googleusercontent.com";

  await Promise.all([
    Order.init(),
    PendingRegistration.init(),
    User.init(),
    Product.init(),
    Category.init(),
    Cart.init(),
    Address.init(),
    Coupon.init(),
    Offer.init(),
    Wallet.init(),
  ]);

  const app = express();
  app.use(express.json());
  app.use("/orders", orderRoutes);
  app.use("/admin", adminRoutes);
  app.use("/addresses", addressRoutes);
  app.use("/auth", authRoutes);
  app.use("/wallet", walletRoutes);
  app.use("/products", productRoutes);

  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    listener.once("error", reject);
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const origin = `http://127.0.0.1:${server.address().port}`;

  const [customer, admin] = await User.create([
    { name: "Ashir Mp", email: "ashir@greenleaf.test", googleId: "google-ashir" },
    { name: "Sanctuary Admin", email: "admin@greenleaf.test", googleId: "google-admin", role: "admin" },
  ]);

  const request = async (path, { user = customer, method = "GET", body, headers } = {}) => {
    const token = jwt.sign({ userId: user._id, role: user.role }, process.env.JWT_SECRET, { expiresIn: "1h" });
    const response = await fetch(`${origin}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const contentType = response.headers.get("content-type") ?? "";
    const value = contentType.includes("json") ? await response.json() : Buffer.from(await response.arrayBuffer());
    return { status: response.status, value };
  };

  // 1. Unicode Support in Address Validation (Malayalam characters)
  const malayalamAddressRes = await request("/addresses", {
    method: "POST",
    body: {
      fullName: "അശ്വിൻ എം.പി.",
      phone: "9876543210",
      addressLine1: "പൂന്തോട്ടം റോഡ്, വീട് നമ്പർ 12",
      city: "കൊച്ചി",
      state: "കേരളം",
      postalCode: "682001",
      country: "ഇന്ത്യ",
    },
  });
  assert.equal(malayalamAddressRes.status, 201, `Failed to create Malayalam address: ${JSON.stringify(malayalamAddressRes.value)}`);
  const addressId = malayalamAddressRes.value.address._id;

  // Edit address with Unicode Malayalam
  const editAddressRes = await request(`/addresses/${addressId}`, {
    method: "PATCH",
    body: {
      fullName: "അശ്വിൻ കുമാർ",
      city: "തിരുവനന്തപുരം",
      state: "കേരളം",
    },
  });
  assert.equal(editAddressRes.status, 200);
  assert.equal(editAddressRes.value.address.fullName, "അശ്വിൻ കുമാർ");
  assert.equal(editAddressRes.value.address.city, "തിരുവനന്തപുരം");

  // 2. Setup category and products for checkout tests
  const category = await Category.create({ name: "Exotic Palms" });
  const product = await Product.create({
    name: "Areca Palm",
    category: category._id,
    description: "Botanical palm specimen",
    price: 500,
    stock: 10,
    images: ["palm.jpg"],
    isPublished: true,
  });

  // 3. ₹0 Total Checkout (100% discount coupon)
  await Coupon.create({
    code: "FREEPLANT100",
    description: "100% off order",
    discountType: "percentage",
    discountValue: 100,
    minOrderAmount: 0,
    expiryDate: new Date(Date.now() + 86400000),
    isActive: true,
  });

  await Cart.findOneAndUpdate(
    { user: customer._id },
    { items: [{ product: product._id, quantity: 1 }] },
    { upsert: true }
  );

  const zeroCheckoutRes = await request("/orders", {
    method: "POST",
    body: {
      addressId,
      paymentMethod: "razorpay", // Even if razorpay selected, ₹0 must confirm without gateway call
      checkoutKey: randomUUID(),
      couponCode: "FREEPLANT100",
      expectedTotal: 0,
    },
  });

  assert.equal(zeroCheckoutRes.status, 201);
  assert.equal(zeroCheckoutRes.value.message, "Order placed and confirmed!");
  const zeroOrder = zeroCheckoutRes.value.order;
  assert.equal(zeroOrder.total, 0);
  assert.equal(zeroOrder.status, "Confirmed");
  assert.equal(zeroOrder.payment.status, "paid");
  assert.equal(zeroCheckoutRes.value.razorpay, null);

  // Check product stock was decremented
  const productAfterZeroOrder = await Product.findById(product._id);
  assert.equal(productAfterZeroOrder.stock, 9);

  // Check coupon usedCount was incremented
  const couponAfterOrder = await Coupon.findOne({ code: "FREEPLANT100" });
  assert.equal(couponAfterOrder.usedCount, 1);

  // 4. Coupon Usage Restoration on Cancellation
  const cancelZeroOrderRes = await request(`/orders/${zeroOrder._id}/cancel`, {
    method: "POST",
    body: { reason: "Customer changed mind" },
  });
  assert.equal(cancelZeroOrderRes.status, 200);
  assert.equal(cancelZeroOrderRes.value.order.status, "Cancelled");
  assert.equal(cancelZeroOrderRes.value.order.payment.status, "refunded");

  // Verify stock was restored
  const productAfterCancel = await Product.findById(product._id);
  assert.equal(productAfterCancel.stock, 10);

  // Verify coupon usedCount was restored and usedBy entry pulled
  const couponAfterCancel = await Coupon.findOne({ code: "FREEPLANT100" });
  assert.equal(couponAfterCancel.usedCount, 0);
  assert.equal(couponAfterCancel.usedBy.length, 0);

  // 5. ₹0 COD Order Return Approval
  await Cart.findOneAndUpdate(
    { user: customer._id },
    { items: [{ product: product._id, quantity: 1 }] },
    { upsert: true }
  );
  const codZeroOrderRes = await request("/orders", {
    method: "POST",
    body: {
      addressId,
      paymentMethod: "cod",
      checkoutKey: randomUUID(),
      couponCode: "FREEPLANT100",
      expectedTotal: 0,
    },
  });
  assert.equal(codZeroOrderRes.status, 201);
  const codZeroOrder = codZeroOrderRes.value.order;

  // Advance order to Delivered so it can be returned
  await Order.findByIdAndUpdate(codZeroOrder._id, { status: "Delivered", deliveredAt: new Date() });

  // Customer requests return
  const returnReqRes = await request(`/orders/${codZeroOrder._id}/return`, {
    method: "POST",
    body: { reason: "Item is not suitable for my indoor living room" },
  });
  assert.equal(returnReqRes.status, 200);

  // Admin approves return on ₹0 order (Must not fail trying to credit ₹0 to wallet)
  const returnApproveRes = await request(`/admin/orders/${codZeroOrder._id}/return`, {
    user: admin,
    method: "PATCH",
    body: { decision: "approved", adminNote: "Return approved for ₹0 promotion" },
  });
  assert.equal(returnApproveRes.status, 200);
  assert.equal(returnApproveRes.value.order.status, "Returned");
  assert.equal(returnApproveRes.value.order.payment.status, "refunded");

  // 6. Failed Razorpay Refund Retry
  const dummyPaymentId = "pay_testRefundRetry123";
  const dummyRefundOrder = await Order.create({
    number: "GL-REFUND-TEST-001",
    user: customer._id,
    checkoutKey: randomUUID(),
    customer: { name: customer.name, email: customer.email },
    address: { fullName: "Test", phone: "9876543210", addressLine1: "A", city: "C", state: "S", postalCode: "682001", country: "India" },
    items: [{ product: product._id, name: product.name, quantity: 1, unitAmount: 500 }],
    subtotal: 500,
    discount: 0,
    shipping: 0,
    tax: 25,
    total: 525,
    status: "Cancelled",
    payment: {
      method: "razorpay",
      status: "paid",
      gatewayPaymentId: dummyPaymentId,
      gatewayRefundId: "rfnd_failedOldRefundId",
      refundStatus: "failed", // previously failed
    },
  });

  // When refundStatus is "failed", verify retry reconciliation transitions state from "failed" to "processing" and "processed"
  const { reconcileRazorpayRefund } = await import("../utils/orderService.js");
  const retryReconcileRes = await reconcileRazorpayRefund({
    id: "rfnd_newRetry456",
    payment_id: dummyPaymentId,
    amount: 52500,
    status: "pending",
  }, admin._id, "admin");
  assert.equal(retryReconcileRes.payment.refundStatus, "processing");
  assert.equal(retryReconcileRes.payment.gatewayRefundId, "rfnd_newRetry456");

  const processedReconcileRes = await reconcileRazorpayRefund({
    id: "rfnd_newRetry456",
    payment_id: dummyPaymentId,
    amount: 52500,
    status: "processed",
  }, admin._id, "admin");
  assert.equal(processedReconcileRes.payment.refundStatus, "processed");
  assert.equal(processedReconcileRes.payment.status, "refunded");

  const retryResult = await processRazorpayRefund(dummyRefundOrder._id, admin._id, "admin");
  assert.ok(retryResult);

  // 7. Admin Offer Edit: Product <-> Category Unsetting
  const categoryOffer = await Offer.create({
    title: "15% Off Palms",
    offerType: "category",
    category: category._id,
    discountPercentage: 15,
    endDate: new Date(Date.now() + 86400000),
    isActive: true,
  });

  // Update offer to product offer
  const updateToProductRes = await request(`/admin/offers/${categoryOffer._id}`, {
    user: admin,
    method: "PUT",
    body: {
      offerType: "product",
      product: String(product._id),
      discountPercentage: 20,
    },
  });
  assert.equal(updateToProductRes.status, 200);

  // Verify in MongoDB that category field was cleared/unset
  const rawUpdatedOffer = await Offer.findById(categoryOffer._id).lean();
  assert.equal(rawUpdatedOffer.offerType, "product");
  assert.equal(String(rawUpdatedOffer.product), String(product._id));
  assert.equal(rawUpdatedOffer.category, undefined);

  // Update back to category offer
  const updateBackToCatRes = await request(`/admin/offers/${categoryOffer._id}`, {
    user: admin,
    method: "PUT",
    body: {
      offerType: "category",
      category: String(category._id),
    },
  });
  assert.equal(updateBackToCatRes.status, 200);
  const rawBackOffer = await Offer.findById(categoryOffer._id).lean();
  assert.equal(rawBackOffer.offerType, "category");
  assert.equal(String(rawBackOffer.category), String(category._id));
  assert.equal(rawBackOffer.product, undefined);

  // 8. Invoice PDF Coupon Discount Breakdown & Wallet Display
  const walletOrder = await Order.create({
    number: "GL-INVOICE-TEST-002",
    user: customer._id,
    checkoutKey: randomUUID(),
    customer: { name: customer.name, email: customer.email },
    address: { fullName: "അശ്വിൻ", phone: "9876543210", addressLine1: "A", city: "കൊച്ചി", state: "കേരളം", postalCode: "682001", country: "India" },
    items: [{ product: product._id, name: "Areca Palm", quantity: 1, unitAmount: 1000 }],
    subtotal: 1000,
    discount: 200,
    coupon: { code: "SAVE200", discount: 200 },
    shipping: 0,
    tax: 40,
    total: 840,
    status: "Confirmed",
    payment: {
      method: "wallet",
      status: "paid",
    },
  });

  const pdfBuffer = await buildInvoicePdfBuffer(walletOrder);
  assert.ok(Buffer.isBuffer(pdfBuffer));
  assert.match(pdfBuffer.toString("latin1"), /^%PDF-1\./);

  function decodePdf(buffer) {
    let text = "";
    let idx = 0;
    while ((idx = buffer.indexOf("stream\n", idx)) !== -1) {
      const start = idx + 7;
      const end = buffer.indexOf("\nendstream", start);
      if (end === -1) break;
      try {
        const decompressed = zlib.inflateSync(buffer.subarray(start, end)).toString("utf-8");
        const hexMatches = decompressed.match(/<[0-9a-fA-F]+>/g) || [];
        for (const h of hexMatches) {
          text += Buffer.from(h.slice(1, -1), "hex").toString("latin1");
        }
      } catch {}
      idx = end + 10;
    }
    return text;
  }

  const extractedPdfText = decodePdf(pdfBuffer);
  assert.ok(extractedPdfText.includes("GreenLeaf Wallet"), "Invoice PDF must display GreenLeaf Wallet");
  assert.ok(extractedPdfText.includes("Coupon Discount"), "Invoice PDF must include Coupon Discount line");
  assert.ok(extractedPdfText.includes("SAVE200"), "Invoice PDF must show applied coupon code");

  // 9. Google Login Security: Reject unverified fabricated payloads
  const fakeGoogleLogin = await request("/auth/google", {
    method: "POST",
    body: {
      googleUser: { email: "admin@greenleaf.test", name: "Hacker" },
    },
  });
  assert.equal(fakeGoogleLogin.status, 400);
  assert.match(fakeGoogleLogin.value.message, /Google identity token \(credential\) is strictly required/i);

  // 10. Wallet Top-up Security & Replay Attack Protection
  // Non-admin direct top-up blocked
  const nonAdminDirectTopup = await request("/wallet/topup", {
    method: "POST",
    body: { amount: 500 },
  });
  assert.equal(nonAdminDirectTopup.status, 403);

  // Test verifyTopupPayment replay prevention
  // First, simulate verified topup directly on Wallet
  const dummyRzpPaymentId = "pay_replayTest999";
  await Wallet.findOneAndUpdate(
    { user: customer._id },
    {
      $inc: { balance: 500 },
      $push: {
        transactions: {
          amount: 500,
          type: "credit",
          source: "wallet_topup",
          gatewayPaymentId: dummyRzpPaymentId,
          description: "Top-up test",
          createdAt: new Date(),
        },
      },
    },
    { upsert: true }
  );

  const initialWallet = await Wallet.findOne({ user: customer._id });
  const initialBalance = initialWallet.balance;

  // Replay attempt with same paymentId
  // Mock valid signature
  const crypto = await import("node:crypto");
  const testOrderId = "order_replayOrder123";
  const expectedSig = crypto
    .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
    .update(`${testOrderId}|${dummyRzpPaymentId}`)
    .digest("hex");

  const replayVerifyRes = await request("/wallet/verify-topup", {
    method: "POST",
    body: {
      orderId: testOrderId,
      paymentId: dummyRzpPaymentId,
      signature: expectedSig,
      amount: 500,
    },
  });

  assert.equal(replayVerifyRes.status, 200);
  assert.equal(replayVerifyRes.value.alreadyProcessed, true);
  // Verify balance was NOT doubled
  const walletAfterReplay = await Wallet.findOne({ user: customer._id });
  assert.equal(walletAfterReplay.balance, initialBalance);

  // Cross-user replay attempt (User B trying to verify payment made by User A)
  const crossUserReplayRes = await request("/wallet/verify-topup", {
    user: admin,
    method: "POST",
    body: {
      orderId: testOrderId,
      paymentId: dummyRzpPaymentId,
      signature: expectedSig,
      amount: 500,
    },
  });
  assert.equal(crossUserReplayRes.status, 400);
  assert.match(crossUserReplayRes.value.message, /already been credited to another account/i);

  // 11. Buy Now Idempotency
  const stableBuyNowKey = "buynow_stable_key_12345678";
  await Cart.findOneAndUpdate({ user: customer._id }, { items: [] });
  const buyNow1 = await request("/orders", {
    method: "POST",
    body: {
      addressId,
      paymentMethod: "cod",
      checkoutKey: stableBuyNowKey,
      buyNow: true,
      productId: String(product._id),
      quantity: 1,
    },
  });
  assert.equal(buyNow1.status, 201);
  const orderNumber1 = buyNow1.value.order.number;

  // Retry with same checkoutKey must return idempotent existing order, not duplicate
  const buyNowRetry = await request("/orders", {
    method: "POST",
    body: {
      addressId,
      paymentMethod: "cod",
      checkoutKey: stableBuyNowKey,
      buyNow: true,
      productId: String(product._id),
      quantity: 1,
    },
  });
  assert.equal(buyNowRetry.status, 200);
  assert.equal(buyNowRetry.value.idempotent, true);
  assert.equal(buyNowRetry.value.order.number, orderNumber1);

  // 12. Shop Filter and Sort with Active Promotional Offers
  // Product 1: price 1000. Product 2: price 800.
  // With 60% offer on Product 1, its effective price becomes 400.
  // Sorting by price_asc must return Product 1 first!
  const expensiveProduct = await Product.create({
    name: "Golden Pothos Deluxe",
    category: category._id,
    description: "Trailing vine",
    price: 1000,
    stock: 5,
    images: ["pothos.jpg"],
    isPublished: true,
  });

  const otherCategory = await Category.create({ name: "Succulents" });
  const cheapProduct = await Product.create({
    name: "Baby Succulent",
    category: otherCategory._id,
    description: "Mini plant",
    price: 700,
    stock: 5,
    images: ["succulent.jpg"],
    isPublished: true,
  });

  await Offer.create({
    title: "60% Off Deluxe Pothos",
    offerType: "product",
    product: expensiveProduct._id,
    discountPercentage: 60,
    startDate: new Date(Date.now() - 3600000),
    endDate: new Date(Date.now() + 86400000),
    isActive: true,
  });

  const sortedProductsRes = await request("/products?sort=price_asc&limit=10");
  assert.equal(sortedProductsRes.status, 200);
  const prodList = sortedProductsRes.value.products;
  const pothosItem = prodList.find((p) => String(p._id) === String(expensiveProduct._id));
  const succulentItem = prodList.find((p) => String(p._id) === String(cheapProduct._id));
  assert.ok(pothosItem && succulentItem);
  assert.equal(pothosItem.effectivePrice, 400); // 1000 * 0.4
  assert.equal(succulentItem.effectivePrice, 700);
  const pothosIndex = prodList.findIndex((p) => String(p._id) === String(expensiveProduct._id));
  const succulentIndex = prodList.findIndex((p) => String(p._id) === String(cheapProduct._id));
  assert.ok(pothosIndex < succulentIndex, "Discounted offer product must sort before non-discounted product");

  // 13. Google Sign-Up clears PendingRegistration & 409 response includes email for password linking
  const savedFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = savedFetch;
  });
  globalThis.fetch = async (url, options) => {
    const target = String(url);
    if (target.startsWith("https://oauth2.googleapis.com/tokeninfo")) {
      const parsed = new URL(target);
      const tok = parsed.searchParams.get("access_token") || "";
      if (tok === "mock-pending-token") {
        return new Response(
          JSON.stringify({
            aud: process.env.GOOGLE_CLIENT_ID,
            expires_in: "3600",
            sub: "google-pending-sub-001",
            email: "pending.google@greenleaf.test",
            email_verified: "true",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (tok === "mock-legacy-token") {
        return new Response(
          JSON.stringify({
            aud: process.env.GOOGLE_CLIENT_ID,
            expires_in: "3600",
            sub: "google-legacy-sub-002",
            email: "legacy.google@greenleaf.test",
            email_verified: "true",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
    }
    if (target.startsWith("https://www.googleapis.com/oauth2/v3/userinfo")) {
      const auth = String(options?.headers?.Authorization || "");
      if (auth.includes("mock-pending-token")) {
        return new Response(
          JSON.stringify({
            sub: "google-pending-sub-001",
            email: "pending.google@greenleaf.test",
            email_verified: true,
            name: "Pending Google User",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (auth.includes("mock-legacy-token")) {
        return new Response(
          JSON.stringify({
            sub: "google-legacy-sub-002",
            email: "legacy.google@greenleaf.test",
            email_verified: true,
            name: "Legacy Password User",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
    }
    return savedFetch(url, options);
  };

  await PendingRegistration.create({
    name: "Pending Google User",
    email: "pending.google@greenleaf.test",
    passwordHash: "hash",
    otpHash: "otp-hash",
    expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    lastSentAt: new Date(),
  });

  const googlePendingRes = await request("/auth/google", {
    method: "POST",
    body: { accessToken: "mock-pending-token" },
  });
  assert.equal(googlePendingRes.status, 200);
  assert.equal(googlePendingRes.value.user.email, "pending.google@greenleaf.test");
  assert.equal(
    await PendingRegistration.countDocuments({ email: "pending.google@greenleaf.test" }),
    0
  );

  await User.create({
    name: "Legacy Password User",
    email: "legacy.google@greenleaf.test",
    password: "Password@123",
  });

  const linkRequiredRes = await request("/auth/google", {
    method: "POST",
    body: { accessToken: "mock-legacy-token" },
  });
  assert.equal(linkRequiredRes.status, 409);
  assert.equal(linkRequiredRes.value.requiresPasswordLink, true);
  assert.equal(linkRequiredRes.value.email, "legacy.google@greenleaf.test");

  const linkedRes = await request("/auth/google", {
    method: "POST",
    body: { accessToken: "mock-legacy-token", linkPassword: "Password@123" },
  });
  assert.equal(linkedRes.status, 200);
  assert.equal(linkedRes.value.user.email, "legacy.google@greenleaf.test");
  const updatedLegacy = await User.findOne({ email: "legacy.google@greenleaf.test" }).lean();
  assert.equal(updatedLegacy.googleId, "google-legacy-sub-002");

  // 14. Admin coupon/offer search escapes regex metacharacters cleanly without 500
  const [couponSearchRes, offerSearchRes] = await Promise.all([
    request("/admin/coupons?search=%5B*(invalid%5C", { user: admin }),
    request("/admin/offers?search=%5B*(invalid%5C", { user: admin }),
  ]);
  assert.equal(couponSearchRes.status, 200);
  assert.equal(offerSearchRes.status, 200);
});
