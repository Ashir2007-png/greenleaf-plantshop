import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import Address from "../models/Address.js";
import Category from "../models/Category.js";
import Order from "../models/Order.js";
import Product from "../models/Product.js";
import User from "../models/User.js";
import { calculateRecognizedOrder } from "../services/profitService.js";
import { formatIstDayKey } from "../utils/istDates.js";

const mongoUri = process.env.GREENLEAF_ORDERS_TEST_URI;

test("recognizes actual delivered revenue and deducts an approved refund once, with GST excluded", () => {
  const approval = {
    requestId: "approved-return-fixture",
    status: "approved",
    refundAmount: 120,
    items: [{ itemIndex: 0, quantity: 1 }],
  };
  const order = {
    status: "Delivered",
    payment: { status: "paid" },
    items: [{ unitAmount: 100, quantity: 3, cancelledQuantity: 1, unitCost: 60 }],
    total: 240,
    tax: 20,
    shipping: 20,
    refundedAmount: 232,
    walletRefundedTotal: 232,
    returnHistory: [approval, approval],
    returnRequest: approval,
  };
  const result = calculateRecognizedOrder(order);
  assert.equal(result.incomplete, false);
  assert.equal(result.netRevenuePaise, 11000);
  assert.equal(result.netProductSalesPaise, 10000);
  assert.equal(result.costPaise, 6000);
  assert.equal(result.refundsPaise, 12000);
  assert.equal(result.returnAdjustmentsPaise, 11000);
  assert.equal(result.unitsKept, 1);
  assert.equal(result.unitsMissingCost, 0);
  assert.equal(calculateRecognizedOrder({ ...order, status: "Cancelled" }), null);
  assert.equal(calculateRecognizedOrder({ ...order, payment: { status: "failed" } }), null);
  assert.equal(calculateRecognizedOrder({ ...order, payment: { status: "unpaid" } }), null);
  assert.equal(calculateRecognizedOrder({ ...order, returnHistory: [], returnRequest: { ...approval, refundAmount: undefined } }).incomplete, true);

  const fullyReturned = calculateRecognizedOrder({
    ...order,
    status: "Returned",
    payment: { status: "refunded" },
    items: [{ unitAmount: 100, quantity: 2 }],
    returnRequest: {
      status: "approved", refundAmount: 240, items: [{ itemIndex: 0, quantity: 2 }],
    },
    returnHistory: [],
  });
  assert.equal(fullyReturned.incomplete, false);
  assert.equal(fullyReturned.netRevenuePaise, 0);
  assert.equal(fullyReturned.costPaise, 0);
  assert.equal(fullyReturned.unitsMissingCost, 0);
});

test("finance controls share reconciled actual profit between dashboard and analytics", { skip: !mongoUri }, async (t) => {
  assert.match(mongoUri, /^mongodb:\/\/(?:127\.0\.0\.1|localhost):\d+(?:\/|$)/);
  await mongoose.connect(mongoUri, {
    dbName: `greenleaf_finance_${randomUUID().replaceAll("-", "")}`,
    serverSelectionTimeoutMS: 5000,
  });
  t.after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });
  process.env.JWT_SECRET = "isolated-finance-test";
  process.env.EMAIL_USER = "";
  process.env.EMAIL_PASS = "";
  const { default: app } = await import("../app.js");
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}/api`;
  const [admin, shopper] = await User.create([
    { name: "Finance Test", email: "finance@example.test", googleId: "fixture-finance", role: "admin" },
    { name: "Shopper", email: "shopper@example.test", googleId: "fixture-shopper", role: "customer" },
  ]);
  const adminToken = jwt.sign({ userId: admin._id, tokenVersion: 0 }, process.env.JWT_SECRET);
  const shopperToken = jwt.sign({ userId: shopper._id, tokenVersion: 0 }, process.env.JWT_SECRET);
  async function request(path, { method = "GET", body, token = adminToken } = {}) {
    const res = await fetch(`${origin}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  }

  const today = formatIstDayKey(new Date());
  const product = new mongoose.Types.ObjectId();
  const order = await Order.create({
    number: "GL-FINANCE-FIXTURE",
    user: shopper._id,
    checkoutKey: "finance-fixture-order",
    items: [
      { product, name: "Plant", unitAmount: 100, quantity: 3, cancelledQuantity: 1 },
      { product, name: "Free care card", unitAmount: 0, unitCost: 0, quantity: 1 },
    ],
    subtotal: 200,
    shipping: 20,
    tax: 20,
    total: 240,
    walletRefundedTotal: 232,
    refundedAmount: 232,
    status: "Delivered",
    payment: { method: "wallet", status: "paid" },
    returnHistory: [{
      status: "approved", refundAmount: 120, items: [{ itemIndex: 0, quantity: 1 }],
    }],
  });

  assert.equal((await request("/admin/finance", { token: shopperToken })).status, 403);
  const before = await request("/admin/dashboard");
  assert.equal(before.status, 200);
  assert.equal(before.body.cards.netProfit.available, false);
  assert.equal(before.body.cards.netProfit.documentedBasis.unitsMissingOrderTimeCost, 1);

  const lookup = await request(`/admin/finance/orders?number=${order.number}`);
  assert.equal(lookup.status, 200);
  assert.equal(lookup.body.order.items[0].editable, true);
  assert.equal(lookup.body.order.items[1].editable, false);

  const recordCost = (index, amount) => request(`/admin/finance/orders/${order.id}/items/${index}/cost`, {
    method: "PATCH", body: { amount, reference: "invoice-fixture-cost" },
  });
  assert.equal((await recordCost(1, "60")).status, 409);
  assert.equal((await recordCost(0, "60.00")).status, 200);
  const stored = await Order.findById(order._id).select("+historicalCostEvidence").lean();
  assert.equal(stored.items[0].unitCost, 60);
  assert.equal(stored.historicalCostEvidence[0].reference, "invoice-fixture-cost");
  const normalOrder = await Order.findById(order._id).lean();
  assert.equal(normalOrder.historicalCostEvidence, undefined);
  const customerOrder = await request(`/orders/${order.id}`, { token: shopperToken });
  assert.equal(customerOrder.status, 200);
  assert.equal(customerOrder.body.order.items[0].unitCost, undefined);
  assert.equal(customerOrder.body.order.historicalCostEvidence, undefined);
  const customerOrders = await request("/orders", { token: shopperToken });
  assert.equal(customerOrders.status, 200);
  assert.equal(customerOrders.body.orders[0].items[0].unitCost, undefined);
  assert.equal(customerOrders.body.orders[0].historicalCostEvidence, undefined);

  const record = (category, amount, reference = `fixture-${category}`) => request("/admin/finance/expenses", {
    method: "POST", body: { category, occurredOn: today, amount, reference },
  });
  const expenses = await Promise.all([
    record("gateway", "1.05"),
    record("shipping", "3.20"),
    record("returns", "2.50"),
    record("packaging", "4.00"),
    record("operating", "5.00"),
  ]);
  assert.ok(expenses.every(({ status }) => status === 201), JSON.stringify(expenses));
  assert.equal((await record("shipping", "3.20", "FIXTURE-SHIPPING")).status, 409);
  assert.equal((await record("returns", "1.001", "too-precise")).status, 400);

  const reconcile = (reviewed) => request("/admin/finance/coverage", {
    method: "PUT", body: { startDate: today, endDate: today, reviewed },
  });
  assert.equal((await reconcile(false)).status, 400);
  assert.equal((await reconcile(true)).status, 200);
  const dash = (await request("/admin/dashboard")).body.cards.netProfit;
  assert.equal(dash.available, true, JSON.stringify(dash.missingData));
  assert.equal(dash.recognizedRevenue, 110);
  assert.equal(dash.documentedCostOfGoods, 60);
  assert.equal(dash.totalExpenses, 15.75);
  assert.equal(dash.value, 34.25);
  const analytics = await request("/admin/analytics?range=today");
  assert.equal(analytics.status, 200);
  assert.equal(analytics.body.overview.estimatedProfit, 40);
  assert.equal(analytics.body.overview.netProfit, 34.25);

  const csv = await fetch(`${origin}/admin/analytics/export?range=today&format=csv`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert.equal(csv.status, 200);
  const csvText = await csv.text();
  assert.match(csvText, /Estimated Product Profit \(INR\),40/);
  assert.match(csvText, /Actual Net Profit \(INR\),34\.25/);

  const gatewayId = expenses[0].body.expense.id;
  const voided = await request(`/admin/finance/expenses/${gatewayId}/void`, {
    method: "PATCH", body: { reason: "Invoice was corrected" },
  });
  assert.equal(voided.status, 200);
  const ledger = (await request(`/admin/finance?month=${today.slice(0, 7)}`)).body.records;
  assert.equal(ledger.find((entry) => entry.id === gatewayId).active, false);
  assert.equal((await request("/admin/dashboard")).body.cards.netProfit.available, false);
  assert.equal((await record("gateway", "1.05")).status, 201);
  assert.equal((await reconcile(true)).status, 200);
  assert.equal((await request("/admin/dashboard")).body.cards.netProfit.value, 34.25);

  const [address, category] = await Promise.all([
    Address.create({
      userId: shopper._id, fullName: shopper.name, phone: "9000000000", addressLine1: "Fixture Street",
      city: "Kochi", state: "Kerala", postalCode: "682001", country: "India",
    }),
    Category.create({ name: "Finance fixtures" }),
  ]);
  const catalogItem = await Product.create({
    name: "Supplier cost snapshot", category: category._id, description: "Test catalog product",
    price: 100, costPrice: 12.34, stock: 10, images: ["https://res.cloudinary.com/demo/image/upload/product.jpg"],
    isPublished: true,
  });
  const checkout = await request("/orders", {
    method: "POST",
    token: shopperToken,
    body: {
      addressId: address.id, paymentMethod: "cod", checkoutKey: randomUUID(),
      buyNow: true, productId: catalogItem.id, quantity: 1,
    },
  });
  assert.equal(checkout.status, 201, JSON.stringify(checkout.body));
  const orderId = checkout.body.order._id;
  const updateCatalogCost = await request(`/admin/products/${catalogItem.id}`, {
    method: "PUT", body: { costPrice: 75 },
  });
  assert.equal(updateCatalogCost.status, 200, JSON.stringify(updateCatalogCost.body));
  assert.equal((await Order.findById(orderId).lean()).items[0].unitCost, 12.34);
  assert.equal(checkout.body.order.items[0].unitCost, undefined);
  assert.equal((await request("/admin/dashboard")).body.cards.netProfit.value, 34.25);
});
