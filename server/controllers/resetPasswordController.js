import mongoose from "mongoose";
import { createHash } from "node:crypto";
import User from "../models/User.js";
import PasswordReset from "../models/PasswordReset.js";

export async function resetPassword(req, res) {
  try {
    const { userId, token, newPassword } = req.body;

    if (
      typeof userId !== "string" ||
      !mongoose.isObjectIdOrHexString(userId) ||
      typeof token !== "string" ||
      !/^[a-f0-9]{64}$/i.test(token) ||
      typeof newPassword !== "string"
    ) {
      return res.status(400).json({
        message: "Invalid password reset request",
      });
    }

    if (
      newPassword.length < 8 ||
      Buffer.byteLength(newPassword, "utf8") > 72
    ) {
      return res.status(400).json({
        message: "Password must have at least 8 characters and fit within 72 bytes",
      });
    }

    if (
      !/[A-Z]/.test(newPassword) ||
      !/[a-z]/.test(newPassword) ||
      !/[0-9]/.test(newPassword) ||
      !/[!@#$%^&*(),.?":{}|<>_\-+=[\]\\]/.test(newPassword)
    ) {
      return res.status(400).json({
        message: "Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character",
      });
    }

    const tokenHash = createHash("sha256")
      .update(token)
      .digest("hex");

    const now = new Date();
    const leaseUntil = new Date(now.getTime() + 10_000);
    const resetRequest = await PasswordReset.findOneAndUpdate(
      {
        userId: userId,
        tokenHash: tokenHash,
        expiresAt: { $gt: now },
        $or: [{ processingUntil: null }, { processingUntil: { $lte: now } }],
      },
      {
        $set: { processingUntil: leaseUntil },
      },
      { returnDocument: "after" }
    );

    if (!resetRequest) {
      return res.status(400).json({
        message: "Reset link expired or already used",
      });
    }

    try {
      const user = await User.findById(userId);

      if (!user) {
        await PasswordReset.updateOne(
          { _id: resetRequest._id, tokenHash },
          { $set: { processingUntil: null } }
        ).catch(() => {});
        return res.status(400).json({
          message: "Account not found",
        });
      }

      user.password = newPassword;
      await user.save();

      await PasswordReset.deleteOne({ _id: resetRequest._id, tokenHash }).catch(() => {});
    } catch (saveError) {
      await PasswordReset.updateOne(
        { _id: resetRequest._id, tokenHash },
        { $set: { processingUntil: null } }
      ).catch(() => {});
      throw saveError;
    }

    return res.json({
      message: "Password changed successfully. Please log in",
    });
  } catch {
    return res.status(500).json({
      message: "Could not reset password",
    });
  }
}
