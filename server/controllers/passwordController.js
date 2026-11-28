import { randomBytes, createHash } from "node:crypto";
import User from "../models/User.js";
import PasswordReset from "../models/PasswordReset.js";
import { sendEmail, formatLinkEmail } from "../utils/email.js";

export async function forgotPassword(req, res) {
  try {
    const email = req.body.email;

    if (typeof email !== "string" || !email.trim()) {
      return res.status(400).json({
        message: "Enter your email address",
      });
    }

    const cleanEmail = email.trim().toLowerCase();

    if (
      cleanEmail.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)
    ) {
      return res.status(400).json({
        message: "Enter a valid email address",
      });
    }

    const user = await User.findOne({ email: cleanEmail });

    const responseMessage =
      "If an account exists, a password reset link will be sent";

    if (!user) {
      return res.json({ message: responseMessage });
    }

    const token = randomBytes(32).toString("hex");

    const tokenHash = createHash("sha256").update(token).digest("hex");

    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    await PasswordReset.findOneAndUpdate(
      { userId: user._id },
      {
        tokenHash: tokenHash,
        expiresAt: expiresAt,
      },
      { upsert: true }
    );

    const clientOrigin = (
      process.env.CLIENT_ORIGIN ||
      process.env.SHOP_ORIGIN ||
      req.get("origin") ||
      "http://localhost:5173"
    ).replace(/\/+$/, "");

    const resetLink =
      `${clientOrigin}/reset-password` +
      "?userId=" +
      user._id +
      "&token=" +
      token;

    try {
      const emailHtml = formatLinkEmail({
        title: "Reset Your GreenLeaf Password",
        headline: "Password Reset Request",
        message: "We received a request to reset your password. Click the button below to choose a new password for your account:",
        actionText: "Reset My Password",
        actionUrl: resetLink,
        expiryMinutes: 15,
      });

      await sendEmail(
        user.email,
        "Reset your GreenLeaf password",
        `Open this link to reset your password:\n${resetLink}\n\nThis link expires in 15 minutes.`,
        emailHtml
      );
    } catch {
      await PasswordReset.deleteOne({
        userId: user._id,
        tokenHash: tokenHash,
      });

      return res.status(503).json({
        message: "Could not send reset email. Please try again",
      });
    }

    return res.json({ message: responseMessage });
  } catch {
    return res.status(500).json({
      message: "Could not process password reset request",
    });
  }
}
