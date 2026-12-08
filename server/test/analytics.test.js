import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import Category from "../models/Category.js";
import Order from "../models/Order.js";
import Product from "../models/Product.js";
import StoreSetting from "../models/StoreSetting.js";
import User from "../models/User.js";
import adminRoutes from "../routes/adminRoutes.js";
import productRoutes from "../routes/productRoutes.js";

const mongoUri = process.env.GREENLEAF_ORDERS_TEST_URI;

test("sales analytics computes gross/net/profit, partial returns, GST separation, targets and exports", { skip: !mongoUri }, async (t) => {
  assert.match(mongoUri, /^mongodb:\/\/(127\.0\.0\.1|localhost):\d+(?:\/|$)/);
  const dbName = `greenleaf_analytics_test_${randomUUID().replaceAll("-", "")}`;
  await mongoose.connect(mongoUri, { dbName, serverSelectionTimeoutMS: 5000 });
  t.after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  process.env.JWT_SECRET = "isolated-analytics-test-secret";
  await Promise.all([Order.init(), User.init(), Product.init(), Category.init(), StoreSetting.init()]);

  const app = express();
  app.use(express.json());
  app.use("/admin", adminRoutes);
  app.use("/products", productRoutes);

  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    listener.once("error", reject);
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const origin = `http://127.0.0.1:${server.address().port}`;
  const [customerA, customerB, admin] = await User.create([
    { name: "Customer A", email: "ca@example.test", googleId: "ca" },
    { name: "Customer B", email: "cb@example.test", googleId: "cb" },
    { name: "Admin", email: "ad@example.test", googleId: "ad", role: "admin" },
  ]);

  const adminToken = jwt.sign(
    { userId: admin._id, role: "admin", tokenVersion: 0 },
    process.env.JWT_SECRET,
    { expiresIn: "1h" }
  );
  const adminHeaders = { Authorization: `Bearer ${adminToken}`, "Content-Type": "application/json" };

  const [indoorCat, outdoorCat] = await Category.create([
    { name: "Indoor Plants", image: "i.jpg" },
    { name: "Outdoor Plants", image: "o.jpg" },
  ]);

  const [monstera, fern] = await Product.create([
    {
      name: "Monstera",
      description: "Indoor tropical",
      price: 1000,
      category: indoorCat._id,
      stock: 3,
      images: ["m.jpg"],
      isPublished: true,
      isBlocked: false,
      isDeleted: false,
    },
    {
      name: "Boston Fern",
      description: "Lush fern",
      price: 500,
      category: outdoorCat._id,
      stock: 20,
      images: ["f.jpg"],
      isPublished: true,
      isBlocked: false,
      isDeleted: false,
    },
  ]);

  const addr = {
    fullName: "Customer",
    phone: "9999999999",
    addressLine1: "Green Lane",
    city: "Kochi",
    state: "Kerala",
    postalCode: "682001",
    country: "India",
  };

  await Order.create([
    {
      number: "GL-AN-1",
      user: customerA._id,
      checkoutKey: "an-1",
      customer: { name: customerA.name, email: customerA.email },
      address: addr,
      items: [
        { product: monstera._id, name: "Monstera", image: "m.jpg", quantity: 2, unitAmount: 1000 },
        { product: fern._id, name: "Boston Fern", image: "f.jpg", quantity: 1, unitAmount: 500 },
      ],
      subtotal: 2500,
      discount: 250,
      coupon: { code: "SAVE10", discount: 250 },
      shipping: 100,
      tax: 112.5,
      total: 2462.5,
      status: "Delivered",
      payment: { method: "razorpay", status: "paid" },
      returnHistory: [
        {
          reason: "Partial return of 1 fern",
          status: "approved",
          requestedAt: new Date(),
          items: [{ itemIndex: 1, quantity: 1 }],
          refundAmount: 472.5,
        },
      ],
    },
    {
      number: "GL-AN-2",
      user: customerA._id,
      checkoutKey: "an-2",
      customer: { name: customerA.name, email: customerA.email },
      address: addr,
      items: [{ product: monstera._id, name: "Monstera", image: "m.jpg", quantity: 1, unitAmount: 1000 }],
      subtotal: 1000,
      discount: 0,
      shipping: 0,
      tax: 50,
      total: 1050,
      status: "Shipped",
      payment: { method: "cod", status: "unpaid" },
    },
    {
      number: "GL-AN-3",
      user: customerB._id,
      checkoutKey: "an-3",
      customer: { name: customerB.name, email: customerB.email },
      address: addr,
      items: [{ product: monstera._id, name: "Monstera", image: "m.jpg", quantity: 1, unitAmount: 1000 }],
      subtotal: 1000,
      discount: 0,
      shipping: 0,
      tax: 50,
      total: 1050,
      status: "Pending",
      payment: { method: "razorpay", status: "pending" },
    },
    {
      number: "GL-AN-4",
      user: customerB._id,
      checkoutKey: "an-4",
      customer: { name: customerB.name, email: customerB.email },
      address: addr,
      items: [{ product: fern._id, name: "Boston Fern", image: "f.jpg", quantity: 2, unitAmount: 500 }],
      subtotal: 1000,
      discount: 0,
      shipping: 0,
      tax: 50,
      total: 1050,
      status: "Cancelled",
      payment: { method: "cod", status: "void" },
    },
    {
      number: "GL-AN-5",
      user: customerB._id,
      checkoutKey: "an-5",
      customer: { name: customerB.name, email: customerB.email },
      address: addr,
      items: [{ product: fern._id, name: "Boston Fern", image: "f.jpg", quantity: 1, unitAmount: 500 }],
      subtotal: 500,
      discount: 0,
      shipping: 50,
      tax: 25,
      total: 575,
      status: "Returned",
      payment: { method: "razorpay", status: "refunded" },
      returnHistory: [
        {
          reason: "Full return including GST and shipping",
          status: "approved",
          requestedAt: new Date(),
          items: [{ itemIndex: 0, quantity: 1 }],
          refundAmount: 575,
        },
      ],
    },
  ]);

  const editCost = (id, body) => fetch(`${origin}/admin/products/${id}`, {
    method: "PUT", headers: adminHeaders, body: JSON.stringify(body),
  });
  assert.equal((await editCost(monstera.id, { costPrice: -1 })).status, 400);
  assert.equal((await editCost(monstera.id, { costPrice: 400 })).status, 200);
  const saveZero = await editCost(fern.id, { costPrice: 0 });
  assert.equal(saveZero.status, 200);
  assert.equal((await saveZero.json()).product.costPrice, 0);
  assert.equal((await editCost(fern.id, { costPrice: null })).status, 200);
  assert.equal((await editCost(monstera.id, { stock: 3 })).status, 200);
  const adminCatalog = await fetch(`${origin}/admin/products`, { headers: adminHeaders });
  assert.equal((await adminCatalog.json()).products.find((p) => p._id === monstera.id).costPrice, 400);

  for (const query of ["", "?sort=price-low", "?sort=price-low&page=999"]) {
    const catalog = await fetch(`${origin}/products${query}`);
    assert.equal(catalog.status, 200);
    const { products } = await catalog.json();
    assert.ok(products.length > 0);
    assert.ok(products.every((p) => !Object.hasOwn(p, "costPrice")));
  }
  const publicDetail = await fetch(`${origin}/products/${monstera.id}`);
  assert.equal(publicDetail.status, 200);
  const detail = await publicDetail.json();
  assert.ok([detail.product, ...detail.relatedProducts].every((p) => !Object.hasOwn(p, "costPrice")));

  const targetRes = await fetch(`${origin}/admin/analytics/target`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ monthlySalesTarget: 50000 }),
  });
  assert.equal(targetRes.status, 200);

  const analyticsRes = await fetch(`${origin}/admin/analytics?range=this_month`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(analyticsRes.status, 200);
  const data = await analyticsRes.json();

  assert.equal(data.overview.totalOrders, 3);
  assert.equal(data.overview.productsSold, 3);
  assert.equal(data.overview.grossSales, 4000);
  assert.equal(data.overview.totalDiscount, 250);
  assert.equal(data.overview.productRefunds, 950);
  assert.equal(data.overview.netSales, 2800);
  assert.equal(data.overview.estimatedProfit, 1600);
  assert.equal(data.overview.netProfit, null);
  assert.equal(
    data.overview.grossSales - data.overview.totalDiscount - data.overview.productRefunds,
    data.overview.netSales
  );
  assert.equal(data.overview.totalRefunded, 1047.5);
  assert.equal(data.overview.shippingCollected, 150);
  assert.equal(data.overview.taxLiability, 140);
  assert.equal(data.monthlyComparison.monthlySalesTarget, 50000);
  assert.equal(data.couponReport.length, 1);
  assert.equal(data.couponReport[0].code, "SAVE10");
  assert.equal(data.inventory.lowStockCount, 1);
  assert.equal(data.customers.repeatCustomers, 1);
  assert.equal(data.statusBreakdown.Pending.count, 1);
  assert.equal(data.statusBreakdown.Cancelled.count, 1);

  const csvRes = await fetch(`${origin}/admin/analytics/export?range=this_month&format=csv`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(csvRes.status, 200);
  const csvText = await csvRes.text();
  assert.match(csvText, /FINANCIAL SUMMARY/);
  assert.match(csvText, /Product Refunds \(INR\)/);
  assert.match(csvText, /Total Refunded \(INR\)/);
  assert.match(csvText, /Monstera/);

  const pdfRes = await fetch(`${origin}/admin/analytics/export?range=this_month&format=pdf`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(pdfRes.status, 200);
  const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
  assert.equal(pdfBuf.subarray(0, 4).toString(), "%PDF");
});
