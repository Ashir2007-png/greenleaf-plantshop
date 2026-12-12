import mongoose from "mongoose";
import { visibleProducts } from "../utils/catalog.js";

const productSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    description: {
      type: String,
      required: true,
      trim: true,
    },
    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Category",
      required: true,
      index: true,
    },
    price: {
      type: Number,
      required: true,
      min: 0,
    },
    discountPrice: {
      type: Number,
      default: 0,
      min: 0,
    },
    costPrice: {
      type: Number,
      default: null,
      min: 0,
      select: false,
    },
    stock: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    images: {
      type: [String],
      required: true,
      validate: {
        validator: function (v) {
          return Array.isArray(v) && v.length > 0;
        },
        message: "At least one product image is required",
      },
    },
    highlights: {
      type: [String],
      default: [],
    },
    rating: {
      type: Number,
      default: 0,
      min: 0,
      max: 5,
    },
    reviews: {
      type: Number,
      default: 0,
      min: 0,
    },
    ratingBreakdown: {
      1: { type: Number, default: 0, min: 0 },
      2: { type: Number, default: 0, min: 0 },
      3: { type: Number, default: 0, min: 0 },
      4: { type: Number, default: 0, min: 0 },
      5: { type: Number, default: 0, min: 0 },
    },
    isPublished: {
      type: Boolean,
      default: true,
      index: true,
    },
    isBlocked: {
      type: Boolean,
      default: false,
    },
    isDeleted: {
      type: Boolean,
      default: false,
      index: true,
    },
  },
  {
    timestamps: true,
    optimisticConcurrency: true,
  }
);

productSchema.index({ name: "text", description: "text" });
productSchema.index({ isDeleted: 1, isPublished: 1, isBlocked: 1, createdAt: -1 });
productSchema.index({ isDeleted: 1, isPublished: 1, isBlocked: 1, category: 1, createdAt: -1 });
productSchema.index({ isDeleted: 1, isPublished: 1, isBlocked: 1, stock: 1, createdAt: -1 });
productSchema.index({ category: 1, isDeleted: 1, isPublished: 1, isBlocked: 1, stock: 1 });
productSchema.index({ isDeleted: 1, isPublished: 1, isBlocked: 1, createdAt: -1, _id: -1, stock: 1 });
productSchema.index({ isDeleted: 1, isPublished: 1, isBlocked: 1, category: 1, createdAt: -1, _id: -1, stock: 1 });
productSchema.index({ isDeleted: 1, stock: 1 });
productSchema.index({ createdAt: -1, _id: -1 });
productSchema.index({ isDeleted: 1, createdAt: -1, _id: -1 });
productSchema.index({ isDeleted: 1, isPublished: 1, createdAt: -1, _id: -1 });
productSchema.index({ category: 1, createdAt: -1, _id: -1 });
productSchema.index({ price: 1 });

const publicNameIndex = {
  partialFilterExpression: visibleProducts,
  collation: { locale: "en", strength: 2 },
};
const publicPriceIndex = { partialFilterExpression: visibleProducts };
productSchema.index({ name: 1, createdAt: -1, _id: -1, category: 1 }, publicNameIndex);
productSchema.index({ name: -1, createdAt: -1, _id: -1, category: 1 }, publicNameIndex);
productSchema.index({ price: 1, createdAt: -1, _id: -1, category: 1 }, publicPriceIndex);
productSchema.index({ price: -1, createdAt: -1, _id: -1, category: 1 }, publicPriceIndex);
productSchema.index({ discountPrice: 1 }, {
  partialFilterExpression: { ...visibleProducts, discountPrice: { $gt: 0 } },
});

const Product = mongoose.model("Product", productSchema);

export default Product;
