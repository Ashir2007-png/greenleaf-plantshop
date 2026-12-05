import mongoose from "mongoose";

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
  },
  { _id: false }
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

const returnItemSchema = new mongoose.Schema({
  itemIndex: { type: Number, required: true, min: 0 },
  quantity: { type: Number, required: true, min: 1 },
}, { _id: false });

const returnSchema = new mongoose.Schema({
  requestId: { type: mongoose.Schema.Types.ObjectId, default: () => new mongoose.Types.ObjectId() },
  status: { type: String, enum: ["requested", "approved", "rejected"] },
  reason: String,
  adminNote: String,
  requestedAt: Date,
  decidedAt: Date,
  items: { type: [returnItemSchema], default: undefined },
  refundAmount: Number,
  refundStatus: { type: String, enum: ["pending", "processing", "processed", "failed", "manual"] },
  gatewayRefundId: String,
  refundAttempt: { type: Number, default: 0 },
}, { _id: false });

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
      gatewayPaymentId: String,
      gatewaySignature: { type: String, select: false },
      lastFailureReason: String,
      initializingUntil: { type: Date, select: false },
      paidAt: Date,
      refundStatus: { type: String, enum: ["pending", "processing", "processed", "failed", "manual"] },
      gatewayRefundId: String,
      refundAttempt: { type: Number, default: 0 },
    },
    history: { type: [historySchema], default: [] },
  },
  { timestamps: true, optimisticConcurrency: true }
);

orderSchema.index({ user: 1, checkoutKey: 1 }, { unique: true });
orderSchema.index({ user: 1, createdAt: -1, _id: -1 });
orderSchema.index({ status: 1, createdAt: -1, _id: -1 });
orderSchema.index({ createdAt: -1, _id: -1 });
orderSchema.index({ "returnRequest.status": 1, createdAt: -1 });
orderSchema.index({ status: 1, reviewReminderSentAt: 1, deliveredAt: 1 });
orderSchema.index({ "payment.gatewayOrderId": 1 }, { unique: true, sparse: true });
orderSchema.index({ "payment.gatewayPaymentId": 1 }, { unique: true, sparse: true });

export default mongoose.model("Order", orderSchema);
