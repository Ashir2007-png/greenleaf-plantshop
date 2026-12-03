import Wallet from "../models/Wallet.js";
import { getOrCreateWallet, creditWallet } from "../utils/walletService.js";
import {
  razorpayAvailable,
  verifyRazorpayPaymentSignature,
  razorpay,
} from "../utils/razorpay.js";

export async function getMyWallet(req, res) {
  try {
    const userId = req.user?._id || req.user?.id;
    if (!userId) {
      return res.status(401).json({ message: "Authentication required" });
    }

    const wallet = await getOrCreateWallet(userId);
    return res.json({
      success: true,
      balance: Math.round((Number(wallet.balance) || 0) * 100) / 100,
      currency: wallet.currency,
      transactions: wallet.transactions || [],
      razorpayAvailable: razorpayAvailable(),
    });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to load wallet" });
  }
}

export async function createTopupOrder(req, res) {
  try {
    const userId = req.user?._id || req.user?.id;
    if (!userId) {
      return res.status(401).json({ message: "Authentication required" });
    }

    const amount = Number(req.body.amount);
    if (!amount || amount < 1 || amount > 50000) {
      return res.status(400).json({ message: "Enter an amount between ₹1 and ₹50,000" });
    }

    if (!razorpayAvailable()) {
      return res.status(503).json({ message: "Razorpay payment gateway is not configured" });
    }

    const amountPaise = Math.round(amount * 100);
    const rzpOrder = await razorpay("orders", {
      body: {
        amount: amountPaise,
        currency: "INR",
        receipt: `topup_${Date.now()}`,
        notes: {
          userId: String(userId),
          type: "wallet_topup",
        },
      },
    });

    return res.json({
      success: true,
      keyId: process.env.RAZORPAY_KEY_ID,
      orderId: rzpOrder.id,
      amount: rzpOrder.amount,
      currency: rzpOrder.currency || "INR",
      customer: {
        name: req.user.name || "",
        email: req.user.email || "",
        phone: req.user.phone || "",
      },
    });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to initialize top-up" });
  }
}

export async function verifyTopupPayment(req, res) {
  try {
    const userId = req.user?._id || req.user?.id;
    if (!userId) {
      return res.status(401).json({ message: "Authentication required" });
    }

    const { orderId, paymentId, signature, amount } = req.body ?? {};
    const numericAmount = Number(amount);

    if (
      typeof orderId !== "string" ||
      typeof paymentId !== "string" ||
      typeof signature !== "string" ||
      !orderId.trim() ||
      !/^pay_[a-z0-9]+$/i.test(paymentId.trim()) ||
      !signature.trim() ||
      !Number.isFinite(numericAmount) ||
      numericAmount <= 0
    ) {
      return res.status(400).json({ message: "Invalid payment verification parameters" });
    }

    const cleanOrderId = orderId.trim();
    const cleanPaymentId = paymentId.trim();
    const cleanSignature = signature.trim();

    const isValid = verifyRazorpayPaymentSignature({
      orderId: cleanOrderId,
      paymentId: cleanPaymentId,
      signature: cleanSignature,
    });

    if (!isValid) {
      return res.status(400).json({ message: "Payment verification failed: invalid signature" });
    }

    const existingWallet = await Wallet.findOne({
      "transactions.gatewayPaymentId": cleanPaymentId,
    });
    if (existingWallet) {
      if (existingWallet.user.toString() !== userId.toString()) {
        return res.status(400).json({ message: "This payment has already been credited to another account" });
      }
      return res.json({
        success: true,
        message: `₹${numericAmount.toFixed(2)} previously added to your wallet!`,
        balance: Math.round((Number(existingWallet.balance) || 0) * 100) / 100,
        transactions: existingWallet.transactions,
        alreadyProcessed: true,
      });
    }

    if (!razorpayAvailable()) {
      return res.status(503).json({ message: "Razorpay payment gateway is not configured" });
    }

    const paymentEntity = await razorpay(`payments/${cleanPaymentId}`);
    if (!paymentEntity || paymentEntity.status !== "captured") {
      return res.status(400).json({ message: "Payment has not been captured by Razorpay" });
    }
    if (!paymentEntity.order_id || paymentEntity.order_id !== cleanOrderId) {
      return res.status(400).json({ message: "Payment does not match the specified order" });
    }
    if (paymentEntity.currency && paymentEntity.currency !== "INR") {
      return res.status(400).json({ message: "Invalid payment currency" });
    }

    const orderEntity = await razorpay(`orders/${cleanOrderId}`);
    if (!orderEntity || orderEntity.id !== cleanOrderId) {
      return res.status(400).json({ message: "Could not verify Razorpay top-up order" });
    }
    if (orderEntity.currency && orderEntity.currency !== "INR") {
      return res.status(400).json({ message: "Invalid order currency" });
    }
    if (Number.isFinite(orderEntity.amount) && paymentEntity.amount !== orderEntity.amount) {
      return res.status(400).json({ message: "Payment amount does not match the top-up order" });
    }

    const orderNotes =
      orderEntity.notes && typeof orderEntity.notes === "object" ? orderEntity.notes : {};

    if (orderNotes.type !== "wallet_topup") {
      return res.status(400).json({ message: "Payment is not a valid wallet top-up transaction" });
    }
    if (String(orderNotes.userId || "") !== String(userId)) {
      return res.status(403).json({ message: "This top-up payment does not belong to your account" });
    }

    const verifiedAmount = Math.round(paymentEntity.amount) / 100;
    if (!Number.isFinite(verifiedAmount) || verifiedAmount <= 0) {
      return res.status(400).json({ message: "Invalid payment amount from gateway" });
    }

    const updated = await creditWallet({
      userId,
      amount: verifiedAmount,
      source: "wallet_topup",
      description: `Added ₹${verifiedAmount.toFixed(2)} via Razorpay (${cleanPaymentId})`,
      gatewayPaymentId: cleanPaymentId,
    });

    return res.json({
      success: true,
      message: `₹${verifiedAmount.toFixed(2)} successfully added to your wallet!`,
      balance: Math.round((Number(updated.balance) || 0) * 100) / 100,
      transactions: updated.transactions,
    });
  } catch (error) {
    const status = Number.isInteger(error?.status) ? error.status : 500;
    return res.status(status).json({ message: error.message || "Failed to verify top-up" });
  }
}

export async function topupWallet(req, res) {
  try {
    const userId = req.user?._id || req.user?.id;
    if (!userId) {
      return res.status(401).json({ message: "Authentication required" });
    }

    const amount = Number(req.body?.amount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 50000) {
      return res.status(400).json({ message: "Enter a valid top-up amount between ₹1 and ₹50,000" });
    }

    if (process.env.NODE_ENV === "production" && req.user?.role !== "admin") {
      return res.status(403).json({
        message: "Direct wallet top-up is disabled in production. Please complete payment via Razorpay.",
      });
    }

    if (req.user?.role !== "admin") {
      return res.status(403).json({
        message: "Direct wallet top-up without online payment is only permitted for sanctuary administrators.",
      });
    }

    const updated = await creditWallet({
      userId,
      amount,
      source: "wallet_topup",
      description: `Added ₹${amount.toFixed(2)} to GreenLeaf Wallet (Admin Credit)`,
    });

    return res.json({
      success: true,
      message: `₹${amount.toFixed(2)} added to your wallet successfully`,
      balance: Math.round((Number(updated.balance) || 0) * 100) / 100,
      transactions: updated.transactions,
    });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to top up wallet" });
  }
}
