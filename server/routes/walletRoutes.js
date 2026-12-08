import express from "express";
import { rateLimit } from "express-rate-limit";
import { protect } from "../middleware/authMiddleware.js";
import {
  getMyWallet,
  topupWallet,
  createTopupOrder,
  verifyTopupPayment,
} from "../controllers/walletController.js";

const router = express.Router();

const walletMutationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many wallet top-up requests. Try again later." },
});

router.use(protect);
router.use((_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});
router.get("/", getMyWallet);
router.post("/topup", walletMutationLimiter, topupWallet);
router.post("/create-topup-order", walletMutationLimiter, createTopupOrder);
router.post("/verify-topup", walletMutationLimiter, verifyTopupPayment);

export default router;
