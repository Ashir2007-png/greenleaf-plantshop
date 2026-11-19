import bcrypt from "bcryptjs";
import { randomInt, createHmac } from "node:crypto";
import User from "../models/User.js";
import PendingRegistration from "../models/PendingRegistration.js";
import { sendEmail, formatOtpEmail } from "../utils/email.js";

export async function requestRegistrationOtp(req, res) {
  try {
    const { name, email, password } = req.body;

    if (
      typeof name !== "string" ||
      typeof email !== "string" ||
      typeof password !== "string"
    ) {
      return res.status(400).json({
        message: "Name, email and password are required",
      });
    }

    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanName || cleanName.length < 2 || cleanName.length > 100 || !/^[a-zA-Z\s.-]{2,100}$/.test(cleanName)) {
      return res.status(400).json({
        message: "Enter a valid name (letters only, min 2 characters)",
      });
    }

    if (
      cleanEmail.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)
    ) {
      return res.status(400).json({
        message: "Enter a valid email address",
      });
    }

    if (password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
      return res.status(400).json({
        message:
          "Password must have at least 8 characters and fit within 72 bytes",
      });
    }

    if (
      !/[A-Z]/.test(password) ||
      !/[a-z]/.test(password) ||
      !/[0-9]/.test(password) ||
      !/[!@#$%^&*(),.?":{}|<>_\-+=[\]\\]/.test(password)
    ) {
      return res.status(400).json({
        message:
          "Password must contain uppercase, lowercase, number, and special character",
      });
    }

    const existingUser = await User.findOne({
      email: cleanEmail,
    });

    if (existingUser) {
      return res.status(409).json({
        message: "This email is already registered",
      });
    }

    await PendingRegistration.deleteOne({
      email: cleanEmail,
      expiresAt: { $lte: new Date() },
    });

    const pending = await PendingRegistration.findOne({
      email: cleanEmail,
    });

    if (pending) {
      return res.status(409).json({
        message:
          "Registration is pending. Verify your OTP or wait for it to expire",
      });
    }

    const otp = randomInt(100000, 1000000).toString();

    const passwordHash = await bcrypt.hash(password, 10);

    const otpHash = createHmac("sha256", process.env.JWT_SECRET)
      .update("registration:" + cleanEmail + ":" + otp)
      .digest("hex");

    const now = new Date();
    const expiresAt = new Date(now.getTime() + 5 * 60 * 1000);

    const registration = await PendingRegistration.create({
      name: cleanName,
      email: cleanEmail,
      passwordHash: passwordHash,
      otpHash: otpHash,
      expiresAt: expiresAt,
      attempts: 0,
      lastSentAt: now,
    });

    try {
      console.log(`[GreenLeaf] OTP for ${cleanEmail}: ${otp}`);
      const emailHtml = formatOtpEmail({
        title: "Your GreenLeaf Registration OTP",
        headline: "Welcome to GreenLeaf Botanical Sanctuary",
        otp,
        expiryMinutes: 5,
        note: `Hello ${cleanName}, thank you for registering with GreenLeaf. Please use the verification code below to activate your member account:`,
      });

      await sendEmail(
        cleanEmail,
        "GreenLeaf registration OTP",
        `Your GreenLeaf OTP is ${otp}. It expires in 5 minutes. Do not share this code.`,
        emailHtml
      );
    } catch (error) {
      await PendingRegistration.deleteOne({
        _id: registration._id,
      });

      return res.status(503).json({
        message: "Could not send OTP email. Please try again later",
      });
    }

    return res.status(200).json({
      message: "OTP sent to your email",
      registrationId: registration._id,
      expiresAt: expiresAt,
      resendAt: new Date(now.getTime() + 60 * 1000),
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        message: "Registration is already pending for this email",
      });
    }

    return res.status(500).json({
      message: "Could not start registration",
    });
  }
}
