import mongoose from "mongoose";
import User from "../models/User.js";
import Address from "../models/Address.js";
import Order from "../models/Order.js";
import Wallet from "../models/Wallet.js";
import Cart from "../models/Cart.js";
import Wishlist from "../models/Wishlist.js";
import EmailChange from "../models/EmailChange.js";
import PasswordReset from "../models/PasswordReset.js";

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
  const userId = req.params.userId;

  if (!mongoose.isObjectIdOrHexString(userId)) {
    return res.status(400).json({
      message: "Invalid user ID",
    });
  }

  if (req.user && req.user._id && req.user._id.toString() === userId.toString()) {
    return res.status(403).json({
      message: "You cannot delete your own admin account",
    });
  }

  const session = await mongoose.startSession();
  try {
    let outcome = null;

    await session.withTransaction(async () => {
      const user = await User.findById(userId).session(session);
      if (!user) {
        outcome = { status: 404, body: { message: "User not found" } };
        return;
      }

      if (user.role === "admin") {
        outcome = { status: 403, body: { message: "Admin accounts cannot be deleted" } };
        return;
      }

      const wallet = await Wallet.findOne({ user: userId }).session(session);
      const walletBalancePaise = Math.round((Number(wallet?.balance) || 0) * 100);
      if (wallet && walletBalancePaise > 0) {
        outcome = {
          status: 409,
          body: {
            message: `Cannot delete customer account with a wallet balance of ₹${(walletBalancePaise / 100).toFixed(2)}. Block the account or settle the wallet balance first.`,
          },
        };
        return;
      }

      await Promise.all([
        User.findByIdAndDelete(userId, { session }),
        Address.deleteMany({ userId }, { session }),
        Wallet.deleteOne(
          { user: userId, balance: { $lt: 0.005 }, "transactions.0": { $exists: false } },
          { session }
        ),
        Cart.deleteOne({ user: userId }, { session }),
        Wishlist.deleteOne({ user: userId }, { session }),
        EmailChange.deleteMany({ userId }, { session }),
        PasswordReset.deleteMany({ userId }, { session }),
      ]);

      outcome = {
        status: 200,
        body: {
          message: "User deleted successfully",
          deletedUserId: userId,
          walletHistoryPreserved: Boolean(wallet && wallet.transactions?.length > 0),
        },
      };
    });

    return res.status(outcome.status).json(outcome.body);
  } catch {
    return res.status(500).json({
      message: "Could not delete user",
    });
  } finally {
    await session.endSession();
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

    const user = await User.findById(userId)
      .select("name email role isBlocked googleId profileImage createdAt updatedAt")
      .lean();

    if (!user) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    const [addresses, orders, totalOrdersCount, spentAgg, wallet] = await Promise.all([
      Address.find({ userId }).sort({ isDefault: -1, createdAt: -1 }).lean(),
      Order.find({ user: userId })
        .select("number status payment total subtotal discount shipping tax items createdAt deliveredAt cancelledAt")
        .sort({ createdAt: -1 })
        .limit(50)
        .lean(),
      Order.countDocuments({ user: userId }),
      Order.aggregate([
        {
          $match: {
            user: user._id,
            status: { $in: ["Delivered", "Confirmed", "Shipped", "Out for Delivery"] },
          },
        },
        {
          $group: {
            _id: null,
            totalPaise: {
              $sum: {
                $round: [{ $multiply: [{ $ifNull: ["$total", 0] }, 100] }, 0],
              },
            },
          },
        },
      ]),
      Wallet.findOne({ user: userId }).select("balance transactions").lean(),
    ]);

    const totalSpent = (spentAgg[0]?.totalPaise || 0) / 100;
    const roundedWalletBalance = Math.round((Number(wallet?.balance) || 0) * 100) / 100;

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
        walletBalance: roundedWalletBalance,
        addressesCount: addresses.length,
      },
      addresses,
      orders,
      wallet: {
        balance: roundedWalletBalance,
        transactions: (wallet?.transactions || []).slice(-20).reverse(),
      },
    });
  } catch (error) {
    return res.status(500).json({
      message: error.message || "Failed to load user details",
    });
  }
}
