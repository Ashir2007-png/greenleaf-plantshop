import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import Category from "../models/Category.js";
import Order from "../models/Order.js";
import Product from "../models/Product.js";
import Review from "../models/Review.js";
import User from "../models/User.js";
import adminRoutes from "../routes/adminRoutes.js";
import productRoutes from "../routes/productRoutes.js";
import reviewRoutes from "../routes/reviewRoutes.js";
import { resetReviewRateLimits } from "../controllers/reviewController.js";

const mongoUri = process.env.GREENLEAF_ORDERS_TEST_URI;

function signUser(user) {
  return jwt.sign({ userId: user._id, role: user.role || "user", tokenVersion: user.tokenVersion || 0 }, process.env.JWT_SECRET, {
    expiresIn: "1h",
  });
}

test("product ratings and reviews complete workflow, validation and moderation", { skip: !mongoUri }, async (t) => {
  assert.match(mongoUri, /^mongodb:\/\/(127\.0\.0\.1|localhost):\d+(?:\/|$)/);
  const dbName = `greenleaf_reviews_test_${randomUUID().replaceAll("-", "")}`;
  await mongoose.connect(mongoUri, { dbName, serverSelectionTimeoutMS: 5000 });
  t.after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  process.env.JWT_SECRET = "isolated-reviews-test-secret";
  resetReviewRateLimits();
  await Promise.all([Order.init(), User.init(), Product.init(), Category.init(), Review.init()]);

  const app = express();
  app.use(express.json({ limit: "10mb" }));
  app.use("/products", productRoutes);
  app.use("/reviews", reviewRoutes);
  app.use("/admin", adminRoutes);

  const server = await new Promise((resolve, reject) => {
    const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    listener.once("error", reject);
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const origin = `http://127.0.0.1:${server.address().port}`;

  const [buyerA, buyerB, nonBuyer, pendingBuyer, cancelledBuyer, returnedBuyer, spammer, admin] = await User.create([
    { name: "Buyer A", email: "buyera@example.test", googleId: "buyera" },
    { name: "Buyer B", email: "buyerb@example.test", googleId: "buyerb" },
    { name: "Non Buyer", email: "nonbuyer@example.test", googleId: "nonbuyer" },
    { name: "Pending Buyer", email: "pending@example.test", googleId: "pending" },
    { name: "Cancelled Buyer", email: "cancelled@example.test", googleId: "cancelled" },
    { name: "Returned Buyer", email: "returned@example.test", googleId: "returned" },
    { name: "Spam Tester", email: "spam@example.test", googleId: "spam" },
    { name: "Admin Moderator", email: "admin@example.test", googleId: "admin", role: "admin" },
  ]);

  const category = await Category.create({ name: "Indoor Plants", image: "cat.jpg" });
  const product = await Product.create({
    name: "Monstera Deliciosa",
    description: "Lush tropical indoor plant",
    price: 900,
    discountPrice: 750,
    category: category._id,
    stock: 20,
    images: ["https://res.cloudinary.com/demo/image/upload/v1/sample.jpg"],
    isPublished: true,
    isBlocked: false,
    isDeleted: false,
  });

  const baseAddress = {
    fullName: "Customer",
    phone: "9000000000",
    addressLine1: "123 Botanical Lane",
    city: "Kochi",
    state: "Kerala",
    postalCode: "682001",
    country: "India",
  };

  const makeOrderDoc = (idx, userDoc, overrides = {}) => ({
    number: `GL-TEST-${idx}`,
    user: userDoc._id,
    checkoutKey: `chk-${idx}-${userDoc._id}`,
    customer: { name: userDoc.name, email: userDoc.email },
    address: baseAddress,
    items: [{ product: product._id, name: product.name, image: "a.jpg", quantity: 1, unitAmount: 750 }],
    subtotal: 750,
    discount: 0,
    shipping: 0,
    tax: 0,
    total: 750,
    status: "Delivered",
    payment: { method: "cod", status: "paid" },
    ...overrides,
  });

  await Order.create([
    makeOrderDoc(1, buyerA, {
      items: [{ product: product._id, name: product.name, image: "a.jpg", quantity: 2, unitAmount: 750 }],
      subtotal: 1500,
      total: 1500,
    }),
    makeOrderDoc(2, buyerB, {
      items: [{ product: product._id, name: product.name, image: "a.jpg", quantity: 2, unitAmount: 750 }],
      subtotal: 1500,
      total: 1500,
      returnHistory: [
        {
          reason: "Damaged pot",
          status: "approved",
          requestedAt: new Date(),
          items: [{ itemIndex: 0, quantity: 1 }],
        },
      ],
    }),
    makeOrderDoc(3, pendingBuyer, {
      status: "Shipped",
      payment: { method: "cod", status: "pending" },
    }),
    makeOrderDoc(4, cancelledBuyer, {
      status: "Cancelled",
      payment: { method: "cod", status: "failed" },
    }),
    makeOrderDoc(5, returnedBuyer, {
      status: "Returned",
      returnHistory: [
        {
          reason: "Changed mind",
          status: "approved",
          requestedAt: new Date(),
          items: [{ itemIndex: 0, quantity: 1 }],
        },
      ],
    }),
    makeOrderDoc(6, spammer),
  ]);

  const callJson = async (url, { method = "GET", user = null, body = undefined } = {}) => {
    const headers = {};
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (user) headers.Authorization = `Bearer ${signUser(user)}`;
    const response = await fetch(`${origin}${url}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await response.json();
    return { status: response.status, data };
  };

  for (const [ineligibleUser, expectedStatus] of [
    [nonBuyer, 403],
    [pendingBuyer, 403],
    [cancelledBuyer, 403],
    [returnedBuyer, 403],
  ]) {
    const res = await callJson(`/products/${product._id}/reviews`, {
      method: "POST",
      user: ineligibleUser,
      body: { rating: 5, comment: "Attempting unauthorized review" },
    });
    assert.equal(res.status, expectedStatus);
  }

  for (const badRating of [0, 6, 4.5, -1, "abc"]) {
    const res = await callJson(`/products/${product._id}/reviews`, {
      method: "POST",
      user: buyerA,
      body: { rating: badRating, comment: "Rating range validation test comment" },
    });
    assert.equal(res.status, 400);
  }

  for (const xssPayload of ["<script>alert(1)</script> nice plant", "Great <img src=x onerror=alert(1)>", "javascript:alert(1)"]) {
    const res = await callJson(`/products/${product._id}/reviews`, {
      method: "POST",
      user: buyerA,
      body: { rating: 5, comment: xssPayload },
    });
    assert.equal(res.status, 400);
  }

  const badImgRes = await callJson(`/reviews/upload-image`, {
    method: "POST",
    user: buyerA,
    body: { image: "data:image/gif;base64,R0lGODlhAQABAAAAACw=" },
  });
  assert.equal(badImgRes.status, 400);

  const validImgUrl = "https://res.cloudinary.com/demo/image/upload/v1/greenleaf_reviews/leaf_photo.jpg";
  const createARes = await callJson(`/products/${product._id}/reviews`, {
    method: "POST",
    user: buyerA,
    body: {
      rating: 5,
      title: "Healthy tropical leaves",
      comment: "Arrived fresh in protective packaging and thriving indoors.",
      images: [validImgUrl],
    },
  });
  assert.equal(createARes.status, 201);
  assert.equal(createARes.data.summary.rating, 5);
  assert.equal(createARes.data.summary.totalReviews, 1);
  assert.equal(createARes.data.summary.breakdown[5], 1);
  const reviewAId = createARes.data.review._id;

  const duplicateRes = await callJson(`/products/${product._id}/reviews`, {
    method: "POST",
    user: buyerA,
    body: { rating: 4, comment: "Duplicate review attempt should fail" },
  });
  assert.equal(duplicateRes.status, 409);

  await assert.rejects(
    Review.create({
      product: product._id,
      user: buyerA._id,
      rating: 4,
      comment: "Direct DB duplicate insertion must fail via unique index",
    }),
    (err) => err?.code === 11000
  );

  const createBRes = await callJson(`/products/${product._id}/reviews`, {
    method: "POST",
    user: buyerB,
    body: {
      rating: 3,
      title: "One pot chipped, plant good",
      comment: "Kept one healthy plant after returning damaged extra pot.",
    },
  });
  assert.equal(createBRes.status, 201);
  assert.equal(createBRes.data.summary.rating, 4);
  assert.equal(createBRes.data.summary.totalReviews, 2);

  const otherEditRes = await callJson(`/reviews/${reviewAId}`, {
    method: "PUT",
    user: buyerB,
    body: { rating: 1, comment: "Trying to hijack another user review" },
  });
  assert.equal(otherEditRes.status, 403);

  const editARes = await callJson(`/reviews/${reviewAId}`, {
    method: "PUT",
    user: buyerA,
    body: {
      rating: 4,
      title: "Updated review title",
      comment: "Still thriving two weeks later with new unfurling leaves.",
      images: [validImgUrl],
    },
  });
  assert.equal(editARes.status, 200);
  assert.equal(editARes.data.review.rating, 4);
  assert.ok(editARes.data.review.editedAt);
  assert.equal(editARes.data.summary.rating, 3.5);

  const selfVoteRes = await callJson(`/reviews/${reviewAId}/vote`, {
    method: "POST",
    user: buyerA,
    body: { vote: "helpful" },
  });
  assert.equal(selfVoteRes.status, 403);

  const voteBRes = await callJson(`/reviews/${reviewAId}/vote`, {
    method: "POST",
    user: buyerB,
    body: { vote: "helpful" },
  });
  assert.equal(voteBRes.status, 200);
  assert.equal(voteBRes.data.helpfulCount, 1);
  assert.equal(voteBRes.data.userVote, "helpful");

  const voteNonBuyerRes = await callJson(`/reviews/${reviewAId}/vote`, {
    method: "POST",
    user: nonBuyer,
    body: { vote: "helpful" },
  });
  assert.equal(voteNonBuyerRes.status, 200);
  assert.equal(voteNonBuyerRes.data.helpfulCount, 2);

  const switchVoteRes = await callJson(`/reviews/${reviewAId}/vote`, {
    method: "POST",
    user: nonBuyer,
    body: { vote: "not_helpful" },
  });
  assert.equal(switchVoteRes.status, 200);
  assert.equal(switchVoteRes.data.helpfulCount, 1);
  assert.equal(switchVoteRes.data.notHelpfulCount, 1);

  const highestSort = await callJson(`/products/${product._id}/reviews?sort=highest`);
  assert.equal(highestSort.status, 200);
  assert.equal(highestSort.data.reviews[0].rating, 4);

  const lowestSort = await callJson(`/products/${product._id}/reviews?sort=lowest`);
  assert.equal(lowestSort.status, 200);
  assert.equal(lowestSort.data.reviews[0].rating, 3);

  const helpfulSort = await callJson(`/products/${product._id}/reviews?sort=helpful`);
  assert.equal(helpfulSort.status, 200);
  assert.equal(helpfulSort.data.reviews[0]._id, reviewAId);

  const filter3Star = await callJson(`/products/${product._id}/reviews?rating=3`);
  assert.equal(filter3Star.status, 200);
  assert.equal(filter3Star.data.reviews.length, 1);

  const adminAlterRes = await callJson(`/admin/reviews/${reviewAId}/moderate`, {
    method: "PATCH",
    user: admin,
    body: { action: "hide", reason: "Policy check", rating: 1 },
  });
  assert.equal(adminAlterRes.status, 403);

  const hideNoReason = await callJson(`/admin/reviews/${reviewAId}/moderate`, {
    method: "PATCH",
    user: admin,
    body: { action: "hide", reason: "" },
  });
  assert.equal(hideNoReason.status, 400);

  const hideValid = await callJson(`/admin/reviews/${reviewAId}/moderate`, {
    method: "PATCH",
    user: admin,
    body: { action: "hide", reason: "Contains off-topic promotional text" },
  });
  assert.equal(hideValid.status, 200);
  assert.equal(hideValid.data.review.isHidden, true);

  const publicAfterHide = await callJson(`/products/${product._id}/reviews`, { user: buyerA });
  assert.equal(publicAfterHide.status, 200);
  assert.equal(publicAfterHide.data.reviews.length, 1);
  assert.equal(publicAfterHide.data.summary.rating, 3);
  assert.equal(publicAfterHide.data.summary.totalReviews, 1);
  assert.match(publicAfterHide.data.eligibility.reason, /Contains off-topic promotional text/);

  const removeImageRes = await callJson(`/admin/reviews/${reviewAId}/images`, {
    method: "DELETE",
    user: admin,
    body: { imageUrl: validImgUrl },
  });
  assert.equal(removeImageRes.status, 200);
  assert.deepEqual(removeImageRes.data.images, []);

  const unhideRes = await callJson(`/admin/reviews/${reviewAId}/moderate`, {
    method: "PATCH",
    user: admin,
    body: { action: "unhide" },
  });
  assert.equal(unhideRes.status, 200);
  assert.equal(unhideRes.data.review.isHidden, false);

  const adminList = await callJson(`/admin/reviews?rating=3&q=damaged`, { user: admin });
  assert.equal(adminList.status, 200);
  assert.equal(adminList.data.reviews.length, 1);
  assert.equal(adminList.data.reviews[0].user._id, buyerB.id);
  assert.equal(adminList.data.reviews[0].product._id, product.id);

  const lastReviewPage = await callJson(`/admin/reviews?status=visible&sort=highest&limit=1&page=99`, { user: admin });
  assert.equal(lastReviewPage.status, 200);
  assert.equal(lastReviewPage.data.total, 2);
  assert.equal(lastReviewPage.data.page, 2);
  assert.equal(lastReviewPage.data.reviews[0]._id, createBRes.data.review._id);

  const deleteOtherAttempt = await callJson(`/reviews/${createBRes.data.review._id}`, {
    method: "DELETE",
    user: buyerA,
  });
  assert.equal(deleteOtherAttempt.status, 403);

  const deleteOwnRes = await callJson(`/reviews/${createBRes.data.review._id}`, {
    method: "DELETE",
    user: buyerB,
  });
  assert.equal(deleteOwnRes.status, 200);
  assert.equal(deleteOwnRes.data.summary.totalReviews, 1);
  assert.equal(deleteOwnRes.data.summary.rating, 4);

  const deleteAbusive = await callJson(`/admin/reviews/${reviewAId}`, {
    method: "DELETE",
    user: admin,
    body: { reason: "Abusive language" },
  });
  assert.equal(deleteAbusive.status, 200);

  const refreshedProduct = await Product.findById(product._id).lean();
  assert.equal(refreshedProduct.rating, 0);
  assert.equal(refreshedProduct.reviews, 0);

  const resubmitAfterDelete = await callJson(`/products/${product._id}/reviews`, {
    method: "POST",
    user: buyerA,
    body: { rating: 5, comment: "Trying to bypass moderation deletion" },
  });
  assert.equal(resubmitAfterDelete.status, 403);

  const spamFirst = await callJson(`/products/${product._id}/reviews`, {
    method: "POST",
    user: spammer,
    body: { rating: 5, comment: "Initial valid review before rapid edits" },
  });
  assert.equal(spamFirst.status, 201);
  for (let i = 0; i < 5; i += 1) {
    const editStep = await callJson(`/reviews/${spamFirst.data.review._id}`, {
      method: "PUT",
      user: spammer,
      body: { rating: 5, comment: `Rapid update check iteration ${i}` },
    });
    assert.equal(editStep.status, 200);
  }
  const spamRes = await callJson(`/reviews/${spamFirst.data.review._id}`, {
    method: "PUT",
    user: spammer,
    body: { rating: 5, comment: "Seventh rapid request must be rate-limited" },
  });
  assert.equal(spamRes.status, 429);
});
