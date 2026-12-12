import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import Category from "../models/Category.js";
import Order from "../models/Order.js";
import Product from "../models/Product.js";
import User from "../models/User.js";

const mongoUri = process.env.GREENLEAF_ORDERS_TEST_URI;

function makeSquarePngBase64(width, height) {
  // Minimal valid PNG with exact IHDR width/height bytes and minimal IDAT chunk
  const ihdr = Buffer.alloc(25);
  ihdr.write("IHDR", 0, 4, "ascii");
  // Wait: chunk layout is len(4), type(4), data(13), crc(4)
  const chunkLen = Buffer.alloc(4);
  chunkLen.writeUInt32BE(13, 0);
  const chunkType = Buffer.from("IHDR", "ascii");
  const chunkData = Buffer.alloc(13);
  chunkData.writeUInt32BE(width, 0);
  chunkData.writeUInt32BE(height, 4);
  chunkData[8] = 8; // bit depth
  chunkData[9] = 2; // color type RGB
  const dummyCrc = Buffer.alloc(4);
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const iend = Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
  const full = Buffer.concat([sig, chunkLen, chunkType, chunkData, dummyCrc, iend]);
  return `data:image/png;base64,${full.toString("base64")}`;
}

test("importing server/app.js does not connect DB or start an HTTP server", async () => {
  await mongoose.disconnect().catch(() => {});
  const { default: app, createApp, notFoundHandler, errorHandler } = await import("../app.js");
  assert.equal(typeof app, "function");
  assert.equal(typeof createApp, "function");
  assert.equal(typeof notFoundHandler, "function");
  assert.equal(typeof errorHandler, "function");
  assert.equal(mongoose.connection.readyState, 0);
});

test(
  "admin dashboard summary agrees with DB and reports Net Profit honestly as unavailable when costs/fees/expenses are missing; product image validation rejects spoofed/undersized/non-square cropped uploads",
  { skip: !mongoUri },
  async (t) => {
    assert.match(mongoUri, /^mongodb:\/\/(127\.0\.0\.1|localhost):\d+(?:\/|$)/);
    const dbName = `greenleaf_dashboard_arch_test_${randomUUID().replaceAll("-", "")}`;
    await mongoose.connect(mongoUri, { dbName, serverSelectionTimeoutMS: 5000 });
    await Promise.all([Order.init(), Product.init(), User.init(), Category.init()]);

    const prevJwtSecret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = "dashboard-arch-test-secret";

    const { default: app } = await import("../app.js");
    const server = app.listen(0);
    const { port } = server.address();
    const origin = `http://127.0.0.1:${port}/api`;

    t.after(async () => {
      await new Promise((resolve) => server.close(resolve));
      process.env.JWT_SECRET = prevJwtSecret;
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    });

    const [admin, cust1, cust2] = await User.create([
      { name: "Admin Dash", email: "admindash@example.com", password: "Password!1", role: "admin", isBlocked: false },
      { name: "Alice Buyer", email: "alice@example.com", password: "Password!1", role: "customer", isBlocked: false },
      { name: "Bob Blocked", email: "bob@example.com", password: "Password!1", role: "customer", isBlocked: true },
    ]);

    const cat = await Category.create({ name: "Pots", isDeleted: false });
    const [activeProd, deletedProd] = await Product.create([
      {
        name: "Clay Planter",
        description: "Handmade clay pot",
        category: cat._id,
        price: 400,
        stock: 8,
        images: ["https://res.cloudinary.com/demo/image/upload/pot.jpg"],
        isPublished: true,
        isDeleted: false,
      },
      {
        name: "Old Discontinued Pot",
        description: "Removed product",
        category: cat._id,
        price: 250,
        stock: 0,
        images: ["https://res.cloudinary.com/demo/image/upload/old.jpg"],
        isPublished: false,
        isDeleted: true,
      },
    ]);

    const t1 = new Date("2026-04-01T10:00:00Z");
    const t2 = new Date("2026-04-02T10:00:00Z");
    const [o1, o2] = await Order.create([
      {
        user: cust1._id,
        checkoutKey: "ord-1",
        number: "GL-DASH-001",
        address: { fullName: "Alice", phone: "9999999999", addressLine1: "1 St", city: "BLR", state: "KA", postalCode: "560001", country: "IN" },
        items: [{ product: activeProd._id, name: activeProd.name, price: 400, unitAmount: 400, quantity: 1 }],
        subtotal: 400,
        discount: 0,
        shipping: 79,
        tax: 20,
        total: 499,
        status: "Confirmed",
        payment: { method: "wallet", status: "paid" },
        createdAt: t1,
      },
      {
        user: cust2._id,
        checkoutKey: "ord-2",
        number: "GL-DASH-002",
        address: { fullName: "Bob", phone: "8888888888", addressLine1: "2 St", city: "BLR", state: "KA", postalCode: "560002", country: "IN" },
        items: [{ product: activeProd._id, name: activeProd.name, price: 400, unitAmount: 400, quantity: 2 }],
        subtotal: 800,
        discount: 0,
        shipping: 79,
        tax: 40,
        total: 919,
        status: "Delivered",
        payment: { method: "cod", status: "paid" },
        createdAt: t2,
      },
    ]);

    const adminToken = jwt.sign({ userId: admin._id, role: "admin", tokenVersion: 0 }, process.env.JWT_SECRET);
    const custToken = jwt.sign({ userId: cust1._id, role: "customer", tokenVersion: 0 }, process.env.JWT_SECRET);

    // Non-admin rejected
    const forbiddenRes = await fetch(`${origin}/admin/dashboard`, {
      headers: { Authorization: `Bearer ${custToken}` },
    });
    assert.equal(forbiddenRes.status, 403);

    const dashRes = await fetch(`${origin}/admin/dashboard`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(dashRes.status, 200);
    const dash = await dashRes.json();

    assert.equal(dash.meta.timezone, "Asia/Kolkata");
    assert.equal(dash.cards.totalOrders.value, 2);
    assert.equal(dash.cards.totalProducts.value, 1);
    assert.equal(dash.cards.users.value, 2);
    assert.equal(dash.cards.users.activeUsers, 1);
    assert.equal(dash.cards.users.blockedUsers, 1);
    assert.equal(dash.cards.revenue.value, 1418);
    assert.equal(dash.cards.revenue.avgOrderValue, 709);
    assert.equal(dash.cards.netProfit.available, false);
    assert.equal(dash.cards.netProfit.value, null);
    assert.ok(dash.cards.netProfit.missingData.some((reason) => reason.includes("Historical unit costs")));
    assert.ok(dash.cards.netProfit.missingData.some((reason) => reason.includes("Expense records")));

    // Newest-first recent orders
    assert.equal(dash.recentOrders.length, 2);
    assert.equal(String(dash.recentOrders[0]._id), String(o2._id));
    assert.equal(dash.recentOrders[0].number, "GL-DASH-002");
    assert.equal(dash.recentOrders[0].customer.name, "Bob Blocked");
    assert.equal(dash.recentOrders[0].amount, 919);
    assert.equal(dash.recentOrders[0].paymentStatus, "paid");
    assert.equal(dash.recentOrders[0].orderStatus, "Delivered");
    assert.equal(String(dash.recentOrders[1]._id), String(o1._id));

    // Product image server-side validation tests:
    // 1) Spoofed MIME (declared PNG, binary ASCII text) -> 400
    const spoofedRes = await fetch(`${origin}/admin/products/upload-image`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        image: `data:image/png;base64,${Buffer.from("not actually a png!").toString("base64")}`,
      }),
    });
    assert.equal(spoofedRes.status, 400);

    // 2) Unsupported GIF/SVG rejected for product upload -> 400
    const gifRes = await fetch(`${origin}/admin/products/upload-image`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ image: "data:image/gif;base64,R0lGODlhAQABAAAAACw=" }),
    });
    assert.equal(gifRes.status, 400);

    // 3) Cropped flag enforces minimum dimensions (200x200) -> 50x50 fails 400
    const undersizedCropRes = await fetch(`${origin}/admin/products/upload-image`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        cropped: true,
        images: [makeSquarePngBase64(50, 50)],
      }),
    });
    assert.equal(undersizedCropRes.status, 400);

    // 4) Non-square cropped upload fails 400 when cropped: true
    const nonSquareCropRes = await fetch(`${origin}/admin/products/upload-image`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        cropped: true,
        images: [makeSquarePngBase64(800, 400)],
      }),
    });
    assert.equal(nonSquareCropRes.status, 400);

    // 5) Over-dimension (> 6000x6000) fails 400
    const oversizedRes = await fetch(`${origin}/admin/products/upload-image`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        images: [makeSquarePngBase64(7500, 7500)],
      }),
    });
    assert.equal(oversizedRes.status, 400);
    assert.ok(deletedProd._id);

    // 6) Verify dashboard queries avoid COLLSCAN on Order / Product / User
    const orderExplain = await Order.collection
      .find({ status: "Cancelled" })
      .explain("executionStats");
    const productExplain = await Product.collection
      .find({ isDeleted: false, stock: { $lte: 0 } })
      .explain("executionStats");
    const userExplain = await User.collection
      .find({ role: "customer", isBlocked: true })
      .explain("executionStats");
    const hasCollscan = (plan) => JSON.stringify(plan?.queryPlanner?.winningPlan || {}).includes("COLLSCAN");
    assert.equal(hasCollscan(orderExplain), false);
    assert.equal(hasCollscan(productExplain), false);
    assert.equal(hasCollscan(userExplain), false);

    // 7) Order with post-cancellation discount: 0 and legacy coupon.discount > 0 must NOT re-deduct cancelled coupon discount
    await Order.create({
      number: "GL-DASH-003",
      user: cust1._id,
      checkoutKey: `dash-k3-${randomUUID()}`,
      customer: { name: "Alice Active", email: "alice@dash.test" },
      address: {
        fullName: "Alice Active",
        phone: "9999999999",
        addressLine1: "1 Garden Way",
        city: "Kochi",
        state: "Kerala",
        postalCode: "682001",
        country: "India",
      },
      items: [{ product: activeProd._id, name: "Clay Planter", unitAmount: 400, quantity: 1 }],
      subtotal: 400,
      discount: 0,
      coupon: { code: "EXPIRED10", discount: 250 },
      shipping: 0,
      tax: 20,
      total: 420,
      status: "Delivered",
      payment: { method: "wallet", status: "paid" },
    });
    const dash2Res = await fetch(`${origin}/admin/dashboard`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(dash2Res.status, 200);
    const dash2 = await dash2Res.json();
    // Recognized paid deliveries: o2 (800) plus GL-DASH-003 (400).
    assert.equal(dash2.cards.netProfit.documentedBasis.documentedNetProductSales, 1200);

    const duplicateReturn = {
      requestId: new mongoose.Types.ObjectId(),
      status: "approved",
      refundAmount: 10.45,
    };
    const refundOrders = [
      { returnHistory: [duplicateReturn, duplicateReturn] },
      { returnRequest: { status: "approved", refundAmount: 20.35 } },
      { returnRequest: { status: "approved", refundAmount: 30.15 }, returnHistory: [{ status: "rejected" }] },
    ];
    await Order.collection.insertMany(refundOrders.map((returns, index) => ({
      ...returns,
      number: `GL-DASH-RETURN-${index}`,
      user: cust1._id,
      checkoutKey: `dash-return-${index}`,
      status: "Confirmed",
      payment: { method: "wallet", status: "paid" },
      total: 90.55,
      createdAt: new Date(),
    })));

    const revenueResponse = await fetch(`${origin}/admin/dashboard`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(revenueResponse.status, 200);
    const revenue = (await revenueResponse.json()).cards.revenue;
    assert.equal(revenue.recognizedOrdersCount, 6);
    const expectedRevenueIncreasePaise = 9055 * 3 - 1045 - 2035;
    assert.equal(Math.round((revenue.value - dash2.cards.revenue.value) * 100), expectedRevenueIncreasePaise);
    assert.equal(Math.round((revenue.todayValue - dash2.cards.revenue.todayValue) * 100), expectedRevenueIncreasePaise);
  }
);
