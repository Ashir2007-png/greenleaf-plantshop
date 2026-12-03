import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import Wallet from "../models/Wallet.js";
import { creditWallet, debitWallet } from "../utils/walletService.js";

const MONGO_URI = process.env.GREENLEAF_WALLET_TEST_URI || "mongodb://127.0.0.1:27017";

test("wallet credits and debits maintain exact 2-decimal precision without float drift", async () => {
  const dbName = `greenleaf_wallet_rounding_${Date.now()}`;
  await mongoose.connect(`${MONGO_URI}/${dbName}`);

  try {
    const userId = new mongoose.Types.ObjectId();

    await creditWallet({ userId, amount: 0.1, source: "refund" });
    const afterSecond = await creditWallet({ userId, amount: 0.2, source: "refund" });
    assert.equal(afterSecond.balance, 0.3);

    await creditWallet({ userId, amount: 19.99, source: "wallet_topup" });
    await creditWallet({ userId, amount: 19.99, source: "wallet_topup" });
    const afterCredits = await creditWallet({ userId, amount: 19.99, source: "wallet_topup" });
    assert.equal(afterCredits.balance, 60.27);

    const afterFirstDebit = await debitWallet({ userId, amount: 20.11, source: "order_payment" });
    assert.equal(afterFirstDebit.balance, 40.16);

    const afterZeroOut = await debitWallet({ userId, amount: 40.16, source: "order_payment" });
    assert.equal(afterZeroOut.balance, 0);

    const stored = await Wallet.findOne({ user: userId }).lean();
    assert.equal(stored.balance, 0);

    await assert.rejects(
      () => debitWallet({ userId, amount: 0.01, source: "order_payment" }),
      /Insufficient wallet balance/
    );
  } finally {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
