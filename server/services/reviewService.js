import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import Review from "../models/Review.js";
import Product from "../models/Product.js";
import Order from "../models/Order.js";
import User from "../models/User.js";
import { catalogSearch, isObjectId, queryText } from "../utils/catalog.js";
import { activeItemQuantity, returnedQuantities } from "../utils/returnItems.js";
import { invalidateCatalogCache } from "./catalogCache.js";
import { loadAuthUser } from "../middleware/authMiddleware.js";
import {
  destroyCloudinaryImage,
  isCloudinaryConfigured,
  uploadImageToCloudinary,
} from "../config/cloudinary.js";
import { validateProductBase64Image } from "./imageService.js";

const MAX_REVIEW_IMAGES = 4;
const MAX_REVIEW_IMAGE_BYTES = 5 * 1024 * 1024;
const REVIEW_RATE_WINDOW_MS = 10 * 60 * 1000;
const REVIEW_RATE_MAX_ACTIONS = 6;
const reviewActionLog = new Map();

export function resetReviewRateLimits() {
  reviewActionLog.clear();
}

function checkReviewRateLimit(userId) {
  const key = String(userId);
  const now = Date.now();
  const windowStart = now - REVIEW_RATE_WINDOW_MS;
  const recent = (reviewActionLog.get(key) || []).filter((ts) => ts > windowStart);
  if (recent.length >= REVIEW_RATE_MAX_ACTIONS) {
    const oldest = recent[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + REVIEW_RATE_WINDOW_MS - now) / 1000));
    reviewActionLog.set(key, recent);
    return { allowed: false, retryAfterSeconds };
  }
  recent.push(now);
  reviewActionLog.set(key, recent);
  return { allowed: true, retryAfterSeconds: 0 };
}

function containsUnsafeMarkup(value) {
  return (
    /<[^>]*>/.test(value) ||
    /[<>]/.test(value) ||
    /javascript\s*:/i.test(value) ||
    /\bon[a-z]+\s*=/i.test(value)
  );
}

function stripControlChars(input) {
  let out = "";
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (
      code <= 0x08 ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      code === 0x7f
    ) {
      continue;
    }
    out += input[i];
  }
  return out;
}

function sanitizeAndValidateText(raw, { label, minLength = 0, maxLength = 1000, required = false }) {
  if (raw === undefined || raw === null) {
    if (required) {
      return { error: `${label} is required` };
    }
    return { value: "" };
  }
  if (typeof raw !== "string") {
    return { error: `${label} must be text` };
  }
  const cleaned = stripControlChars(raw).trim();
  if (!cleaned) {
    if (required) {
      return { error: `${label} is required` };
    }
    return { value: "" };
  }
  if (containsUnsafeMarkup(cleaned)) {
    return { error: `${label} cannot contain HTML tags or script expressions` };
  }
  if (minLength > 0 && cleaned.length < minLength) {
    return { error: `${label} must be at least ${minLength} characters` };
  }
  if (cleaned.length > maxLength) {
    return { error: `${label} cannot exceed ${maxLength} characters` };
  }
  return { value: cleaned };
}

function parseValidRating(raw) {
  const num = Number(raw);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 1 || num > 5) {
    return null;
  }
  return num;
}

function isCloudinaryReviewImageUrl(value) {
  if (typeof value !== "string") return false;
  return /^https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/(?:v\d+\/)?greenleaf_reviews\/[a-z0-9_/-]+\.(?:jpg|jpeg|png|webp)$/i.test(
    value.trim()
  );
}

function extractReviewPublicId(url) {
  if (typeof url !== "string") return null;
  const match = url
    .trim()
    .match(/\/image\/upload\/(?:v\d+\/)?(greenleaf_reviews\/[a-z0-9_/-]+)\.[a-z0-9]+$/i);
  return match ? match[1] : null;
}

async function destroyRemovedReviewImages(urls) {
  if (!Array.isArray(urls) || !urls.length) return;
  await Promise.all(
    urls.map((url) => {
      const publicId = extractReviewPublicId(url);
      if (!publicId) return Promise.resolve();
      return destroyCloudinaryImage(publicId).catch(() => null);
    })
  );
}

function validateBase64ReviewImage(dataUrl) {
  if (typeof dataUrl !== "string") return { valid: false, message: "Invalid image format" };
  const check = validateProductBase64Image(dataUrl, {
    maxBytes: MAX_REVIEW_IMAGE_BYTES,
    minWidth: 1,
    minHeight: 1,
    requireSquare: false,
  });
  if (!check.valid) {
    if (check.message.includes("Only JPEG, PNG, and WebP")) {
      return { valid: false, message: "Only JPEG, PNG, and WebP review images are allowed" };
    }
    if (check.message.includes("between 1 byte")) {
      return { valid: false, message: "Each review image must be under 5 MB" };
    }
    return { valid: false, message: check.message };
  }
  return { valid: true, value: check.value };
}

async function resolveReviewImages(rawImages) {
  if (rawImages === undefined || rawImages === null) return [];
  if (!Array.isArray(rawImages)) {
    throw new Error("Review images must be a list");
  }
  if (rawImages.length > MAX_REVIEW_IMAGES) {
    throw new Error(`Maximum ${MAX_REVIEW_IMAGES} images allowed per review`);
  }
  const resolved = [];
  for (const item of rawImages) {
    if (typeof item !== "string" || !item.trim()) continue;
    const trimmed = item.trim();
    if (isCloudinaryReviewImageUrl(trimmed)) {
      resolved.push(trimmed);
      continue;
    }
    const check = validateBase64ReviewImage(trimmed);
    if (!check.valid) {
      throw new Error(check.message);
    }
    if (!isCloudinaryConfigured()) {
      throw new Error("Cloudinary image storage is not configured");
    }
    const uploaded = await uploadImageToCloudinary(check.value, {
      folder: "greenleaf_reviews",
      transformation: [
        { width: 1000, height: 1000, crop: "limit" },
        { quality: "auto", fetch_format: "auto" },
      ],
    });
    if (!uploaded?.secure_url) {
      throw new Error("Could not upload review image to Cloudinary");
    }
    resolved.push(uploaded.secure_url);
  }
  return resolved.slice(0, MAX_REVIEW_IMAGES);
}

async function readOptionalViewer(authHeader) {
  if (!authHeader || typeof authHeader !== "string" || !authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.split(" ")[1];
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await loadAuthUser(decoded.userId);
    if (!user || user.isBlocked) return null;
    if (decoded.tokenVersion !== undefined && decoded.tokenVersion !== (user.tokenVersion || 0)) {
      return null;
    }
    if (
      decoded.tokenVersion === undefined &&
      user.passwordChangedAt &&
      (!decoded.iat || decoded.iat * 1000 < user.passwordChangedAt.getTime())
    ) {
      return null;
    }
    return user;
  } catch {
    return null;
  }
}

export async function checkUserReviewEligibility(userId, productId) {
  const orders = await Order.find({
    user: userId,
    "items.product": productId,
  })
    .select("status items returnHistory")
    .lean();

  let hasDeliveredKept = false;
  let hasReturnedAll = false;
  let hasPendingOrder = false;
  let hasCancelledOnly = false;

  for (const order of orders) {
    if (order.status === "Cancelled") {
      hasCancelledOnly = true;
      continue;
    }
    if (order.status === "Returned") {
      hasReturnedAll = true;
      continue;
    }
    if (order.status !== "Delivered") {
      hasPendingOrder = true;
      continue;
    }
    const returned = returnedQuantities(order);
    let keptForOrder = 0;
    let cancelledAllForProduct = true;
    order.items.forEach((item, idx) => {
      if (String(item.product) === String(productId)) {
        const activeQty = activeItemQuantity(item);
        if (activeQty > 0) cancelledAllForProduct = false;
        keptForOrder += Math.max(0, activeQty - Number(returned[idx] || 0));
      }
    });
    if (keptForOrder > 0) {
      hasDeliveredKept = true;
      break;
    } else if (cancelledAllForProduct) {
      hasCancelledOnly = true;
    } else {
      hasReturnedAll = true;
    }
  }

  if (hasDeliveredKept) {
    return { eligible: true, reason: "" };
  }
  if (hasReturnedAll) {
    return { eligible: false, reason: "Returned products are not eligible for reviews." };
  }
  if (hasPendingOrder) {
    return { eligible: false, reason: "You can write a review after your order is delivered." };
  }
  if (hasCancelledOnly) {
    return { eligible: false, reason: "Cancelled orders are not eligible for reviews." };
  }
  return { eligible: false, reason: "Only customers who purchased and received this product can review it." };
}

export async function recalculateProductRating(productId) {
  const objectId = new mongoose.Types.ObjectId(String(productId));
  const grouped = await Review.aggregate([
    {
      $match: {
        product: objectId,
        isHidden: false,
        isDeleted: false,
      },
    },
    {
      $group: {
        _id: "$rating",
        count: { $sum: 1 },
      },
    },
  ]);

  const breakdown = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let totalCount = 0;
  let ratingSum = 0;

  for (const row of grouped) {
    const star = Number(row._id);
    const count = Number(row.count || 0);
    if (star >= 1 && star <= 5) {
      breakdown[star] = count;
      totalCount += count;
      ratingSum += star * count;
    }
  }

  const averageRating = totalCount > 0 ? Math.round((ratingSum / totalCount) * 10) / 10 : 0;

  await Product.updateOne(
    { _id: objectId },
    {
      $set: {
        rating: averageRating,
        reviews: totalCount,
        ratingBreakdown: breakdown,
      },
    }
  );
  invalidateCatalogCache();

  return { rating: averageRating, totalReviews: totalCount, breakdown };
}

function serializePublicReview(review, viewerId = null) {
  const viewerStr = viewerId ? String(viewerId) : null;
  const helpfulVotes = Array.isArray(review.helpfulVotes) ? review.helpfulVotes : [];
  const notHelpfulVotes = Array.isArray(review.notHelpfulVotes) ? review.notHelpfulVotes : [];
  let userVote = null;
  if (viewerStr) {
    if (helpfulVotes.some((id) => String(id) === viewerStr)) {
      userVote = "helpful";
    } else if (notHelpfulVotes.some((id) => String(id) === viewerStr)) {
      userVote = "not_helpful";
    }
  }

  return {
    _id: review._id,
    product: review.product,
    rating: review.rating,
    title: review.title || "",
    comment: review.comment,
    images: Array.isArray(review.images) ? review.images : [],
    helpfulCount: review.helpfulCount || helpfulVotes.length || 0,
    notHelpfulCount: review.notHelpfulCount || notHelpfulVotes.length || 0,
    userVote,
    verifiedPurchase: Boolean(review.verifiedPurchase),
    isOwner: viewerStr ? String(review.user?._id || review.user) === viewerStr : false,
    isHidden: Boolean(review.isHidden),
    hiddenReason: review.isHidden ? review.hiddenReason || "" : "",
    isDeleted: Boolean(review.isDeleted),
    deletedReason: review.isDeleted ? review.deletedReason || "" : "",
    editedAt: review.editedAt || null,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
    author: {
      _id: review.user?._id || review.user,
      name: review.user?.name || "Verified Buyer",
      profileImage: review.user?.profileImage || "",
    },
  };
}

export async function uploadReviewImage({ user, image } = {}) {
  try {
    if (user?.role === "admin") {
      return { status: 403, body: { message: "Admins cannot upload customer review images" } };
    }
    const check = validateBase64ReviewImage(image);
    if (!check.valid) {
      return { status: 400, body: { message: check.message } };
    }
    if (!isCloudinaryConfigured()) {
      return { status: 500, body: { message: "Cloudinary image storage is not configured" } };
    }
    const result = await uploadImageToCloudinary(check.value, {
      folder: "greenleaf_reviews",
      transformation: [
        { width: 1000, height: 1000, crop: "limit" },
        { quality: "auto", fetch_format: "auto" },
      ],
    });
    if (!result?.secure_url) {
      return { status: 500, body: { message: "Could not upload review image" } };
    }
    return { status: 200, body: { url: result.secure_url } };
  } catch (err) {
    return { status: 500, body: { message: err?.message || "Could not upload review image" } };
  }
}

export async function getProductReviews({ productId, page: rawPage, limit: rawLimit, sort: rawSort, rating: rawRating, authHeader } = {}) {
  try {
    if (!isObjectId(productId)) {
      return { status: 400, body: { message: "Invalid product ID" } };
    }

    const [product, viewer] = await Promise.all([
      Product.findOne({ _id: productId, isDeleted: false })
        .select("_id rating reviews ratingBreakdown")
        .lean(),
      readOptionalViewer(authHeader),
    ]);

    if (!product) {
      return { status: 404, body: { message: "Product not found" } };
    }

    const page = Math.max(1, parseInt(rawPage, 10) || 1);
    const limit = Math.max(1, Math.min(30, parseInt(rawLimit, 10) || 8));
    const sort = queryText(rawSort) || "recent";
    const ratingParam = parseInt(rawRating, 10);

    const filter = {
      product: product._id,
      isHidden: false,
      isDeleted: false,
    };
    if (Number.isInteger(ratingParam) && ratingParam >= 1 && ratingParam <= 5) {
      filter.rating = ratingParam;
    }

    let sortSpec = { createdAt: -1, _id: -1 };
    if (sort === "highest") {
      sortSpec = { rating: -1, createdAt: -1, _id: -1 };
    } else if (sort === "lowest") {
      sortSpec = { rating: 1, createdAt: -1, _id: -1 };
    } else if (sort === "helpful") {
      sortSpec = { helpfulCount: -1, createdAt: -1, _id: -1 };
    }

    const [totalFiltered, reviewDocs, myReviewDoc] = await Promise.all([
      Review.countDocuments(filter),
      Review.find(filter)
        .populate("user", "name profileImage")
        .sort(sortSpec)
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      viewer && viewer.role !== "admin"
        ? Review.findOne({ product: product._id, user: viewer._id })
            .populate("user", "name profileImage")
            .lean()
        : Promise.resolve(null),
    ]);

    let eligibility = {
      canReview: false,
      reason: viewer ? "" : "Log in to review after purchasing and receiving this product.",
    };

    if (viewer) {
      if (viewer.role === "admin") {
        eligibility = {
          canReview: false,
          reason: "Admin accounts moderate reviews from the Admin Dashboard.",
        };
      } else if (myReviewDoc) {
        if (myReviewDoc.isDeleted) {
          eligibility = {
            canReview: false,
            reason: `Your review was removed by moderation${
              myReviewDoc.deletedReason ? `: ${myReviewDoc.deletedReason}` : "."
            }`,
          };
        } else if (myReviewDoc.isHidden) {
          eligibility = {
            canReview: false,
            reason: `Your review is currently hidden by moderation${
              myReviewDoc.hiddenReason ? `: ${myReviewDoc.hiddenReason}` : "."
            }`,
          };
        } else {
          eligibility = { canReview: false, reason: "You have already reviewed this product." };
        }
      } else {
        const check = await checkUserReviewEligibility(viewer._id, product._id);
        eligibility = { canReview: check.eligible, reason: check.reason };
      }
    }

    const totalPages = Math.max(1, Math.ceil(totalFiltered / limit));
    const safePage = Math.min(page, totalPages);

    const summary = {
      rating: Number(product.rating || 0),
      totalReviews: Number(product.reviews || 0),
      breakdown: {
        1: Number(product.ratingBreakdown?.[1] || 0),
        2: Number(product.ratingBreakdown?.[2] || 0),
        3: Number(product.ratingBreakdown?.[3] || 0),
        4: Number(product.ratingBreakdown?.[4] || 0),
        5: Number(product.ratingBreakdown?.[5] || 0),
      },
    };

    return {
      status: 200,
      body: {
        summary,
        reviews: reviewDocs.map((doc) => serializePublicReview(doc, viewer?._id)),
        pagination: {
          page: safePage,
          totalPages,
          total: totalFiltered,
          limit,
        },
        myReview: myReviewDoc ? serializePublicReview(myReviewDoc, viewer?._id) : null,
        eligibility,
      },
    };
  } catch {
    return { status: 500, body: { message: "Could not load product reviews" } };
  }
}

export async function createProductReview({ user, productId, rating: rawRating, title, comment, images } = {}) {
  try {
    if (user?.role === "admin") {
      return { status: 403, body: { message: "Admins cannot submit customer reviews" } };
    }

    if (!isObjectId(productId)) {
      return { status: 400, body: { message: "Invalid product ID" } };
    }

    const product = await Product.findOne({ _id: productId, isDeleted: false }).select("_id").lean();
    if (!product) {
      return { status: 404, body: { message: "Product not found" } };
    }

    const rating = parseValidRating(rawRating);
    if (!rating) {
      return { status: 400, body: { message: "Rating must be a whole number from 1 to 5 stars" } };
    }

    const titleCheck = sanitizeAndValidateText(title, {
      label: "Review title",
      minLength: 0,
      maxLength: 100,
      required: false,
    });
    if (titleCheck.error) {
      return { status: 400, body: { message: titleCheck.error } };
    }

    const commentCheck = sanitizeAndValidateText(comment, {
      label: "Review comment",
      minLength: 5,
      maxLength: 1000,
      required: true,
    });
    if (commentCheck.error) {
      return { status: 400, body: { message: commentCheck.error } };
    }

    const rateCheck = checkReviewRateLimit(user._id);
    if (!rateCheck.allowed) {
      return {
        status: 429,
        body: {
          message: `Too many review submissions. Please wait ${rateCheck.retryAfterSeconds} seconds before trying again.`,
        },
      };
    }

    const existing = await Review.findOne({ product: product._id, user: user._id }).lean();
    if (existing) {
      if (existing.isDeleted || existing.isHidden) {
        const modReason = existing.deletedReason || existing.hiddenReason;
        return {
          status: 403,
          body: {
            message: modReason
              ? `Your review for this product was moderated (${modReason}) and cannot be resubmitted.`
              : "Your review for this product was moderated and cannot be resubmitted.",
          },
        };
      }
      return { status: 409, body: { message: "You have already reviewed this product" } };
    }

    const eligibility = await checkUserReviewEligibility(user._id, product._id);
    if (!eligibility.eligible) {
      return { status: 403, body: { message: eligibility.reason } };
    }

    let uploadedImages = [];
    try {
      uploadedImages = await resolveReviewImages(images);
    } catch (imgErr) {
      return { status: 400, body: { message: imgErr.message || "Invalid review image" } };
    }

    const created = await Review.create({
      product: product._id,
      user: user._id,
      rating,
      title: titleCheck.value,
      comment: commentCheck.value,
      images: uploadedImages,
      verifiedPurchase: true,
    });

    await created.populate("user", "name profileImage");
    const summary = await recalculateProductRating(product._id);

    return {
      status: 201,
      body: {
        message: "Review submitted successfully",
        review: serializePublicReview(created.toObject(), user._id),
        summary,
      },
    };
  } catch (err) {
    if (err?.code === 11000) {
      return { status: 409, body: { message: "You have already reviewed this product" } };
    }
    return { status: 500, body: { message: "Could not submit review" } };
  }
}

export async function updateMyReview({ user, reviewId, rating: rawRating, title, comment, images } = {}) {
  try {
    if (user?.role === "admin") {
      return { status: 403, body: { message: "Admins cannot edit customer review content" } };
    }

    if (!isObjectId(reviewId)) {
      return { status: 400, body: { message: "Invalid review ID" } };
    }

    const review = await Review.findById(reviewId);
    if (!review) {
      return { status: 404, body: { message: "Review not found" } };
    }

    if (String(review.user) !== String(user._id)) {
      return { status: 403, body: { message: "You can only edit your own reviews" } };
    }

    if (review.isHidden || review.isDeleted) {
      return { status: 403, body: { message: "Moderated reviews cannot be edited" } };
    }

    const rating = parseValidRating(rawRating);
    if (!rating) {
      return { status: 400, body: { message: "Rating must be a whole number from 1 to 5 stars" } };
    }

    const titleCheck = sanitizeAndValidateText(title, {
      label: "Review title",
      minLength: 0,
      maxLength: 100,
      required: false,
    });
    if (titleCheck.error) {
      return { status: 400, body: { message: titleCheck.error } };
    }

    const commentCheck = sanitizeAndValidateText(comment, {
      label: "Review comment",
      minLength: 5,
      maxLength: 1000,
      required: true,
    });
    if (commentCheck.error) {
      return { status: 400, body: { message: commentCheck.error } };
    }

    const rateCheck = checkReviewRateLimit(user._id);
    if (!rateCheck.allowed) {
      return {
        status: 429,
        body: {
          message: `Too many review updates. Please wait ${rateCheck.retryAfterSeconds} seconds before trying again.`,
        },
      };
    }

    const previousImages = Array.isArray(review.images) ? [...review.images] : [];
    let nextImages = previousImages;
    if (images !== undefined) {
      try {
        nextImages = await resolveReviewImages(images);
      } catch (imgErr) {
        return { status: 400, body: { message: imgErr.message || "Invalid review image" } };
      }
    }

    review.rating = rating;
    review.title = titleCheck.value;
    review.comment = commentCheck.value;
    review.images = nextImages;
    review.editedAt = new Date();

    await review.save();
    await review.populate("user", "name profileImage");

    const removed = previousImages.filter((url) => !nextImages.includes(url));
    if (removed.length) {
      destroyRemovedReviewImages(removed).catch(() => null);
    }

    const summary = await recalculateProductRating(review.product);

    return {
      status: 200,
      body: {
        message: "Review updated successfully",
        review: serializePublicReview(review.toObject(), user._id),
        summary,
      },
    };
  } catch {
    return { status: 500, body: { message: "Could not update review" } };
  }
}

export async function deleteMyReview({ user, reviewId } = {}) {
  try {
    if (!isObjectId(reviewId)) {
      return { status: 400, body: { message: "Invalid review ID" } };
    }

    const review = await Review.findById(reviewId);
    if (!review || review.isDeleted) {
      return { status: 404, body: { message: "Review not found" } };
    }

    if (String(review.user) !== String(user._id)) {
      return { status: 403, body: { message: "You can only delete your own reviews" } };
    }

    if (review.isHidden) {
      return { status: 403, body: { message: "Moderated reviews cannot be deleted by the author" } };
    }

    const productId = review.product;
    const oldImages = Array.isArray(review.images) ? [...review.images] : [];

    await Review.deleteOne({ _id: review._id });
    if (oldImages.length) {
      destroyRemovedReviewImages(oldImages).catch(() => null);
    }

    const summary = await recalculateProductRating(productId);
    return { status: 200, body: { message: "Review deleted successfully", summary } };
  } catch {
    return { status: 500, body: { message: "Could not delete review" } };
  }
}

export async function voteReview({ user, reviewId, vote } = {}) {
  try {
    if (user?.role === "admin") {
      return { status: 403, body: { message: "Admins cannot vote on customer reviews" } };
    }

    if (!isObjectId(reviewId)) {
      return { status: 400, body: { message: "Invalid review ID" } };
    }

    if (vote !== "helpful" && vote !== "not_helpful") {
      return { status: 400, body: { message: "Vote must be 'helpful' or 'not_helpful'" } };
    }

    const review = await Review.findById(reviewId);
    if (!review || review.isHidden || review.isDeleted) {
      return { status: 404, body: { message: "Review not found" } };
    }

    if (String(review.user) === String(user._id)) {
      return { status: 403, body: { message: "You cannot vote on your own review" } };
    }

    const voterIdStr = String(user._id);
    const inHelpful = review.helpfulVotes.some((id) => String(id) === voterIdStr);
    const inNotHelpful = review.notHelpfulVotes.some((id) => String(id) === voterIdStr);

    review.helpfulVotes = review.helpfulVotes.filter((id) => String(id) !== voterIdStr);
    review.notHelpfulVotes = review.notHelpfulVotes.filter((id) => String(id) !== voterIdStr);

    let nextUserVote = null;
    if (vote === "helpful" && !inHelpful) {
      review.helpfulVotes.push(user._id);
      nextUserVote = "helpful";
    } else if (vote === "not_helpful" && !inNotHelpful) {
      review.notHelpfulVotes.push(user._id);
      nextUserVote = "not_helpful";
    }

    review.helpfulCount = review.helpfulVotes.length;
    review.notHelpfulCount = review.notHelpfulVotes.length;
    await review.save();

    return {
      status: 200,
      body: {
        helpfulCount: review.helpfulCount,
        notHelpfulCount: review.notHelpfulCount,
        userVote: nextUserVote,
      },
    };
  } catch {
    return { status: 500, body: { message: "Could not record review vote" } };
  }
}

export async function getAdminReviews({
  page: rawPage,
  limit: rawLimit,
  q,
  status: rawStatus,
  productId: rawProductId,
  userId: rawUserId,
  sort: rawSort,
  rating: rawRating,
} = {}) {
  try {
    const page = Math.max(1, parseInt(rawPage, 10) || 1);
    const limit = Math.max(1, Math.min(50, parseInt(rawLimit, 10) || 10));
    const search = queryText(q);
    const status = queryText(rawStatus) || "all";
    const productId = queryText(rawProductId);
    const userId = queryText(rawUserId);
    const sort = queryText(rawSort) || "recent";
    const ratingParam = parseInt(rawRating, 10);

    const filter = {};

    if (productId) {
      if (!isObjectId(productId)) return { status: 400, body: { message: "Invalid product ID" } };
      filter.product = new mongoose.Types.ObjectId(productId);
    }

    if (userId) {
      if (!isObjectId(userId)) return { status: 400, body: { message: "Invalid user ID" } };
      filter.user = new mongoose.Types.ObjectId(userId);
    }

    if (Number.isInteger(ratingParam) && ratingParam >= 1 && ratingParam <= 5) {
      filter.rating = ratingParam;
    }

    if (status === "visible") {
      filter.isHidden = false;
      filter.isDeleted = false;
    } else if (status === "hidden") {
      filter.isHidden = true;
      filter.isDeleted = false;
    } else if (status === "deleted") {
      filter.isDeleted = true;
    }

    if (search) {
      const pattern = catalogSearch(search);
      const [matchedUsers, matchedProducts] = await Promise.all([
        User.find({ $or: [{ name: pattern }, { email: pattern }] }).select("_id").lean(),
        Product.find({ name: pattern }).select("_id").lean(),
      ]);
      const orClauses = [{ title: pattern }, { comment: pattern }, { hiddenReason: pattern }];
      if (matchedUsers.length) {
        orClauses.push({ user: { $in: matchedUsers.map((u) => u._id) } });
      }
      if (matchedProducts.length) {
        orClauses.push({ product: { $in: matchedProducts.map((p) => p._id) } });
      }
      filter.$or = orClauses;
    }

    let sortSpec = { createdAt: -1, _id: -1 };
    if (sort === "highest") {
      sortSpec = { rating: -1, createdAt: -1, _id: -1 };
    } else if (sort === "lowest") {
      sortSpec = { rating: 1, createdAt: -1, _id: -1 };
    } else if (sort === "helpful") {
      sortSpec = { helpfulCount: -1, createdAt: -1, _id: -1 };
    }

    const findPage = (pageNumber) => Review.aggregate([
      { $match: filter },
      { $sort: sortSpec },
      { $skip: (pageNumber - 1) * limit },
      { $limit: limit },
      { $unset: ["helpfulVotes", "notHelpfulVotes"] },
      {
        $lookup: {
          from: "users",
          localField: "user",
          foreignField: "_id",
          pipeline: [{ $project: { name: 1, email: 1, profileImage: 1 } }],
          as: "user",
        },
      },
      {
        $lookup: {
          from: "products",
          localField: "product",
          foreignField: "_id",
          pipeline: [{ $project: { name: 1, images: { $slice: [{ $ifNull: ["$images", []] }, 1] }, rating: 1, reviews: 1 } }],
          as: "product",
        },
      },
      { $set: { user: { $first: "$user" }, product: { $first: "$product" } } },
    ]);
    const [allCount, visibleCount, hiddenCount, deletedCount, total, initialReviews] = await Promise.all([
      Review.estimatedDocumentCount(),
      Review.countDocuments({ isHidden: false, isDeleted: false }),
      Review.countDocuments({ isHidden: true, isDeleted: false }),
      Review.countDocuments({ isDeleted: true }),
      Object.keys(filter).length ? Review.countDocuments(filter) : Review.countDocuments().hint("_id_"),
      Number.isSafeInteger((page - 1) * limit) ? findPage(page) : [],
    ]);

    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const reviews = safePage === page || total === 0 ? initialReviews : await findPage(safePage);

    const formatted = reviews.map((doc) => ({
      _id: doc._id,
      rating: doc.rating,
      title: doc.title || "",
      comment: doc.comment,
      images: Array.isArray(doc.images) ? doc.images : [],
      helpfulCount: doc.helpfulCount || 0,
      notHelpfulCount: doc.notHelpfulCount || 0,
      verifiedPurchase: Boolean(doc.verifiedPurchase),
      isHidden: Boolean(doc.isHidden),
      hiddenReason: doc.hiddenReason || "",
      hiddenAt: doc.hiddenAt || null,
      isDeleted: Boolean(doc.isDeleted),
      deletedReason: doc.deletedReason || "",
      deletedAt: doc.deletedAt || null,
      editedAt: doc.editedAt || null,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
      user: doc.user
        ? {
            _id: doc.user._id,
            name: doc.user.name,
            email: doc.user.email,
            profileImage: doc.user.profileImage || "",
          }
        : null,
      product: doc.product
        ? {
            _id: doc.product._id,
            name: doc.product.name,
            image: doc.product.images?.[0] || "",
            rating: doc.product.rating || 0,
            reviews: doc.product.reviews || 0,
          }
        : null,
    }));

    return {
      status: 200,
      body: {
        reviews: formatted,
        total,
        page: safePage,
        totalPages,
        limit,
        stats: {
          allCount,
          visibleCount,
          hiddenCount,
          deletedCount,
        },
      },
    };
  } catch {
    return { status: 500, body: { message: "Could not load reviews" } };
  }
}

export async function moderateReview({ actorId, reviewId, action, reason, rating, comment, title } = {}) {
  try {
    if (rating !== undefined || comment !== undefined || title !== undefined) {
      return {
        status: 403,
        body: { message: "Admins are not permitted to manually alter customer ratings or review text" },
      };
    }

    if (!isObjectId(reviewId)) {
      return { status: 400, body: { message: "Invalid review ID" } };
    }

    if (action !== "hide" && action !== "unhide") {
      return { status: 400, body: { message: "Action must be 'hide' or 'unhide'" } };
    }

    const review = await Review.findById(reviewId);
    if (!review) {
      return { status: 404, body: { message: "Review not found" } };
    }

    if (review.isDeleted) {
      return { status: 400, body: { message: "Deleted reviews cannot be moderated" } };
    }

    if (action === "hide") {
      const reasonCheck = sanitizeAndValidateText(reason, {
        label: "Moderation reason",
        minLength: 3,
        maxLength: 300,
        required: true,
      });
      if (reasonCheck.error) {
        return { status: 400, body: { message: reasonCheck.error } };
      }
      review.isHidden = true;
      review.hiddenReason = reasonCheck.value;
      review.hiddenAt = new Date();
      review.hiddenBy = actorId;
    } else {
      review.isHidden = false;
      review.hiddenReason = "";
      review.hiddenAt = null;
      review.hiddenBy = null;
    }

    await review.save();
    await recalculateProductRating(review.product);

    return {
      status: 200,
      body: {
        message: action === "hide" ? "Review hidden from storefront" : "Review restored to storefront",
        review,
      },
    };
  } catch {
    return { status: 500, body: { message: "Could not moderate review" } };
  }
}

export async function deleteAdminReview({ actorId, reviewId, reason } = {}) {
  try {
    if (!isObjectId(reviewId)) {
      return { status: 400, body: { message: "Invalid review ID" } };
    }

    const review = await Review.findById(reviewId);
    if (!review) {
      return { status: 404, body: { message: "Review not found" } };
    }

    const reasonCheck = sanitizeAndValidateText(reason, {
      label: "Deletion reason",
      minLength: 0,
      maxLength: 300,
      required: false,
    });
    if (reasonCheck.error) {
      return { status: 400, body: { message: reasonCheck.error } };
    }

    const oldImages = Array.isArray(review.images) ? [...review.images] : [];
    review.isDeleted = true;
    review.isHidden = true;
    review.deletedReason = reasonCheck.value || "Removed for policy violation";
    review.deletedAt = new Date();
    review.deletedBy = actorId;
    review.images = [];

    await review.save();
    if (oldImages.length) {
      destroyRemovedReviewImages(oldImages).catch(() => null);
    }

    await recalculateProductRating(review.product);

    return { status: 200, body: { message: "Abusive review deleted", review } };
  } catch {
    return { status: 500, body: { message: "Could not delete review" } };
  }
}

export async function removeAdminReviewImage({ reviewId, imageUrl } = {}) {
  try {
    if (!isObjectId(reviewId)) {
      return { status: 400, body: { message: "Invalid review ID" } };
    }
    if (typeof imageUrl !== "string" || !imageUrl.trim()) {
      return { status: 400, body: { message: "Image URL is required" } };
    }

    const review = await Review.findById(reviewId);
    if (!review) {
      return { status: 404, body: { message: "Review not found" } };
    }

    const target = imageUrl.trim();
    if (!Array.isArray(review.images) || !review.images.includes(target)) {
      return { status: 404, body: { message: "Image not found on this review" } };
    }

    review.images = review.images.filter((url) => url !== target);
    await review.save();
    destroyRemovedReviewImages([target]).catch(() => null);

    return {
      status: 200,
      body: {
        message: "Review image removed",
        images: review.images,
      },
    };
  } catch {
    return { status: 500, body: { message: "Could not remove review image" } };
  }
}
