import mongoose from "mongoose";

const offerSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
    },
    offerType: {
      type: String,
      enum: ["product", "category", "referral"],
      required: true,
    },
    discountPercentage: {
      type: Number,
      required: true,
      min: 1,
      max: 90,
    },
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
    },
    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Category",
    },
    startDate: {
      type: Date,
      default: Date.now,
    },
    endDate: {
      type: Date,
      required: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    isDeleted: {
      type: Boolean,
      default: false,
      index: true,
    },
  },
  { timestamps: true }
);

offerSchema.index({ offerType: 1, isActive: 1, isDeleted: 1 });
offerSchema.index({ product: 1, isActive: 1, isDeleted: 1 });
offerSchema.index({ category: 1, isActive: 1, isDeleted: 1 });
offerSchema.index({ isActive: 1, isDeleted: 1, offerType: 1, startDate: 1, endDate: 1 });
offerSchema.index({ isActive: 1, isDeleted: 1, startDate: 1, endDate: 1, discountPercentage: -1 });
offerSchema.index({ isDeleted: 1, createdAt: -1 });
offerSchema.index({ isDeleted: 1, isActive: 1, endDate: 1 });

export default mongoose.model("Offer", offerSchema);
