import mongoose from "mongoose";

const emailChangeSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
    unique: true,
  },

  newEmail: {
    type: String,
    required: true,
    lowercase: true,
    trim: true,
  },

  tokenHash: {
    type: String,
    required: true,
  },

  expiresAt: {
    type: Date,
    required: true,
    expires: 0,
  },

  verified: {
    type: Boolean,
    default: false,
  },
});

const EmailChange = mongoose.model(
  "EmailChange",
  emailChangeSchema
);

export default EmailChange;
