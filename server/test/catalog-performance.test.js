import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";

import Category from "../models/Category.js";
import Offer from "../models/Offer.js";
import Product from "../models/Product.js";
import User from "../models/User.js";
import adminRoutes from "../routes/adminRoutes.js";
import authRoutes from "../routes/authRoutes.js";
import categoryRoutes from "../routes/categoryRoutes.js";
import productRoutes from "../routes/productRoutes.js";
import { warmCategoryCache } from "../controllers/categoryController.js";
import { invalidateCatalogCache, warmCatalogCache } from "../controllers/productController.js";

const mongoUri = process.env.GREENLEAF_ORDERS_TEST_URI;

test("Catalog performance optimizations preserve filtering, sorting, offers, cache warming, and fresh auth", { skip: !mongoUri }, async (t) => {
  assert.match(mongoUri, /^mongodb:\/\/(127\.0\.0\.1|localhost):\d+(?:\/|$)/);
  const dbName = `greenleaf_perf_test_${randomUUID().replaceAll("-", "")}`;
  await mongoose.connect(mongoUri, { dbName, serverSelectionTimeoutMS: 5000 });
  t.after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  process.env.JWT_SECRET = "catalog-perf-test-secret";

  await Promise.all([
    Category.init(),
    Product.init(),
    Offer.init(),
    User.init(),
  ]);

  const app = express();
  app.use(express.json());
  app.use("/api/auth", authRoutes);
  app.use("/api/admin", adminRoutes);
  app.use("/api/categories", categoryRoutes);
  app.use("/api/products", productRoutes);

  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    listener.once("error", reject);
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const origin = `http://127.0.0.1:${server.address().port}`;

  const [catIndoor, catOutdoor] = await Category.create([
    { name: "Indoor Ferns", description: "Indoor plants" },
    { name: "Outdoor Palms", description: "Outdoor plants" },
  ]);

  const [prodA, _prodB, prodC, prodHidden] = await Product.create([
    {
      name: "Boston Fern",
      description: "Lush fern",
      category: catIndoor._id,
      price: 1000,
      discountPrice: 0,
      stock: 10,
      images: ["a1.jpg", "a2.jpg", "a3.jpg", "a4.jpg", "a5.jpg"],
      isPublished: true,
    },
    {
      name: "Areca Palm",
      description: "Tall palm",
      category: catOutdoor._id,
      price: 800,
      discountPrice: 700,
      stock: 6,
      images: ["b1.jpg"],
      isPublished: true,
    },
    {
      name: "Aloe Mini",
      description: "Compact plant",
      category: catIndoor._id,
      price: 500,
      discountPrice: 0,
      stock: 4,
      images: ["c1.jpg"],
      isPublished: true,
    },
    {
      name: "Out Of Stock Orchid",
      description: "Unavailable",
      category: catIndoor._id,
      price: 1200,
      stock: 0,
      images: ["d1.jpg"],
      isPublished: true,
    },
  ]);

  await Offer.create([
    {
      title: "Indoor 20% Off",
      offerType: "category",
      category: catIndoor._id,
      discountPercentage: 20,
      startDate: new Date(Date.now() - 60_000),
      endDate: new Date(Date.now() + 86_400_000),
      isActive: true,
    },
    {
      title: "Fern Flash 60%",
      offerType: "product",
      product: prodA._id,
      discountPercentage: 60,
      startDate: new Date(Date.now() - 60_000),
      endDate: new Date(Date.now() + 86_400_000),
      isActive: true,
    },
  ]);

  invalidateCatalogCache();
  await Promise.all([warmCatalogCache(), warmCategoryCache()]);

  const warmHomeRes = await fetch(`${origin}/api/products?limit=24&sort=newest`);
  assert.equal(warmHomeRes.status, 200);
  assert.equal(warmHomeRes.headers.get("x-cache"), "HIT");
  const warmHomeData = await warmHomeRes.json();
  assert.equal(warmHomeData.total, 3);
  const bostonFromHome = warmHomeData.products.find((p) => String(p._id) === String(prodA._id));
  assert.equal(bostonFromHome.effectivePrice, 400);
  assert.equal(bostonFromHome.activeOffer.title, "Fern Flash 60%");
  assert.equal(bostonFromHome.images.length, 4);

  const warmCatRes = await fetch(`${origin}/api/categories`);
  assert.equal(warmCatRes.status, 200);
  assert.equal(warmCatRes.headers.get("x-cache"), "HIT");

  invalidateCatalogCache();

  const [concurrent1, concurrent2] = await Promise.all([
    fetch(`${origin}/api/products?sort=name-asc&limit=12`),
    fetch(`${origin}/api/products?sort=name-asc&limit=12`),
  ]);
  assert.equal(concurrent1.status, 200);
  assert.equal(concurrent2.status, 200);
  const sortedNames = (await concurrent1.json()).products.map((p) => p.name);
  assert.deepEqual(sortedNames, ["Aloe Mini", "Areca Palm", "Boston Fern"]);

  const cachedNameRes = await fetch(`${origin}/api/products?sort=name-asc&limit=12`);
  assert.equal(cachedNameRes.headers.get("x-cache"), "HIT");

  const priceAscRes = await fetch(`${origin}/api/products?sort=price-low&minPrice=350&maxPrice=450`);
  assert.equal(priceAscRes.status, 200);
  const priceAscData = await priceAscRes.json();
  assert.equal(priceAscData.total, 2);
  assert.deepEqual(
    priceAscData.products.map((p) => [p.name, p.effectivePrice]),
    [
      ["Aloe Mini", 400],
      ["Boston Fern", 400],
    ]
  );

  const clampedRes = await fetch(`${origin}/api/products?page=50&limit=2`);
  assert.equal(clampedRes.status, 200);
  const clampedData = await clampedRes.json();
  assert.equal(clampedData.page, 2);
  assert.equal(clampedData.totalPages, 2);
  assert.equal(clampedData.products.length, 1);

  const nonExistentCatRes = await fetch(`${origin}/api/products?category=${new mongoose.Types.ObjectId()}`);
  assert.equal(nonExistentCatRes.status, 200);
  const nonExistentCatData = await nonExistentCatRes.json();
  assert.equal(nonExistentCatData.total, 0);
  assert.deepEqual(nonExistentCatData.products, []);

  const detailRes = await fetch(`${origin}/api/products/${prodA._id}`);
  assert.equal(detailRes.status, 200);
  assert.equal(detailRes.headers.get("x-cache"), "MISS");
  const detailData = await detailRes.json();
  assert.equal(detailData.product.effectivePrice, 400);
  assert.equal(detailData.product.activeOffer.title, "Fern Flash 60%");
  assert.equal(detailData.relatedProducts.length, 1);
  assert.equal(detailData.relatedProducts[0].name, "Aloe Mini");
  assert.equal(detailData.relatedProducts[0].effectivePrice, 400);
  assert.equal(detailData.relatedProducts[0].category.name, "Indoor Ferns");

  const detailHitRes = await fetch(`${origin}/api/products/${prodA._id}`);
  assert.equal(detailHitRes.headers.get("x-cache"), "HIT");

  const hiddenRes = await fetch(`${origin}/api/products/${prodHidden._id}`);
  assert.equal(hiddenRes.status, 404);

  const user = await User.create({
    name: "Initial Member",
    email: "member@greenleaf.test",
    googleId: "google-member-1",
  });
  const token = jwt.sign({ userId: user._id, role: "customer", tokenVersion: 0 }, process.env.JWT_SECRET, {
    expiresIn: "1h",
  });

  const patchRes = await fetch(`${origin}/api/auth/me`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ name: "Updated Member" }),
  });
  assert.equal(patchRes.status, 200);
  const patchData = await patchRes.json();
  assert.equal(patchData.user.name, "Updated Member");

  const meRes = await fetch(`${origin}/api/auth/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal(meRes.status, 200);
  const meData = await meRes.json();
  assert.equal(meData.user.name, "Updated Member");

  await User.updateOne({ _id: user._id }, { $set: { name: "Current Database Name" } });
  const updatedProfile = await fetch(`${origin}/api/auth/me`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  assert.equal((await updatedProfile.json()).user.name, "Current Database Name");

  const admin = await User.create({
    name: "Catalog admin",
    email: "catalog-admin@example.test",
    googleId: "catalog-admin-fixture",
    role: "admin",
  });
  const adminToken = jwt.sign({ userId: admin.id, tokenVersion: 0 }, process.env.JWT_SECRET);
  const headers = { Authorization: `Bearer ${adminToken}` };
  const products = await fetch(
    `${origin}/api/admin/products?category=${catIndoor.id}&q=Aloe&page=9&limit=1`,
    { headers },
  );
  assert.equal(products.status, 200);
  assert.equal(products.headers.get("cache-control"), "private, no-store");
  const adminProducts = await products.json();
  assert.equal(adminProducts.total, 1);
  assert.equal(adminProducts.page, 1);
  assert.equal(adminProducts.products[0].category.name, catIndoor.name);
  assert.equal(adminProducts.products[0]._id, prodC.id);

  const categories = await fetch(`${origin}/api/admin/categories?q=Ferns&page=9&limit=1`, { headers });
  assert.equal(categories.status, 200);
  assert.equal(categories.headers.get("cache-control"), "private, no-store");
  const adminCategories = await categories.json();
  assert.equal(adminCategories.total, 1);
  assert.equal(adminCategories.page, 1);
  assert.equal(adminCategories.categories[0]._id, catIndoor.id);
  assert.equal(adminCategories.categories[0].productCount, 3);
});
