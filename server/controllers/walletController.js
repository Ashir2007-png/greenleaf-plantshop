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
      balance: wallet.balance,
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

    const { orderId, paymentId, signature, amount } = req.body;
    const numericAmount = Number(amount);

    if (!orderId || !paymentId || !signature || !numericAmount || numericAmount <= 0) {
      return res.status(400).json({ message: "Invalid payment verification parameters" });
    }

    const isValid = verifyRazorpayPaymentSignature({
      orderId,
      paymentId,
      signature,
    });

    if (!isValid) {
      return res.status(400).json({ message: "Payment verification failed: invalid signature" });
    }

    // Replay attack protection: check if this paymentId was already credited anywhere
    const existingWallet = await Wallet.findOne({
      "transactions.gatewayPaymentId": paymentId,
    });
    if (existingWallet) {
      if (existingWallet.user.toString() !== userId.toString()) {
        return res.status(400).json({ message: "This payment has already been credited to another account" });
      }
      return res.json({
        success: true,
        message: `₹${numericAmount.toFixed(2)} previously added to your wallet!`,
        balance: existingWallet.balance,
        transactions: existingWallet.transactions,
        alreadyProcessed: true,
      });
    }

    // Verify actual captured amount directly against Razorpay payment entity if gateway is configured
    let verifiedAmount = numericAmount;
    if (razorpayAvailable()) {
      const paymentEntity = await razorpay(`payments/${paymentId}`);
      if (!paymentEntity || paymentEntity.status !== "captured") {
        return res.status(400).json({ message: "Payment has not been captured by Razorpay" });
      }
      if (paymentEntity.order_id && paymentEntity.order_id !== orderId) {
        return res.status(400).json({ message: "Payment does not match the specified order" });
      }
      verifiedAmount = Math.round(paymentEntity.amount) / 100;
      if (verifiedAmount <= 0) {
        return res.status(400).json({ message: "Invalid payment amount from gateway" });
      }
    }

    const updated = await creditWallet({
      userId,
      amount: verifiedAmount,
      source: "wallet_topup",
      description: `Added ₹${verifiedAmount.toFixed(2)} via Razorpay (${paymentId})`,
      gatewayPaymentId: paymentId,
    });

    return res.json({
      success: true,
      message: `₹${verifiedAmount.toFixed(2)} successfully added to your wallet!`,
      balance: updated.balance,
      transactions: updated.transactions,
    });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to verify top-up" });
  }
}

export async function topupWallet(req, res) {
  try {
    const userId = req.user?._id || req.user?.id;
    if (!userId) {
      return res.status(401).json({ message: "Authentication required" });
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

    const amount = Number(req.body.amount);
    if (!amount || amount <= 0 || amount > 50000) {
      return res.status(400).json({ message: "Enter a valid top-up amount between ₹1 and ₹50,000" });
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
      balance: updated.balance,
      transactions: updated.transactions,
    });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to top up wallet" });
  }
}
