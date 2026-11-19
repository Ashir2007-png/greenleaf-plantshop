import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import {
  getWishlist,
  toggleWishlist,
  addToWishlist,
  removeFromWishlist,
  moveToCart,
} from "../controllers/wishlistController.js";

const router = express.Router();

router.use(protect);

router.get("/", getWishlist);
router.post("/toggle", toggleWishlist);
router.post("/", addToWishlist);
router.delete("/remove/:productId", removeFromWishlist);
router.delete("/:productId", removeFromWishlist);
router.post("/move-to-cart/:productId", moveToCart);
router.post("/:productId/move-to-cart", moveToCart);

export default router;
