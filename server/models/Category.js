import mongoose from "mongoose";

const categorySchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      minlength: 2,
      maxlength: 60,
    },
    description: {
      type: String,
      trim: true,
      default: "",
    },
    image: {
      type: String,
      default: "",
    },
    isDeleted: {
      type: Boolean,
      default: false,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

categorySchema.index({ name: "text", description: "text" });
categorySchema.index({ isDeleted: 1, name: 1 });
categorySchema.index({ createdAt: -1, _id: -1 });
categorySchema.index({ isDeleted: 1, createdAt: -1, _id: -1 });

const Category = mongoose.model("Category", categorySchema);

export default Category;
