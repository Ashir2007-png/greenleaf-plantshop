import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import test from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import Address from "../models/Address.js";
import Cart from "../models/Cart.js";
import Category from "../models/Category.js";
import Coupon from "../models/Coupon.js";
import Offer from "../models/Offer.js";
import Order from "../models/Order.js";
import Product from "../models/Product.js";
import User from "../models/User.js";
import Wallet from "../models/Wallet.js";

import adminRoutes from "../routes/adminRoutes.js";
import cartRoutes from "../routes/cartRoutes.js";
import orderRoutes from "../routes/orderRoutes.js";
import walletRoutes from "../routes/walletRoutes.js";
import wishlistRoutes from "../routes/wishlistRoutes.js";

const mongoUri = process.env.GREENLEAF_ORDERS_TEST_URI;

test("checkout, stock, authorization, fulfillment and Razorpay order lifecycle", { skip: !mongoUri }, async (t) => {
  assert.match(mongoUri, /^mongodb:\/\/(127\.0\.0\.1|localhost):\d+(?:\/|$)/);
  const dbName = `greenleaf_orders_test_${randomUUID().replaceAll("-", "")}`;
  await mongoose.connect(mongoUri, { dbName, serverSelectionTimeoutMS: 5000 });
  t.after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  process.env.JWT_SECRET = "isolated-order-test-secret";
  process.env.RAZORPAY_KEY_ID = "rzp_test_integration";
  process.env.RAZORPAY_KEY_SECRET = "isolated-payment-test-secret";
  process.env.RAZORPAY_WEBHOOK_SECRET = "isolated-webhook-test-secret";
  await Promise.all([Order.init(), User.init(), Product.init(), Category.init(), Cart.init(), Address.init(), Wallet.init()]);

  const app = express();
  app.use(express.json({ verify: (req, _res, buffer) => { req.rawBody = buffer; } }));
  app.use("/orders", orderRoutes);
  app.use("/admin", adminRoutes);
  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    listener.once("error", reject);
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const [customer, otherCustomer, admin] = await User.create([
    { name: "Test customer", email: "customer@example.test", googleId: "customer" },
    { name: "Other customer", email: "other@example.test", googleId: "other" },
    { name: "Test admin", email: "admin@example.test", googleId: "admin", role: "admin" },
  ]);
  const [address, otherAddress] = await Address.create([customer, otherCustomer].map((user) => ({
    userId: user._id, fullName: user.name, phone: "9000000000", addressLine1: "Test Street",
    city: "Kochi", state: "Kerala", postalCode: "682001", country: "India",
  })));
  const category = await Category.create({ name: "Test plants" });
  const product = await Product.create({ name: "Test succulent", category: category._id, description: "Fixture", price: 600, stock: 2, images: ["fixture.jpg"] });
  const stock = async () => (await Product.findById(product._id)).stock;
  const cart = (user, quantity) => Cart.findOneAndUpdate({ user: user._id }, { items: [{ product: product._id, quantity }] }, { upsert: true });
  const request = async (path, { user = customer, method = "GET", body, headers } = {}) => {
    const token = jwt.sign({ userId: user._id }, process.env.JWT_SECRET, { expiresIn: "1h" });
    const response = await fetch(`${origin}${path}`, {
      method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const contentType = response.headers.get("content-type") ?? "";
    const value = contentType.includes("json") ? await response.json() : Buffer.from(await response.arrayBuffer());
    return { status: response.status, value };
  };
  const checkout = (fields, user) => request("/orders", { method: "POST", body: fields, user });
  const first = { addressId: address.id, paymentMethod: "cod", checkoutKey: randomUUID() };
  await cart(customer, 2);
  await cart(otherCustomer, 2);
  assert.equal((await checkout({ ...first, addressId: otherAddress.id })).status, 404);
  assert.equal((await checkout({ ...first, expectedTotal: 1 })).status, 409);
  const competing = { ...first, checkoutKey: randomUUID(), addressId: otherAddress.id };
  const concurrent = await Promise.all([
    checkout(first), checkout(first),
    checkout(competing, otherCustomer), checkout(competing, otherCustomer),
  ]);
  assert.deepEqual(concurrent.map(({ status }) => status).sort(), [200, 201, 409, 409]);
  const purchased = concurrent.find(({ status }) => status === 201).value.order;
  assert.equal(purchased.status, "Confirmed");
  assert.equal(await stock(), 0);
  assert.equal(await Order.countDocuments(), 1);
  assert.equal((await Cart.findOne({ user: purchased.user })).items.length, 0);

  const owner = purchased.address.fullName === customer.name ? customer : otherCustomer;
  const nonOwner = owner === customer ? otherCustomer : customer;
  const ownerAddress = owner === customer ? address : otherAddress;
  const path = `/orders/${purchased._id}`;
  assert.equal((await request(path, { user: nonOwner })).status, 403);
  assert.equal((await request("/admin/orders", { user: owner })).status, 403);
  const invoice = await request(`${path}/invoice`, { user: owner });
  assert.equal(invoice.status, 200);
  assert.match(invoice.value.toString(), /^%PDF-/);
  const filtered = await request(`/admin/orders?status=Confirmed&search=${purchased.number}&sort=total_desc`, { user: admin });
  assert.equal(filtered.value.orders.length, 1);
  const cancellation = () => request(`${path}/cancel`, { user: owner, method: "POST", body: { reason: "Test cancellation" } });
  assert.deepEqual((await Promise.all([cancellation(), cancellation()])).map(({ status }) => status), [200, 200]);
  assert.equal(await stock(), 2);

  await cart(owner, 1);
  const second = await checkout({ ...first, addressId: ownerAddress.id, checkoutKey: randomUUID() }, owner);
  assert.equal(second.status, 201);
  const adminPath = `/admin/orders/${second.value.order._id}`;
  const statusChange = (status) => request(`${adminPath}/status`, { method: "PATCH", body: { status }, user: admin });
  assert.equal((await statusChange("Delivered")).status, 409);
  for (const status of ["Shipped", "Out for Delivery", "Delivered"]) assert.equal((await statusChange(status)).value.order.status, status);
  const customerReturn = `/orders/${second.value.order._id}/return`;
  assert.equal((await request(customerReturn, { method: "POST", body: { reason: " " }, user: owner })).status, 400);
  assert.equal((await request(customerReturn, { method: "POST", body: { reason: "Test return" }, user: owner })).status, 200);
  for (let attempt = 0; attempt < 2; attempt++) {
    const approved = await request(`${adminPath}/return`, { method: "PATCH", body: { decision: "approved" }, user: admin });
    assert.equal(approved.value.order.status, "Returned");
    assert.equal(approved.value.order.payment.refundStatus, "processed");
  }
  assert.equal(await stock(), 2);

  // Item returns restore only selected stock and distribute the actual paid total.
  const partialProduct = await Product.create({ name: "Partial succulent", category: category._id, description: "Fixture", price: 100, stock: 0, images: ["partial.jpg"] });
  const secondProduct = await Product.create({ name: "Test fern", category: category._id, description: "Fixture", price: 200, stock: 3, images: ["fern.jpg"] });
  const partialOrder = await Order.create({
    number: `GL-PARTIAL-${randomUUID()}`, user: owner._id, checkoutKey: randomUUID(),
    customer: { name: owner.name }, items: [
      { product: partialProduct._id, name: "Partial succulent", quantity: 2, unitAmount: 100 },
      { product: secondProduct._id, name: "Test fern", quantity: 1, unitAmount: 200 },
    ], subtotal: 400, discount: 20, shipping: 20, tax: 0, total: 400,
    status: "Delivered", payment: { method: "cod", status: "paid" },
  });
  const partialPath = `/orders/${partialOrder.id}/return`;
  const partialAdminPath = `/admin/orders/${partialOrder.id}/return`;
  const selected = { reason: "Item damaged", items: [{ itemIndex: 0, quantity: 1 }] };
  assert.equal((await request(partialPath, { user: nonOwner, method: "POST", body: selected })).status, 403);
  assert.equal((await request(partialPath, { user: owner, method: "POST", body: { ...selected, items: [{ itemIndex: 0, quantity: 3 }] } })).status, 400);
  const submissions = await Promise.all([request(partialPath, { user: owner, method: "POST", body: selected }), request(partialPath, { user: owner, method: "POST", body: selected })]);
  assert.deepEqual(submissions.map((r) => r.status).sort(), [200, 409]);
  const beforeStock = (await Product.findById(partialProduct._id)).stock;
  const beforeWallet = (await Wallet.findOne({ user: owner._id }))?.balance || 0;
  const reviews = await Promise.all([request(partialAdminPath, { user: admin, method: "PATCH", body: { decision: "approved" } }), request(partialAdminPath, { user: admin, method: "PATCH", body: { decision: "approved" } })]);
  assert.ok(reviews.every((r) => r.status === 200));
  assert.equal((await Product.findById(partialProduct._id)).stock, beforeStock + 1);
  assert.equal((await Wallet.findOne({ user: owner._id })).balance, beforeWallet + 100);
  let partialSaved = await Order.findById(partialOrder.id);
  assert.equal(partialSaved.status, "Delivered");
  assert.equal(partialSaved.returnHistory.length, 1);
  assert.equal((await request(partialPath, { user: owner, method: "POST", body: { ...selected, items: [{ itemIndex: 1, quantity: 1 }] } })).status, 200);
  assert.equal((await request(partialAdminPath, { user: admin, method: "PATCH", body: { decision: "rejected" } })).status, 200);
  assert.equal((await request(partialPath, { user: owner, method: "POST", body: { ...selected, items: [{ itemIndex: 1, quantity: 1 }] } })).status, 200);
  assert.equal((await request(partialAdminPath, { user: admin, method: "PATCH", body: { decision: "approved" } })).status, 200);
  partialSaved = await Order.findById(partialOrder.id);
  assert.deepEqual(partialSaved.returnHistory.map((r) => r.status), ["approved", "rejected", "approved"]);
  assert.equal((await Wallet.findOne({ user: owner._id })).balance, beforeWallet + 300);

  let issuedGatewayOrders = 0;
  let refunds = 0;
  let legacyRefundLookups = 0;
  let captured;
  const partialGatewayCalls = [];
  const networkFetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (!String(url).startsWith("https://api.razorpay.com/v1/")) return networkFetch(url, options);
    const path = new URL(url).pathname;
    if (path === "/v1/orders") {
      issuedGatewayOrders++;
      return Response.json({ id: `order_test${issuedGatewayOrders}`, amount: 72900, currency: "INR" });
    }
    if (/^\/v1\/orders\/order_test\d+\/payments$/.test(path)) return Response.json({ items: captured ? [captured] : [] });
    if (path === "/v1/payments/pay_test123") return Response.json(captured);
    if (path === "/v1/payments/pay_partial123/refund") {
      partialGatewayCalls.push(path);
    }
    if (path === "/v1/payments/pay_test123/refund") {
      refunds++;
    }
    if (path === "/v1/refunds/rfnd_legacy123") {
      legacyRefundLookups++;
      return Response.json({ id: "rfnd_legacy123", payment_id: "pay_legacy123", amount: 30900, status: "pending" });
    }
    throw new Error(`Unexpected gateway path ${path}`);
  });
  await cart(owner, 1);
  const onlineCheckout = { ...first, addressId: ownerAddress.id, paymentMethod: "razorpay", checkoutKey: randomUUID() };
  const onlineRequests = await Promise.all([checkout(onlineCheckout, owner), checkout(onlineCheckout, owner)]);
  assert.deepEqual(onlineRequests.map(({ status }) => status).sort(), [200, 201]);
  const third = onlineRequests.find(({ status }) => status === 201);
  assert.equal(third.value.order.status, "Pending");
  const onlinePath = `/orders/${third.value.order._id}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const session = await request(`${onlinePath}/retry-payment`, { method: "POST", user: owner });
    assert.equal(session.value.razorpay.orderId, "order_test1");
  }
  assert.equal(issuedGatewayOrders, 1);
  captured = { id: "pay_test123", order_id: "order_test1", amount: 72900, currency: "INR", status: "authorized" };
  assert.equal((await request(`${onlinePath}/retry-payment`, { method: "POST", user: owner })).value.processing, true);
  captured.status = "captured";
  const signed = (value, secret) => createHmac("sha256", secret).update(value).digest("hex");
  const verify = (signature) => request(`${onlinePath}/verify-payment`, { method: "POST", user: owner, body: {
    razorpay_order_id: captured.order_id, razorpay_payment_id: captured.id, razorpay_signature: signature,
  } });
  assert.equal((await verify("invalid")).status, 400);
  assert.equal((await verify(signed(`${captured.order_id}|${captured.id}`, process.env.RAZORPAY_KEY_SECRET))).value.order.status, "Confirmed");
  assert.equal((await verify("invalid")).status, 400);
  assert.equal((await Order.findById(third.value.order._id)).payment.status, "paid");
  const webhook = { event: "payment.captured", payload: { payment: { entity: captured } } };
  assert.equal((await request("/orders/razorpay-webhook", { method: "POST", body: webhook, headers: {
    "X-Razorpay-Signature": signed(JSON.stringify(webhook), process.env.RAZORPAY_WEBHOOK_SECRET),
  } })).status, 200);
  const ownerWalletBalance = async () => (await Wallet.findOne({ user: owner._id }).lean())?.balance ?? 0;
  const walletBeforeCancellation = await ownerWalletBalance();
  const cancelOnlineOrder = () => request(`${onlinePath}/cancel`, { method: "POST", user: owner });
  const cancellationResponses = await Promise.all([cancelOnlineOrder(), cancelOnlineOrder()]);
  assert.ok(cancellationResponses.every((response) => response.status === 200));
  const cancelledOnline = await Order.findById(third.value.order._id).lean();
  assert.equal(cancelledOnline.status, "Cancelled");
  assert.equal(cancelledOnline.payment.refundStatus, "processed");
  assert.equal(cancelledOnline.payment.status, "refunded");
  assert.equal(cancelledOnline.payment.refundedAmount || 0, 0);
  assert.equal(cancelledOnline.walletRefundedTotal, 729);
  assert.equal(cancelledOnline.refundedAmount, 729);
  assert.equal(cancelledOnline.refundLedger.length, 1);
  const [refundEntry] = cancelledOnline.refundLedger;
  assert.equal(refundEntry.kind, "order_cancel");
  assert.equal(refundEntry.destination, "wallet");
  assert.equal(refundEntry.amount, 729);
  const refundedWallet = await Wallet.findOne({ user: owner._id }).lean();
  assert.equal(refundedWallet.balance, walletBeforeCancellation + 729);
  const walletCredits = refundedWallet.transactions.filter((entry) => entry.orderId?.equals(cancelledOnline._id));
  assert.equal(walletCredits.length, 1);
  assert.equal(walletCredits[0].amount, 729);
  assert.equal(walletCredits[0].type, "credit");
  assert.ok(refundEntry.walletTransactionId.equals(walletCredits[0]._id));
  assert.equal(refunds, 0);
  assert.equal(await stock(), 2);

  const sendWebhook = (body) => request("/orders/razorpay-webhook", { method: "POST", body, headers: {
    "X-Razorpay-Signature": signed(JSON.stringify(body), process.env.RAZORPAY_WEBHOOK_SECRET),
  } });

  const syncCod = await request(`/admin/orders/${purchased._id}/refund-sync`, { method: "POST", user: admin });
  assert.equal(syncCod.status, 400);
  const syncOnline = await request(`/admin/orders/${third.value.order._id}/refund-sync`, { method: "POST", user: admin });
  assert.equal(syncOnline.status, 200);
  assert.equal(syncOnline.value.order.payment.refundStatus, "processed");
  assert.equal(syncOnline.value.order.payment.status, "refunded");
  assert.equal(await ownerWalletBalance(), walletBeforeCancellation + 729);
  assert.equal(refunds, 0);

  // A gateway refund already in flight before wallet refunds were introduced still reconciles.
  const legacyRefundOrder = await Order.create({
    number: `GL-LEGACY-REFUND-${randomUUID()}`, user: owner._id, checkoutKey: randomUUID(),
    items: [{ product: secondProduct._id, name: "Test fern", quantity: 1, unitAmount: 309 }],
    subtotal: 309, shipping: 0, total: 309, originalTotal: 624, walletRefundedTotal: 315, refundedAmount: 315,
    status: "Cancelled",
    payment: {
      method: "razorpay", status: "paid", capturedAmount: 624, refundStatus: "processing",
      gatewayPaymentId: "pay_legacy123", gatewayRefundId: "rfnd_legacy123",
    },
  });
  const syncLegacyRefund = await request(`/admin/orders/${legacyRefundOrder.id}/refund-sync`, { method: "POST", user: admin });
  assert.equal(syncLegacyRefund.status, 200);
  assert.equal(syncLegacyRefund.value.order.payment.refundStatus, "processing");
  assert.equal(legacyRefundLookups, 1);

  const refundWebhook = (amount) => ({ event: "refund.processed", payload: { refund: { entity: {
    id: "rfnd_legacy123", payment_id: "pay_legacy123", amount, status: "processed",
  } } } });
  assert.equal((await sendWebhook(refundWebhook(62400))).status, 200);
  assert.equal((await Order.findById(legacyRefundOrder.id)).payment.refundStatus, "processing");
  assert.equal((await sendWebhook(refundWebhook(30900))).status, 200);
  const reconciled = await Order.findById(legacyRefundOrder.id);
  assert.equal(reconciled.payment.refundStatus, "processed");
  assert.equal(reconciled.payment.status, "refunded");
  assert.equal(reconciled.payment.refundedAmount, 309);
  assert.equal(reconciled.walletRefundedTotal, 315);
  assert.equal(reconciled.refundedAmount, 624);
  assert.equal((await sendWebhook(refundWebhook(30900))).status, 200);
  assert.equal((await Order.findById(legacyRefundOrder.id)).history.length, reconciled.history.length);
  assert.equal(await ownerWalletBalance(), walletBeforeCancellation + 729);

  // Delivered Razorpay returns credit the customer's GreenLeaf Wallet instead of calling the gateway refund API.
  const partialOnline = await Order.create({
    number: `GL-ONLINE-PARTIAL-${randomUUID()}`, user: owner._id, checkoutKey: randomUUID(),
    customer: { name: owner.name },
    items: [{ product: secondProduct._id, name: "Test fern", quantity: 3, unitAmount: 200 }],
    subtotal: 600, discount: 0, shipping: 0, tax: 0, total: 600,
    status: "Delivered",
    payment: { method: "razorpay", status: "paid", gatewayPaymentId: "pay_partial123", capturedAmount: 600 },
  });
  const partialOnlinePath = `/orders/${partialOnline.id}/return`;
  const partialOnlineAdminPath = `/admin/orders/${partialOnline.id}`;
  const onlineSelection = { reason: "Item arrived damaged", items: [{ itemIndex: 0, quantity: 1 }] };
  const submitOnlineReturn = () => request(partialOnlinePath, { user: owner, method: "POST", body: onlineSelection });
  const approveOnlineReturn = () => request(`${partialOnlineAdminPath}/return`, { user: admin, method: "PATCH", body: { decision: "approved" } });
  const walletBeforeReturn = await ownerWalletBalance();

  assert.equal((await submitOnlineReturn()).status, 200);
  // While a return request is awaiting admin review, a duplicate submission is blocked with 409.
  assert.equal((await submitOnlineReturn()).status, 409);
  const firstOnlineApproval = await approveOnlineReturn();
  assert.equal(firstOnlineApproval.status, 200);
  assert.equal(firstOnlineApproval.value.order.status, "Delivered");
  assert.equal(firstOnlineApproval.value.order.payment.status, "paid");
  assert.equal(firstOnlineApproval.value.order.returnRequest.refundAmount, 200);
  assert.equal(firstOnlineApproval.value.order.returnRequest.refundStatus, "processed");
  assert.equal(firstOnlineApproval.value.order.returnRequest.refundDestination, "wallet");
  assert.equal(firstOnlineApproval.value.order.walletRefundedTotal, 200);
  assert.equal(firstOnlineApproval.value.order.refundedAmount, 200);
  assert.equal(partialGatewayCalls.length, 0);
  assert.equal(await ownerWalletBalance(), Number((walletBeforeReturn + 200).toFixed(2)));

  // Re-approving an already-approved return and calling refund-sync must stay idempotent with zero gateway calls.
  const duplicateOnlineApproval = await approveOnlineReturn();
  assert.equal(duplicateOnlineApproval.status, 200);
  assert.equal(duplicateOnlineApproval.value.alreadyProcessed, true);
  assert.equal(await ownerWalletBalance(), Number((walletBeforeReturn + 200).toFixed(2)));

  const syncWalletReturn = await request(`${partialOnlineAdminPath}/refund-sync`, { user: admin, method: "POST" });
  assert.equal(syncWalletReturn.status, 200);
  assert.equal(partialGatewayCalls.length, 0);

  assert.equal((await submitOnlineReturn()).status, 200);
  const secondOnlineApproval = await approveOnlineReturn();
  assert.equal(secondOnlineApproval.status, 200);
  assert.equal(secondOnlineApproval.value.order.returnRequest.refundStatus, "processed");
  assert.equal(secondOnlineApproval.value.order.returnRequest.refundDestination, "wallet");
  assert.equal(partialGatewayCalls.length, 0);
  assert.equal(await ownerWalletBalance(), Number((walletBeforeReturn + 400).toFixed(2)));

  let onlineReturnOrder = await Order.findById(partialOnline.id);
  assert.deepEqual(onlineReturnOrder.returnHistory.map((r) => r.refundStatus), ["processed", "processed"]);
  assert.deepEqual(onlineReturnOrder.returnHistory.map((r) => r.refundDestination), ["wallet", "wallet"]);
  assert.equal(onlineReturnOrder.status, "Delivered");
  assert.equal(onlineReturnOrder.payment.status, "paid");

  assert.equal((await submitOnlineReturn()).status, 200);
  const finalOnlineApproval = await approveOnlineReturn();
  assert.equal(finalOnlineApproval.status, 200);
  assert.equal(finalOnlineApproval.value.order.status, "Returned");
  assert.equal(finalOnlineApproval.value.order.payment.status, "refunded");
  assert.equal(finalOnlineApproval.value.order.walletRefundedTotal, 600);
  assert.equal(finalOnlineApproval.value.order.refundedAmount, 600);
  assert.equal(partialGatewayCalls.length, 0);
  assert.equal(await ownerWalletBalance(), Number((walletBeforeReturn + 600).toFixed(2)));
  assert.equal((await submitOnlineReturn()).status, 409);

  captured = null;
  await cart(owner, 1);
  const late = await checkout({ ...onlineCheckout, checkoutKey: randomUUID() }, owner);
  assert.equal(late.status, 201);
  await request(`/orders/${late.value.order._id}/cancel`, { method: "POST", user: owner });
  const latePayment = { id: "pay_late123", order_id: "order_test2", amount: 72900, currency: "INR", status: "captured" };
  const lateWebhook = { event: "payment.captured", payload: { payment: { entity: latePayment } } };
  // A delayed capture must remain visible as a refund obligation after cancellation.
  await sendWebhook(lateWebhook);
  const lateOrder = await Order.findById(late.value.order._id);
  assert.equal(lateOrder.status, "Cancelled");
  assert.equal(lateOrder.payment.gatewayPaymentId, latePayment.id);
  assert.equal(lateOrder.payment.refundStatus, "failed");
  assert.equal(await stock(), 2);

  await cart(owner, 1);
  const conflicting = await checkout({ ...onlineCheckout, checkoutKey: randomUUID() }, owner);
  assert.equal(conflicting.status, 201);
  await Product.updateOne({ _id: product._id }, { $set: { stock: 0 }, $inc: { __v: 1 } });
  await sendWebhook({ event: "payment.captured", payload: { payment: { entity: {
    id: "pay_conflict123", order_id: "order_test3", amount: 72900, currency: "INR", status: "captured",
  } } } });
  const conflictedOrder = await Order.findById(conflicting.value.order._id);
  assert.equal(conflictedOrder.status, "Cancelled");
  assert.equal(conflictedOrder.payment.refundStatus, "failed");
  assert.equal(await stock(), 0);
});

test("cart guards, inventory updates, order filtering counts, status notes and failure tracking", { skip: !mongoUri }, async (t) => {
  assert.match(mongoUri, /^mongodb:\/\/(127\.0\.0\.1|localhost):\d+(?:\/|$)/);
  const dbName = `greenleaf_orders_test_${randomUUID().replaceAll("-", "")}`;
  await mongoose.connect(mongoUri, { dbName, serverSelectionTimeoutMS: 5000 });
  t.after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  process.env.JWT_SECRET = "isolated-order-test-secret";
  process.env.RAZORPAY_KEY_ID = "rzp_test_integration";
  process.env.RAZORPAY_KEY_SECRET = "isolated-payment-test-secret";
  process.env.RAZORPAY_WEBHOOK_SECRET = "isolated-webhook-test-secret";
  await Promise.all([Order.init(), User.init(), Product.init(), Category.init(), Cart.init(), Address.init(), Offer.init(), Wallet.init(), Coupon.init()]);

  const app = express();
  app.use(express.json({ verify: (req, _res, buffer) => { req.rawBody = buffer; } }));
  app.use("/cart", cartRoutes);
  app.use("/orders", orderRoutes);
  app.use("/admin", adminRoutes);
  app.use("/wallet", walletRoutes);
  app.use("/wishlist", wishlistRoutes);
  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    listener.once("error", reject);
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;

  const [customer, admin] = await User.create([
    { name: "Edge Customer", email: "edge-cust@example.test", googleId: "edge-cust" },
    { name: "Edge Admin", email: "edge-admin@example.test", googleId: "edge-admin", role: "admin" },
  ]);
  const address = await Address.create({
    userId: customer._id, fullName: customer.name, phone: "9876543210", addressLine1: "42 Botanical Way",
    city: "Kochi", state: "Kerala", postalCode: "682001", country: "India", isDefault: true,
  });
  const category = await Category.create({ name: "Indoor Specimen" });
  const product = await Product.create({
    name: "Calathea Specimen", category: category._id, description: "Fixture plant",
    price: 1200, discountPrice: 900, stock: 12, images: ["/catalog/products/calathea-orbifolia.jpg"],
  });

  const request = async (path, { user = customer, method = "GET", body } = {}) => {
    const token = jwt.sign({ userId: user._id }, process.env.JWT_SECRET, { expiresIn: "1h" });
    const response = await fetch(`${origin}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const contentType = response.headers.get("content-type") ?? "";
    const value = contentType.includes("json") ? await response.json() : Buffer.from(await response.arrayBuffer());
    return { status: response.status, value };
  };

  // 1. Admin role isolation on cart & customer order mutation endpoints
  assert.equal((await request("/cart", { user: admin })).status, 403);
  for (const path of ["/cart/count", "/wishlist/count"]) {
    assert.equal((await fetch(`${origin}${path}`)).status, 401);
    assert.equal((await request(path, { user: admin })).status, 403);
  }
  assert.equal((await request("/cart/add", { user: admin, method: "POST", body: { productId: product.id, quantity: 1 } })).status, 403);
  assert.equal((await request(`/cart/item/${product.id}`, { user: admin, method: "PATCH", body: { quantity: 1 } })).status, 403);
  assert.equal((await request(`/cart/item/${product.id}`, { user: admin, method: "DELETE" })).status, 403);
  assert.equal((await request("/cart/clear", { user: admin, method: "DELETE" })).status, 403);
  assert.equal((await request("/cart/validate-checkout", { user: admin, method: "POST" })).status, 403);
  assert.equal((await request("/orders/checkout-preview", { user: admin, method: "POST" })).status, 403);

  // 2. Cart validation, stock adjustment & downward clamping
  assert.equal((await request("/cart/validate-checkout", { method: "POST" })).status, 400);
  assert.equal((await request("/orders", { method: "POST", body: { addressId: address.id, paymentMethod: "cod", checkoutKey: randomUUID() } })).status, 400);

  assert.equal((await request("/cart/add", { method: "POST", body: { productId: product.id, quantity: 11 } })).status, 400);
  assert.equal((await request("/cart/add", { method: "POST", body: { productId: product.id, quantity: 6 } })).status, 200);
  assert.deepEqual(await request("/cart/count"), { status: 200, value: { itemsCount: 6 } });

  // Admin lowers stock below cart quantity via quick-stock API (with invalid input rejections too)
  assert.equal((await request(`/admin/products/${product.id}/stock`, { user: admin, method: "PATCH", body: { stock: -1 } })).status, 400);
  assert.equal((await request(`/admin/products/${product.id}/stock`, { user: admin, method: "PATCH", body: { stock: 2.5 } })).status, 400);
  assert.equal((await request(`/admin/products/${product.id}/stock`, { user: admin, method: "PATCH", body: { stock: 3 } })).status, 200);

  const invalidCheckout = await request("/cart/validate-checkout", { method: "POST" });
  assert.equal(invalidCheckout.status, 400);
  assert.equal(invalidCheckout.value.isValid, false);

  // Stepping down while still above stock clamps to available stock (3)
  const clamped = await request(`/cart/item/${product.id}`, { method: "PATCH", body: { quantity: 5 } });
  assert.equal(clamped.status, 200);
  assert.equal(clamped.value.items[0].quantity, 3);
  assert.equal((await request("/cart/validate-checkout", { method: "POST" })).status, 200);

  // Restore enough stock & place two orders (one Confirmed COD, one Shipped with admin note)
  assert.equal((await request(`/admin/products/${product.id}/stock`, { user: admin, method: "PATCH", body: { stock: 10 } })).status, 200);
  const preview = await request("/orders/checkout-preview", { method: "POST" });
  assert.equal(preview.status, 200);
  assert.equal(preview.value.subtotal, 2700);
  assert.equal(preview.value.shipping, 0);
  assert.equal(preview.value.tax, 135);
  assert.equal(preview.value.total, 2835);

  const cod1 = await request("/orders", {
    method: "POST",
    body: { addressId: address.id, paymentMethod: "cod", checkoutKey: randomUUID(), expectedTotal: 283500 },
  });
  assert.equal(cod1.status, 201);
  assert.equal(cod1.value.order.status, "Confirmed");
  assert.equal((await Product.findById(product._id)).stock, 7);

  // Place second COD order (subtotal 900 -> includes Rs 99 shipping + 5% GST 45 = 1044)
  assert.equal((await request("/cart/add", { method: "POST", body: { productId: product.id, quantity: 1 } })).status, 200);
  const cod2 = await request("/orders", {
    method: "POST",
    body: { addressId: address.id, paymentMethod: "cod", checkoutKey: randomUUID(), expectedTotal: 104400 },
  });
  assert.equal(cod2.status, 201);
  assert.equal((await Product.findById(product._id)).stock, 6);

  // Admin cannot hit customer-only cancel/return/payment-failed routes
  assert.equal((await request(`/orders/${cod1.value.order._id}/cancel`, { user: admin, method: "POST" })).status, 403);
  assert.equal((await request(`/orders/${cod1.value.order._id}/return`, { user: admin, method: "POST", body: { reason: "Admin check" } })).status, 403);
  assert.equal((await request(`/orders/${cod1.value.order._id}/payment-failed`, { user: admin, method: "POST" })).status, 403);

  // Customer cannot record payment failure on a COD order
  assert.equal((await request(`/orders/${cod1.value.order._id}/payment-failed`, { method: "POST", body: { reason: "nope" } })).status, 400);

  // Admin status note is preserved in order history
  const shipped = await request(`/admin/orders/${cod2.value.order._id}/status`, {
    user: admin,
    method: "PATCH",
    body: { status: "Shipped", reason: "Dispatched via BlueDart AWB123" },
  });
  assert.equal(shipped.status, 200);
  assert.equal(shipped.value.order.status, "Shipped");
  assert.ok(shipped.value.order.history.some((h) => h.details.includes("Dispatched via BlueDart AWB123")));

  // Customer cannot cancel an already Shipped order
  assert.equal((await request(`/orders/${cod2.value.order._id}/cancel`, { method: "POST", body: { reason: "Too late" } })).status, 409);

  // Filtered getMyOrders keeps allOrdersCount accurate and clamps out-of-range page
  const filteredOrders = await request("/orders?status=Confirmed&page=5");
  assert.equal(filteredOrders.status, 200);
  assert.equal(filteredOrders.value.total, 1);
  assert.equal(filteredOrders.value.allOrdersCount, 2);
  assert.equal(filteredOrders.value.page, 1);
  assert.equal(filteredOrders.value.orders.length, 1);

  // Mock Razorpay order creation to verify non-string payment-failed fallback
  const networkFetch = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (!String(url).startsWith("https://api.razorpay.com/v1/")) return networkFetch(url, options);
    const path = new URL(url).pathname;
    if (path === "/v1/orders") return Response.json({ id: "order_edge1", amount: 104400, currency: "INR" });
    throw new Error(`Unexpected path ${path}`);
  });
  assert.equal((await request("/cart/add", { method: "POST", body: { productId: product.id, quantity: 1 } })).status, 200);
  const rzpOrder = await request("/orders", {
    method: "POST",
    body: { addressId: address.id, paymentMethod: "razorpay", checkoutKey: randomUUID(), expectedTotal: 104400 },
  });
  assert.equal(rzpOrder.status, 201);
  const failedRes = await request(`/orders/${rzpOrder.value.order._id}/payment-failed`, {
    method: "POST",
    body: { description: 123, reason: "gateway_timeout" },
  });
  assert.equal(failedRes.status, 200);
  assert.equal(failedRes.value.order.payment.status, "failed");
  assert.equal(failedRes.value.order.payment.lastFailureReason, "gateway_timeout");

  // Invalid ObjectIds return 400 cleanly
  assert.equal((await request("/orders/not-an-id")).status, 400);
  assert.equal((await request("/admin/orders/not-an-id", { user: admin })).status, 400);

  // Admin orders idempotent cancellation message
  await request(`/admin/orders/${cod1.value.order._id}/status`, { user: admin, method: "PATCH", body: { status: "Cancelled", reason: "Out of season" } });
  const repeatAdminCancel = await request(`/admin/orders/${cod1.value.order._id}/status`, { user: admin, method: "PATCH", body: { status: "Cancelled" } });
  assert.equal(repeatAdminCancel.status, 200);
  assert.equal(repeatAdminCancel.value.message, "Order is already Cancelled");

  // Retry payment 502 error includes message field for frontend apiFetch
  const failingRzp = await request("/cart/add", { method: "POST", body: { productId: product.id, quantity: 1 } });
  assert.equal(failingRzp.status, 200);
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (!String(url).startsWith("https://api.razorpay.com/v1/")) return networkFetch(url, options);
    const path = new URL(url).pathname;
    if (path === "/v1/orders") return Response.json({ error: { description: "Gateway maintenance" } }, { status: 502 });
    throw new Error(`Unexpected path ${path}`);
  });
  const failedCreate = await request("/orders", {
    method: "POST",
    body: { addressId: address.id, paymentMethod: "razorpay", checkoutKey: randomUUID() },
  });
  assert.equal(failedCreate.status, 502);
  assert.equal(failedCreate.value.message, "Gateway maintenance");
  const failedRetry = await request(`/orders/${failedCreate.value.order._id}/retry-payment`, { method: "POST" });
  assert.equal(failedRetry.status, 502);
  assert.equal(failedRetry.value.message, "Gateway maintenance");

  // Filtered admin products & categories preserve allProductsCount / allCategoriesCount
  const zeroProd = await Product.create({
    name: "Sold Out Orchid", category: category._id, description: "Sold out fixture",
    price: 500, stock: 0, images: ["/catalog/products/calathea-orbifolia.jpg"],
  });
  const adminProdsFiltered = await request("/admin/products?status=out_of_stock", { user: admin });
  assert.equal(adminProdsFiltered.status, 200);
  assert.equal(adminProdsFiltered.value.total, 1);
  assert.equal(adminProdsFiltered.value.allProductsCount, 2);

  // Wishlist allows saving & viewing sold-out active products (e.g. Cart Save for Later), while blocking move-to-cart
  const wishZero = await request("/wishlist", { method: "POST", body: { productId: zeroProd.id } });
  assert.equal(wishZero.status, 200);
  assert.equal(wishZero.value.count, 1);
  assert.equal(wishZero.value.items[0]._id, zeroProd.id);
  assert.deepEqual(await request("/wishlist/count"), { status: 200, value: { count: 1 } });
  const moveZero = await request(`/wishlist/move-to-cart/${zeroProd.id}`, { method: "POST" });
  assert.equal(moveZero.status, 400);
  const moveAllZero = await request("/wishlist/move-all-to-cart", { method: "POST" });
  assert.equal(moveAllZero.status, 400);
  await Product.updateOne({ _id: zeroProd._id }, { $set: { isDeleted: true } });
  const wishAfterDelete = await request("/wishlist");
  assert.equal(wishAfterDelete.value.count, 0);
  assert.deepEqual(await request("/wishlist/count"), { status: 200, value: { count: 0 } });

  // Promotional offers integration in Cart, Buy Now, and Order creation
  const now = new Date();
  await Offer.create({
    title: "50% Off Indoor Flora",
    offerType: "category",
    category: category._id,
    discountPercentage: 50,
    startDate: new Date(now.getTime() - 3600_000),
    endDate: new Date(now.getTime() + 86400_000),
    isActive: true,
  });

  // Product price is 1200, normal discountPrice is 900.
  // 50% category offer drops effectivePrice to 600 (better than 900).
  const buyNowPreview = await request(`/orders/checkout-preview?buyNow=1&productId=${product.id}&quantity=1`);
  assert.equal(buyNowPreview.status, 200);
  assert.equal(buyNowPreview.value.items[0].product.effectivePrice, 600);
  assert.equal(buyNowPreview.value.items[0].itemTotal, 600);
  assert.equal(buyNowPreview.value.items[0].product.activeOffer.title, "50% Off Indoor Flora");

  // Cart also reflects 600 effective price
  await request("/cart/clear", { method: "DELETE" });
  await request("/cart/add", { method: "POST", body: { productId: product.id, quantity: 1 } });
  const cartRes = await request("/cart");
  assert.equal(cartRes.status, 200);
  assert.equal(cartRes.value.items[0].product.effectivePrice, 600);
  assert.equal(cartRes.value.subtotal, 600);

  // Place order with active offer: unitAmount must be 600
  // Subtotal 600 + Rs 99 shipping + 5% GST on 600 (30) = 729 (72900 paise)
  const offeredOrder = await request("/orders", {
    method: "POST",
    body: { addressId: address.id, paymentMethod: "cod", checkoutKey: randomUUID(), expectedTotal: 72900 },
  });
  assert.equal(offeredOrder.status, 201);
  assert.equal(offeredOrder.value.order.items[0].unitAmount, 600);
  assert.equal(offeredOrder.value.order.total, 729);

  // Edge case: product with existing discount better than promotional offer
  const clearanceProduct = await Product.create({
    name: "Clearance Fern",
    category: category._id,
    description: "Deeply discounted",
    price: 1000,
    discountPrice: 400, // 60% off (better than 50% category offer)
    stock: 5,
    images: ["fern.jpg"],
  });
  const clearancePreview = await request(`/orders/checkout-preview?buyNow=1&productId=${clearanceProduct.id}&quantity=1`);
  assert.equal(clearancePreview.status, 200);
  assert.equal(clearancePreview.value.items[0].product.effectivePrice, 400);
  assert.equal(clearancePreview.value.items[0].product.activeOffer, null);

  // Edge case: coupon minOrderAmount evaluates against post-offer subtotal
  // Re-add product (price 1200 with 50% category offer => 600) to cart
  await request("/cart/add", { method: "POST", body: { productId: product.id, quantity: 1 } });

  await Coupon.create({
    code: "MIN800OFF",
    description: "Requires 800 minimum",
    discountType: "flat",
    discountValue: 100,
    minOrderAmount: 800,
    startDate: new Date(now.getTime() - 3600_000),
    expiryDate: new Date(now.getTime() + 86400_000),
    isActive: true,
  });

  const belowMinOrder = await request("/orders", {
    method: "POST",
    body: {
      addressId: address.id,
      paymentMethod: "cod",
      checkoutKey: randomUUID(),
      couponCode: "MIN800OFF",
    },
  });
  assert.equal(belowMinOrder.status, 400);
  assert.match(belowMinOrder.value.message, /Minimum order amount of ₹800\.00 required/i);

  // Valid coupon combined with active promotional offer
  await Coupon.create({
    code: "FLORA50",
    description: "Flat 50 off",
    discountType: "flat",
    discountValue: 50,
    minOrderAmount: 500,
    startDate: new Date(now.getTime() - 3600_000),
    expiryDate: new Date(now.getTime() + 86400_000),
    isActive: true,
  });

  // Cart subtotal: 600. Coupon discount: 50 => discountedSubtotal: 550.
  // Standard shipping: 99. Tax: 550 * 0.05 = 27.50 (2750 paise).
  // Total: 550 + 99 + 27.50 = 676.50 (67650 paise).
  const combinedCouponOrder = await request("/orders", {
    method: "POST",
    body: {
      addressId: address.id,
      paymentMethod: "cod",
      checkoutKey: randomUUID(),
      couponCode: "FLORA50",
      expectedTotal: 67650,
    },
  });
  assert.equal(combinedCouponOrder.status, 201);
  assert.equal(combinedCouponOrder.value.order.items[0].unitAmount, 600);
  assert.equal(combinedCouponOrder.value.order.coupon.code, "FLORA50");
  assert.equal(combinedCouponOrder.value.order.coupon.discount, 50);
  assert.equal(combinedCouponOrder.value.order.total, 676.5);

  // Direct wallet topup endpoint security
  const origEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  const blockedTopup = await request("/wallet/topup", { method: "POST", body: { amount: 1000 } });
  assert.equal(blockedTopup.status, 403);
  assert.match(blockedTopup.value.message, /disabled in production/i);

  const adminTopup = await request("/wallet/topup", { user: admin, method: "POST", body: { amount: 1000 } });
  assert.equal(adminTopup.status, 200);
  assert.equal(adminTopup.value.balance, 1000);
  process.env.NODE_ENV = origEnv;
});
