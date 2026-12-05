import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import {
  getPublicProducts,
  getPublicProductDetails,
} from "../controllers/productController.js";
import {
  createProductReview,
  getProductReviews,
} from "../controllers/reviewController.js";
import { streamCatalogEvents } from "../utils/catalogEvents.js";

const router = express.Router();

router.get("/", getPublicProducts);
router.get("/events", streamCatalogEvents);
router.get("/:id/reviews", getProductReviews);
router.post("/:id/reviews", protect, createProductReview);
router.get("/:id", getPublicProductDetails);

export default router;
