import { createHash, createHmac, randomBytes, randomInt } from "node:crypto";
import bcrypt from "bcryptjs";
import User from "../models/User.js";
import { sendEmail, formatOtpEmail } from "../utils/email.js";

const tenMinutes = 10 * 60 * 1000;

function cleanEmail(value) {
  if (typeof value !== "string") return "";

  const email = value.trim().toLowerCase();

  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return "";
  }

  return email;
}

function hashOtp(email, otp) {
  return createHmac("sha256", process.env.JWT_SECRET)
    .update(`password-reset:${email}:${otp}`)
    .digest("hex");
}

function hashResetToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

async function sendRecoveryOtp(email) {
  const otp = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const otpHash = hashOtp(email, otp);
  const sentAt = new Date();

  const user = await User.findOneAndUpdate(
    {
      email,
      "passwordRecovery.sentAt": {
        $not: { $gt: new Date(sentAt.getTime() - 60_000) },
      },
      "passwordRecovery.resetExpiresAt": { $not: { $gt: sentAt } },
    },
    {
      $set: {
        passwordRecovery: {
          otpHash,
          otpExpiresAt: new Date(sentAt.getTime() + tenMinutes),
          attemptsLeft: 5,
          sentAt,
        },
      },
    }
  ).select("email");

  if (!user) return;

  try {
    const emailHtml = formatOtpEmail({
      title: "GreenLeaf Password Recovery Code",
      headline: "Password Reset Request",
      otp,
      expiryMinutes: 10,
      note: "We received a request to reset your GreenLeaf password. Use the verification code below to proceed:",
    });

    await sendEmail(
      user.email,
      "Your GreenLeaf password reset code",
      `Your password reset code is ${otp}. It expires in 10 minutes.`,
      emailHtml
    );
  } catch {
    await User.updateOne(
      {
        _id: user._id,
        "passwordRecovery.otpHash": otpHash,
        "passwordRecovery.sentAt": sentAt,
      },
      { $unset: { passwordRecovery: "" } }
    );

    throw new Error("Password reset email could not be sent.");
  }
}

export function requestPasswordOtp(req, res) {
  const email = cleanEmail(req.body?.email);

  if (!email) {
    return res.status(400).json({ message: "Enter a valid email address." });
  }

  res.json({
    message: "If an account exists, a reset code will be sent to your email.",
  });

  sendRecoveryOtp(email).catch(() => {
    console.error("Could not send a password reset code.");
  });
}

export async function verifyPasswordOtp(req, res) {
  const email = cleanEmail(req.body?.email);
  const otp = req.body?.otp;

  if (!email || typeof otp !== "string" || !/^\d{6}$/.test(otp)) {
    return res.status(400).json({ message: "Enter your email and 6-digit code." });
  }

  try {
    const now = new Date();
    const resetToken = randomBytes(32).toString("hex");
    const otpHash = hashOtp(email, otp);

    const validRequest = {
      email,
      "passwordRecovery.otpExpiresAt": { $gt: now },
      "passwordRecovery.attemptsLeft": { $gt: 0 },
    };

    const verified = await User.updateOne(
      {
        ...validRequest,
        "passwordRecovery.otpHash": otpHash,
      },
      {
        $set: {
          "passwordRecovery.resetTokenHash": hashResetToken(resetToken),
          "passwordRecovery.resetExpiresAt": new Date(now.getTime() + tenMinutes),
        },
        $unset: {
          "passwordRecovery.otpHash": "",
          "passwordRecovery.otpExpiresAt": "",
          "passwordRecovery.attemptsLeft": "",
        },
      }
    );

    if (verified.modifiedCount === 1) {
      return res.json({ message: "Code verified.", resetToken });
    }

    await User.updateOne(
      {
        ...validRequest,
        "passwordRecovery.otpHash": { $exists: true, $ne: otpHash },
      },
      { $inc: { "passwordRecovery.attemptsLeft": -1 } }
    );

    return res.status(400).json({
      message: "The code is incorrect, expired, or has no attempts left.",
    });
  } catch {
    return res.status(500).json({ message: "Could not verify the reset code." });
  }
}

export async function resetPasswordWithOtp(req, res) {
  const email = cleanEmail(req.body?.email);
  const { resetToken, newPassword } = req.body || {};

  if (
    !email ||
    typeof resetToken !== "string" ||
    !/^[a-f0-9]{64}$/.test(resetToken)
  ) {
    return res.status(400).json({ message: "Invalid password reset request." });
  }

  if (
    typeof newPassword !== "string" ||
    newPassword.length < 8 ||
    Buffer.byteLength(newPassword, "utf8") > 72
  ) {
    return res.status(400).json({
      message: "Password must have at least 8 characters and fit within 72 bytes.",
    });
  }

  if (
    !/[A-Z]/.test(newPassword) ||
    !/[a-z]/.test(newPassword) ||
    !/[0-9]/.test(newPassword) ||
    !/[!@#$%^&*(),.?":{}|<>_\-+=[\]\\]/.test(newPassword)
  ) {
    return res.status(400).json({
      message: "Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character.",
    });
  }

  try {
    const filter = {
      email,
      "passwordRecovery.resetTokenHash": hashResetToken(resetToken),
      "passwordRecovery.resetExpiresAt": { $gt: new Date() },
    };

    if (!(await User.exists(filter))) {
      return res.status(400).json({ message: "Reset request expired or already used." });
    }

    const password = await bcrypt.hash(newPassword, 10);

    const updated = await User.updateOne(
      {
        ...filter,
        "passwordRecovery.resetExpiresAt": { $gt: new Date() },
      },
      {
        $set: { password, passwordChangedAt: new Date() },
        $inc: { tokenVersion: 1 },
        $unset: { passwordRecovery: "" },
      }
    );

    if (updated.modifiedCount !== 1) {
      return res.status(400).json({ message: "Reset request expired or already used." });
    }

    return res.json({
      message: "Password changed successfully. Please sign in.",
    });
  } catch {
    return res.status(500).json({ message: "Could not reset your password." });
  }
}