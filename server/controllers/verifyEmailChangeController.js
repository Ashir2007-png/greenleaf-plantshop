import crypto from "crypto";
import mongoose from "mongoose";
import User from "../models/User.js";
import EmailChange from "../models/EmailChange.js";

export async function verifyEmailChange(req, res) {
  try {
    const { userId, token } = req.body || {};

    if (!mongoose.isValidObjectId(userId) || typeof token !== "string" || !token.trim()) {
      return res.status(400).json({ message: "Invalid verification link parameters." });
    }

    const tokenHash = crypto
      .createHash("sha256")
      .update(token.trim())
      .digest("hex");

    const emailChange = await EmailChange.findOne({
      userId,
      tokenHash,
      expiresAt: { $gt: new Date() },
    });

    const user = await User.findById(userId);

    if (!user) {
      return res.status(404).json({ message: "User account not found." });
    }

    if (emailChange) {
      if (!emailChange.verified) {
        user.email = emailChange.newEmail;
        await user.save();

        emailChange.verified = true;
        await emailChange.save();
      }

      return res.json({
        message: "Your email address has been successfully updated.",
        email: user.email,
        alreadyVerified: emailChange.verified,
      });
    }

    return res.status(400).json({
      message: "This verification link is invalid, expired, or has already been used.",
      currentEmail: user.email,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        message: "This email address is already in use by another account.",
      });
    }

    console.error("Verify email error:", error);
    res.status(500).json({ message: "Something went wrong while verifying your email." });
  }
}
