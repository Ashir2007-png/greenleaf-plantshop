import mongoose from "mongoose";
import { createHmac, timingSafeEqual } from "node:crypto";
import User from "../models/User.js";
import PendingRegistration from "../models/PendingRegistration.js";

export async function verifyRegistrationOtp(req, res) {
  try {
    const { registrationId, otp } = req.body;

    if (
      typeof registrationId !== "string" ||
      !mongoose.isObjectIdOrHexString(registrationId)
    ) {
      return res.status(400).json({
        message: "Invalid registration ID",
      });
    }

    if (typeof otp !== "string" || !/^\d{6}$/.test(otp)) {
      return res.status(400).json({
        message: "Enter a 6-digit OTP",
      });
    }

    const pending = await PendingRegistration.findOneAndUpdate(
      {
        _id: registrationId,
        expiresAt: { $gt: new Date() },
        attempts: { $lt: 5 },
      },
      {
        $inc: { attempts: 1 },
      },
      {
        returnDocument: "after",
      },
    );

    if (!pending) {
      return res.status(400).json({
        message:
          "Registration expired, already completed, or attempt limit reached",
      });
    }

    const enteredOtpHash = createHmac("sha256", process.env.JWT_SECRET)
      .update("registration:" + pending.email + ":" + otp)
      .digest("hex");

    const otpIsCorrect = timingSafeEqual(
      Buffer.from(enteredOtpHash, "hex"),
      Buffer.from(pending.otpHash, "hex"),
    );

    if (!otpIsCorrect) {
      return res.status(400).json({
        message: "Incorrect OTP",
        attemptsLeft: 5 - pending.attempts,
      });
    }

    const verified = await PendingRegistration.findOneAndDelete({
      _id: pending._id,
      otpHash: pending.otpHash,
      expiresAt: { $gt: new Date() },
    });

    if (!verified) {
      return res.status(400).json({
        message: "OTP expired or already used",
      });
    }

    const users = await User.insertMany([
      {
        name: verified.name,
        email: verified.email,
        password: verified.passwordHash,
        role: "customer",
      },
    ]);

    const user = users[0];

    return res.status(201).json({
      message: "Email verified. Account created successfully",
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
      },
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        message: "This email is already registered. Please log in",
      });
    }

    return res.status(500).json({
      message: "Could not finish registration. Please try registering again",
    });
  }
}
