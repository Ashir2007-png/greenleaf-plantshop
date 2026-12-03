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

    const now = new Date();
    const leaseUntil = new Date(now.getTime() + 10_000);
    const claimed = await PendingRegistration.findOneAndUpdate(
      {
        _id: pending._id,
        otpHash: pending.otpHash,
        expiresAt: { $gt: now },
        $or: [{ processingUntil: null }, { processingUntil: { $lte: now } }],
      },
      {
        $set: { processingUntil: leaseUntil },
      },
      { returnDocument: "after" }
    );

    if (!claimed) {
      return res.status(400).json({
        message: "OTP expired or already used",
      });
    }

    let user;
    try {
      const users = await User.insertMany([
        {
          name: claimed.name,
          email: claimed.email,
          password: claimed.passwordHash,
          role: "customer",
        },
      ]);
      user = users[0];
    } catch (saveError) {
      if (saveError.code === 11000) {
        await PendingRegistration.deleteOne({ _id: claimed._id }).catch(() => {});
      } else {
        await PendingRegistration.updateOne(
          { _id: claimed._id, otpHash: claimed.otpHash },
          { $set: { processingUntil: null } }
        ).catch(() => {});
      }
      throw saveError;
    }

    await PendingRegistration.deleteOne({ _id: claimed._id }).catch(() => {});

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
