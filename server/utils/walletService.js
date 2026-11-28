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
    orderId: orderId ? new mongoose.Types.ObjectId(String(orderId)) : undefined,
    gatewayPaymentId: gatewayPaymentId || undefined,
    createdAt: new Date(),
  };

  const updatedWallet = await Wallet.findOneAndUpdate(
    {
      user: userId,
      ...(gatewayPaymentId ? { "transactions.gatewayPaymentId": { $ne: gatewayPaymentId } } : {}),
    },
    {
      $inc: { balance: numericAmount, __v: 1 },
      $push: { transactions: { $each: [transaction], $position: 0 } },
    },
    { returnDocument: "after", session }
  );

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
  if (wallet.balance < numericAmount) {
    throw new Error(`Insufficient wallet balance. Available: ₹${wallet.balance.toFixed(2)}, Required: ₹${numericAmount.toFixed(2)}`);
  }

  const transaction = {
    amount: numericAmount,
    type: "debit",
    source,
    description: description || `Debited ₹${numericAmount.toFixed(2)} for order`,
    orderId: orderId ? new mongoose.Types.ObjectId(String(orderId)) : undefined,
    createdAt: new Date(),
  };

  const updatedWallet = await Wallet.findOneAndUpdate(
    { user: userId, balance: { $gte: numericAmount } },
    {
      $inc: { balance: -numericAmount, __v: 1 },
      $push: { transactions: { $each: [transaction], $position: 0 } },
    },
    { returnDocument: "after", session }
  );

  if (!updatedWallet) {
    throw new Error("Insufficient wallet balance or concurrent update conflict");
  }

  return updatedWallet;
}
