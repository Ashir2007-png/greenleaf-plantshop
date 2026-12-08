import mongoose from "mongoose";

const reviewSchema = new mongoose.Schema(
  {
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
      index: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    rating: {
      type: Number,
      required: true,
      min: 1,
      max: 5,
      validate: {
        validator: (value) => Number.isInteger(value) && value >= 1 && value <= 5,
        message: "Rating must be a whole number between 1 and 5",
      },
    },
    title: {
      type: String,
      trim: true,
      maxlength: 100,
      default: "",
    },
    comment: {
      type: String,
      required: true,
      trim: true,
      minlength: 5,
      maxlength: 1000,
    },
    images: {
      type: [String],
      default: [],
      validate: {
        validator: (value) => Array.isArray(value) && value.length <= 4,
        message: "Maximum 4 images allowed per review",
      },
    },
    helpfulVotes: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
      default: [],
    },
    notHelpfulVotes: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
      default: [],
    },
    helpfulCount: {
      type: Number,
      default: 0,
      min: 0,
      index: true,
    },
    notHelpfulCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    verifiedPurchase: {
      type: Boolean,
      default: true,
    },
    isHidden: {
      type: Boolean,
      default: false,
      index: true,
    },
    hiddenReason: {
      type: String,
      trim: true,
      maxlength: 300,
      default: "",
    },
    hiddenAt: {
      type: Date,
      default: null,
    },
    hiddenBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    isDeleted: {
      type: Boolean,
      default: false,
      index: true,
    },
    deletedReason: {
      type: String,
      trim: true,
      maxlength: 300,
      default: "",
    },
    deletedAt: {
      type: Date,
      default: null,
    },
    deletedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    editedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

reviewSchema.index({ product: 1, user: 1 }, { unique: true });
reviewSchema.index({ product: 1, isHidden: 1, isDeleted: 1, createdAt: -1 });
reviewSchema.index({ product: 1, isHidden: 1, isDeleted: 1, rating: -1, createdAt: -1 });
reviewSchema.index({ product: 1, isHidden: 1, isDeleted: 1, helpfulCount: -1, createdAt: -1 });
reviewSchema.index({ isHidden: 1, isDeleted: 1, createdAt: -1 });
reviewSchema.index({ createdAt: -1, _id: -1 });
reviewSchema.index({ rating: -1, createdAt: -1, _id: -1 });
reviewSchema.index({ helpfulCount: -1, createdAt: -1, _id: -1 });
reviewSchema.index({ isHidden: 1, isDeleted: 1, rating: -1, createdAt: -1, _id: -1 });

export default mongoose.model("Review", reviewSchema);
