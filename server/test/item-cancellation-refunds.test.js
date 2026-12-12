import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import test from "node:test";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import Address from "../models/Address.js";
import Cart from "../models/Cart.js";
import Category from "../models/Category.js";
import Coupon from "../models/Coupon.js";
import Order from "../models/Order.js";
import Product from "../models/Product.js";
import User from "../models/User.js";
import Wallet from "../models/Wallet.js";
import { ensureGatewayOrderOnPendingOrder } from "../services/orderService.js";
import { buildInvoicePdfBuffer } from "../utils/invoicePdf.js";
import app from "../app.js";

const mongoUri = process.env.GREENLEAF_ORDERS_TEST_URI;

function makeToken(user) {
  return jwt.sign(
    { userId: user._id, role: user.role, tokenVersion: user.tokenVersion || 0 },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );
}

function deliverGatewayEvent(origin, event, entities) {
  const payload = JSON.stringify({ event, payload: entities });
  const signature = createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET).update(payload).digest("hex");
  return fetch(`${origin}/razorpay/webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-razorpay-signature": signature },
    body: payload,
  });
}

function deliverCapturedPayment(origin, { paymentId, gatewayOrderId, amount }) {
  return deliverGatewayEvent(origin, "payment.captured", { payment: { entity: {
    id: paymentId, order_id: gatewayOrderId, amount, currency: "INR", status: "captured",
  } } });
}

async function apiJson(origin, path, { method = "GET", user, headers = {}, body } = {}) {
  const token = user ? makeToken(user) : null;
  const res = await fetch(`${origin}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

test(
  "individual order item cancellations, partial/final transitions, immediate wallet refunds, idempotency, concurrency, and payment reconciliation",
  { skip: !mongoUri, timeout: 30000 },
  async (t) => {
    assert.match(mongoUri, /^mongodb:\/\/(127\.0\.0\.1|localhost):\d+(?:\/|$)/);
    const dbName = `greenleaf_item_cancel_test_${randomUUID().replaceAll("-", "")}`;
    await mongoose.connect(mongoUri, { dbName, serverSelectionTimeoutMS: 5000 });
    await Promise.all([Order.init(), Wallet.init(), Product.init(), Coupon.init()]);

    const prevJwtSecret = process.env.JWT_SECRET;
    const prevRzpSecret = process.env.RAZORPAY_KEY_SECRET;
    process.env.JWT_SECRET = "item-cancel-test-secret";
    process.env.RAZORPAY_KEY_SECRET = "rzp-item-cancel-secret";

    const server = app.listen(0);
    const { port } = server.address();
    const origin = `http://127.0.0.1:${port}/api`;

    t.after(async () => {
      await new Promise((resolve) => server.close(resolve));
      process.env.JWT_SECRET = prevJwtSecret;
      process.env.RAZORPAY_KEY_SECRET = prevRzpSecret;
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    });

    const [customer, otherCustomer, admin] = await User.create([
      {
        name: "Maya Botanist",
        email: "maya@example.com",
        password: "Password!123",
        role: "customer",
        isBlocked: false,
      },
      {
        name: "Rohan Outsider",
        email: "rohan@example.com",
        password: "Password!123",
        role: "customer",
        isBlocked: false,
      },
      {
        name: "Admin Flora",
        email: "admin-flora@example.com",
        password: "Password!123",
        role: "admin",
        isBlocked: false,
      },
    ]);

    const category = await Category.create({ name: "Indoor Plants", isDeleted: false });
    const [p1, p2, p3] = await Product.create([
      {
        name: "Monstera Thai",
        description: "Rare variegated monstera plant",
        category: category._id,
        price: 500,
        stock: 20,
        images: ["https://res.cloudinary.com/demo/image/upload/monstera.jpg"],
        isPublished: true,
      },
      {
        name: "Snake Plant",
        description: "Hardy upright sansevieria",
        category: category._id,
        price: 300,
        stock: 15,
        images: ["https://res.cloudinary.com/demo/image/upload/snake.jpg"],
        isPublished: true,
      },
      {
        name: "Terracotta Pot",
        description: "Breathable ceramic clay planter",
        category: category._id,
        price: 200,
        stock: 10,
        images: ["https://res.cloudinary.com/demo/image/upload/pot.jpg"],
        isPublished: true,
      },
    ]);

    const address = await Address.create({
      userId: customer._id,
      fullName: "Maya Botanist",
      phone: "9876543210",
      addressLine1: "42 Leaf Avenue",
      city: "Bengaluru",
      state: "Karnataka",
      postalCode: "560001",
      country: "India",
      isDefault: true,
    });

    await Wallet.create({
      user: customer._id,
      balance: 5000,
      currency: "INR",
      transactions: [],
    });

    const coupon = await Coupon.create({
      code: "LEAF20",
      description: "20% off",
      discountType: "percentage",
      discountValue: 20,
      minOrderAmount: 200,
      maxDiscountAmount: 500,
      startDate: new Date(Date.now() - 86400000),
      expiryDate: new Date(Date.now() + 86400000),
      usageLimit: 50,
      userUsageLimit: 10,
      isActive: true,
      isDeleted: false,
    });

    // 1. PAID WALLET ORDER WITH MULTIPLE ITEMS, QUANTITIES & COUPON (Shipping = 50 since subtotal 800 after 20% = 640? wait breakdown: subtotal 800 < 999 -> shipping 79)
    // Wait: buy p1 x1 (500) + p2 x1 (300) => subtotal 800, coupon 20% = 160, discountedSubtotal = 640, tax 5% = 32, shipping = 79 => total = 751
    // Wait: let's place with p1 x1 (500) + p2 x2 (600) => subtotal 1100, discount 20% = 220 => discounted = 880, shipping 0 (subtotal >= 999), tax = 44 => total = 924!
    await Cart.create({
      user: customer._id,
      items: [
        { product: p1._id, quantity: 1 },
        { product: p2._id, quantity: 2 },
        { product: p3._id, quantity: 1 },
      ],
    });
    // Wait: subtotal 500 + 600 + 200 = 1300; with LEAF20 discount = 260; discounted = 1040; tax = 52; shipping = 0; total = 1092.
    // Let's create a paid wallet order cleanly with 3 lines!
    const walletPlace = await apiJson(origin, "/orders", {
      method: "POST",
      user: customer,
      body: {
        addressId: String(address._id),
        paymentMethod: "wallet",
        couponCode: coupon.code,
        checkoutKey: `chk-${randomUUID()}`,
      },
    });
    assert.equal(walletPlace.status, 201);
    const walletOrder = walletPlace.data.order;
    const paidTotal = walletOrder.total;
    assert.equal(walletOrder.payment.status, "paid");
    assert.equal(walletOrder.originalTotal, paidTotal);
    assert.equal(walletOrder.items.length, 3);
    assert.ok(walletOrder.items.every((it) => Boolean(it._id)));

    let walletAfterPurchase = await Wallet.findOne({ user: customer._id }).lean();
    assert.equal(walletAfterPurchase.balance, Number((5000 - paidTotal).toFixed(2)));
    assert.equal((await Product.findById(p2._id)).stock, 13);
    assert.equal((await Product.findById(p1._id)).stock, 19);
    assert.equal((await Product.findById(p3._id)).stock, 9);

    const item1 = walletOrder.items.find((it) => String(it.product) === String(p1._id));
    const item2 = walletOrder.items.find((it) => String(it.product) === String(p2._id));
    const item3 = walletOrder.items.find((it) => String(it.product) === String(p3._id));

    // Ownership check: otherCustomer gets 403
    const outsiderRes = await apiJson(origin, `/orders/${walletOrder._id}/items/${item1._id}/cancel`, {
      method: "POST",
      user: otherCustomer,
      body: { reason: "Unauthorized attempt" },
    });
    assert.equal(outsiderRes.status, 403);

    // Invalid quantity boundaries
    const zeroQtyRes = await apiJson(origin, `/orders/${walletOrder._id}/items/${item2._id}/cancel`, {
      method: "POST",
      user: customer,
      body: { quantity: 0 },
    });
    assert.equal(zeroQtyRes.status, 400);

    const overQtyRes = await apiJson(origin, `/orders/${walletOrder._id}/items/${item2._id}/cancel`, {
      method: "POST",
      user: customer,
      body: { quantity: 5 },
    });
    assert.equal(overQtyRes.status, 409);

    // Cancel 1 unit of item2 (partial quantity cancel) + verify idempotent duplicate call with same Idempotency-Key!
    const idempKey1 = "click-key-1";
    const partialRes1 = await apiJson(origin, `/orders/${walletOrder._id}/items/${item2._id}/cancel`, {
      method: "POST",
      user: customer,
      headers: { "Idempotency-Key": idempKey1 },
      body: { quantity: 1, reason: "Need only 1 Snake Plant" },
    });
    assert.equal(partialRes1.status, 200);
    assert.equal(partialRes1.data.stockRestored, 1);
    assert.ok(partialRes1.data.refundedAmount > 0);
    assert.equal(partialRes1.data.order.status, "Confirmed");
    assert.equal(partialRes1.data.order.originalTotal, paidTotal);
    const updatedItem2 = partialRes1.data.order.items.find((it) => String(it._id) === String(item2._id));
    assert.equal(updatedItem2.cancelledQuantity, 1);
    assert.equal(updatedItem2.activeQuantity, 1);
    assert.equal(updatedItem2.status, "active");
    assert.equal((await Product.findById(p2._id)).stock, 14);

    // Repeat identical request with same Idempotency-Key -> zero duplicate refund / stock restore!
    const repeatSameKey = await apiJson(origin, `/orders/${walletOrder._id}/items/${item2._id}/cancel`, {
      method: "POST",
      user: customer,
      headers: { "Idempotency-Key": idempKey1 },
      body: { quantity: 1, reason: "Need only 1 Snake Plant" },
    });
    assert.equal(repeatSameKey.status, 200);
    assert.equal(repeatSameKey.data.idempotent, true);
    assert.equal(repeatSameKey.data.stockRestored, 0);
    assert.equal((await Product.findById(p2._id)).stock, 14);

    // Concurrent cancellations on item1 (different requests racing!) -> strictly one succeeds (200), one conflicts (409), stock restored once, wallet credited once
    const [raceA, raceB] = await Promise.all([
      apiJson(origin, `/orders/${walletOrder._id}/items/${item1._id}/cancel`, {
        method: "POST",
        user: customer,
        headers: { "Idempotency-Key": "race-a" },
        body: { reason: "Cancel Monstera A" },
      }),
      apiJson(origin, `/orders/${walletOrder._id}/items/${item1._id}/cancel`, {
        method: "POST",
        user: customer,
        headers: { "Idempotency-Key": "race-b" },
        body: { reason: "Cancel Monstera B" },
      }),
    ]);
    const raceStatuses = [raceA.status, raceB.status].sort((a, b) => a - b);
    assert.deepEqual(raceStatuses, [200, 409]);
    assert.equal((await Product.findById(p1._id)).stock, 20);

    // Cancel remaining unit of item2 (default full remaining qty since quantity omitted)
    const item2Final = await apiJson(origin, `/orders/${walletOrder._id}/items/${item2._id}/cancel`, {
      method: "POST",
      user: customer,
      headers: { "Idempotency-Key": "item2-remaining" },
      body: { reason: "Cancel second Snake Plant" },
    });
    assert.equal(item2Final.status, 200);
    assert.equal((await Product.findById(p2._id)).stock, 15);
    assert.equal(item2Final.data.order.status, "Confirmed"); // p3 is still active!

    // Cancel already-cancelled item -> 409
    const alreadyCancelled = await apiJson(origin, `/orders/${walletOrder._id}/items/${item1._id}/cancel`, {
      method: "POST",
      user: customer,
      headers: { "Idempotency-Key": "retry-after-cancelled" },
      body: {},
    });
    assert.equal(alreadyCancelled.status, 409);

    // Cancel FINAL remaining item (item3) -> Order transitions to Cancelled, Coupon restored, cumulative refund == paidTotal EXACTLY!
    const finalRes = await apiJson(origin, `/orders/${walletOrder._id}/items/${item3._id}/cancel`, {
      method: "POST",
      user: customer,
      headers: { "Idempotency-Key": "final-item3" },
      body: { reason: "Cancel last item" },
    });
    assert.equal(finalRes.status, 200);
    assert.equal(finalRes.data.orderCancelled, true);
    assert.equal(finalRes.data.order.status, "Cancelled");
    assert.equal(finalRes.data.order.total, 0);
    assert.equal(finalRes.data.order.walletRefundedTotal, paidTotal);
    assert.equal(finalRes.data.order.payment.status, "refunded");
    assert.equal((await Product.findById(p3._id)).stock, 10);

    // Wallet balance back to exact starting 5000!
    const walletAfterAllCancelled = await Wallet.findOne({ user: customer._id }).lean();
    assert.equal(walletAfterAllCancelled.balance, 5000);
    const updatedCoupon = await Coupon.findById(coupon._id).lean();
    assert.equal(updatedCoupon.usedCount, 0);

    // 2. UNPAID COD ORDER WITH SHIPPING -> 0 WALLET REFUND, STOCK RESTORED ONCE, SHIPPING REFUNDED RULE HANDLED CLEANLY
    await Cart.findOneAndUpdate(
      { user: customer._id },
      {
        $set: {
          items: [
            { product: p2._id, quantity: 1 }, // 300
            { product: p3._id, quantity: 1 }, // 200 => subtotal 500, shipping 99, tax 25, total 624
          ],
        },
      },
      { upsert: true }
    );
    const codPlace = await apiJson(origin, "/orders", {
      method: "POST",
      user: customer,
      body: { addressId: String(address._id), paymentMethod: "cod", checkoutKey: `cod-${randomUUID()}` },
    });
    assert.equal(codPlace.status, 201);
    const codOrder = codPlace.data.order;
    assert.equal(codOrder.payment.status, "unpaid");
    assert.equal(codOrder.shipping, 99);

    const codItem2 = codOrder.items.find((it) => String(it.product) === String(p2._id));
    const codCancelOne = await apiJson(origin, `/orders/${codOrder._id}/items/${codItem2._id}/cancel`, {
      method: "POST",
      user: customer,
      headers: { "Idempotency-Key": "cod-1" },
    });
    assert.equal(codCancelOne.status, 200);
    assert.equal(codCancelOne.data.refundedAmount, 0);
    assert.equal(codCancelOne.data.refundDestination, "none");
    // Shipping remains 99 until final active item is cancelled
    assert.equal(codCancelOne.data.order.shipping, 99);
    assert.equal(codCancelOne.data.order.status, "Confirmed");
    assert.equal((await Wallet.findOne({ user: customer._id }).lean()).balance, 5000);

    // Test shipping-state guard: Shipped orders cannot have items cancelled
    await Order.updateOne({ _id: codOrder._id }, { $set: { status: "Shipped" } });
    const codItem3 = codOrder.items.find((it) => String(it.product) === String(p3._id));
    const shippedBlocked = await apiJson(origin, `/orders/${codOrder._id}/items/${codItem3._id}/cancel`, {
      method: "POST",
      user: customer,
      headers: { "Idempotency-Key": "cod-shipped" },
    });
    assert.equal(shippedBlocked.status, 409);

    // Admin cancelling final item when Confirmed
    await Order.updateOne({ _id: codOrder._id }, { $set: { status: "Confirmed" } });
    const adminCancelCodFinal = await apiJson(origin, `/admin/orders/${codOrder._id}/items/${codItem3._id}/cancel`, {
      method: "POST",
      user: admin,
      headers: { "Idempotency-Key": "admin-cod-final" },
      body: { reason: "Admin stock outage" },
    });
    assert.equal(adminCancelCodFinal.status, 200);
    assert.equal(adminCancelCodFinal.data.orderCancelled, true);
    assert.equal(adminCancelCodFinal.data.order.status, "Cancelled");
    assert.equal(adminCancelCodFinal.data.order.payment.status, "void");
    assert.equal(adminCancelCodFinal.data.refundedAmount, 0);

    // 3. RAZORPAY PAID ORDER WITH SHIPPING + PARTIAL CANCEL -> WALLET REFUND, AND REMAINING ORDER CAN NEVER DOUBLE-REFUND MORE THAN REMAINING PAID AMOUNT
    // Direct creation of paid Razorpay order + verify gateway refundable cap & late payment reconciliation
    const prevRzpKeyId = process.env.RAZORPAY_KEY_ID;
    process.env.RAZORPAY_KEY_ID = "rzp_test_key";
    // Order: p2 (300) + p3 (200) => subtotal 500, shipping 99, tax 25, total 624
    const rzpPaidOrder = await Order.create({
      user: customer._id,
      checkoutKey: `rzp-paid-${randomUUID()}`,
      number: `GL-RZP-${Math.floor(Math.random() * 9000 + 1000)}`,
      address: {
        fullName: "Maya Botanist",
        phone: "9876543210",
        addressLine1: "42 Leaf Avenue",
        city: "Bengaluru",
        state: "Karnataka",
        postalCode: "560001",
        country: "India",
      },
      items: [
        { product: p2._id, name: p2.name, price: 300, unitAmount: 300, quantity: 1, image: p2.images[0] },
        { product: p3._id, name: p3.name, price: 200, unitAmount: 200, quantity: 1, image: p3.images[0] },
      ],
      originalSubtotal: 500,
      originalDiscount: 0,
      originalShipping: 99,
      originalTax: 25,
      originalTotal: 624,
      subtotal: 500,
      discount: 0,
      shipping: 99,
      tax: 25,
      total: 624,
      stockHeld: true,
      status: "Confirmed",
      payment: {
        method: "razorpay",
        status: "paid",
        gatewayOrderId: `order_paid${randomUUID().replaceAll("-", "")}`,
        gatewayPaymentId: `pay_paid${randomUUID().replaceAll("-", "")}`,
        paidAt: new Date(),
      },
    });
    await Product.updateOne({ _id: p2._id }, { $inc: { stock: -1 } });
    await Product.updateOne({ _id: p3._id }, { $inc: { stock: -1 } });

    const rzpItem2 = rzpPaidOrder.items[0];
    const rzpCancel1 = await apiJson(origin, `/orders/${rzpPaidOrder._id}/items/${rzpItem2._id}/cancel`, {
      method: "POST",
      user: customer,
      headers: { "Idempotency-Key": "rzp-item-1" },
    });
    assert.equal(rzpCancel1.status, 200);
    // Expected refund for 300 item without shipping = 300 + 15 GST = 315; remaining payable = 200 + 10 GST + 99 shipping = 309
    assert.equal(rzpCancel1.data.refundedAmount, 315);
    assert.equal(rzpCancel1.data.refundDestination, "wallet");
    assert.equal(rzpCancel1.data.order.total, 309);
    assert.equal((await Wallet.findOne({ user: customer._id }).lean()).balance, 5315);

    // Now test late Razorpay capture reconciliation on Pending order whose item was partially cancelled before capture!
    const oldRzpOrderId = `order_${randomUUID().replaceAll("-", "")}`;
    const lateOrder = await Order.create({
      user: customer._id,
      checkoutKey: `rzp-late-${randomUUID()}`,
      number: `GL-LATE-${Math.floor(Math.random() * 9000 + 1000)}`,
      address: {
        fullName: "Maya Botanist",
        phone: "9876543210",
        addressLine1: "42 Leaf Avenue",
        city: "Bengaluru",
        state: "Karnataka",
        postalCode: "560001",
        country: "India",
      },
      items: [
        { product: p2._id, name: p2.name, price: 300, unitAmount: 300, quantity: 1, image: p2.images[0] },
        { product: p3._id, name: p3.name, price: 200, unitAmount: 200, quantity: 1, image: p3.images[0] },
      ],
      originalSubtotal: 500,
      originalDiscount: 0,
      originalShipping: 99,
      originalTax: 25,
      originalTotal: 624,
      subtotal: 500,
      discount: 0,
      shipping: 99,
      tax: 25,
      total: 624,
      stockHeld: false,
      status: "Pending",
      payment: {
        method: "razorpay",
        status: "pending",
        gatewayOrderId: oldRzpOrderId,
      },
    });

    // Customer cancels p2 while Razorpay payment is Pending (unpaid!)
    const pendingItemCancel = await apiJson(origin, `/orders/${lateOrder._id}/items/${lateOrder.items[0]._id}/cancel`, {
      method: "POST",
      user: customer,
      headers: { "Idempotency-Key": "late-pending-cancel" },
    });
    assert.equal(pendingItemCancel.status, 200);
    assert.equal(pendingItemCancel.data.refundedAmount, 0);
    assert.equal(pendingItemCancel.data.stockRestored, 0); // stockHeld was false!
    assert.equal(pendingItemCancel.data.order.total, 309);
    const refreshedLate = await Order.findById(lateOrder._id).lean();
    assert.equal(refreshedLate.payment.gatewayOrderId, undefined);
    assert.ok(refreshedLate.payment.previousGatewayOrderIds.includes(oldRzpOrderId));

    // Customer or webhook settles the stale ₹624 gateway order later -> excess ₹315 is immediately credited to wallet & stock only deducted for remaining active p3!
    const latePayId = `pay_${randomUUID().replaceAll("-", "")}`;
    const webhookPayload = JSON.stringify({
      event: "payment.captured",
      payload: {
        payment: {
          entity: {
            id: latePayId,
            order_id: oldRzpOrderId,
            amount: 62400,
            currency: "INR",
            status: "captured",
          },
        },
      },
    });
    process.env.RAZORPAY_WEBHOOK_SECRET = "webhook-item-test-secret";
    const webhookSig = createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET)
      .update(webhookPayload)
      .digest("hex");
    const whRes = await fetch(`${origin}/razorpay/webhook`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-razorpay-signature": webhookSig,
      },
      body: webhookPayload,
    });
    assert.equal(whRes.status, 200);

    const lateAfterWh = await Order.findById(lateOrder._id).lean();
    assert.equal(lateAfterWh.status, "Confirmed");
    assert.equal(lateAfterWh.payment.status, "paid");
    assert.equal(lateAfterWh.walletRefundedTotal, 315);
    assert.equal(lateAfterWh.items[0].refundAmount, 315);
    assert.equal(lateAfterWh.items[0].refundDestination, "wallet");
    assert.equal(lateAfterWh.items[1].refundAmount, 0);
    const walletAfterLate = await Wallet.findOne({ user: customer._id }).lean();
    assert.equal(walletAfterLate.balance, 5630); // 5315 + 315 excess capture refund!

    // Webhook replay must NOT double-credit wallet!
    const whReplay = await fetch(`${origin}/razorpay/webhook`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-razorpay-signature": webhookSig,
      },
      body: webhookPayload,
    });
    assert.equal(whReplay.status, 200);
    assert.equal((await Wallet.findOne({ user: customer._id }).lean()).balance, 5630);

    // 4. Cancelling the remainder credits exactly ₹309 to the wallet after the first ₹315 credit.
    const walletBeforeRemainder = (await Wallet.findOne({ user: customer._id }).lean()).balance;
    const fetchBeforeRemainder = globalThis.fetch;
    let remainderGatewayCalls = 0;
    const gatewayRefundSpy = t.mock.method(globalThis, "fetch", (url, init) => {
      if (String(url) === `https://api.razorpay.com/v1/payments/${rzpPaidOrder.payment.gatewayPaymentId}/refund`) {
        remainderGatewayCalls++;
        return Promise.reject(new Error("Unexpected gateway refund for a wallet-credit cancellation"));
      }
      return fetchBeforeRemainder(url, init);
    });
    try {
      const cancelRemainder = () => apiJson(origin, `/orders/${rzpPaidOrder._id}/cancel`, {
        method: "POST",
        user: customer,
        body: { reason: "Cancel remainder" },
      });
      const cancellationResponses = await Promise.all([cancelRemainder(), cancelRemainder()]);
      assert.ok(cancellationResponses.every((response) => response.status === 200));
      assert.equal(remainderGatewayCalls, 0);

      const cancelledOrder = await Order.findById(rzpPaidOrder._id).lean();
      assert.equal(cancelledOrder.status, "Cancelled");
      assert.equal(cancelledOrder.payment.refundStatus, "processed");
      assert.equal(cancelledOrder.payment.status, "refunded");
      assert.equal(cancelledOrder.payment.refundedAmount || 0, 0);
      assert.equal(cancelledOrder.walletRefundedTotal, 624);
      assert.equal(cancelledOrder.refundedAmount, 624);
      assert.deepEqual(
        cancelledOrder.refundLedger.map(({ kind, amount, destination }) => [kind, amount, destination]),
        [["item_cancel", 315, "wallet"], ["order_cancel", 309, "wallet"]]
      );
      const wallet = await Wallet.findOne({ user: customer._id }).lean();
      assert.equal(wallet.balance, walletBeforeRemainder + 309);
      const credits = wallet.transactions.filter((entry) => entry.orderId?.equals(cancelledOrder._id));
      assert.deepEqual(credits.map(({ amount }) => amount), [309, 315]);
      assert.ok(cancelledOrder.refundLedger[1].walletTransactionId.equals(credits[0]._id));
      const cancelledPdf = await buildInvoicePdfBuffer(cancelledOrder);
      assert.equal(cancelledPdf.subarray(0, 4).toString(), "%PDF");
    } finally {
      gatewayRefundSpy.mock.restore();
    }

    // 5. Verify final active item cancel on Pending Razorpay order moves gatewayOrderId -> previousGatewayOrders
    // and late webhook capture triggers full ₹624 refund rather than dropping the webhook!
    const finalPendingRzpOrderId = `order_${randomUUID().replaceAll("-", "")}`;
    const finalPendingOrder = await Order.create({
      user: customer._id,
      checkoutKey: `rzp-final-pend-${randomUUID()}`,
      number: `GL-FPEND-${Math.floor(Math.random() * 9000 + 1000)}`,
      address: {
        fullName: "Maya Botanist",
        phone: "9876543210",
        addressLine1: "42 Leaf Avenue",
        city: "Bengaluru",
        state: "Karnataka",
        postalCode: "560001",
        country: "India",
      },
      items: [{ product: p3._id, name: p3.name, price: 525, unitAmount: 525, quantity: 1, image: p3.images[0] }],
      originalSubtotal: 525,
      originalDiscount: 0,
      originalShipping: 99,
      originalTax: 0,
      originalTotal: 624,
      subtotal: 525,
      discount: 0,
      shipping: 99,
      tax: 0,
      total: 624,
      stockHeld: false,
      status: "Pending",
      payment: {
        method: "razorpay",
        status: "pending",
        gatewayOrderId: finalPendingRzpOrderId,
      },
    });

    // Admin cannot call customer item cancel endpoint (enforced inside orderCancellationService)
    const adminOnCustRoute = await apiJson(
      origin,
      `/orders/${finalPendingOrder._id}/items/${finalPendingOrder.items[0]._id}/cancel`,
      { method: "POST", user: admin }
    );
    assert.equal(adminOnCustRoute.status, 403);

    const cancelFinalRes = await apiJson(
      origin,
      `/orders/${finalPendingOrder._id}/items/${finalPendingOrder.items[0]._id}/cancel`,
      { method: "POST", user: customer, headers: { "Idempotency-Key": "final-pend-cancel" } }
    );
    assert.equal(cancelFinalRes.status, 200);
    assert.equal(cancelFinalRes.data.orderCancelled, true);
    assert.equal(cancelFinalRes.data.order.status, "Cancelled");
    assert.equal(cancelFinalRes.data.order.total, 0);

    const afterFinalPendDoc = await Order.findById(finalPendingOrder._id).lean();
    assert.equal(afterFinalPendDoc.payment.gatewayOrderId, undefined);
    assert.ok(afterFinalPendDoc.payment.previousGatewayOrderIds.includes(finalPendingRzpOrderId));
    assert.equal(afterFinalPendDoc.payment.previousGatewayOrders[0].amountPaise, 62400);

    let lateFinalRefundPaise = null;
    const lateFinalPayId = `pay_${randomUUID().replaceAll("-", "")}`;
    const prevFetchFinal = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      if (String(url).includes("api.razorpay.com/v1/payments/") && String(url).endsWith("/refund")) {
        const parsedBody = JSON.parse(init.body);
        const paymentIdMatch = String(url).match(/\/payments\/([^/]+)\/refund$/);
        lateFinalRefundPaise = parsedBody.amount;
        return new Response(
          JSON.stringify({
            id: "rfnd_latefinal1",
            payment_id: paymentIdMatch?.[1] || lateFinalPayId,
            status: "processed",
            amount: parsedBody.amount,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return prevFetchFinal(url, init);
    };
    try {
      const lateFinalWhPayload = JSON.stringify({
        event: "payment.captured",
        payload: {
          payment: {
            entity: {
              id: lateFinalPayId,
              order_id: finalPendingRzpOrderId,
              amount: 62400,
              currency: "INR",
              status: "captured",
            },
          },
        },
      });
      const lateFinalSig = createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET)
        .update(lateFinalWhPayload)
        .digest("hex");
      const lateFinalWhRes = await fetch(`${origin}/razorpay/webhook`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-razorpay-signature": lateFinalSig },
        body: lateFinalWhPayload,
      });
      assert.equal(lateFinalWhRes.status, 200);
      assert.equal(lateFinalRefundPaise, 62400);
      const settledLateFinal = await Order.findById(finalPendingOrder._id).lean();
      assert.equal(settledLateFinal.status, "Cancelled");
      assert.equal(settledLateFinal.total, 0);
      assert.equal(settledLateFinal.payment.status, "refunded");
      assert.equal(settledLateFinal.payment.refundedAmount, 624);
    } finally {
      globalThis.fetch = prevFetchFinal;
    }

    // 6. Verify second Razorpay order after partial cancel -> cancelled -> late capture of reduced 30900 amount matches!
    const retryStepOrderId = `order_${randomUUID().replaceAll("-", "")}`;
    const retryStepOrder = await Order.create({
      user: customer._id,
      checkoutKey: `rzp-retry-step-${randomUUID()}`,
      number: `GL-RSTEP-${Math.floor(Math.random() * 9000 + 1000)}`,
      address: {
        fullName: "Maya Botanist",
        phone: "9876543210",
        addressLine1: "42 Leaf Avenue",
        city: "Bengaluru",
        state: "Karnataka",
        postalCode: "560001",
        country: "India",
      },
      items: [
        { product: p2._id, name: p2.name, price: 300, unitAmount: 300, quantity: 1, status: "cancelled", cancelledQuantity: 1, image: p2.images[0] },
        { product: p3._id, name: p3.name, price: 200, unitAmount: 200, quantity: 1, image: p3.images[0] },
      ],
      originalSubtotal: 500,
      originalDiscount: 0,
      originalShipping: 99,
      originalTax: 25,
      originalTotal: 624,
      subtotal: 200,
      discount: 0,
      shipping: 99,
      tax: 10,
      total: 309,
      stockHeld: false,
      status: "Pending",
      payment: {
        method: "razorpay",
        status: "pending",
        gatewayOrderId: retryStepOrderId,
        previousGatewayOrderIds: [`order_${randomUUID().replaceAll("-", "")}`],
      },
    });
    const cancelRetryStep = await apiJson(
      origin,
      `/orders/${retryStepOrder._id}/items/${retryStepOrder.items[1]._id}/cancel`,
      { method: "POST", user: customer, headers: { "Idempotency-Key": "retry-step-final" } }
    );
    assert.equal(cancelRetryStep.status, 200);
    assert.equal(cancelRetryStep.data.orderCancelled, true);

    let retryStepRefundPaise = null;
    const retryStepPayId = `pay_${randomUUID().replaceAll("-", "")}`;
    const prevFetchRetryStep = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      if (String(url).includes("api.razorpay.com/v1/payments/") && String(url).endsWith("/refund")) {
        const parsedBody = JSON.parse(init.body);
        const paymentIdMatch = String(url).match(/\/payments\/([^/]+)\/refund$/);
        retryStepRefundPaise = parsedBody.amount;
        return new Response(
          JSON.stringify({
            id: "rfnd_retrystep1",
            payment_id: paymentIdMatch?.[1] || retryStepPayId,
            status: "processed",
            amount: parsedBody.amount,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return prevFetchRetryStep(url, init);
    };
    try {
      const retryWhPayload = JSON.stringify({
        event: "payment.captured",
        payload: {
          payment: {
            entity: {
              id: retryStepPayId,
              order_id: retryStepOrderId,
              amount: 30900,
              currency: "INR",
              status: "captured",
            },
          },
        },
      });
      const retryWhSig = createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET)
        .update(retryWhPayload)
        .digest("hex");
      const retryWhRes = await fetch(`${origin}/razorpay/webhook`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-razorpay-signature": retryWhSig },
        body: retryWhPayload,
      });
      assert.equal(retryWhRes.status, 200);
      assert.equal(retryStepRefundPaise, 30900);
    } finally {
      globalThis.fetch = prevFetchRetryStep;
    }

    // 7. Regression test: Pre-payment item cancel (unpaid) -> Retry Payment (reduced capturedAmount) -> Final item cancel
    // Scenario: Unpaid Pending Razorpay order (₹300 + ₹300 + ₹40 shipping = ₹640 originalTotal),
    // cancel Item 1 while unpaid (refundedAmount = 0, total = ₹340), pay ₹340 via Retry Payment (capturedAmount = 340),
    // then cancel Item 2 (final active item) -> wallet refund MUST be strictly ₹340, NEVER ₹640!
    const preCancelRzpOrigId = `order_${randomUUID().replaceAll("-", "")}`;
    const preCancelRzpRetryId = `order_${randomUUID().replaceAll("-", "")}`;
    const preCancelRetryPayId = `pay_${randomUUID().replaceAll("-", "")}`;
    const preCancelRetryOrder = await Order.create({
      user: customer._id,
      checkoutKey: `rzp-precancel-retry-${randomUUID()}`,
      number: `GL-PRE-${Math.floor(Math.random() * 9000 + 1000)}`,
      address: {
        fullName: "Maya Botanist",
        phone: "9876543210",
        addressLine1: "42 Leaf Avenue",
        city: "Bengaluru",
        state: "Karnataka",
        postalCode: "560001",
        country: "India",
      },
      items: [
        { product: p2._id, name: p2.name, price: 300, unitAmount: 300, quantity: 1, image: p2.images[0] },
        { product: p3._id, name: p3.name, price: 300, unitAmount: 300, quantity: 1, image: p3.images[0] },
      ],
      originalSubtotal: 600,
      originalDiscount: 0,
      originalShipping: 40,
      originalTax: 0,
      originalTotal: 640,
      subtotal: 600,
      discount: 0,
      shipping: 40,
      tax: 0,
      total: 640,
      stockHeld: false,
      status: "Pending",
      payment: {
        method: "razorpay",
        status: "pending",
        gatewayOrderId: preCancelRzpOrigId,
      },
    });

    const unpaidItem1Cancel = await apiJson(
      origin,
      `/orders/${preCancelRetryOrder._id}/items/${preCancelRetryOrder.items[0]._id}/cancel`,
      { method: "POST", user: customer, headers: { "Idempotency-Key": "pre-cancel-1" } }
    );
    assert.equal(unpaidItem1Cancel.status, 200);
    assert.equal(unpaidItem1Cancel.data.refundedAmount, 0);
    assert.equal(unpaidItem1Cancel.data.order.total, 340);
    assert.equal(unpaidItem1Cancel.data.order.originalTotal, 640);

    const walletBeforeRetry = (await Wallet.findOne({ user: customer._id }).lean()).balance;

    const prevFetchRetryPay = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      const sUrl = String(url);
      if (sUrl === `https://api.razorpay.com/v1/orders/${preCancelRzpOrigId}/payments`) {
        return new Response(JSON.stringify({ items: [] }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (sUrl === "https://api.razorpay.com/v1/orders") {
        const body = JSON.parse(init.body);
        assert.equal(body.amount, 34000);
        return new Response(
          JSON.stringify({ id: preCancelRzpRetryId, amount: 34000, currency: "INR" }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (sUrl === `https://api.razorpay.com/v1/payments/${preCancelRetryPayId}`) {
        return new Response(
          JSON.stringify({
            id: preCancelRetryPayId,
            order_id: preCancelRzpRetryId,
            amount: 34000,
            currency: "INR",
            status: "captured",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return prevFetchRetryPay(url, init);
    };
    try {
      const retryInit = await apiJson(origin, `/orders/${preCancelRetryOrder._id}/retry-payment`, {
        method: "POST",
        user: customer,
      });
      assert.equal(retryInit.status, 200);
      assert.equal(retryInit.data.razorpay.orderId, preCancelRzpRetryId);
      assert.equal(retryInit.data.razorpay.amount, 34000);

      const verifySig = createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
        .update(`${preCancelRzpRetryId}|${preCancelRetryPayId}`)
        .digest("hex");
      const verifyRetry = await apiJson(origin, `/orders/${preCancelRetryOrder._id}/verify-payment`, {
        method: "POST",
        user: customer,
        body: {
          razorpay_order_id: preCancelRzpRetryId,
          razorpay_payment_id: preCancelRetryPayId,
          razorpay_signature: verifySig,
        },
      });
      assert.equal(verifyRetry.status, 200);
      assert.equal(verifyRetry.data.order.status, "Confirmed");
      assert.equal(verifyRetry.data.order.payment.status, "paid");
      assert.equal(verifyRetry.data.order.payment.capturedAmount, 340);
      assert.equal(verifyRetry.data.order.originalTotal, 640);
      assert.equal(verifyRetry.data.order.total, 340);
    } finally {
      globalThis.fetch = prevFetchRetryPay;
    }

    // Cancel final active item (Item 2) -> must refund ONLY ₹340 (capturedAmount), NEVER ₹640!
    const finalAfterRetryCancel = await apiJson(
      origin,
      `/orders/${preCancelRetryOrder._id}/items/${preCancelRetryOrder.items[1]._id}/cancel`,
      { method: "POST", user: customer, headers: { "Idempotency-Key": "pre-cancel-final-2" } }
    );
    assert.equal(finalAfterRetryCancel.status, 200);
    assert.equal(finalAfterRetryCancel.data.orderCancelled, true);
    assert.equal(finalAfterRetryCancel.data.refundedAmount, 340);
    assert.equal(finalAfterRetryCancel.data.refundDestination, "wallet");
    assert.equal(finalAfterRetryCancel.data.order.status, "Cancelled");
    assert.equal(finalAfterRetryCancel.data.order.total, 0);
    assert.equal(finalAfterRetryCancel.data.order.walletRefundedTotal, 340);
    assert.equal(finalAfterRetryCancel.data.order.refundedAmount, 340);
    assert.equal(finalAfterRetryCancel.data.order.payment.status, "refunded");
    const walletAfterRetryCancel = (await Wallet.findOne({ user: customer._id }).lean()).balance;
    assert.equal(walletAfterRetryCancel, Number((walletBeforeRetry + 340).toFixed(2)));

    // 8. Multi-item pre-payment cancel + retry payment + partial post-payment cancel + final post-payment cancel
    // 3 items: ₹300 + ₹200 + ₹100 + ₹40 shipping = ₹640 originalTotal.
    // Pre-cancel ₹300 -> pay ₹340 via Retry Payment -> partial cancel ₹200 -> final cancel ₹140.
    // Total wallet refund across partial + final MUST equal ₹340!
    const multiOrigRzpId = `order_${randomUUID().replaceAll("-", "")}`;
    const multiRetryRzpId = `order_${randomUUID().replaceAll("-", "")}`;
    const multiRetryPayId = `pay_${randomUUID().replaceAll("-", "")}`;
    const multiOrder = await Order.create({
      user: customer._id,
      checkoutKey: `rzp-multi-precancel-${randomUUID()}`,
      number: `GL-MULTI-${Math.floor(Math.random() * 9000 + 1000)}`,
      address: {
        fullName: "Maya Botanist",
        phone: "9876543210",
        addressLine1: "42 Leaf Avenue",
        city: "Bengaluru",
        state: "Karnataka",
        postalCode: "560001",
        country: "India",
      },
      items: [
        { product: p1._id, name: p1.name, price: 300, unitAmount: 300, quantity: 1, image: p1.images[0] },
        { product: p2._id, name: p2.name, price: 200, unitAmount: 200, quantity: 1, image: p2.images[0] },
        { product: p3._id, name: p3.name, price: 100, unitAmount: 100, quantity: 1, image: p3.images[0] },
      ],
      originalSubtotal: 600,
      originalDiscount: 0,
      originalShipping: 40,
      originalTax: 0,
      originalTotal: 640,
      subtotal: 600,
      discount: 0,
      shipping: 40,
      tax: 0,
      total: 640,
      stockHeld: false,
      status: "Pending",
      payment: {
        method: "razorpay",
        status: "pending",
        gatewayOrderId: multiOrigRzpId,
      },
    });

    const multiPreCancel = await apiJson(
      origin,
      `/orders/${multiOrder._id}/items/${multiOrder.items[0]._id}/cancel`,
      { method: "POST", user: customer, headers: { "Idempotency-Key": "multi-pre-1" } }
    );
    assert.equal(multiPreCancel.status, 200);
    assert.equal(multiPreCancel.data.refundedAmount, 0);
    assert.equal(multiPreCancel.data.order.total, 340);

    const prevFetchMulti = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      const sUrl = String(url);
      if (sUrl === `https://api.razorpay.com/v1/orders/${multiOrigRzpId}/payments`) {
        return new Response(JSON.stringify({ items: [] }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (sUrl === "https://api.razorpay.com/v1/orders") {
        const body = JSON.parse(init.body);
        assert.equal(body.amount, 34000);
        return new Response(
          JSON.stringify({ id: multiRetryRzpId, amount: 34000, currency: "INR" }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (sUrl === `https://api.razorpay.com/v1/payments/${multiRetryPayId}`) {
        return new Response(
          JSON.stringify({
            id: multiRetryPayId,
            order_id: multiRetryRzpId,
            amount: 34000,
            currency: "INR",
            status: "captured",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return prevFetchMulti(url, init);
    };
    try {
      const multiRetryInit = await apiJson(origin, `/orders/${multiOrder._id}/retry-payment`, {
        method: "POST",
        user: customer,
      });
      assert.equal(multiRetryInit.status, 200);
      assert.equal(multiRetryInit.data.razorpay.orderId, multiRetryRzpId);

      const multiSig = createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
        .update(`${multiRetryRzpId}|${multiRetryPayId}`)
        .digest("hex");
      const multiVerify = await apiJson(origin, `/orders/${multiOrder._id}/verify-payment`, {
        method: "POST",
        user: customer,
        body: {
          razorpay_order_id: multiRetryRzpId,
          razorpay_payment_id: multiRetryPayId,
          razorpay_signature: multiSig,
        },
      });
      assert.equal(multiVerify.status, 200);
      assert.equal(multiVerify.data.order.payment.capturedAmount, 340);
    } finally {
      globalThis.fetch = prevFetchMulti;
    }

    const walletBeforeMultiCancels = (await Wallet.findOne({ user: customer._id }).lean()).balance;

    const multiPartialCancel = await apiJson(
      origin,
      `/orders/${multiOrder._id}/items/${multiOrder.items[1]._id}/cancel`,
      { method: "POST", user: customer, headers: { "Idempotency-Key": "multi-post-2" } }
    );
    assert.equal(multiPartialCancel.status, 200);
    assert.equal(multiPartialCancel.data.orderCancelled, false);
    assert.equal(multiPartialCancel.data.refundedAmount, 200);
    assert.equal(multiPartialCancel.data.order.total, 140);

    const multiFinalCancel = await apiJson(
      origin,
      `/orders/${multiOrder._id}/items/${multiOrder.items[2]._id}/cancel`,
      { method: "POST", user: customer, headers: { "Idempotency-Key": "multi-post-3" } }
    );
    assert.equal(multiFinalCancel.status, 200);
    assert.equal(multiFinalCancel.data.orderCancelled, true);
    assert.equal(multiFinalCancel.data.refundedAmount, 140);
    assert.equal(multiFinalCancel.data.order.status, "Cancelled");
    assert.equal(multiFinalCancel.data.order.total, 0);
    assert.equal(multiFinalCancel.data.order.walletRefundedTotal, 340);
    assert.equal(multiFinalCancel.data.order.refundedAmount, 340);
    assert.equal(
      (await Wallet.findOne({ user: customer._id }).lean()).balance,
      Number((walletBeforeMultiCancels + 340).toFixed(2))
    );

    // 9. A pre-shipping cancellation (₹315) and approved return (₹309) both credit the wallet.
    const mixedRetPayId = `pay_${randomUUID().replaceAll("-", "")}`;
    const mixedRetRzpId = `order_${randomUUID().replaceAll("-", "")}`;
    const mixedRetOrder = await Order.create({
      user: customer._id,
      checkoutKey: `rzp-mixed-ret-${randomUUID()}`,
      number: `GL-MIXRET-${Math.floor(Math.random() * 9000 + 1000)}`,
      address: {
        fullName: "Maya Botanist",
        phone: "9876543210",
        addressLine1: "42 Leaf Avenue",
        city: "Bengaluru",
        state: "Karnataka",
        postalCode: "560001",
        country: "India",
      },
      items: [
        { product: p1._id, name: p1.name, price: 315, unitAmount: 315, quantity: 1, image: p1.images[0] },
        { product: p2._id, name: p2.name, price: 309, unitAmount: 309, quantity: 1, image: p2.images[0] },
      ],
      originalSubtotal: 624,
      originalDiscount: 0,
      originalShipping: 0,
      originalTax: 0,
      originalTotal: 624,
      subtotal: 624,
      discount: 0,
      shipping: 0,
      tax: 0,
      total: 624,
      stockHeld: true,
      status: "Confirmed",
      payment: {
        method: "razorpay",
        status: "paid",
        capturedAmount: 624,
        gatewayOrderId: mixedRetRzpId,
        gatewayPaymentId: mixedRetPayId,
      },
    });

    const walletBeforeMixedRet = (await Wallet.findOne({ user: customer._id }).lean()).balance;
    const mixedCancelItemRes = await apiJson(
      origin,
      `/orders/${mixedRetOrder._id}/items/${mixedRetOrder.items[0]._id}/cancel`,
      { method: "POST", user: customer, headers: { "Idempotency-Key": "mixed-ret-item0" } }
    );
    assert.equal(mixedCancelItemRes.status, 200);
    assert.equal(mixedCancelItemRes.data.refundedAmount, 315);
    assert.equal(mixedCancelItemRes.data.refundDestination, "wallet");
    assert.equal(mixedCancelItemRes.data.order.total, 309);
    assert.equal(
      (await Wallet.findOne({ user: customer._id }).lean()).balance,
      Number((walletBeforeMixedRet + 315).toFixed(2))
    );

    for (const nextStatus of ["Shipped", "Out for Delivery", "Delivered"]) {
      const advRes = await apiJson(origin, `/admin/orders/${mixedRetOrder._id}/status`, {
        method: "PATCH",
        user: admin,
        body: { status: nextStatus },
      });
      assert.equal(advRes.status, 200);
    }

    const reqReturnRes = await apiJson(origin, `/orders/${mixedRetOrder._id}/return`, {
      method: "POST",
      user: customer,
      body: {
        reason: "Leaves damaged during transit",
        items: [{ itemIndex: 1, quantity: 1 }],
      },
    });
    assert.equal(reqReturnRes.status, 200);

    let mixedReturnRefundPaise = null;
    const prevFetchMixedRet = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      if (String(url).includes(`api.razorpay.com/v1/payments/${mixedRetPayId}/refund`)) {
        const parsedBody = JSON.parse(init.body);
        mixedReturnRefundPaise = parsedBody.amount;
        return new Response(
          JSON.stringify({
            id: "rfnd_mixedret1",
            payment_id: mixedRetPayId,
            status: "processed",
            amount: parsedBody.amount,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return prevFetchMixedRet(url, init);
    };
    try {
      const approveReturnRes = await apiJson(origin, `/admin/orders/${mixedRetOrder._id}/return`, {
        method: "PATCH",
        user: admin,
        body: { decision: "approved", adminNote: "Verified transit damage" },
      });
      assert.equal(approveReturnRes.status, 200);
      assert.equal(mixedReturnRefundPaise, null);
      assert.equal(approveReturnRes.data.order.returnRequest.refundDestination, "wallet");
      assert.equal(approveReturnRes.data.order.returnRequest.refundStatus, "processed");
    } finally {
      globalThis.fetch = prevFetchMixedRet;
    }

    assert.equal(
      (await Wallet.findOne({ user: customer._id }).lean()).balance,
      Number((walletBeforeMixedRet + 624).toFixed(2))
    );

    const mixedRetFinal = await Order.findById(mixedRetOrder._id).lean();
    assert.equal(mixedRetFinal.status, "Returned");
    assert.equal(mixedRetFinal.walletRefundedTotal, 624);
    assert.equal(mixedRetFinal.payment.refundedAmount || 0, 0);
    assert.equal(mixedRetFinal.payment.refundStatus, "processed");
    assert.equal(mixedRetFinal.payment.status, "refunded");
    assert.equal(mixedRetFinal.refundedAmount, 624);

    const mixedRetGetRes = await apiJson(origin, `/orders/${mixedRetOrder._id}`, {
      user: customer,
    });
    assert.equal(mixedRetGetRes.status, 200);
    assert.equal(mixedRetGetRes.data.order.walletRefundedTotal, 624);
    assert.equal(mixedRetGetRes.data.order.payment.refundedAmount || 0, 0);
    assert.equal(mixedRetGetRes.data.order.refundedAmount, 624);

    const mixedRetPdf = await buildInvoicePdfBuffer(mixedRetFinal);
    assert.equal(mixedRetPdf.subarray(0, 4).toString(), "%PDF");

    // Older orders store no line IDs. The read endpoints agree, and a successful cancel saves those IDs.
    const { address: orderAddress } = lateOrder.toObject();
    const originalLegacyLines = [
      { product: p2._id, name: p2.name, unitAmount: 3, quantity: 3 },
      { product: p2._id, name: p2.name, unitAmount: 3, quantity: 1 },
    ];
    const legacyOrderId = (await Order.collection.insertOne({
      user: customer._id, checkoutKey: "legacy-line-ids", number: "GL-LEGACY-LINES",
      address: orderAddress, items: originalLegacyLines, subtotal: 12, discount: 0, tax: 0, shipping: 0,
      total: 12, status: "Confirmed", stockHeld: true, payment: { method: "wallet", status: "paid" },
      createdAt: new Date(),
    })).insertedId;
    const legacyCustomer = await apiJson(origin, `/orders/${legacyOrderId}`, { user: customer });
    const legacyAdmin = await apiJson(origin, `/admin/orders/${legacyOrderId}`, { user: admin });
    const legacyIds = legacyCustomer.data.order.items.map((item) => item._id);
    assert.deepEqual(legacyAdmin.data.order.items.map((item) => item._id), legacyIds);
    assert.equal(new Set(legacyIds).size, 2);
    assert.equal((await Order.collection.findOne({ _id: legacyOrderId })).items[0]._id, undefined);

    const adminPath = `/admin/orders/${legacyOrderId}/items/${legacyIds[0]}/cancel`;
    const adminOneUnit = {
      method: "POST", user: admin, headers: { "Idempotency-Key": "admin-item-cancel:0:1" },
      body: { quantity: 1, expectedCancelledQuantity: 0 },
    };
    const beforeLegacyWallet = (await Wallet.findOne({ user: customer._id }).lean()).balance;
    const beforeLegacyStock = (await Product.findById(p2._id)).stock;
    assert.equal((await apiJson(origin, adminPath, adminOneUnit)).status, 200);
    assert.equal((await apiJson(origin, adminPath, adminOneUnit)).data.idempotent, true);
    const staleAdmin = await apiJson(origin, adminPath, {
      ...adminOneUnit, headers: { "Idempotency-Key": "second-admin-stale-intent" },
    });
    assert.equal(staleAdmin.status, 409);
    const savedLegacy = await Order.collection.findOne({ _id: legacyOrderId });
    assert.deepEqual(savedLegacy.items.map((item) => String(item._id)), legacyIds);
    assert.equal(savedLegacy.items[0].cancelledQuantity, 1);
    assert.equal(savedLegacy.items[1].cancelledQuantity, undefined);
    assert.equal((await Product.findById(p2._id)).stock, beforeLegacyStock + 1);
    assert.equal((await Wallet.findOne({ user: customer._id }).lean()).balance, beforeLegacyWallet + 3);

    const walletWrite = t.mock.method(Wallet, "findOneAndUpdate", async () => {
      throw new Error("Simulated wallet write failure");
    });
    try {
      const interruptedCancellation = await apiJson(origin, adminPath, {
        ...adminOneUnit, headers: { "Idempotency-Key": "admin-item-cancel:1:1" },
        body: { quantity: 1, expectedCancelledQuantity: 1 },
      });
      assert.equal(interruptedCancellation.status, 500);
    } finally {
      walletWrite.mock.restore();
    }
    assert.equal((await Order.findById(legacyOrderId)).items[0].cancelledQuantity, 1);
    assert.equal((await Product.findById(p2._id)).stock, beforeLegacyStock + 1);
    assert.equal((await Wallet.findOne({ user: customer._id }).lean()).balance, beforeLegacyWallet + 3);

    const fulfillmentRace = await Order.create({
      user: customer._id, checkoutKey: "fulfillment-race", number: "GL-FULFILLMENT-RACE",
      address: orderAddress, items: [{ ...originalLegacyLines[0], quantity: 1 }], subtotal: 3,
      discount: 0, tax: 0, shipping: 0, total: 3, status: "Confirmed", stockHeld: true,
      payment: { method: "wallet", status: "paid" },
    });
    const stockBeforeRace = (await Product.findById(p2._id)).stock;
    const raceResponses = await Promise.all([
      apiJson(origin, `/orders/${fulfillmentRace._id}/items/${fulfillmentRace.items[0]._id}/cancel`, {
        method: "POST", user: customer,
      }),
      apiJson(origin, `/admin/orders/${fulfillmentRace._id}/status`, {
        method: "PATCH", user: admin, body: { status: "Shipped" },
      }),
    ]);
    assert.deepEqual(raceResponses.map((response) => response.status).sort(), [200, 409]);
    const finalRaceOrder = await Order.findById(fulfillmentRace._id);
    assert.ok(["Shipped", "Cancelled"].includes(finalRaceOrder.status));
    const cancelledInRace = finalRaceOrder.status === "Cancelled";
    assert.equal((await Product.findById(p2._id)).stock, stockBeforeRace + (cancelledInRace ? 1 : 0));
    assert.equal(finalRaceOrder.walletRefundedTotal, cancelledInRace ? 3 : 0);

    // If an order cancellation happens while the gateway order is being created, archive that old amount.
    const raceOrder = await Order.create({
      user: customer._id, checkoutKey: "gateway-initialization-race", number: "GL-GATEWAY-INIT-RACE",
      address: orderAddress, items: originalLegacyLines, subtotal: 12, discount: 0, tax: 0, shipping: 0,
      originalSubtotal: 12, originalDiscount: 0, originalTax: 0, originalShipping: 0, originalTotal: 12,
      total: 12, status: "Pending", payment: { method: "razorpay", status: "pending" },
    });
    const oldGateway = "order_gatewayinitold";
    const replacementGateway = "order_gatewayinitreplacement";
    const creationStarted = Promise.withResolvers();
    const completeCreation = Promise.withResolvers();
    const prevFetchForRace = globalThis.fetch;
    let gatewayOrdersCreated = 0;
    globalThis.fetch = async (url, init) => {
      if (String(url) !== "https://api.razorpay.com/v1/orders") return prevFetchForRace(url, init);
      const { amount } = JSON.parse(init.body);
      gatewayOrdersCreated += 1;
      if (gatewayOrdersCreated === 1) {
        creationStarted.resolve(amount);
        await completeCreation.promise;
        return Response.json({ id: oldGateway, amount, currency: "INR" });
      }
      return Response.json({ id: replacementGateway, amount, currency: "INR" });
    };
    try {
      const firstCreation = ensureGatewayOrderOnPendingOrder(raceOrder);
      assert.equal(await creationStarted.promise, 1200);
      const concurrentCancel = await apiJson(origin, `/orders/${raceOrder._id}/items/${raceOrder.items[0]._id}/cancel`, {
        method: "POST", user: customer, body: { quantity: 1 },
      });
      assert.equal(concurrentCancel.status, 200);
      completeCreation.resolve();
      assert.equal((await firstCreation).razorpay, null);
      const updatedRaceOrder = await Order.findById(raceOrder._id);
      assert.equal(updatedRaceOrder.payment.gatewayOrderId, undefined);
      assert.equal(updatedRaceOrder.payment.previousGatewayOrders[0].gatewayOrderId, oldGateway);
      assert.equal(updatedRaceOrder.payment.previousGatewayOrders[0].amountPaise, 1200);
      const replacement = await ensureGatewayOrderOnPendingOrder(updatedRaceOrder);
      assert.equal(replacement.razorpay.orderId, replacementGateway);
      assert.equal(replacement.razorpay.amount, 900);
    } finally {
      completeCreation.resolve();
      globalThis.fetch = prevFetchForRace;
    }

    assert.equal((await deliverCapturedPayment(origin, {
      paymentId: "pay_gatewayinitprimary", gatewayOrderId: replacementGateway, amount: 900,
    })).status, 200);
    const beforeAdditional = (await Wallet.findOne({ user: customer._id }).lean()).balance;
    const beforeAdditionalStock = (await Product.findById(p2._id)).stock;
    const duplicateCapture = { paymentId: "pay_gatewayinitadditional", gatewayOrderId: oldGateway, amount: 1200 };
    const providerRefunds = new Map();
    const providerAttempts = [];
    const prevFetchAdditional = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      if (String(url) === `https://api.razorpay.com/v1/payments/${duplicateCapture.paymentId}/refund`) {
        const { amount, notes } = JSON.parse(init.body);
        const key = init.headers["X-Refund-Idempotency"];
        assert.match(key, /^[a-z0-9_-]{10,}$/i);
        providerAttempts.push(key);
        if (!providerRefunds.has(key)) {
          providerRefunds.set(key, {
            id: `rfnd_additional${providerRefunds.size}`, status: providerRefunds.size === 0 ? "pending" : "processed",
            payment_id: duplicateCapture.paymentId, amount, notes,
          });
        }
        if (providerAttempts.length === 1) throw new Error("Provider accepted the refund but the response was lost");
        return Response.json(providerRefunds.get(key));
      }
      const providerRefund = [...providerRefunds.values()].find((refund) =>
        String(url) === `https://api.razorpay.com/v1/refunds/${refund.id}`
      );
      return providerRefund ? Response.json(providerRefund) : prevFetchAdditional(url, init);
    };
    try {
      const interrupted = await deliverCapturedPayment(origin, duplicateCapture);
      assert.equal(interrupted.status, 502);
      const pending = await Order.findById(raceOrder._id).lean();
      assert.equal(pending.refundLedger.find((entry) => entry.kind === "duplicate_capture").gatewayRefundStatus, "pending");
      const replayedCaptures = await Promise.all([
        deliverCapturedPayment(origin, duplicateCapture), deliverCapturedPayment(origin, duplicateCapture),
      ]);
      assert.ok(replayedCaptures.every((response) => response.ok));
      assert.equal(providerRefunds.size, 1);
      assert.ok(providerAttempts.every((key) => key === providerAttempts[0]));

      const firstProviderRefund = providerRefunds.get(providerAttempts[0]);
      firstProviderRefund.status = "failed";
      assert.equal((await deliverGatewayEvent(origin, "refund.failed", { refund: { entity: firstProviderRefund } })).status, 200);
      const failed = await Order.findById(raceOrder._id).lean();
      assert.equal(failed.refundLedger.find((entry) => entry.kind === "duplicate_capture").gatewayRefundStatus, "failed");
      const adminRetry = await apiJson(origin, `/admin/orders/${raceOrder._id}/refund-sync`, {
        method: "POST", user: admin, body: { additionalPaymentId: duplicateCapture.paymentId },
      });
      assert.equal(adminRetry.status, 200);
      assert.equal(providerRefunds.size, 2);
      assert.equal((await deliverGatewayEvent(origin, "refund.failed", { refund: { entity: firstProviderRefund } })).status, 200);
    } finally {
      globalThis.fetch = prevFetchAdditional;
    }

    const afterAdditional = await Order.findById(raceOrder._id).lean();
    assert.equal(afterAdditional.payment.gatewayPaymentId, "pay_gatewayinitprimary");
    assert.equal(afterAdditional.refundedAmount, 0);
    assert.equal(afterAdditional.refundLedger.filter((entry) => entry.kind === "duplicate_capture").length, 1);
    const additionalRefund = afterAdditional.refundLedger.find((entry) => entry.kind === "duplicate_capture");
    assert.equal(additionalRefund.amount, 12);
    assert.equal(additionalRefund.gatewayRefundId, "rfnd_additional1");
    assert.equal(additionalRefund.gatewayRefundStatus, "processed");
    const walletAfterAdditional = await Wallet.findOne({ user: customer._id }).lean();
    assert.equal(walletAfterAdditional.balance, beforeAdditional);
    assert.equal((await Product.findById(p2._id)).stock, beforeAdditionalStock);

    delete process.env.RAZORPAY_WEBHOOK_SECRET;
    process.env.RAZORPAY_KEY_ID = prevRzpKeyId;
  }
);
