import bcrypt from "bcryptjs";
import User from "../models/User.js";

export async function changePassword(req, res) {
  try {
    const { currentPassword, newPassword } = req.body;

    if (
      typeof currentPassword !== "string" ||
      typeof newPassword !== "string"
    ) {
      return res.status(400).json({
        message: "Current and new passwords are required",
      });
    }

    if (
      newPassword.length < 8 ||
      Buffer.byteLength(newPassword, "utf8") > 72
    ) {
      return res.status(400).json({
        message: "New password must have at least 8 characters and fit within 72 bytes",
      });
    }

    if (
      !/[A-Z]/.test(newPassword) ||
      !/[a-z]/.test(newPassword) ||
      !/[0-9]/.test(newPassword) ||
      !/[!@#$%^&*(),.?":{}|<>_\-+=[\]\\]/.test(newPassword)
    ) {
      return res.status(400).json({
        message: "New password must contain at least one uppercase letter, one lowercase letter, one number, and one special character",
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
        message: "Password login is not enabled for Google-authenticated accounts",
      });
    }

    const currentIsCorrect = await bcrypt.compare(
      currentPassword,
      user.password
    );

    if (!currentIsCorrect) {
      return res.status(400).json({
        message: "Current password is incorrect",
      });
    }

    const samePassword = await bcrypt.compare(
      newPassword,
      user.password
    );

    if (samePassword) {
      return res.status(400).json({
        message: "Choose a different new password",
      });
    }

    user.password = newPassword;
    await user.save();

    return res.json({
      message: "Password changed successfully. Please log in again",
    });
  } catch {
    return res.status(500).json({
      message: "Could not change password",
    });
  }
}
