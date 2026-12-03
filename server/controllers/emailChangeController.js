import bcrypt from "bcryptjs";
import { randomBytes, createHash } from "node:crypto";

import User from "../models/User.js";
import EmailChange from "../models/EmailChange.js";
import { sendEmail, formatLinkEmail } from "../utils/email.js";

export async function requestEmailChange(req, res) {
  try {
    const { newEmail, currentPassword } = req.body;

    if (
      typeof newEmail !== "string" ||
      typeof currentPassword !== "string"
    ) {
      return res.status(400).json({
        message: "New email and current password are required",
      });
    }

    const cleanEmail = newEmail.trim().toLowerCase();

    if (
      cleanEmail.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)
    ) {
      return res.status(400).json({
        message: "Enter a valid new email address",
      });
    }

    if (cleanEmail === req.user.email) {
      return res.status(400).json({
        message: "Enter a different email address",
      });
    }

    const user = await User.findById(req.user._id);

    if (!user) {
      return res.status(404).json({
        message: "Account not found",
      });
    }

    if (!user.password) {
      return res.status(400).json({
        message: "Email change via password is not available for Google-authenticated accounts",
      });
    }

    const passwordIsCorrect = await bcrypt.compare(
      currentPassword,
      user.password
    );

    if (!passwordIsCorrect) {
      return res.status(400).json({
        message: "Current password is incorrect",
      });
    }

    const emailInUse = await User.findOne({
      email: cleanEmail,
    });

    if (emailInUse) {
      return res.status(409).json({
        message: "This email is already in use",
      });
    }

    const token = randomBytes(32).toString("hex");

    const tokenHash = createHash("sha256")
      .update(token)
      .digest("hex");

    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    await EmailChange.findOneAndUpdate(
      { userId: user._id },
      {
        newEmail: cleanEmail,
        tokenHash: tokenHash,
        expiresAt: expiresAt,
        verified: false,
      },
      { upsert: true }
    );

    const clientOrigin = (
      process.env.CLIENT_ORIGIN ||
      process.env.SHOP_ORIGIN ||
      req.get("origin") ||
      "http://localhost:5173"
    ).replace(/\/+$/, "");

    const verifyLink =
      `${clientOrigin}/verify-email` +
      "?userId=" + user._id +
      "&token=" + token;

    try {
      const emailHtml = formatLinkEmail({
        title: "Verify Your New Email Address",
        headline: "Confirm Email Address Update",
        message: "You requested to change your GreenLeaf account email address to this one. Click the button below to verify and complete the update:",
        actionText: "Verify New Email",
        actionUrl: verifyLink,
        expiryMinutes: 15,
      });

      await sendEmail(
        cleanEmail,
        "Verify your new GreenLeaf email",
        `Open this link to verify your new email:\n${verifyLink}\n\nThis link expires in 15 minutes.`,
        emailHtml
      );
    } catch {
      await EmailChange.deleteOne({
        userId: user._id,
        tokenHash: tokenHash,
      });

      return res.status(503).json({
        message: "Could not send verification email. Please try again",
      });
    }

    return res.json({
      message: "Verification link sent to your new email",
    });
  } catch {
    return res.status(500).json({
      message: "Could not start email change",
    });
  }
}