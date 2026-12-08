import * as reviewService from "../services/reviewService.js";

export const {
  resetReviewRateLimits,
  checkUserReviewEligibility,
  recalculateProductRating,
} = reviewService;

export async function uploadReviewImage(req, res) {
  const result = await reviewService.uploadReviewImage({
    user: req.user,
    image: req.body?.image,
  });
  return res.status(result.status).json(result.body);
}

export async function getProductReviews(req, res) {
  const result = await reviewService.getProductReviews({
    productId: req.params.id,
    page: req.query?.page,
    limit: req.query?.limit,
    sort: req.query?.sort,
    rating: req.query?.rating,
    authHeader: req.headers?.authorization,
  });
  return res.status(result.status).json(result.body);
}

export async function createProductReview(req, res) {
  const result = await reviewService.createProductReview({
    user: req.user,
    productId: req.params.id,
    rating: req.body?.rating,
    title: req.body?.title,
    comment: req.body?.comment,
    images: req.body?.images,
  });
  return res.status(result.status).json(result.body);
}

export async function updateMyReview(req, res) {
  const result = await reviewService.updateMyReview({
    user: req.user,
    reviewId: req.params.reviewId,
    rating: req.body?.rating,
    title: req.body?.title,
    comment: req.body?.comment,
    images: req.body?.images,
  });
  return res.status(result.status).json(result.body);
}

export async function deleteMyReview(req, res) {
  const result = await reviewService.deleteMyReview({
    user: req.user,
    reviewId: req.params.reviewId,
  });
  return res.status(result.status).json(result.body);
}

export async function voteReview(req, res) {
  const result = await reviewService.voteReview({
    user: req.user,
    reviewId: req.params.reviewId,
    vote: req.body?.vote,
  });
  return res.status(result.status).json(result.body);
}

export async function getAdminReviews(req, res) {
  const result = await reviewService.getAdminReviews({
    page: req.query?.page,
    limit: req.query?.limit,
    q: req.query?.q,
    status: req.query?.status,
    productId: req.query?.productId,
    userId: req.query?.userId,
    sort: req.query?.sort,
    rating: req.query?.rating,
  });
  return res.status(result.status).json(result.body);
}

export async function moderateReview(req, res) {
  const result = await reviewService.moderateReview({
    actorId: req.user?._id,
    reviewId: req.params.reviewId,
    action: req.body?.action,
    reason: req.body?.reason,
    rating: req.body?.rating,
    comment: req.body?.comment,
    title: req.body?.title,
  });
  return res.status(result.status).json(result.body);
}

export async function deleteAdminReview(req, res) {
  const result = await reviewService.deleteAdminReview({
    actorId: req.user?._id,
    reviewId: req.params.reviewId,
    reason: req.body?.reason,
  });
  return res.status(result.status).json(result.body);
}

export async function removeAdminReviewImage(req, res) {
  const result = await reviewService.removeAdminReviewImage({
    reviewId: req.params.reviewId,
    imageUrl: req.body?.imageUrl,
  });
  return res.status(result.status).json(result.body);
}
