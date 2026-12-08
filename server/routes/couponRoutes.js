import express from "express";
import { rateLimit } from "express-rate-limit";
import { protect } from "../middleware/authMiddleware.js";
import { getActiveCoupons, validateCoupon } from "../controllers/couponController.js";

const router = express.Router();

const couponValidateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many coupon validation requests. Try again later." },
});

router.get("/active", getActiveCoupons);
router.post("/validate", protect, couponValidateLimiter, validateCoupon);

export default router;
