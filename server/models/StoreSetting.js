import mongoose from "mongoose";

const storeSettingSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    monthlySalesTarget: {
      type: Number,
      default: 100000,
      min: 0,
    },
  },
  { timestamps: true }
);

export default mongoose.model("StoreSetting", storeSettingSchema);
