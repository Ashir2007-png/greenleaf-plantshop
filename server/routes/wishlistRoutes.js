import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import {
  getWishlist,
  getWishlistCount,
  toggleWishlist,
  addToWishlist,
  removeFromWishlist,
  moveToCart,
  clearWishlist,
  moveAllToCart,
} from "../controllers/wishlistController.js";

const router = express.Router();

router.use(protect);

router.get("/", getWishlist);
router.get("/count", getWishlistCount);
router.post("/toggle", toggleWishlist);
router.post("/", addToWishlist);
router.post("/move-all-to-cart", moveAllToCart);
router.delete("/clear", clearWishlist);
router.delete("/", clearWishlist);
router.delete("/remove/:productId", removeFromWishlist);
router.delete("/:productId", removeFromWishlist);
router.post("/move-to-cart/:productId", moveToCart);
router.post("/:productId/move-to-cart", moveToCart);

export default router;
