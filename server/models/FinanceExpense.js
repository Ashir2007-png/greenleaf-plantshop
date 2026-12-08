import mongoose from "mongoose";

export const expenseCategories = ["gateway", "shipping", "returns", "packaging", "operating"];

const expenseSchema = new mongoose.Schema(
  {
    category: { type: String, enum: expenseCategories, required: true },
    occurredOn: { type: String, required: true },
    amountPaise: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
    reference: { type: String, required: true, maxlength: 120 },
    referenceKey: { type: String, required: true, select: false },
    description: { type: String, default: "", maxlength: 300 },
    recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    active: { type: Boolean, default: true },
    voidedAt: Date,
    voidedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    voidReason: { type: String, maxlength: 300 },
  },
  { timestamps: true }
);

expenseSchema.index(
  { category: 1, referenceKey: 1 },
  { unique: true, partialFilterExpression: { active: true } }
);
expenseSchema.index({ active: 1, occurredOn: 1 });
expenseSchema.index({ occurredOn: -1, _id: -1 });

export default mongoose.model("FinanceExpense", expenseSchema);
