import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";

import cloudinary, {
  getCloudinaryCredentials,
  isCloudinaryConfigured,
} from "../config/cloudinary.js";
import {
  CLOUDINARY_IMAGE_MANIFEST,
  isCloudinaryUrl,
  migrateDatabaseImagesToCloudinary,
  resolveLegacyImageToCloudinary,
} from "../utils/cloudinaryManifest.js";
import { seedCatalogIfNeeded } from "../utils/seedCatalog.js";
import { cleanupOrphanedProductImages } from "../services/imageService.js";
import Category from "../models/Category.js";
import Product from "../models/Product.js";
import User from "../models/User.js";
import Order from "../models/Order.js";
import adminRoutes from "../routes/adminRoutes.js";
import authRoutes from "../routes/authRoutes.js";

const mongoUri = process.env.GREENLEAF_ORDERS_TEST_URI || "mongodb://127.0.0.1:27017";
const tinyPngBase64 =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

test("Cloudinary credentials parser and legacy manifest resolution handle valid and invalid inputs", () => {
  const prevEnv = {
    name: process.env.CLOUDINARY_CLOUD_NAME,
    key: process.env.CLOUDINARY_API_KEY,
    secret: process.env.CLOUDINARY_API_SECRET,
    url: process.env.CLOUDINARY_URL,
  };

  try {
    delete process.env.CLOUDINARY_CLOUD_NAME;
    delete process.env.CLOUDINARY_API_KEY;
    delete process.env.CLOUDINARY_API_SECRET;
    process.env.CLOUDINARY_URL = "cloudinary://testkey:testsecret@testcloud";

    assert.equal(isCloudinaryConfigured(), true);
    assert.deepEqual(getCloudinaryCredentials(), {
      cloud_name: "testcloud",
      api_key: "testkey",
      api_secret: "testsecret",
    });

    delete process.env.CLOUDINARY_URL;
    assert.equal(isCloudinaryConfigured(), false);
    assert.equal(getCloudinaryCredentials(), null);
  } finally {
    if (prevEnv.name !== undefined) process.env.CLOUDINARY_CLOUD_NAME = prevEnv.name;
    else delete process.env.CLOUDINARY_CLOUD_NAME;
    if (prevEnv.key !== undefined) process.env.CLOUDINARY_API_KEY = prevEnv.key;
    else delete process.env.CLOUDINARY_API_KEY;
    if (prevEnv.secret !== undefined) process.env.CLOUDINARY_API_SECRET = prevEnv.secret;
    else delete process.env.CLOUDINARY_API_SECRET;
    if (prevEnv.url !== undefined) process.env.CLOUDINARY_URL = prevEnv.url;
    else delete process.env.CLOUDINARY_URL;
  }

  for (const url of Object.values(CLOUDINARY_IMAGE_MANIFEST)) {
    assert.equal(isCloudinaryUrl(url), true);
  }

  assert.equal(
    isCloudinaryUrl(resolveLegacyImageToCloudinary("/catalog/categories/indoor-plants.jpg")),
    true
  );
  assert.equal(
    isCloudinaryUrl(resolveLegacyImageToCloudinary("catalog/products/monstera-deliciosa.jpg")),
    true
  );
  assert.equal(
    isCloudinaryUrl(resolveLegacyImageToCloudinary("/catalog/products/monstera-deliciosa.jpg?v=2")),
    true
  );
  assert.equal(
    isCloudinaryUrl(resolveLegacyImageToCloudinary("/favicon.png?v=1")),
    true
  );
  assert.equal(
    isCloudinaryUrl(resolveLegacyImageToCloudinary("http://localhost:5001/uploads/profiles/profiles_1795070885005_896d6b5efd26.jpg")),
    true
  );
  assert.equal(resolveLegacyImageToCloudinary(""), null);
  assert.equal(resolveLegacyImageToCloudinary(null), null);
  assert.equal(resolveLegacyImageToCloudinary("/unknown/missing.jpg"), null);
});

test("Cloudinary seeding, database migration, and upload controllers reject fallbacks and store Cloudinary URLs", async (t) => {
  const dbName = `greenleaf_cloudinary_test_${randomUUID().replaceAll("-", "")}`;
  await mongoose.connect(mongoUri, { dbName, serverSelectionTimeoutMS: 5000 });
  t.after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  process.env.JWT_SECRET = "cloudinary-test-secret";
  await Promise.all([Category.init(), Product.init(), User.init(), Order.init()]);

  await seedCatalogIfNeeded();
  const seededCategories = await Category.find().lean();
  const seededProducts = await Product.find().lean();
  assert.equal(seededCategories.length, 4);
  assert.equal(seededProducts.length, 27);
  for (const cat of seededCategories) {
    assert.equal(isCloudinaryUrl(cat.image), true);
  }
  for (const prod of seededProducts) {
    assert.equal(prod.images.length, 4);
    for (const img of prod.images) {
      assert.equal(isCloudinaryUrl(img), true);
    }
  }

  const prevEnv = {
    name: process.env.CLOUDINARY_CLOUD_NAME,
    key: process.env.CLOUDINARY_API_KEY,
    secret: process.env.CLOUDINARY_API_SECRET,
    url: process.env.CLOUDINARY_URL,
  };
  process.env.CLOUDINARY_CLOUD_NAME = "fncqn1wg";
  process.env.CLOUDINARY_API_KEY = "test-key";
  process.env.CLOUDINARY_API_SECRET = "test-secret";
  t.after(() => {
    if (prevEnv.name !== undefined) process.env.CLOUDINARY_CLOUD_NAME = prevEnv.name;
    else delete process.env.CLOUDINARY_CLOUD_NAME;
    if (prevEnv.key !== undefined) process.env.CLOUDINARY_API_KEY = prevEnv.key;
    else delete process.env.CLOUDINARY_API_KEY;
    if (prevEnv.secret !== undefined) process.env.CLOUDINARY_API_SECRET = prevEnv.secret;
    else delete process.env.CLOUDINARY_API_SECRET;
    if (prevEnv.url !== undefined) process.env.CLOUDINARY_URL = prevEnv.url;
    else delete process.env.CLOUDINARY_URL;
  });

  let uploadCalls = 0;
  let destroyCalls = 0;
  const destroyedPublicIds = [];
  const capturedUploadOptions = [];
  t.mock.method(cloudinary.uploader, "upload", async (_src, opts = {}) => {
    uploadCalls += 1;
    capturedUploadOptions.push(opts);
    assert.equal("migrateExternalUrl" in opts, false);
    if (_src === "https://example.com/unavailable-image.jpg") {
      throw new Error("Cloudinary fixture upload failed");
    }
    const folder = opts.folder || "greenleaf_general";
    const id = opts.public_id || `mock_${uploadCalls}`;
    return {
      secure_url: `https://res.cloudinary.com/fncqn1wg/image/upload/v1799999999/${folder}/${id}.jpg`,
      public_id: `${folder}/${id}`,
    };
  });
  t.mock.method(cloudinary.uploader, "destroy", async (publicId) => {
    destroyCalls += 1;
    destroyedPublicIds.push(publicId);
    return { result: "ok" };
  });

  const legacyCat = await Category.create({
    name: "Legacy Ferns",
    image: "/catalog/categories/indoor-plants.jpg",
  });
  const externalCat = await Category.create({
    name: "External Orchids",
    image: "https://example.com/orchid.jpg",
  });
  const legacyProd = await Product.create({
    name: "Legacy Monstera",
    description: "Legacy fixture product",
    category: legacyCat._id,
    price: 500,
    stock: 5,
    images: ["/catalog/products/monstera-deliciosa.jpg", tinyPngBase64, "https://example.com/fern.jpg"],
  });
  const legacyUser = await User.create({
    name: "Legacy User",
    email: "legacy-user@example.test",
    googleId: "legacy-google-id",
    profileImage: "/uploads/profiles/profiles_1795070885005_896d6b5efd26.jpg",
  });
  const legacyOrder = await Order.create({
    number: "GL-CLD-1",
    user: legacyUser._id,
    checkoutKey: randomUUID(),
    customer: { name: legacyUser.name, email: legacyUser.email },
    address: {
      fullName: "Legacy User",
      phone: "9876543210",
      addressLine1: "12 Garden Way",
      city: "Kochi",
      state: "Kerala",
      postalCode: "682001",
      country: "India",
    },
    items: [
      {
        product: legacyProd._id,
        name: "Empty image item",
        image: "",
        quantity: 1,
        unitAmount: 100,
      },
      {
        product: legacyProd._id,
        name: legacyProd.name,
        image: "/catalog/products/monstera-deliciosa.jpg",
        quantity: 1,
        unitAmount: 500,
      },
    ],
    subtotal: 600,
    discount: 0,
    shipping: 0,
    tax: 0,
    total: 600,
    status: "Pending",
    payment: { method: "cod", status: "pending" },
  });

  const tempDiskDir = path.resolve(process.cwd(), "uploads", "temp_mig_test");
  await fs.mkdir(tempDiskDir, { recursive: true });
  const tempDiskFile = path.join(tempDiskDir, "temp_avatar.png");
  await fs.writeFile(tempDiskFile, Buffer.from(tinyPngBase64.split(",")[1], "base64"));
  t.after(async () => {
    await fs.rm(tempDiskDir, { recursive: true, force: true }).catch(() => {});
  });

  const diskUser = await User.create({
    name: "Disk Upload User",
    email: "disk-user@example.test",
    googleId: "disk-google-id",
    profileImage: "/uploads/temp_mig_test/temp_avatar.png",
  });

  const firstMigration = await migrateDatabaseImagesToCloudinary();
  assert.equal(firstMigration.categoriesUpdated, 2);
  assert.equal(firstMigration.productsUpdated, 1);
  assert.equal(firstMigration.usersUpdated, 2);
  assert.equal(firstMigration.ordersUpdated, 1);
  assert.equal(capturedUploadOptions.length >= 3, true);

  const migratedCat = await Category.findById(legacyCat._id).lean();
  const migratedExternalCat = await Category.findById(externalCat._id).lean();
  const migratedProd = await Product.findById(legacyProd._id).lean();
  const migratedUser = await User.findById(legacyUser._id).lean();
  const migratedDiskUser = await User.findById(diskUser._id).lean();
  const migratedOrder = await Order.findById(legacyOrder._id).lean();

  assert.equal(isCloudinaryUrl(migratedCat.image), true);
  assert.equal(isCloudinaryUrl(migratedExternalCat.image), true);
  assert.equal(migratedProd.images.every((img) => isCloudinaryUrl(img)), true);
  assert.equal(isCloudinaryUrl(migratedUser.profileImage), true);
  assert.equal(isCloudinaryUrl(migratedDiskUser.profileImage), true);
  assert.equal(isCloudinaryUrl(migratedOrder.items[1].image), true);

  const secondMigration = await migrateDatabaseImagesToCloudinary();
  assert.deepEqual(secondMigration, {
    categoriesUpdated: 0,
    productsUpdated: 0,
    usersUpdated: 0,
    ordersUpdated: 0,
  });

  const adminUser = await User.create({
    name: "Admin Tester",
    email: "admin-cld@example.test",
    googleId: "admin-cld-id",
    role: "admin",
  });

  const app = express();
  app.use(express.json({ limit: "10mb" }));
  app.use("/admin", adminRoutes);
  app.use("/auth", authRoutes);

  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    listener.once("error", reject);
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const origin = `http://127.0.0.1:${server.address().port}`;
  const adminToken = jwt.sign(
    { userId: adminUser._id, role: "admin", tokenVersion: 0 },
    process.env.JWT_SECRET
  );
  const userToken = jwt.sign(
    { userId: legacyUser._id, role: "customer", tokenVersion: 0 },
    process.env.JWT_SECRET
  );

  const catUploadRes = await fetch(`${origin}/admin/categories/upload-image`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ image: tinyPngBase64 }),
  });
  assert.equal(catUploadRes.status, 200);
  const catUploadBody = await catUploadRes.json();
  assert.equal(isCloudinaryUrl(catUploadBody.url), true);

  const catUrlUploadRes = await fetch(`${origin}/admin/categories/upload-image`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ image: "https://example.com/category-banner.jpg" }),
  });
  assert.equal(catUrlUploadRes.status, 200);
  const catUrlUploadBody = await catUrlUploadRes.json();
  assert.equal(isCloudinaryUrl(catUrlUploadBody.url), true);

  const prodUploadRes = await fetch(`${origin}/admin/products/upload-image`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ images: [tinyPngBase64, "https://example.com/plant-url.jpg"] }),
  });
  assert.equal(prodUploadRes.status, 200);
  const prodUploadBody = await prodUploadRes.json();
  assert.equal(Array.isArray(prodUploadBody.urls), true);
  assert.equal(prodUploadBody.urls.length, 2);
  assert.equal(prodUploadBody.urls.every((u) => isCloudinaryUrl(u)), true);

  const destroyCountBeforeFailure = destroyedPublicIds.length;
  const newUploadId = `greenleaf_products/mock_${uploadCalls + 1}`;
  const failedUpload = await fetch(`${origin}/admin/products/upload-image`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({
      images: [tinyPngBase64, prodUploadBody.urls[0], "https://example.com/unavailable-image.jpg"],
    }),
  });
  assert.equal(failedUpload.status, 500);
  assert.deepEqual(destroyedPublicIds.slice(destroyCountBeforeFailure), [newUploadId]);

  const prevGoogleClientId = process.env.GOOGLE_CLIENT_ID;
  process.env.GOOGLE_CLIENT_ID = "google-test-client-id";
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const target = String(url);
    if (target.startsWith("https://oauth2.googleapis.com/tokeninfo")) {
      return new Response(
        JSON.stringify({
          aud: "google-test-client-id",
          expires_in: "3600",
          sub: "google-sub-cld-1",
          email: "google-cld@example.test",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    if (target === "https://www.googleapis.com/oauth2/v3/userinfo") {
      return new Response(
        JSON.stringify({
          sub: "google-sub-cld-1",
          email: "google-cld@example.test",
          email_verified: true,
          name: "Google Cloud Tester",
          picture: "https://lh3.googleusercontent.com/a/test-avatar",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }
    return originalFetch(url, init);
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (prevGoogleClientId !== undefined) process.env.GOOGLE_CLIENT_ID = prevGoogleClientId;
    else delete process.env.GOOGLE_CLIENT_ID;
  });

  const googleRes = await originalFetch(`${origin}/auth/google`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ accessToken: "mock-google-access-token" }),
  });
  assert.equal(googleRes.status, 200);
  const googleBody = await googleRes.json();
  assert.equal(isCloudinaryUrl(googleBody.user.profileImage), true);
  globalThis.fetch = originalFetch;

  const photoUploadRes = await fetch(`${origin}/auth/me/photo`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${userToken}`,
    },
    body: JSON.stringify({ profileImage: tinyPngBase64 }),
  });
  assert.equal(photoUploadRes.status, 200);
  const photoUploadBody = await photoUploadRes.json();
  assert.equal(isCloudinaryUrl(photoUploadBody.profileImage), true);

  const photoDeleteRes = await fetch(`${origin}/auth/me/photo`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${userToken}` },
  });
  assert.equal(photoDeleteRes.status, 200);
  assert.equal(destroyCalls >= 1, true);

  const badUploadRes = await fetch(`${origin}/auth/me/photo`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${userToken}`,
    },
    body: JSON.stringify({ profileImage: "not-an-image" }),
  });
  assert.equal(badUploadRes.status, 400);

  delete process.env.CLOUDINARY_CLOUD_NAME;
  delete process.env.CLOUDINARY_API_KEY;
  delete process.env.CLOUDINARY_API_SECRET;
  delete process.env.CLOUDINARY_URL;

  const noConfigPhotoRes = await fetch(`${origin}/auth/me/photo`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${userToken}`,
    },
    body: JSON.stringify({ profileImage: tinyPngBase64 }),
  });
  assert.equal(noConfigPhotoRes.status, 500);
  const refreshedUser = await User.findById(legacyUser._id).lean();
  assert.equal(refreshedUser.profileImage, "");

  const noConfigCatRes = await fetch(`${origin}/admin/categories/upload-image`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ image: tinyPngBase64 }),
  });
  assert.equal(noConfigCatRes.status, 500);

  const noConfigProdRes = await fetch(`${origin}/admin/products/upload-image`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ image: tinyPngBase64 }),
  });
  assert.equal(noConfigProdRes.status, 500);

  const noConfigProdUrlRes = await fetch(`${origin}/admin/products/upload-image`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${adminToken}`,
    },
    body: JSON.stringify({ image: "https://example.com/plant.jpg" }),
  });
  assert.equal(noConfigProdUrlRes.status, 500);

  // Restore Cloudinary mock credentials to verify safe orphan cleanup
  process.env.CLOUDINARY_CLOUD_NAME = "fncqn1wg";
  process.env.CLOUDINARY_API_KEY = "test-key";
  process.env.CLOUDINARY_API_SECRET = "test-secret";

  const manifestSample = Object.values(CLOUDINARY_IMAGE_MANIFEST)[0];
  const orderUsedUrl = "https://res.cloudinary.com/fncqn1wg/image/upload/v1799999999/greenleaf_products/order_keep.jpg";
  const orphanCustomUrl = "https://res.cloudinary.com/fncqn1wg/image/upload/v1799999999/greenleaf_products/orphan_remove.jpg";

  await Order.create({
    number: "GL-CLD-ORPHAN-1",
    user: legacyUser._id,
    checkoutKey: randomUUID(),
    customer: { name: legacyUser.name, email: legacyUser.email },
    address: {
      fullName: "Legacy User",
      phone: "9876543210",
      addressLine1: "12 Garden Way",
      city: "Kochi",
      state: "Kerala",
      postalCode: "682001",
      country: "India",
    },
    items: [
      {
        product: legacyProd._id,
        name: "Order Keep Plant",
        image: orderUsedUrl,
        quantity: 1,
        unitAmount: 100,
      },
    ],
    subtotal: 100,
    shipping: 0,
    total: 100,
    status: "Delivered",
    payment: { method: "cod", status: "paid" },
  });

  destroyedPublicIds.length = 0;
  const cleanedIds = await cleanupOrphanedProductImages({
    removedUrls: [manifestSample, orderUsedUrl, orphanCustomUrl],
    excludeProductId: legacyProd._id,
    ProductModel: Product,
    OrderModel: Order,
  });
  assert.deepEqual(cleanedIds, ["greenleaf_products/orphan_remove"]);
  assert.deepEqual(destroyedPublicIds, ["greenleaf_products/orphan_remove"]);
});
