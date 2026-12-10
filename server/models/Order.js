import { createHash } from "node:crypto";
import mongoose from "mongoose";

export function legacyOrderItemId(orderId, itemIndex) {
  const hex = createHash("sha256")
    .update(`greenleaf-order-item:${orderId}:${itemIndex}`)
    .digest("hex");
  return new mongoose.Types.ObjectId(hex.slice(0, 24));
}

export const fulfillmentStatuses = [
  "Pending",
  "Confirmed",
  "Shipped",
  "Out for Delivery",
  "Delivered",
  "Cancelled",
  "Returned",
];

export const nextFulfillmentStatus = {
  Confirmed: "Shipped",
  Shipped: "Out for Delivery",
  "Out for Delivery": "Delivered",
  Delivered: "Returned",
};

const itemSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true },
    name: { type: String, required: true },
    image: { type: String, default: "" },
    quantity: { type: Number, required: true, min: 1 },
    unitAmount: { type: Number, required: true, min: 0 },
    unitCost: { type: Number, default: null, min: 0 },
    status: { type: String, enum: ["active", "cancelled"], default: "active" },
    cancelledQuantity: { type: Number, default: 0, min: 0 },
    cancelledAt: { type: Date, default: null },
    cancellationReason: { type: String, default: "" },
    refundAmount: { type: Number, default: 0, min: 0 },
    refundStatus: {
      type: String,
      enum: ["none", "credited", "gateway_refunded", "not_applicable"],
      default: "none",
    },
    refundDestination: {
      type: String,
      enum: ["none", "wallet", "razorpay"],
      default: "none",
    },
    refundTransactionId: { type: mongoose.Schema.Types.ObjectId, default: null },
    refundIdempotencyKey: { type: String, default: "" },
  },
  { _id: true }
);

const historySchema = new mongoose.Schema(
  {
    event: { type: String, required: true },
    details: { type: String, default: "" },
    date: { type: Date, default: Date.now },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    actorRole: { type: String, default: "system" },
  },
  { _id: false }
);

const refundLedgerSchema = new mongoose.Schema(
  {
    kind: {
      type: String,
      enum: ["item_cancel", "order_cancel", "return", "late_capture_reconciliation", "duplicate_capture"],
      required: true,
    },
    itemId: { type: mongoose.Schema.Types.ObjectId, default: null },
    quantity: { type: Number, default: 0, min: 0 },
    amount: { type: Number, required: true, min: 0 },
    destination: { type: String, enum: ["none", "wallet", "razorpay"], required: true },
    idempotencyKey: { type: String, required: true },
    walletTransactionId: { type: mongoose.Schema.Types.ObjectId, default: null },
    gatewayPaymentId: String,
    gatewayRefundId: { type: String, default: "" },
    gatewayRefundStatus: { type: String, enum: ["pending", "processing", "processed", "failed"] },
    gatewayRefundAttempt: { type: Number, min: 0 },
    reason: { type: String, default: "" },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const returnItemSchema = new mongoose.Schema(
  {
    itemIndex: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

const returnSchema = new mongoose.Schema(
  {
    requestId: { type: mongoose.Schema.Types.ObjectId, default: () => new mongoose.Types.ObjectId() },
    status: { type: String, enum: ["requested", "approved", "rejected"] },
    reason: String,
    adminNote: String,
    requestedAt: Date,
    decidedAt: Date,
    items: { type: [returnItemSchema], default: undefined },
    refundAmount: Number,
    refundStatus: { type: String, enum: ["pending", "processing", "processed", "failed", "manual"] },
    refundDestination: { type: String, enum: ["none", "wallet", "razorpay"] },
    gatewayRefundId: String,
    refundAttempt: { type: Number, default: 0 },
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    number: { type: String, required: true, unique: true },
    user: { type: mongoose.Schema.Types.ObjectId, required: true, ref: "User" },
    checkoutKey: { type: String, required: true, select: false },
    customer: { name: String, email: String },
    address: {
      fullName: String,
      phone: String,
      addressLine1: String,
      addressLine2: String,
      city: String,
      state: String,
      postalCode: String,
      country: String,
    },
    items: { type: [itemSchema], required: true },
    subtotal: { type: Number, required: true, min: 0 },
    discount: { type: Number, required: true, min: 0, default: 0 },
    coupon: {
      couponId: { type: mongoose.Schema.Types.ObjectId, ref: "Coupon" },
      code: { type: String, default: "" },
      discount: { type: Number, default: 0, min: 0 },
    },
    shipping: { type: Number, required: true, min: 0 },
    tax: { type: Number, required: true, min: 0, default: 0 },
    total: { type: Number, required: true, min: 0 },
    originalSubtotal: { type: Number, min: 0 },
    originalDiscount: { type: Number, min: 0, default: 0 },
    originalShipping: { type: Number, min: 0 },
    originalTax: { type: Number, min: 0, default: 0 },
    originalTotal: { type: Number, min: 0 },
    refundedAmount: { type: Number, default: 0, min: 0 },
    walletRefundedTotal: { type: Number, default: 0, min: 0 },
    refundLedger: { type: [refundLedgerSchema], default: [] },
    historicalCostEvidence: {
      type: [
        new mongoose.Schema(
          {
            itemIndex: { type: Number, required: true, min: 0 },
            previousPaise: { type: Number, default: null, min: 0 },
            amountPaise: { type: Number, required: true, min: 0 },
            reference: { type: String, required: true, maxlength: 120 },
            recordedAt: { type: Date, required: true },
            recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
          },
          { _id: false }
        ),
      ],
      select: false,
      default: undefined,
    },
    status: { type: String, enum: fulfillmentStatuses, required: true },
    stockHeld: { type: Boolean, default: false, select: false },
    cancellationReason: String,
    cancelledAt: Date,
    deliveredAt: Date,
    reviewReminderSentAt: { type: Date, default: null },
    returnRequest: { type: returnSchema, default: undefined },
    returnHistory: { type: [returnSchema], default: [] },
    payment: {
      method: { type: String, enum: ["cod", "razorpay", "wallet"], required: true },
      status: { type: String, enum: ["unpaid", "pending", "paid", "failed", "void", "refunded"], required: true },
      gatewayOrderId: String,
      gatewayOrderAmountPaise: { type: Number, min: 0 },
      previousGatewayOrderIds: { type: [String], default: [] },
      previousGatewayOrders: {
        type: [
          new mongoose.Schema(
            {
              gatewayOrderId: { type: String, required: true },
              amountPaise: { type: Number, required: true, min: 0 },
            },
            { _id: false }
          ),
        ],
        default: [],
      },
      gatewayPaymentId: String,
      capturedAmount: { type: Number, min: 0 },
      gatewaySignature: { type: String, select: false },
      lastFailureReason: String,
      initializingUntil: { type: Date, select: false },
      paidAt: Date,
      refundStatus: { type: String, enum: ["pending", "processing", "processed", "failed", "manual"] },
      gatewayRefundId: String,
      refundedAmount: { type: Number, default: 0, min: 0 },
      refundAttempt: { type: Number, default: 0 },
    },
    history: { type: [historySchema], default: [] },
  },
  { timestamps: true, optimisticConcurrency: true }
);

orderSchema.pre("init", function (record) {
  if (!record._id || !Array.isArray(record.items)) return;
  this.$locals.legacyItemIndexes = [];
  record.items.forEach((item, index) => {
    if (!item || item._id) return;
    item._id = legacyOrderItemId(record._id, index);
    this.$locals.legacyItemIndexes.push(index);
  });
});

orderSchema.pre("save", function () {
  for (const index of this.$locals.legacyItemIndexes ?? []) {
    this.markModified(`items.${index}._id`);
  }
});

orderSchema.index({ user: 1, checkoutKey: 1 }, { unique: true });
orderSchema.index({ user: 1, createdAt: -1, _id: -1 });
orderSchema.index({ user: 1, status: 1, createdAt: -1 });
orderSchema.index({ status: 1, createdAt: -1, _id: -1 });
orderSchema.index({ createdAt: -1, _id: -1 });
orderSchema.index({ createdAt: 1, status: 1 });
orderSchema.index({ total: -1, createdAt: -1, _id: -1 });
orderSchema.index({ "returnRequest.status": 1, createdAt: -1 });
orderSchema.index({ status: 1, reviewReminderSentAt: 1, deliveredAt: 1 });
orderSchema.index({ status: 1, "payment.status": 1, user: 1, createdAt: 1 });
orderSchema.index({ user: 1, status: 1, "payment.status": 1, createdAt: 1 });
orderSchema.index({ "payment.gatewayOrderId": 1 }, { unique: true, sparse: true });
orderSchema.index({ "payment.previousGatewayOrderIds": 1 }, { sparse: true });
orderSchema.index({ "payment.gatewayPaymentId": 1 }, { unique: true, sparse: true });
orderSchema.index({ "refundLedger.gatewayPaymentId": 1 }, { unique: true, sparse: true });

export default mongoose.model("Order", orderSchema);
