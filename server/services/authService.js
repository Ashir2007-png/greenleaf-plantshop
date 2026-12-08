import { OAuth2Client } from "google-auth-library";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import User from "../models/User.js";
import PendingRegistration from "../models/PendingRegistration.js";
import PasswordReset from "../models/PasswordReset.js";
import { isCloudinaryConfigured, uploadImageToCloudinary } from "../config/cloudinary.js";
import { isCloudinaryUrl, resolveLegacyImageToCloudinary } from "../utils/cloudinaryManifest.js";
import { formatLinkEmail, formatOtpEmail, sendEmail } from "../utils/email.js";

const TEN_MINUTES_MS = 10 * 60 * 1000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const NAME_PATTERN = /^[\p{L}\p{M}\s.-]{2,100}$/u;
const PASSWORD_COMPLEXITY_PATTERNS = [/[A-Z]/, /[a-z]/, /[0-9]/, /[!@#$%^&*(),.?":{}|<>_\-+=[\]\\]/];

function cleanEmail(value) {
  if (typeof value !== "string") return "";
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) return "";
  return email;
}

function hashOtp(prefix, email, otp) {
  return createHmac("sha256", process.env.JWT_SECRET)
    .update(`${prefix}:${email}:${otp}`)
    .digest("hex");
}

function hashResetToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

function isStrongPassword(password) {
  return PASSWORD_COMPLEXITY_PATTERNS.every((pattern) => pattern.test(password));
}

function resolveClientOrigin(origin = "") {
  return (
    process.env.CLIENT_ORIGIN ||
    process.env.SHOP_ORIGIN ||
    origin ||
    "http://localhost:5173"
  ).replace(/\/+$/, "");
}

async function syncGooglePictureToCloudinary(pictureUrl, userId) {
  if (!pictureUrl || typeof pictureUrl !== "string") return "";
  if (isCloudinaryUrl(pictureUrl)) return pictureUrl;
  const legacyMapped = resolveLegacyImageToCloudinary(pictureUrl);
  if (legacyMapped) return legacyMapped;
  if (!isCloudinaryConfigured()) return pictureUrl;
  try {
    const res = await uploadImageToCloudinary(pictureUrl, {
      folder: "greenleaf_profiles",
      public_id: `user_${userId}`,
      overwrite: true,
      invalidate: true,
      transformation: [
        { width: 400, height: 400, crop: "fill", gravity: "face" },
        { quality: "auto", fetch_format: "auto" },
      ],
    });
    return res?.secure_url || pictureUrl;
  } catch {
    return pictureUrl;
  }
}

async function resolveUserAvatarForGoogleLogin(existingImage, googlePicture, userId) {
  if (isCloudinaryUrl(existingImage)) return existingImage;
  const legacyMapped = resolveLegacyImageToCloudinary(existingImage);
  if (legacyMapped) return legacyMapped;
  if (googlePicture) {
    return syncGooglePictureToCloudinary(googlePicture, userId);
  }
  return existingImage || "";
}

export function getCurrentUser(user) {
  return {
    status: 200,
    body: {
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        profileImage: user.profileImage,
        googleId: user.googleId || null,
        isGoogleAuth: Boolean(user.googleId),
      },
    },
  };
}

export async function loginUser({ email, password }) {
  try {
    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      !email.trim() ||
      !password
    ) {
      return { status: 400, body: { message: "Email and password are required" } };
    }

    const cleanedEmail = cleanEmail(email);
    if (!cleanedEmail) {
      return { status: 400, body: { message: "Enter a valid email address" } };
    }

    const user = await User.findOne({ email: cleanedEmail });
    if (!user) {
      return { status: 401, body: { message: "Email or password is incorrect" } };
    }

    if (!user.password) {
      return {
        status: 401,
        body: {
          message: user.googleId
            ? "This account uses Google Sign-In. Please continue with Google."
            : "Email or password is incorrect",
        },
      };
    }

    const correctPassword = await bcrypt.compare(password, user.password);
    if (!correctPassword) {
      return { status: 401, body: { message: "Email or password is incorrect" } };
    }

    if (user.isBlocked) {
      return { status: 403, body: { message: "This account is blocked" } };
    }

    const token = jwt.sign(
      { userId: user._id, role: user.role, tokenVersion: user.tokenVersion || 0 },
      process.env.JWT_SECRET,
      { expiresIn: "1d" }
    );

    return {
      status: 200,
      body: {
        message: "Login successful",
        token,
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
          role: user.role,
          profileImage: user.profileImage || "",
        },
      },
    };
  } catch {
    return { status: 500, body: { message: "Could not log in" } };
  }
}

export async function authenticateWithGoogle({ credential, accessToken, linkPassword, password }) {
  try {
    const cleanCredential = typeof credential === "string" ? credential.trim() : "";
    const cleanAccessToken = typeof accessToken === "string" ? accessToken.trim() : "";

    if (!cleanCredential && !cleanAccessToken) {
      return {
        status: 400,
        body: { message: "Google identity token (credential) is strictly required." },
      };
    }

    const googleClientId = process.env.GOOGLE_CLIENT_ID;
    if (!googleClientId) {
      return {
        status: 500,
        body: { message: "Google Client ID is not configured on the server." },
      };
    }

    let payload = null;

    if (cleanAccessToken) {
      try {
        const [tokenInfoResp, userInfoResp] = await Promise.all([
          fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(cleanAccessToken)}`),
          fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
            headers: { Authorization: `Bearer ${cleanAccessToken}` },
          }),
        ]);
        const tokenInfo = await tokenInfoResp.json();
        const userInfo = await userInfoResp.json();

        const tokenAudienceValid = tokenInfo.aud === googleClientId || tokenInfo.azp === googleClientId;
        if (
          !tokenInfoResp.ok ||
          tokenInfo.error ||
          !tokenAudienceValid ||
          !(Number(tokenInfo.expires_in) > 0)
        ) {
          return {
            status: 401,
            body: { message: "Google access token is not bound to this application or has expired." },
          };
        }

        if (!userInfoResp.ok || userInfo.error || !userInfo.email || !userInfo.sub) {
          return {
            status: 401,
            body: { message: "Invalid or expired Google authentication credential." },
          };
        }

        if (tokenInfo.sub && tokenInfo.sub !== userInfo.sub) {
          return { status: 401, body: { message: "Google token identity mismatch." } };
        }
        if (
          tokenInfo.email &&
          tokenInfo.email.toLowerCase().trim() !== userInfo.email.toLowerCase().trim()
        ) {
          return { status: 401, body: { message: "Google token email mismatch." } };
        }

        payload = { ...tokenInfo, ...userInfo };
      } catch {
        return {
          status: 401,
          body: { message: "Failed to verify Google identity credential with authentication provider." },
        };
      }
    } else {
      const client = new OAuth2Client(googleClientId);
      try {
        const ticket = await client.verifyIdToken({
          idToken: cleanCredential,
          audience: googleClientId,
        });
        payload = ticket.getPayload();
      } catch {
        try {
          const resp = await fetch(
            `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(cleanCredential)}`
          );
          const data = await resp.json();
          if (
            !resp.ok ||
            data.error ||
            !data.email ||
            data.aud !== googleClientId ||
            !["accounts.google.com", "https://accounts.google.com"].includes(data.iss) ||
            (data.exp !== undefined && !(Number(data.exp) * 1000 > Date.now()))
          ) {
            return {
              status: 401,
              body: { message: "Invalid or expired Google authentication credential." },
            };
          }
          payload = data;
        } catch {
          return {
            status: 401,
            body: { message: "Failed to verify Google identity credential with authentication provider." },
          };
        }
      }
    }

    if (!payload?.email || typeof payload.sub !== "string" || !payload.sub.trim()) {
      return {
        status: 400,
        body: { message: "Could not retrieve verified Google identity from account." },
      };
    }

    const isEmailVerified = payload.email_verified === true || payload.email_verified === "true";
    if (!isEmailVerified) {
      return {
        status: 400,
        body: { message: "Your Google email address has not been verified by Google." },
      };
    }

    const googleUser = {
      sub: payload.sub.trim(),
      email: payload.email.toLowerCase().trim(),
      name: payload.name || "Botanical Member",
      picture: payload.picture || "",
    };

    let user = await User.findOne({ googleId: googleUser.sub });

    if (user) {
      if (user.isBlocked) {
        return {
          status: 403,
          body: { message: "This account has been blocked by sanctuary administration." },
        };
      }

      const nextAvatar = await resolveUserAvatarForGoogleLogin(
        user.profileImage,
        googleUser.picture,
        user._id
      );
      if (nextAvatar && nextAvatar !== user.profileImage) {
        user.profileImage = nextAvatar;
        await user.save();
      }
    } else {
      const existingByEmail = await User.findOne({ email: googleUser.email });

      if (existingByEmail) {
        if (existingByEmail.isBlocked) {
          return {
            status: 403,
            body: { message: "This account has been blocked by sanctuary administration." },
          };
        }

        if (existingByEmail.googleId && existingByEmail.googleId !== googleUser.sub) {
          return {
            status: 403,
            body: { message: "This email is already linked to a different Google account." },
          };
        }

        if (existingByEmail.googleId === googleUser.sub) {
          const nextAvatar = await resolveUserAvatarForGoogleLogin(
            existingByEmail.profileImage,
            googleUser.picture,
            existingByEmail._id
          );
          if (nextAvatar && nextAvatar !== existingByEmail.profileImage) {
            existingByEmail.profileImage = nextAvatar;
            await existingByEmail.save();
          }
          user = existingByEmail;
        } else {
          if (existingByEmail.role === "admin") {
            return {
              status: 403,
              body: { message: "Administrator accounts cannot be linked via Google Sign-In." },
            };
          }

          const candidateLinkPassword =
            typeof linkPassword === "string"
              ? linkPassword
              : typeof password === "string"
                ? password
                : "";

          if (
            !existingByEmail.password ||
            !candidateLinkPassword ||
            !(await bcrypt.compare(candidateLinkPassword, existingByEmail.password))
          ) {
            return {
              status: 409,
              body: {
                message:
                  "An account with this email already exists. Enter your GreenLeaf password to link Google Sign-In, or sign in with your password.",
                requiresPasswordLink: true,
                email: googleUser.email,
              },
            };
          }

          existingByEmail.googleId = googleUser.sub;
          const nextAvatar = await resolveUserAvatarForGoogleLogin(
            existingByEmail.profileImage,
            googleUser.picture,
            existingByEmail._id
          );
          if (nextAvatar) {
            existingByEmail.profileImage = nextAvatar;
          }
          await existingByEmail.save();
          user = existingByEmail;
        }
      } else {
        try {
          user = await User.create({
            name: googleUser.name,
            email: googleUser.email,
            googleId: googleUser.sub,
            profileImage: googleUser.picture,
            role: "customer",
          });
          PendingRegistration.deleteMany({ email: googleUser.email }).catch(() => {});
          if (googleUser.picture) {
            const cloudUrl = await syncGooglePictureToCloudinary(googleUser.picture, user._id);
            if (cloudUrl && cloudUrl !== user.profileImage) {
              user.profileImage = cloudUrl;
              await user.save();
            }
          }
        } catch (createErr) {
          if (createErr?.code === 11000) {
            user = await User.findOne({ googleId: googleUser.sub });
            if (!user) {
              return {
                status: 409,
                body: {
                  message:
                    "An account with this email already exists. Please sign in with your email and password.",
                },
              };
            }
            const nextAvatar = await resolveUserAvatarForGoogleLogin(
              user.profileImage,
              googleUser.picture,
              user._id
            );
            if (nextAvatar && nextAvatar !== user.profileImage) {
              user.profileImage = nextAvatar;
              await user.save();
            }
          } else {
            throw createErr;
          }
        }
      }
    }

    const token = jwt.sign(
      { userId: user._id, role: user.role, tokenVersion: user.tokenVersion || 0 },
      process.env.JWT_SECRET,
      { expiresIn: "1d" }
    );

    return {
      status: 200,
      body: {
        message: "Signed in successfully with Google.",
        token,
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
          role: user.role,
          profileImage: user.profileImage,
        },
      },
    };
  } catch (error) {
    console.error("Google Auth error:", error);
    return { status: 500, body: { message: "Server error during Google authentication." } };
  }
}

export async function requestRegistrationOtp({ name, email, password }) {
  try {
    if (typeof name !== "string" || typeof email !== "string" || typeof password !== "string") {
      return { status: 400, body: { message: "Name, email and password are required" } };
    }

    const cleanName = name.trim();
    const cleanedEmail = cleanEmail(email);

    if (!cleanName || cleanName.length < 2 || cleanName.length > 100 || !NAME_PATTERN.test(cleanName)) {
      return {
        status: 400,
        body: { message: "Enter a valid name (letters only, min 2 characters)" },
      };
    }

    if (!cleanedEmail) {
      return { status: 400, body: { message: "Enter a valid email address" } };
    }

    if (password.length < 8 || Buffer.byteLength(password, "utf8") > 72) {
      return {
        status: 400,
        body: { message: "Password must have at least 8 characters and fit within 72 bytes" },
      };
    }

    if (!isStrongPassword(password)) {
      return {
        status: 400,
        body: { message: "Password must contain uppercase, lowercase, number, and special character" },
      };
    }

    const existingUser = await User.findOne({ email: cleanedEmail }).select("_id").lean();
    if (existingUser) {
      return { status: 409, body: { message: "This email is already registered" } };
    }

    await PendingRegistration.deleteOne({
      email: cleanedEmail,
      expiresAt: { $lte: new Date() },
    });

    const pending = await PendingRegistration.findOne({ email: cleanedEmail }).select("_id").lean();
    if (pending) {
      return {
        status: 409,
        body: { message: "Registration is pending. Verify your OTP or wait for it to expire" },
      };
    }

    const otp = randomInt(100000, 1000000).toString();
    const passwordHash = await bcrypt.hash(password, 10);
    const otpHash = hashOtp("registration", cleanedEmail, otp);

    const now = new Date();
    const expiresAt = new Date(now.getTime() + 5 * 60 * 1000);

    const registration = await PendingRegistration.create({
      name: cleanName,
      email: cleanedEmail,
      passwordHash,
      otpHash,
      expiresAt,
      attempts: 0,
      lastSentAt: now,
    });

    try {
      const emailHtml = formatOtpEmail({
        title: "Your GreenLeaf Registration OTP",
        headline: "Welcome to GreenLeaf Botanical Sanctuary",
        otp,
        expiryMinutes: 5,
        note: `Hello ${cleanName}, thank you for registering with GreenLeaf. Please use the verification code below to activate your member account:`,
      });

      await sendEmail(
        cleanedEmail,
        "GreenLeaf registration OTP",
        `Your GreenLeaf OTP is ${otp}. It expires in 5 minutes. Do not share this code.`,
        emailHtml
      );
    } catch {
      await PendingRegistration.deleteOne({ _id: registration._id });
      return { status: 503, body: { message: "Could not send OTP email. Please try again later" } };
    }

    return {
      status: 200,
      body: {
        message: "OTP sent to your email",
        registrationId: registration._id,
        expiresAt,
        resendAt: new Date(now.getTime() + 60 * 1000),
      },
    };
  } catch (error) {
    if (error.code === 11000) {
      return { status: 409, body: { message: "Registration is already pending for this email" } };
    }
    return { status: 500, body: { message: "Could not start registration" } };
  }
}

export async function verifyRegistrationOtp({ registrationId, otp }) {
  try {
    if (typeof registrationId !== "string" || !mongoose.isObjectIdOrHexString(registrationId)) {
      return { status: 400, body: { message: "Invalid registration ID" } };
    }

    if (typeof otp !== "string" || !/^\d{6}$/.test(otp)) {
      return { status: 400, body: { message: "Enter a 6-digit OTP" } };
    }

    const pending = await PendingRegistration.findOneAndUpdate(
      {
        _id: registrationId,
        expiresAt: { $gt: new Date() },
        attempts: { $lt: 5 },
      },
      { $inc: { attempts: 1 } },
      { returnDocument: "after" }
    );

    if (!pending) {
      return {
        status: 400,
        body: { message: "Registration expired, already completed, or attempt limit reached" },
      };
    }

    const enteredOtpHash = hashOtp("registration", pending.email, otp);
    const otpIsCorrect = timingSafeEqual(
      Buffer.from(enteredOtpHash, "hex"),
      Buffer.from(pending.otpHash, "hex")
    );

    if (!otpIsCorrect) {
      return {
        status: 400,
        body: {
          message: "Incorrect OTP",
          attemptsLeft: 5 - pending.attempts,
        },
      };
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
      { $set: { processingUntil: leaseUntil } },
      { returnDocument: "after" }
    );

    if (!claimed) {
      return { status: 400, body: { message: "OTP expired or already used" } };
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

    return {
      status: 201,
      body: {
        message: "Email verified. Account created successfully",
        user: {
          id: user._id,
          name: user.name,
          email: user.email,
        },
      },
    };
  } catch (error) {
    if (error.code === 11000) {
      return { status: 409, body: { message: "This email is already registered. Please log in" } };
    }
    return {
      status: 500,
      body: { message: "Could not finish registration. Please try registering again" },
    };
  }
}

export async function resendRegistrationOtp({ registrationId }) {
  try {
    if (typeof registrationId !== "string" || !mongoose.isObjectIdOrHexString(registrationId)) {
      return { status: 400, body: { message: "Invalid registration ID" } };
    }

    const pending = await PendingRegistration.findById(registrationId);
    if (!pending || pending.expiresAt <= new Date()) {
      return { status: 400, body: { message: "Registration expired. Please register again" } };
    }

    const now = new Date();
    const resendAt = new Date(pending.lastSentAt.getTime() + 60 * 1000);
    if (now < resendAt) {
      return {
        status: 429,
        body: { message: "Please wait before requesting another OTP", resendAt },
      };
    }

    const otp = randomInt(100000, 1000000).toString();
    const otpHash = hashOtp("registration", pending.email, otp);
    const expiresAt = new Date(now.getTime() + 5 * 60 * 1000);

    const updated = await PendingRegistration.findOneAndUpdate(
      {
        _id: registrationId,
        expiresAt: { $gt: now },
        lastSentAt: { $lte: new Date(now.getTime() - 60 * 1000) },
      },
      {
        $set: {
          otpHash,
          expiresAt,
          lastSentAt: now,
          attempts: 0,
        },
      },
      { returnDocument: "after" }
    );

    if (!updated) {
      return { status: 429, body: { message: "Please wait before requesting another OTP" } };
    }

    try {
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
    } catch {
      await PendingRegistration.updateOne(
        { _id: registrationId, otpHash },
        {
          $set: {
            otpHash: pending.otpHash,
            expiresAt: pending.expiresAt,
            lastSentAt: pending.lastSentAt,
            attempts: pending.attempts,
          },
        }
      );
      return { status: 503, body: { message: "Could not send OTP. Please try again" } };
    }

    return {
      status: 200,
      body: {
        message: "New OTP sent to your email",
        registrationId: updated._id,
        expiresAt,
        resendAt: new Date(now.getTime() + 60 * 1000),
      },
    };
  } catch {
    return { status: 500, body: { message: "Could not resend OTP" } };
  }
}

export async function forgotPassword({ email, origin }) {
  try {
    if (typeof email !== "string" || !email.trim()) {
      return { status: 400, body: { message: "Enter your email address" } };
    }

    const cleanedEmail = cleanEmail(email);
    if (!cleanedEmail) {
      return { status: 400, body: { message: "Enter a valid email address" } };
    }

    const user = await User.findOne({ email: cleanedEmail }).select("email").lean();
    const responseMessage = "If an account exists, a password reset link will be sent";
    if (!user) {
      return { status: 200, body: { message: responseMessage } };
    }

    const token = randomBytes(32).toString("hex");
    const tokenHash = hashResetToken(token);
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

    await PasswordReset.findOneAndUpdate(
      { userId: user._id },
      { tokenHash, expiresAt },
      { upsert: true }
    );

    const clientOrigin = resolveClientOrigin(origin);
    const resetLink = `${clientOrigin}/reset-password?userId=${user._id}&token=${token}`;

    try {
      const emailHtml = formatLinkEmail({
        title: "Reset Your GreenLeaf Password",
        headline: "Password Reset Request",
        message:
          "We received a request to reset your password. Click the button below to choose a new password for your account:",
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
      await PasswordReset.deleteOne({ userId: user._id, tokenHash });
      return { status: 503, body: { message: "Could not send reset email. Please try again" } };
    }

    return { status: 200, body: { message: responseMessage } };
  } catch {
    return { status: 500, body: { message: "Could not process password reset request" } };
  }
}

export async function resetPassword({ userId, token, newPassword }) {
  try {
    if (
      typeof userId !== "string" ||
      !mongoose.isObjectIdOrHexString(userId) ||
      typeof token !== "string" ||
      !/^[a-f0-9]{64}$/i.test(token) ||
      typeof newPassword !== "string"
    ) {
      return { status: 400, body: { message: "Invalid password reset request" } };
    }

    if (newPassword.length < 8 || Buffer.byteLength(newPassword, "utf8") > 72) {
      return {
        status: 400,
        body: { message: "Password must have at least 8 characters and fit within 72 bytes" },
      };
    }

    if (!isStrongPassword(newPassword)) {
      return {
        status: 400,
        body: {
          message:
            "Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character",
        },
      };
    }

    const tokenHash = hashResetToken(token);
    const now = new Date();
    const leaseUntil = new Date(now.getTime() + 10_000);
    const resetRequest = await PasswordReset.findOneAndUpdate(
      {
        userId,
        tokenHash,
        expiresAt: { $gt: now },
        $or: [{ processingUntil: null }, { processingUntil: { $lte: now } }],
      },
      { $set: { processingUntil: leaseUntil } },
      { returnDocument: "after" }
    );

    if (!resetRequest) {
      return { status: 400, body: { message: "Reset link expired or already used" } };
    }

    try {
      const user = await User.findById(userId);
      if (!user) {
        await PasswordReset.updateOne(
          { _id: resetRequest._id, tokenHash },
          { $set: { processingUntil: null } }
        ).catch(() => {});
        return { status: 400, body: { message: "Account not found" } };
      }

      user.password = newPassword;
      await user.save();
      await PasswordReset.deleteOne({ _id: resetRequest._id, tokenHash }).catch(() => {});
    } catch (saveError) {
      await PasswordReset.updateOne(
        { _id: resetRequest._id, tokenHash },
        { $set: { processingUntil: null } }
      ).catch(() => {});
      throw saveError;
    }

    return { status: 200, body: { message: "Password changed successfully. Please log in" } };
  } catch {
    return { status: 500, body: { message: "Could not reset password" } };
  }
}

async function sendRecoveryOtp(email) {
  const otp = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const otpHash = hashOtp("password-reset", email, otp);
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
          otpExpiresAt: new Date(sentAt.getTime() + TEN_MINUTES_MS),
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

export function requestPasswordOtp({ email }) {
  const cleanedEmail = cleanEmail(email);
  if (!cleanedEmail) {
    return { status: 400, body: { message: "Enter a valid email address." } };
  }

  sendRecoveryOtp(cleanedEmail).catch(() => {
    console.error("Could not send a password reset code.");
  });

  return {
    status: 200,
    body: { message: "If an account exists, a reset code will be sent to your email." },
  };
}

export async function verifyPasswordOtp({ email, otp }) {
  const cleanedEmail = cleanEmail(email);
  if (!cleanedEmail || typeof otp !== "string" || !/^\d{6}$/.test(otp)) {
    return { status: 400, body: { message: "Enter your email and 6-digit code." } };
  }

  try {
    const now = new Date();
    const resetToken = randomBytes(32).toString("hex");
    const otpHash = hashOtp("password-reset", cleanedEmail, otp);

    const validRequest = {
      email: cleanedEmail,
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
          "passwordRecovery.resetExpiresAt": new Date(now.getTime() + TEN_MINUTES_MS),
        },
        $unset: {
          "passwordRecovery.otpHash": "",
          "passwordRecovery.otpExpiresAt": "",
          "passwordRecovery.attemptsLeft": "",
        },
      }
    );

    if (verified.modifiedCount === 1) {
      return { status: 200, body: { message: "Code verified.", resetToken } };
    }

    await User.updateOne(
      {
        ...validRequest,
        "passwordRecovery.otpHash": { $exists: true, $ne: otpHash },
      },
      { $inc: { "passwordRecovery.attemptsLeft": -1 } }
    );

    return {
      status: 400,
      body: { message: "The code is incorrect, expired, or has no attempts left." },
    };
  } catch {
    return { status: 500, body: { message: "Could not verify the reset code." } };
  }
}

export async function resetPasswordWithOtp({ email, resetToken, newPassword }) {
  const cleanedEmail = cleanEmail(email);
  if (
    !cleanedEmail ||
    typeof resetToken !== "string" ||
    !/^[a-f0-9]{64}$/.test(resetToken)
  ) {
    return { status: 400, body: { message: "Invalid password reset request." } };
  }

  if (
    typeof newPassword !== "string" ||
    newPassword.length < 8 ||
    Buffer.byteLength(newPassword, "utf8") > 72
  ) {
    return {
      status: 400,
      body: { message: "Password must have at least 8 characters and fit within 72 bytes." },
    };
  }

  if (!isStrongPassword(newPassword)) {
    return {
      status: 400,
      body: {
        message:
          "Password must contain at least one uppercase letter, one lowercase letter, one number, and one special character.",
      },
    };
  }

  try {
    const filter = {
      email: cleanedEmail,
      "passwordRecovery.resetTokenHash": hashResetToken(resetToken),
      "passwordRecovery.resetExpiresAt": { $gt: new Date() },
    };

    if (!(await User.exists(filter))) {
      return { status: 400, body: { message: "Reset request expired or already used." } };
    }

    const password = await bcrypt.hash(newPassword, 10);
    const updated = await User.findOneAndUpdate(
      {
        ...filter,
        "passwordRecovery.resetExpiresAt": { $gt: new Date() },
      },
      {
        $set: { password, passwordChangedAt: new Date() },
        $inc: { tokenVersion: 1 },
        $unset: { passwordRecovery: "" },
      },
      { returnDocument: "after", projection: "_id" }
    );

    if (!updated) {
      return { status: 400, body: { message: "Reset request expired or already used." } };
    }

    return { status: 200, body: { message: "Password changed successfully. Please sign in." } };
  } catch {
    return { status: 500, body: { message: "Could not reset your password." } };
  }
}
