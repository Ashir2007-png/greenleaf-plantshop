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

    const resetRequest = await PasswordReset.findOneAndDelete({
      userId: userId,
      tokenHash: tokenHash,
      expiresAt: { $gt: new Date() },
    });

    if (!resetRequest) {
      return res.status(400).json({
        message: "Reset link expired or already used",
      });
    }

    const user = await User.findById(userId);

    if (!user) {
      return res.status(400).json({
        message: "Account not found",
      });
    }

    user.password = newPassword;
    await user.save();

    return res.json({
      message: "Password changed successfully. Please log in",
    });
  } catch (error) {
    return res.status(500).json({
      message: "Could not reset password",
    });
  }
}
