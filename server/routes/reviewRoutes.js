import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import {
  deleteMyReview,
  updateMyReview,
  uploadReviewImage,
  voteReview,
} from "../controllers/reviewController.js";

const router = express.Router();

router.post("/upload-image", protect, uploadReviewImage);
router.put("/:reviewId", protect, updateMyReview);
router.delete("/:reviewId", protect, deleteMyReview);
router.post("/:reviewId/vote", protect, voteReview);

export default router;
