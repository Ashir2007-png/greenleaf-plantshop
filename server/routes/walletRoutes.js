import express from "express";
import { protect } from "../middleware/authMiddleware.js";
import {
  getMyWallet,
  topupWallet,
  createTopupOrder,
  verifyTopupPayment,
} from "../controllers/walletController.js";

const router = express.Router();

router.use(protect);
router.get("/", getMyWallet);
router.post("/topup", topupWallet);
router.post("/create-topup-order", createTopupOrder);
router.post("/verify-topup", verifyTopupPayment);

export default router;
