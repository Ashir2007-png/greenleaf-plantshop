import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import {
  getCart,
  getCartCount,
  addToCart,
  updateCartItemQuantity,
  removeFromCart,
  clearCart,
  validateCheckoutCart,
} from "../controllers/cartController.js";

const router = express.Router();

router.use(protect);

router.get("/", getCart);
router.get("/count", getCartCount);
router.post("/", addToCart);
router.post("/add", addToCart);

router.patch("/:productId", updateCartItemQuantity);
router.patch("/item/:productId", updateCartItemQuantity);

router.delete("/clear", clearCart);
router.delete("/item/:productId", removeFromCart);
router.delete("/:productId", removeFromCart);
router.delete("/", clearCart);

router.get("/validate-checkout", validateCheckoutCart);
router.post("/validate-checkout", validateCheckoutCart);

export default router;
