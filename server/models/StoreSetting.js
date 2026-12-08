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
    financeCoverage: {
      type: new mongoose.Schema(
        {
          startDate: { type: String, required: true },
          endDate: { type: String, required: true },
          reviewedAt: { type: Date, required: true },
          reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        },
        { _id: false }
      ),
      default: undefined,
    },
  },
  { timestamps: true }
);

export default mongoose.model("StoreSetting", storeSettingSchema);
