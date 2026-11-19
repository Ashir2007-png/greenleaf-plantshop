import mongoose from "mongoose";
import User from "../models/User.js";
import Address from "../models/Address.js";

export async function changeBlockStatus(req, res) {
  try {
    const userId = req.params.userId;

    if (!mongoose.isObjectIdOrHexString(userId)) {
      return res.status(400).json({
        message: "Invalid user ID",
      });
    }

    const user = await User.findById(userId);

    if (!user) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    if (user.role === "admin") {
      return res.status(403).json({
        message: "Admin accounts cannot be blocked",
      });
    }

    let isBlocked;
    if (typeof req.body?.isBlocked === "boolean") {
      isBlocked = req.body.isBlocked;
    } else if (req.path.endsWith("/block")) {
      isBlocked = true;
    } else if (req.path.endsWith("/unblock")) {
      isBlocked = false;
    } else {
      isBlocked = !user.isBlocked;
    }

    user.isBlocked = isBlocked;
    await user.save();

    const message = isBlocked
      ? "User blocked successfully"
      : "User unblocked successfully";

    return res.json({
      message,
      user: {
        _id: user._id,
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        isBlocked: user.isBlocked,
      },
    });
  } catch (error) {
    return res.status(500).json({
      message: "Could not update user status",
    });
  }
}

export async function deleteUser(req, res) {
  try {
    const userId = req.params.userId;

    if (!mongoose.isObjectIdOrHexString(userId)) {
      return res.status(400).json({
        message: "Invalid user ID",
      });
    }

    const user = await User.findById(userId);

    if (!user) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    if (user.role === "admin") {
      return res.status(403).json({
        message: "Admin accounts cannot be deleted",
      });
    }

    if (req.user && req.user._id && req.user._id.toString() === userId.toString()) {
      return res.status(403).json({
        message: "You cannot delete your own admin account",
      });
    }

    await User.findByIdAndDelete(userId);
    await Address.deleteMany({ userId });

    return res.json({
      message: "User deleted successfully",
      deletedUserId: userId,
    });
  } catch (error) {
    return res.status(500).json({
      message: "Could not delete user",
    });
  }
}
