import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import { getActiveCoupons, validateCoupon } from "../controllers/couponController.js";

const router = express.Router();

router.get("/active", getActiveCoupons);
router.post("/validate", protect, validateCoupon);

export default router;
