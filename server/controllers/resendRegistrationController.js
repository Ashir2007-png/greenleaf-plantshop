import mongoose from "mongoose";
import { randomInt, createHmac } from "node:crypto";
import PendingRegistration from "../models/PendingRegistration.js";
import { sendEmail, formatOtpEmail } from "../utils/email.js";

export async function resendRegistrationOtp(req, res) {
  try {
    const registrationId = req.body.registrationId;

    if (
      typeof registrationId !== "string" ||
      !mongoose.isObjectIdOrHexString(registrationId)
    ) {
      return res.status(400).json({
        message: "Invalid registration ID",
      });
    }

    const pending = await PendingRegistration.findById(registrationId);

    if (!pending || pending.expiresAt <= new Date()) {
      return res.status(400).json({
        message: "Registration expired. Please register again",
      });
    }

    const now = new Date();
    const resendAt = new Date(pending.lastSentAt.getTime() + 60 * 1000);

    if (now < resendAt) {
      return res.status(429).json({
        message: "Please wait before requesting another OTP",
        resendAt: resendAt,
      });
    }

    const otp = randomInt(100000, 1000000).toString();

    const otpHash = createHmac("sha256", process.env.JWT_SECRET)
      .update("registration:" + pending.email + ":" + otp)
      .digest("hex");

    const expiresAt = new Date(now.getTime() + 5 * 60 * 1000);

    const updated = await PendingRegistration.findOneAndUpdate(
      {
        _id: registrationId,
        expiresAt: { $gt: now },
        lastSentAt: {
          $lte: new Date(now.getTime() - 60 * 1000),
        },
      },
      {
        $set: {
          otpHash: otpHash,
          expiresAt: expiresAt,
          lastSentAt: now,
          attempts: 0,
        },
      },
      { returnDocument: "after" },
    );

    if (!updated) {
      return res.status(429).json({
        message: "Please wait before requesting another OTP",
      });
    }

    try {
      console.log(`[GreenLeaf] Resent OTP for ${pending.email}: ${otp}`);
      const emailHtml = formatOtpEmail({
        title: "Your Fresh GreenLeaf OTP",
        headline: "Fresh Registration Code",
        otp,
        expiryMinutes: 5,
        note: "Here is your newly generated GreenLeaf verification code:",
      });

      await sendEmail(
        pending.email,
        "GreenLeaf new registration OTP",
        `Your new GreenLeaf OTP is ${otp}. It expires in 5 minutes.`,
        emailHtml
      );
    } catch (error) {
      await PendingRegistration.updateOne(
        { _id: registrationId, otpHash: otpHash },
        {
          $set: {
            otpHash: pending.otpHash,
            expiresAt: pending.expiresAt,
            lastSentAt: pending.lastSentAt,
            attempts: pending.attempts,
          },
        },
      );

      return res.status(503).json({
        message: "Could not send OTP. Please try again",
      });
    }

    return res.json({
      message: "New OTP sent to your email",
      registrationId: updated._id,
      expiresAt: expiresAt,
      resendAt: new Date(now.getTime() + 60 * 1000),
    });
  } catch (error) {
    return res.status(500).json({
      message: "Could not resend OTP",
    });
  }
}
