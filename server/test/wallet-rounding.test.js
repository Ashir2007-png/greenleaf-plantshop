import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import User from "../models/User.js";
import Wallet from "../models/Wallet.js";
import { getUserFullDetails } from "../services/adminUserService.js";
import { creditWallet, debitWallet, getMyWallet, getWalletBalance } from "../services/walletService.js";

const MONGO_URI = process.env.GREENLEAF_WALLET_TEST_URI || "mongodb://127.0.0.1:27017";

test("wallet credits and debits maintain exact 2-decimal precision without float drift", async () => {
  const dbName = `greenleaf_wallet_rounding_${Date.now()}`;
  await mongoose.connect(MONGO_URI, { dbName });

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

test("wallet debit transaction IDs are stored as ObjectIds and survive repeated reads", async () => {
  const dbName = `greenleaf_wallet_debit_identity_${Date.now()}`;
  await mongoose.connect(MONGO_URI, { dbName });

  try {
    const userId = new mongoose.Types.ObjectId();
    await creditWallet({ userId, amount: 10 });
    const updatedWallet = await debitWallet({ userId, amount: 4 });

    const stored = await Wallet.collection.findOne({ user: userId });
    const storedDebit = stored.transactions.find((transaction) => transaction.type === "debit");
    assert.ok(storedDebit?._id instanceof mongoose.Types.ObjectId, "debit must have an ObjectId in MongoDB");
    const expectedId = storedDebit._id.toHexString();

    const firstRead = await Wallet.findOne({ user: userId }).orFail();
    const secondRead = await Wallet.findOne({ user: userId }).orFail();
    const leanRead = await Wallet.findOne({ user: userId }).lean().orFail();
    for (const wallet of [updatedWallet, firstRead, secondRead, leanRead]) {
      const debit = wallet.transactions.find((transaction) => transaction.type === "debit");
      assert.equal(debit?._id?.toString(), expectedId);
    }
  } finally {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

test("wallet reads page and filter the newest entries while preserving the unpaged response", async () => {
  const dbName = `greenleaf_wallet_pagination_${Date.now()}`;
  await mongoose.connect(MONGO_URI, { dbName });

  try {
    const user = await User.create({
      name: "Wallet Reader",
      email: "wallet-reader@greenleaf.test",
      password: "WalletReaderPass123",
    });
    assert.equal(await getWalletBalance(user._id), 0);
    assert.equal(await Wallet.exists({ user: user._id }), null);

    const emptyPage = await getMyWallet({ user, query: { page: "1" } });
    assert.equal(emptyPage.status, 200);
    assert.equal(emptyPage.body.balance, 0);
    assert.deepEqual(emptyPage.body.transactions, []);

    await creditWallet({ userId: user._id, amount: 25, description: "Credit 1" });
    for (let index = 2; index <= 27; index += 1) {
      if (index % 2 === 0) {
        await debitWallet({ userId: user._id, amount: 1, description: `Debit ${index}` });
      } else {
        await creditWallet({ userId: user._id, amount: 1, description: `Credit ${index}` });
      }
    }
    assert.equal(await getWalletBalance(user._id), 25);

    const firstPage = await getMyWallet({ user, query: { page: "1", limit: "5" } });
    assert.equal(firstPage.status, 200);
    assert.deepEqual(firstPage.body.pagination, {
      page: 1, limit: 5, total: 27, totalPages: 6, totalTransactions: 27,
    });
    assert.deepEqual(firstPage.body.transactions.map(({ description }) => description), [
      "Credit 27", "Debit 26", "Credit 25", "Debit 24", "Credit 23",
    ]);

    const secondDebitPage = await getMyWallet({
      user, query: { page: "2", limit: "5", type: "debit" },
    });
    assert.equal(secondDebitPage.status, 200);
    assert.equal(secondDebitPage.body.pagination.total, 13);
    assert.equal(secondDebitPage.body.pagination.totalTransactions, 27);
    assert.deepEqual(secondDebitPage.body.transactions.map(({ description }) => description), [
      "Debit 16", "Debit 14", "Debit 12", "Debit 10", "Debit 8",
    ]);

    assert.equal((await getMyWallet({ user, query: { page: "1.5" } })).status, 400);
    assert.equal((await getMyWallet({ user, query: { limit: "101" } })).status, 400);
    assert.equal((await getMyWallet({ user, query: { type: "refund" } })).status, 400);

    const legacy = await getMyWallet({ user });
    assert.equal(legacy.status, 200);
    assert.equal(legacy.body.transactions.length, 27);
    assert.equal(legacy.body.pagination, undefined);

    const adminDetails = await getUserFullDetails({ userId: user._id });
    assert.equal(adminDetails.status, 200);
    assert.equal(adminDetails.body.wallet.transactions.length, 20);
    assert.equal(adminDetails.body.wallet.transactions[0].description, "Credit 27");
    assert.equal(adminDetails.body.wallet.transactions.at(-1).description, "Debit 8");
  } finally {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
