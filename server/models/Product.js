import mongoose from "mongoose";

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
productSchema.index({ createdAt: -1, _id: -1 });
productSchema.index({ price: 1 });

const Product = mongoose.model("Product", productSchema);

export default Product;
