import mongoose from "mongoose";
import User from "../models/User.js";
import Address from "../models/Address.js";
import Order from "../models/Order.js";
import Wallet from "../models/Wallet.js";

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
  } catch {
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
  } catch {
    return res.status(500).json({
      message: "Could not delete user",
    });
  }
}

export async function getUserFullDetails(req, res) {
  try {
    const userId = req.params.userId;

    if (!mongoose.isObjectIdOrHexString(userId)) {
      return res.status(400).json({
        message: "Invalid user ID",
      });
    }

    const user = await User.findById(userId).select("name email role isBlocked googleId profileImage createdAt updatedAt");

    if (!user) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    const addresses = await Address.find({ userId }).sort({ isDefault: -1, createdAt: -1 });

    const orders = await Order.find({ user: userId })
      .select("number status payment total subtotal discount shipping tax items createdAt deliveredAt cancelledAt")
      .sort({ createdAt: -1 })
      .limit(50);

    const totalOrdersCount = await Order.countDocuments({ user: userId });
    const completedOrders = await Order.find({
      user: userId,
      status: { $in: ["Delivered", "Confirmed", "Shipped", "Out for Delivery"] },
    }).select("total");
    const totalSpent = completedOrders.reduce((acc, curr) => acc + (Number(curr.total) || 0), 0);

    const wallet = await Wallet.findOne({ user: userId }).select("balance transactions");

    return res.json({
      success: true,
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        phone: addresses.find((a) => a.isDefault)?.phone || addresses[0]?.phone || "",
        role: user.role,
        isBlocked: user.isBlocked,
        googleId: Boolean(user.googleId),
        profileImage: user.profileImage,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
      stats: {
        totalOrders: totalOrdersCount,
        totalSpent,
        walletBalance: wallet?.balance || 0,
        addressesCount: addresses.length,
      },
      addresses,
      orders,
      wallet: {
        balance: wallet?.balance || 0,
        transactions: (wallet?.transactions || []).slice(-20).reverse(),
      },
    });
  } catch (error) {
    return res.status(500).json({
      message: error.message || "Failed to load user details",
    });
  }
}
