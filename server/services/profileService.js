import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { createHash, randomBytes } from "node:crypto";
import User from "../models/User.js";
import EmailChange from "../models/EmailChange.js";
import {
  destroyCloudinaryImage,
  isCloudinaryConfigured,
  uploadImageToCloudinary,
} from "../config/cloudinary.js";
import { formatLinkEmail, sendEmail } from "../utils/email.js";

const NAME_PATTERN = /^[\p{L}\p{M}\s.-]{2,100}$/u;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PASSWORD_COMPLEXITY_PATTERNS = [/[A-Z]/, /[a-z]/, /[0-9]/, /[!@#$%^&*(),.?":{}|<>_\-+=[\]\\]/];

export async function updateProfile({ userId, name }) {
  try {
    if (
      typeof name !== "string" ||
      !name.trim() ||
      name.trim().length < 2 ||
      name.trim().length > 100 ||
      !NAME_PATTERN.test(name.trim())
    ) {
      return {
        status: 400,
        body: { message: "Enter a valid name (letters only, min 2 characters)" },
      };
    }

    const updatedUser = await User.findByIdAndUpdate(
      userId,
      { $set: { name: name.trim() } },
      { returnDocument: "after", runValidators: true }
    )
      .select("name email profileImage")
      .lean();

    if (!updatedUser) {
      return { status: 404, body: { message: "User not found" } };
    }


    return {
      status: 200,
      body: {
        message: "Profile updated successfully",
        user: {
          id: updatedUser._id,
          name: updatedUser.name,
          email: updatedUser.email,
          profileImage: updatedUser.profileImage,
        },
      },
    };
  } catch {
    return { status: 500, body: { message: "Could not update profile" } };
  }
}

export async function updateProfilePhoto({ userId, profileImage }) {
  if (profileImage === "" || profileImage === null) {
    if (isCloudinaryConfigured()) {
      try {
        await destroyCloudinaryImage(`greenleaf_profiles/user_${userId}`);
      } catch {}
    }
    const user = await User.findByIdAndUpdate(
      userId,
      { $set: { profileImage: "" } },
      { returnDocument: "after" }
    ).select("profileImage");

    if (!user) {
      return { status: 404, body: { message: "User not found." } };
    }


    return {
      status: 200,
      body: { message: "Profile photo removed successfully.", profileImage: "" },
    };
  }

  if (
    typeof profileImage !== "string" ||
    profileImage.length > 5_000_000 ||
    !/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(profileImage)
  ) {
    return { status: 400, body: { message: "Please select a valid profile photo." } };
  }

  try {
    if (!isCloudinaryConfigured()) {
      return {
        status: 500,
        body: { message: "Cloudinary is not configured for profile uploads." },
      };
    }

    const uploadResult = await uploadImageToCloudinary(profileImage, {
      folder: "greenleaf_profiles",
      public_id: `user_${userId}`,
      overwrite: true,
      invalidate: true,
      transformation: [
        { width: 400, height: 400, crop: "fill", gravity: "face" },
        { quality: "auto", fetch_format: "auto" },
      ],
    });

    if (!uploadResult?.secure_url) {
      return {
        status: 500,
        body: { message: "Could not upload profile photo to Cloudinary." },
      };
    }

    const user = await User.findByIdAndUpdate(
      userId,
      { $set: { profileImage: uploadResult.secure_url } },
      { returnDocument: "after", runValidators: true }
    ).select("profileImage");

    if (!user) {
      return { status: 404, body: { message: "User not found." } };
    }


    return {
      status: 200,
      body: {
        message: "Profile photo updated successfully.",
        profileImage: user.profileImage,
      },
    };
  } catch {
    return {
      status: 500,
      body: { message: "Could not save your profile photo to Cloudinary." },
    };
  }
}

export async function deleteProfilePhoto({ userId }) {
  try {
    if (isCloudinaryConfigured()) {
      try {
        await destroyCloudinaryImage(`greenleaf_profiles/user_${userId}`);
      } catch {}
    }

    const user = await User.findByIdAndUpdate(
      userId,
      { $set: { profileImage: "" } },
      { returnDocument: "after" }
    ).select("profileImage");

    if (!user) {
      return { status: 404, body: { message: "User not found." } };
    }


    return {
      status: 200,
      body: { message: "Profile photo removed successfully.", profileImage: "" },
    };
  } catch {
    return { status: 500, body: { message: "Could not remove your profile photo." } };
  }
}

export async function changePassword({ userId, currentPassword, newPassword }) {
  try {
    if (typeof currentPassword !== "string" || typeof newPassword !== "string") {
      return { status: 400, body: { message: "Current and new passwords are required" } };
    }

    if (newPassword.length < 8 || Buffer.byteLength(newPassword, "utf8") > 72) {
      return {
        status: 400,
        body: {
          message: "New password must have at least 8 characters and fit within 72 bytes",
        },
      };
    }

    if (!PASSWORD_COMPLEXITY_PATTERNS.every((pattern) => pattern.test(newPassword))) {
      return {
        status: 400,
        body: {
          message:
            "New password must contain at least one uppercase letter, one lowercase letter, one number, and one special character",
        },
      };
    }

    const user = await User.findById(userId);
    if (!user) {
      return { status: 404, body: { message: "Account not found" } };
    }

    if (!user.password) {
      return {
        status: 400,
        body: { message: "Password login is not enabled for Google-authenticated accounts" },
      };
    }

    const currentIsCorrect = await bcrypt.compare(currentPassword, user.password);
    if (!currentIsCorrect) {
      return { status: 400, body: { message: "Current password is incorrect" } };
    }

    const samePassword = await bcrypt.compare(newPassword, user.password);
    if (samePassword) {
      return { status: 400, body: { message: "Choose a different new password" } };
    }

    user.password = newPassword;
    await user.save();

    return {
      status: 200,
      body: { message: "Password changed successfully. Please log in again" },
    };
  } catch {
    return { status: 500, body: { message: "Could not change password" } };
  }
}

export async function requestEmailChange({ userId, currentEmail, newEmail, currentPassword, origin }) {
  try {
    if (typeof newEmail !== "string" || typeof currentPassword !== "string") {
      return {
        status: 400,
        body: { message: "New email and current password are required" },
      };
    }

    const cleanEmail = newEmail.trim().toLowerCase();
    if (cleanEmail.length > 254 || !EMAIL_PATTERN.test(cleanEmail)) {
      return { status: 400, body: { message: "Enter a valid new email address" } };
    }

    if (cleanEmail === currentEmail) {
      return { status: 400, body: { message: "Enter a different email address" } };
    }

    const user = await User.findById(userId);
    if (!user) {
      return { status: 404, body: { message: "Account not found" } };
    }

    if (!user.password) {
      return {
        status: 400,
        body: { message: "Email change via password is not available for Google-authenticated accounts" },
      };
    }

    const passwordIsCorrect = await bcrypt.compare(currentPassword, user.password);
    if (!passwordIsCorrect) {
      return { status: 400, body: { message: "Current password is incorrect" } };
    }

    const emailInUse = await User.findOne({ email: cleanEmail }).select("_id").lean();
    if (emailInUse) {
      return { status: 409, body: { message: "This email is already in use" } };
    }

    const token = randomBytes(32).toString("hex");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    await EmailChange.findOneAndUpdate(
      { userId: user._id },
      {
        newEmail: cleanEmail,
        tokenHash,
        expiresAt,
        verified: false,
      },
      { upsert: true }
    );

    const clientOrigin = (
      process.env.CLIENT_ORIGIN ||
      process.env.SHOP_ORIGIN ||
      origin ||
      "http://localhost:5173"
    ).replace(/\/+$/, "");

    const verifyLink = `${clientOrigin}/verify-email?userId=${user._id}&token=${token}`;

    try {
      const emailHtml = formatLinkEmail({
        title: "Verify Your New Email Address",
        headline: "Confirm Email Address Update",
        message:
          "You requested to change your GreenLeaf account email address to this one. Click the button below to verify and complete the update:",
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
      await EmailChange.deleteOne({ userId: user._id, tokenHash });
      return {
        status: 503,
        body: { message: "Could not send verification email. Please try again" },
      };
    }

    return {
      status: 200,
      body: { message: "Verification link sent to your new email" },
    };
  } catch {
    return { status: 500, body: { message: "Could not start email change" } };
  }
}

export async function verifyEmailChange({ userId, token }) {
  try {
    if (!mongoose.isValidObjectId(userId) || typeof token !== "string" || !token.trim()) {
      return { status: 400, body: { message: "Invalid verification link parameters." } };
    }

    const tokenHash = createHash("sha256").update(token.trim()).digest("hex");

    const emailChange = await EmailChange.findOne({
      userId,
      tokenHash,
      expiresAt: { $gt: new Date() },
      verified: { $ne: true },
    });

    const user = await User.findById(userId);
    if (!user) {
      return { status: 404, body: { message: "User account not found." } };
    }

    if (emailChange) {
      user.email = emailChange.newEmail;
      await user.save();

      await EmailChange.updateOne(
        { _id: emailChange._id, tokenHash },
        { $set: { verified: true } }
      );

      return {
        status: 200,
        body: {
          message: "Your email address has been successfully updated.",
          email: user.email,
        },
      };
    }

    return {
      status: 400,
      body: { message: "This verification link is invalid, expired, or has already been used." },
    };
  } catch (error) {
    if (error.code === 11000) {
      return {
        status: 409,
        body: { message: "This email address is already in use by another account." },
      };
    }
    console.error("Verify email error:", error);
    return {
      status: 500,
      body: { message: "Something went wrong while verifying your email." },
    };
  }
}
