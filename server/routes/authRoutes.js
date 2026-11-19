import express from "express";
import { rateLimit } from "express-rate-limit";

import { loginUser } from "../controllers/authController.js";
import { requestRegistrationOtp } from "../controllers/registrationController.js";
import { resendRegistrationOtp } from "../controllers/resendRegistrationController.js";
import { verifyRegistrationOtp } from "../controllers/verifyRegistrationController.js";
import { forgotPassword } from "../controllers/passwordController.js";
import { resetPassword } from "../controllers/resetPasswordController.js";
import { protect } from "../middleware/authMiddleware.js";
import { updateProfile } from "../controllers/profileController.js";
import { changePassword } from "../controllers/changePasswordController.js";
import { verifyEmailChange } from "../controllers/verifyEmailChangeController.js";
import { requestEmailChange } from "../controllers/emailChangeController.js";
import { updateProfilePhoto, deleteProfilePhoto } from "../controllers/profilePhotoController.js";
import {
  requestPasswordOtp,
  verifyPasswordOtp,
  resetPasswordWithOtp,
} from "../controllers/passwordOtpController.js";
import { googleAuth } from "../controllers/googleAuthController.js";
const router = express.Router();

const registrationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many requests. Try again later" },
});

const verificationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many attempts. Try again later" },
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many login attempts. Try again later" },
});

const passwordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many password reset requests. Try again later" },
});

router.post("/register", registrationLimiter, requestRegistrationOtp);
router.post("/resend-registration", registrationLimiter, resendRegistrationOtp);
router.post("/verify-registration", verificationLimiter, verifyRegistrationOtp);

router.post("/login", loginLimiter, loginUser);
router.post("/google", loginLimiter, googleAuth);
router.post("/forgot-password", passwordLimiter, forgotPassword);
router.post("/reset-password", passwordLimiter, resetPassword);
router.post("/forgot-password-otp", passwordLimiter, requestPasswordOtp);
router.post("/verify-password-otp", verificationLimiter, verifyPasswordOtp);
router.post("/reset-password-otp", verificationLimiter, resetPasswordWithOtp);

router.get("/me", protect, (req, res) => {
  res.json({
    user: {
      id: req.user._id,
      name: req.user.name,
      email: req.user.email,
      role: req.user.role,
      profileImage: req.user.profileImage,
      googleId: req.user.googleId || null,
      isGoogleAuth: Boolean(req.user.googleId),
    },
  });
});
router.patch("/me", protect, updateProfile);
router.patch("/me/photo", protect, updateProfilePhoto);
router.delete("/me/photo", protect, deleteProfilePhoto);
router.patch("/change-password", protect, passwordLimiter, changePassword);
router.post("/verify-email-change", verifyEmailChange);
router.post("/request-email-change", protect, requestEmailChange);
export default router;
