import mongoose from "mongoose";
import Wallet from "../models/Wallet.js";
import {
  razorpay,
  razorpayAvailable,
  verifyRazorpayPaymentSignature,
} from "../utils/razorpay.js";

export async function getOrCreateWallet(userId, session = null) {
  let wallet = await Wallet.findOne({ user: userId }).session(session);
  if (!wallet) {
    try {
      const [newWallet] = await Wallet.create(
        [
          {
            user: userId,
            balance: 0,
            currency: "INR",
            transactions: [],
          },
        ],
        { session }
      );
      wallet = newWallet;
    } catch (err) {
      if (err.code === 11000) {
        wallet = await Wallet.findOne({ user: userId }).session(session);
      } else {
        throw err;
      }
    }
  }
  return wallet;
}

export async function getWalletBalance(userId) {
  const wallet = await Wallet.findOne({ user: userId }).select("balance").lean();
  return Math.round((Number(wallet?.balance) || 0) * 100) / 100;
}

export async function creditWallet({
  userId,
  amount,
  source = "refund",
  description = "",
  orderId = null,
  gatewayPaymentId = null,
  idempotencyKey = null,
  session = null,
}) {
  const numericAmount = Math.round(Number(amount) * 100) / 100;
  if (!numericAmount || numericAmount <= 0) {
    throw new Error("Invalid credit amount");
  }

  const cleanIdempotencyKey =
    typeof idempotencyKey === "string" && idempotencyKey.trim()
      ? idempotencyKey.trim()
      : null;

  if (gatewayPaymentId) {
    let query = Wallet.findOne({ "transactions.gatewayPaymentId": gatewayPaymentId });
    if (session) query = query.session(session);
    const existingCredited = await query;
    if (existingCredited) {
      return existingCredited;
    }
  }

  if (cleanIdempotencyKey) {
    let query = Wallet.findOne({ "transactions.idempotencyKey": cleanIdempotencyKey });
    if (session) query = query.session(session);
    const existingByKey = await query;
    if (existingByKey) {
      return existingByKey;
    }
  }

  const wallet = await getOrCreateWallet(userId, session);
  if (gatewayPaymentId && wallet.transactions?.some((t) => t.gatewayPaymentId === gatewayPaymentId)) {
    return wallet;
  }
  if (
    cleanIdempotencyKey &&
    wallet.transactions?.some((t) => t.idempotencyKey === cleanIdempotencyKey)
  ) {
    return wallet;
  }

  const transaction = {
    _id: new mongoose.Types.ObjectId(),
    amount: numericAmount,
    type: "credit",
    source,
    description: description || `Wallet credited with ₹${numericAmount.toFixed(2)}`,
    ...(orderId ? { orderId: new mongoose.Types.ObjectId(String(orderId)) } : {}),
    ...(gatewayPaymentId ? { gatewayPaymentId } : {}),
    ...(cleanIdempotencyKey ? { idempotencyKey: cleanIdempotencyKey } : {}),
    createdAt: new Date(),
  };

  let updatedWallet;
  try {
    updatedWallet = await Wallet.findOneAndUpdate(
      {
        user: userId,
        ...(gatewayPaymentId ? { "transactions.gatewayPaymentId": { $ne: gatewayPaymentId } } : {}),
        ...(cleanIdempotencyKey
          ? { "transactions.idempotencyKey": { $ne: cleanIdempotencyKey } }
          : {}),
      },
      [
        {
          $set: {
            balance: { $round: [{ $add: ["$balance", numericAmount] }, 2] },
            __v: { $add: [{ $ifNull: ["$__v", 0] }, 1] },
            transactions: {
              $concatArrays: [[transaction], { $ifNull: ["$transactions", []] }],
            },
          },
        },
      ],
      { returnDocument: "after", updatePipeline: true, session }
    );
  } catch (err) {
    if (err.code === 11000 && gatewayPaymentId) {
      let dupQuery = Wallet.findOne({ "transactions.gatewayPaymentId": gatewayPaymentId });
      if (session) dupQuery = dupQuery.session(session);
      const existing = await dupQuery;
      if (existing) return existing;
    }
    if (err.code === 11000 && cleanIdempotencyKey) {
      let dupQuery = Wallet.findOne({ "transactions.idempotencyKey": cleanIdempotencyKey });
      if (session) dupQuery = dupQuery.session(session);
      const existing = await dupQuery;
      if (existing) return existing;
    }
    throw err;
  }

  return updatedWallet || wallet;
}

export async function debitWallet({
  userId,
  amount,
  source = "order_payment",
  description = "",
  orderId = null,
  session = null,
}) {
  const numericAmount = Math.round(Number(amount) * 100) / 100;
  if (!numericAmount || numericAmount <= 0) {
    throw new Error("Invalid debit amount");
  }

  const wallet = await getOrCreateWallet(userId, session);
  const balancePaise = Math.round((Number(wallet.balance) || 0) * 100);
  const debitPaise = Math.round(numericAmount * 100);
  if (balancePaise < debitPaise) {
    throw new Error(
      `Insufficient wallet balance. Available: ₹${(balancePaise / 100).toFixed(2)}, Required: ₹${numericAmount.toFixed(2)}`
    );
  }

  const transaction = {
    _id: new mongoose.Types.ObjectId(),
    amount: numericAmount,
    type: "debit",
    source,
    description: description || `Debited ₹${numericAmount.toFixed(2)} for order`,
    ...(orderId ? { orderId: new mongoose.Types.ObjectId(String(orderId)) } : {}),
    createdAt: new Date(),
  };

  const updatedWallet = await Wallet.findOneAndUpdate(
    {
      user: userId,
      $expr: {
        $gte: [{ $round: [{ $multiply: ["$balance", 100] }, 0] }, debitPaise],
      },
    },
    [
      {
        $set: {
          balance: {
            $round: [{ $max: [0, { $subtract: ["$balance", numericAmount] }] }, 2],
          },
          __v: { $add: [{ $ifNull: ["$__v", 0] }, 1] },
          transactions: {
            $concatArrays: [[transaction], { $ifNull: ["$transactions", []] }],
          },
        },
      },
    ],
    { returnDocument: "after", updatePipeline: true, session }
  );

  if (!updatedWallet) {
    throw new Error("Insufficient wallet balance or concurrent update conflict");
  }

  return updatedWallet;
}

export async function getMyWallet({ user, query = {} }) {
  try {
    const userId = user?._id || user?.id;
    if (!userId) {
      return { status: 401, body: { message: "Authentication required" } };
    }

    const { page: rawPage, limit: rawLimit, type = "all" } = query;
    if (rawPage !== undefined || rawLimit !== undefined || query.type !== undefined) {
      const page = Number(rawPage ?? 1);
      const limit = Number(rawLimit ?? 20);
      const offset = (page - 1) * limit;
      if (
        !Number.isSafeInteger(page) || page < 1 || Array.isArray(rawPage) ||
        !Number.isSafeInteger(limit) || limit < 1 || limit > 100 || Array.isArray(rawLimit) ||
        offset > 2_147_483_647 || !["all", "credit", "debit"].includes(type)
      ) {
        return { status: 400, body: { message: "Invalid wallet page, limit, or transaction type" } };
      }

      const allTransactions = { $ifNull: ["$transactions", []] };
      const matchingTransactions = type === "all" ? allTransactions : {
        $filter: {
          input: allTransactions,
          as: "entry",
          cond: { $eq: ["$$entry.type", type] },
        },
      };
      const [wallet] = await Wallet.aggregate([
        { $match: { user: new mongoose.Types.ObjectId(userId) } },
        {
          $project: {
            balance: 1,
            currency: 1,
            totalTransactions: { $size: allTransactions },
            matchingTransactions,
          },
        },
        {
          $project: {
            _id: 0,
            balance: 1,
            currency: 1,
            totalTransactions: 1,
            total: { $size: "$matchingTransactions" },
            transactions: { $slice: ["$matchingTransactions", offset, limit] },
          },
        },
      ]);
      const total = wallet?.total ?? 0;
      return {
        status: 200,
        body: {
          success: true,
          balance: Math.round((Number(wallet?.balance) || 0) * 100) / 100,
          currency: wallet?.currency || "INR",
          transactions: wallet?.transactions ?? [],
          razorpayAvailable: razorpayAvailable(),
          pagination: {
            page,
            limit,
            total,
            totalPages: Math.max(1, Math.ceil(total / limit)),
            totalTransactions: wallet?.totalTransactions ?? 0,
          },
        },
      };
    }

    const wallet = await getOrCreateWallet(userId);
    return {
      status: 200,
      body: {
        success: true,
        balance: Math.round((Number(wallet.balance) || 0) * 100) / 100,
        currency: wallet.currency,
        transactions: wallet.transactions || [],
        razorpayAvailable: razorpayAvailable(),
      },
    };
  } catch (error) {
    return { status: 500, body: { message: error.message || "Failed to load wallet" } };
  }
}

export async function createTopupOrder({ user, amount }) {
  try {
    const userId = user?._id || user?.id;
    if (!userId) {
      return { status: 401, body: { message: "Authentication required" } };
    }

    const numericAmount = Number(amount);
    if (!numericAmount || numericAmount < 1 || numericAmount > 50000) {
      return { status: 400, body: { message: "Enter an amount between ₹1 and ₹50,000" } };
    }

    if (!razorpayAvailable()) {
      return { status: 503, body: { message: "Razorpay payment gateway is not configured" } };
    }

    const amountPaise = Math.round(numericAmount * 100);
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

    return {
      status: 200,
      body: {
        success: true,
        keyId: process.env.RAZORPAY_KEY_ID,
        orderId: rzpOrder.id,
        amount: rzpOrder.amount,
        currency: rzpOrder.currency || "INR",
        customer: {
          name: user.name || "",
          email: user.email || "",
          phone: user.phone || "",
        },
      },
    };
  } catch (error) {
    return { status: 500, body: { message: error.message || "Failed to initialize top-up" } };
  }
}

export async function verifyTopupPayment({ user, orderId, paymentId, signature, amount }) {
  try {
    const userId = user?._id || user?.id;
    if (!userId) {
      return { status: 401, body: { message: "Authentication required" } };
    }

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
      return { status: 400, body: { message: "Invalid payment verification parameters" } };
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
      return { status: 400, body: { message: "Payment verification failed: invalid signature" } };
    }

    const existingWallet = await Wallet.findOne({
      "transactions.gatewayPaymentId": cleanPaymentId,
    });
    if (existingWallet) {
      if (existingWallet.user.toString() !== userId.toString()) {
        return {
          status: 400,
          body: { message: "This payment has already been credited to another account" },
        };
      }
      return {
        status: 200,
        body: {
          success: true,
          message: `₹${numericAmount.toFixed(2)} previously added to your wallet!`,
          balance: Math.round((Number(existingWallet.balance) || 0) * 100) / 100,
          transactions: existingWallet.transactions,
          alreadyProcessed: true,
        },
      };
    }

    if (!razorpayAvailable()) {
      return { status: 503, body: { message: "Razorpay payment gateway is not configured" } };
    }

    const paymentEntity = await razorpay(`payments/${cleanPaymentId}`);
    if (!paymentEntity || paymentEntity.status !== "captured") {
      return { status: 400, body: { message: "Payment has not been captured by Razorpay" } };
    }
    if (!paymentEntity.order_id || paymentEntity.order_id !== cleanOrderId) {
      return { status: 400, body: { message: "Payment does not match the specified order" } };
    }
    if (paymentEntity.currency && paymentEntity.currency !== "INR") {
      return { status: 400, body: { message: "Invalid payment currency" } };
    }

    const orderEntity = await razorpay(`orders/${cleanOrderId}`);
    if (!orderEntity || orderEntity.id !== cleanOrderId) {
      return { status: 400, body: { message: "Could not verify Razorpay top-up order" } };
    }
    if (orderEntity.currency && orderEntity.currency !== "INR") {
      return { status: 400, body: { message: "Invalid order currency" } };
    }
    if (Number.isFinite(orderEntity.amount) && paymentEntity.amount !== orderEntity.amount) {
      return {
        status: 400,
        body: { message: "Payment amount does not match the top-up order" },
      };
    }

    const orderNotes =
      orderEntity.notes && typeof orderEntity.notes === "object" ? orderEntity.notes : {};
    if (orderNotes.type !== "wallet_topup") {
      return {
        status: 400,
        body: { message: "Payment is not a valid wallet top-up transaction" },
      };
    }
    if (String(orderNotes.userId || "") !== String(userId)) {
      return {
        status: 403,
        body: { message: "This top-up payment does not belong to your account" },
      };
    }

    const verifiedAmount = Math.round(paymentEntity.amount) / 100;
    if (!Number.isFinite(verifiedAmount) || verifiedAmount <= 0) {
      return { status: 400, body: { message: "Invalid payment amount from gateway" } };
    }

    const updated = await creditWallet({
      userId,
      amount: verifiedAmount,
      source: "wallet_topup",
      description: `Added ₹${verifiedAmount.toFixed(2)} via Razorpay (${cleanPaymentId})`,
      gatewayPaymentId: cleanPaymentId,
    });

    return {
      status: 200,
      body: {
        success: true,
        message: `₹${verifiedAmount.toFixed(2)} successfully added to your wallet!`,
        balance: Math.round((Number(updated.balance) || 0) * 100) / 100,
        transactions: updated.transactions,
      },
    };
  } catch (error) {
    const status = Number.isInteger(error?.status) ? error.status : 500;
    return { status, body: { message: error.message || "Failed to verify top-up" } };
  }
}

export async function topupWallet({ user, amount }) {
  try {
    const userId = user?._id || user?.id;
    if (!userId) {
      return { status: 401, body: { message: "Authentication required" } };
    }

    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0 || numericAmount > 50000) {
      return {
        status: 400,
        body: { message: "Enter a valid top-up amount between ₹1 and ₹50,000" },
      };
    }

    if (process.env.NODE_ENV === "production" && user?.role !== "admin") {
      return {
        status: 403,
        body: {
          message:
            "Direct wallet top-up is disabled in production. Please complete payment via Razorpay.",
        },
      };
    }

    if (user?.role !== "admin") {
      return {
        status: 403,
        body: {
          message:
            "Direct wallet top-up without online payment is only permitted for sanctuary administrators.",
        },
      };
    }

    const updated = await creditWallet({
      userId,
      amount: numericAmount,
      source: "wallet_topup",
      description: `Added ₹${numericAmount.toFixed(2)} to GreenLeaf Wallet (Admin Credit)`,
    });

    return {
      status: 200,
      body: {
        success: true,
        message: `₹${numericAmount.toFixed(2)} added to your wallet successfully`,
        balance: Math.round((Number(updated.balance) || 0) * 100) / 100,
        transactions: updated.transactions,
      },
    };
  } catch (error) {
    return { status: 500, body: { message: error.message || "Failed to top up wallet" } };
  }
}
