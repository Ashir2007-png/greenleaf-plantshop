import mongoose from "mongoose";

const transactionSchema = new mongoose.Schema(
  {
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    type: {
      type: String,
      enum: ["credit", "debit"],
      required: true,
    },
    source: {
      type: String,
      enum: ["refund", "order_payment", "wallet_topup", "referral", "admin_adjustment"],
      default: "wallet_topup",
    },
    description: {
      type: String,
      default: "",
      trim: true,
    },
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Order",
    },
    gatewayPaymentId: {
      type: String,
      trim: true,
    },
    idempotencyKey: {
      type: String,
      trim: true,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: true }
);

const walletSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
      index: true,
    },
    balance: {
      type: Number,
      default: 0,
      min: 0,
    },
    currency: {
      type: String,
      default: "INR",
    },
    transactions: {
      type: [transactionSchema],
      default: [],
    },
  },
  { timestamps: true }
);

walletSchema.index({ "transactions.createdAt": -1 });
walletSchema.index({ "transactions.gatewayPaymentId": 1 }, { unique: true, sparse: true });
walletSchema.index({ "transactions.idempotencyKey": 1 }, { unique: true, sparse: true });

export default mongoose.model("Wallet", walletSchema);
