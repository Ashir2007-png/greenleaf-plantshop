import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import User from "../models/User.js";

const mongoUri = process.env.GREENLEAF_ORDERS_TEST_URI;

async function connectFixtureDatabase(t) {
  assert.match(mongoUri, /^mongodb:\/\/(127\.0\.0\.1|localhost):\d+(?:\/|$)/);
  await mongoose.connect(mongoUri, {
    dbName: `greenleaf_backend_${randomUUID().replaceAll("-", "")}`,
    serverSelectionTimeoutMS: 5000,
  });
  t.after(async () => {
    try {
      await mongoose.connection.dropDatabase();
    } finally {
      await mongoose.disconnect();
    }
  });
}

test("1. Security: Bcrypt password hashing and verification", async () => {
  const plainPassword = "TestSanctuaryPassword2026!";
  const hash = await bcrypt.hash(plainPassword, 10);
  
  assert.ok(hash.startsWith("$2b$10$"), "Hash should use bcrypt $2b$ with 10 salt rounds");
  const isMatch = await bcrypt.compare(plainPassword, hash);
  assert.strictEqual(isMatch, true, "Bcrypt compare should match correct password");
  const isWrongMatch = await bcrypt.compare("WrongPassword123", hash);
  assert.strictEqual(isWrongMatch, false, "Bcrypt compare should reject incorrect password");
});

test("2. Security: JWT token generation and verification", () => {
  const payload = { userId: "mock-user-123", role: "admin" };
  const secret = process.env.JWT_SECRET || "greenleaf_test_secret";
  const token = jwt.sign(payload, secret, { expiresIn: "1d" });

  assert.ok(typeof token === "string" && token.split(".").length === 3, "JWT should be valid 3-part string");
  const decoded = jwt.verify(token, secret);
  assert.strictEqual(decoded.userId, "mock-user-123", "Decoded payload userId should match");
  assert.strictEqual(decoded.role, "admin", "Decoded payload role should match");
});

test("3. Database: user schema persists on a transactional replica set", { skip: !mongoUri }, async (t) => {
  await connectFixtureDatabase(t);
  const admin = await User.create({
    name: "Fixture admin",
    email: "fixture-admin@example.test",
    password: "Fixture-only-password-42",
    role: "admin",
  });
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const stored = await User.findById(admin.id).session(session).lean();
      assert.equal(stored.role, "admin");
      assert.equal(stored.isBlocked, false);
    });
  } finally {
    await session.endSession();
  }
});

test("4. API Health: application health and optional Server-Timing on a test listener", async () => {
  const { createApp } = await import("../app.js");
  const app = createApp({ serverTiming: true });
  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    listener.once("error", reject);
  });
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.message, "GreenLeaf backend is running!");
    assert.match(res.headers.get("Server-Timing"), /^app;dur=\d+\.\d{2}$/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("5. Performance: Product, Category, and Address query indexes configured", async () => {
  const Product = (await import("../models/Product.js")).default;
  const Category = (await import("../models/Category.js")).default;
  const Address = (await import("../models/Address.js")).default;

  const productIndexes = Product.schema.indexes();
  assert.ok(productIndexes.length >= 4, "Product schema should have performance indexes defined");

  const categoryIndexes = Category.schema.indexes();
  assert.ok(categoryIndexes.length >= 2, "Category schema should have compound performance indexes defined");

  const addressIndexes = Address.schema.indexes();
  assert.ok(addressIndexes.length >= 2, "Address schema should have user lookup index defined");
});

test("6. Performance: Compression and Cache-Control middleware functioning", async () => {
  const express = (await import("express")).default;
  const compression = (await import("compression")).default;
  const http = (await import("node:http")).default;

  const app = express();
  app.use(compression({ threshold: 50 }));
  app.get("/perf-test", (req, res) => {
    res.set("Cache-Control", "public, max-age=15, stale-while-revalidate=60");
    res.json({ payload: "GreenLeaf Botanical Performance Boost Test String ".repeat(20) });
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;

  try {
    const res = await fetch(`http://127.0.0.1:${port}/perf-test`, {
      headers: { "Accept-Encoding": "gzip" },
    });
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.headers.get("content-encoding"), "gzip");
    assert.strictEqual(res.headers.get("cache-control"), "public, max-age=15, stale-while-revalidate=60");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("7. Performance: Server in-memory caching and cache invalidation", { skip: !mongoUri }, async (t) => {
  await connectFixtureDatabase(t);
  const { default: Category } = await import("../models/Category.js");
  await Category.create({ name: "Fixture category" });
  const { getPublicCategories, invalidateCategoryCache } = await import("../controllers/categoryController.js");

  invalidateCategoryCache();

  const createMockRes = () => {
    const headers = {};
    return {
      headers,
      set(k, v) { headers[k] = v; return this; },
      status(s) { this.statusCode = s; return this; },
      json(data) { this.data = data; return this; },
    };
  };

  const res1 = createMockRes();
  await getPublicCategories({}, res1);
  assert.strictEqual(res1.headers["X-Cache"], "MISS", "First categories request should be a MISS");
  assert.equal(res1.data.categories[0].name, "Fixture category");

  const res2 = createMockRes();
  await getPublicCategories({}, res2);
  assert.strictEqual(res2.headers["X-Cache"], "HIT", "Second categories request should be a HIT from cache");

  invalidateCategoryCache();

  const res3 = createMockRes();
  await getPublicCategories({}, res3);
  assert.strictEqual(res3.headers["X-Cache"], "MISS", "Request after invalidation should be a fresh MISS");

});



