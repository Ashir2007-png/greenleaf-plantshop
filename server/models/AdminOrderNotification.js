import mongoose from "mongoose";

const adminOrderNotificationSchema = new mongoose.Schema({
  type: {
    type: String,
    enum: ["order_placed", "order_cancelled", "item_cancelled", "return_requested"],
    required: true,
  },
  orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true },
  orderNumber: { type: String, required: true },
  customerName: { type: String, required: true },
  total: { type: Number, default: 0 },
  refundAmount: { type: Number, default: 0 },
  itemsCount: { type: Number, default: 0 },
  status: { type: String, default: "" },
  paymentMethod: { type: String, default: "" },
  reason: { type: String, default: "" },
  createdAt: { type: Date, default: Date.now },
  readBy: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
});

adminOrderNotificationSchema.index({ createdAt: -1, _id: -1 });

export default mongoose.model("AdminOrderNotification", adminOrderNotificationSchema);
