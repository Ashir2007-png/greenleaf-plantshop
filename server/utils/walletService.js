import mongoose from "mongoose";
import Wallet from "../models/Wallet.js";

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

export async function creditWallet({
  userId,
  amount,
  source = "refund",
  description = "",
  orderId = null,
  gatewayPaymentId = null,
  session = null,
}) {
  const numericAmount = Math.round(Number(amount) * 100) / 100;
  if (!numericAmount || numericAmount <= 0) {
    throw new Error("Invalid credit amount");
  }

  if (gatewayPaymentId) {
    let query = Wallet.findOne({ "transactions.gatewayPaymentId": gatewayPaymentId });
    if (session) query = query.session(session);
    const existingCredited = await query;
    if (existingCredited) {
      return existingCredited;
    }
  }

  const wallet = await getOrCreateWallet(userId, session);
  if (gatewayPaymentId && wallet.transactions?.some((t) => t.gatewayPaymentId === gatewayPaymentId)) {
    return wallet;
  }

  const transaction = {
    amount: numericAmount,
    type: "credit",
    source,
    description: description || `Wallet credited with ₹${numericAmount.toFixed(2)}`,
    ...(orderId ? { orderId: new mongoose.Types.ObjectId(String(orderId)) } : {}),
    ...(gatewayPaymentId ? { gatewayPaymentId } : {}),
    createdAt: new Date(),
  };

  let updatedWallet;
  try {
    updatedWallet = await Wallet.findOneAndUpdate(
      {
        user: userId,
        ...(gatewayPaymentId ? { "transactions.gatewayPaymentId": { $ne: gatewayPaymentId } } : {}),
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
    throw new Error(`Insufficient wallet balance. Available: ₹${(balancePaise / 100).toFixed(2)}, Required: ₹${numericAmount.toFixed(2)}`);
  }

  const transaction = {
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
