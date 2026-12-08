import mongoose from "mongoose";
import User from "../models/User.js";
import Address from "../models/Address.js";
import Order from "../models/Order.js";
import Wallet from "../models/Wallet.js";
import Cart from "../models/Cart.js";
import Wishlist from "../models/Wishlist.js";
import EmailChange from "../models/EmailChange.js";
import PasswordReset from "../models/PasswordReset.js";

export async function listUsers({ page = 1, limit = 5, search = "", status = "all" } = {}) {
  try {
    const parsedPage = Number(page || 1);
    const parsedLimit = Number(limit || 5);
    const safeLimit = Number.isSafeInteger(parsedLimit) && parsedLimit >= 1 && parsedLimit <= 50 ? parsedLimit : 5;

    if (!Number.isSafeInteger(parsedPage) || parsedPage < 1) {
      return { status: 400, body: { message: "Page must be a positive whole number" } };
    }

    const cleanStatus = status ?? "all";
    if (!["all", "active", "blocked"].includes(cleanStatus)) {
      return { status: 400, body: { message: "Status must be all, active, or blocked" } };
    }

    const cleanSearch = typeof search === "string" ? search.trim().slice(0, 100) : "";
    const filteredMatch = {};

    if (cleanSearch) {
      const safeSearch = cleanSearch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filteredMatch.$or = [
        { name: { $regex: safeSearch, $options: "i" } },
        { email: { $regex: safeSearch, $options: "i" } },
      ];
    }

    if (cleanStatus === "active") {
      filteredMatch.isBlocked = { $ne: true };
    } else if (cleanStatus === "blocked") {
      filteredMatch.isBlocked = true;
    }

    const skip = (parsedPage - 1) * safeLimit;
    const filteredStages = Object.keys(filteredMatch).length ? [{ $match: filteredMatch }] : [];

    const [result] = await User.aggregate([
      { $match: { role: { $ne: "admin" } } },
      {
        $facet: {
          stats: [
            {
              $group: {
                _id: null,
                totalCustomers: { $sum: 1 },
                activeCustomers: {
                  $sum: { $cond: [{ $ne: ["$isBlocked", true] }, 1, 0] },
                },
                blockedCustomers: {
                  $sum: { $cond: [{ $eq: ["$isBlocked", true] }, 1, 0] },
                },
              },
            },
          ],
          filteredTotal: [...filteredStages, { $count: "count" }],
          users: [
            ...filteredStages,
            { $sort: { createdAt: -1, _id: -1 } },
            { $skip: skip },
            { $limit: safeLimit },
            { $project: { name: 1, email: 1, role: 1, isBlocked: 1, profileImage: 1, createdAt: 1 } },
          ],
        },
      },
    ]);

    const statsRow = result?.stats?.[0] || {};
    const totalUsers = result?.filteredTotal?.[0]?.count || 0;

    return {
      status: 200,
      body: {
        users: result?.users || [],
        currentPage: parsedPage,
        totalPages: Math.ceil(totalUsers / safeLimit),
        totalUsers,
        stats: {
          totalCustomers: statsRow.totalCustomers || 0,
          activeCustomers: statsRow.activeCustomers || 0,
          blockedCustomers: statsRow.blockedCustomers || 0,
        },
      },
    };
  } catch {
    return { status: 500, body: { message: "Could not load users" } };
  }
}

export async function changeBlockStatus({ userId, requestedIsBlocked, actionPath = "" }) {
  try {
    if (!mongoose.isObjectIdOrHexString(userId)) {
      return { status: 400, body: { message: "Invalid user ID" } };
    }

    const user = await User.findById(userId);
    if (!user) {
      return { status: 404, body: { message: "User not found" } };
    }

    if (user.role === "admin") {
      return { status: 403, body: { message: "Admin accounts cannot be blocked" } };
    }

    let isBlocked;
    if (typeof requestedIsBlocked === "boolean") {
      isBlocked = requestedIsBlocked;
    } else if (actionPath.endsWith("/block")) {
      isBlocked = true;
    } else if (actionPath.endsWith("/unblock")) {
      isBlocked = false;
    } else {
      isBlocked = !user.isBlocked;
    }

    user.isBlocked = isBlocked;
    await user.save();

    return {
      status: 200,
      body: {
        message: isBlocked ? "User blocked successfully" : "User unblocked successfully",
        user: {
          _id: user._id,
          id: user._id,
          name: user.name,
          email: user.email,
          role: user.role,
          isBlocked: user.isBlocked,
        },
      },
    };
  } catch {
    return { status: 500, body: { message: "Could not update user status" } };
  }
}

export async function deleteUser({ userId, actorId }) {
  if (!mongoose.isObjectIdOrHexString(userId)) {
    return { status: 400, body: { message: "Invalid user ID" } };
  }

  if (actorId && actorId.toString() === userId.toString()) {
    return { status: 403, body: { message: "You cannot delete your own admin account" } };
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

    return outcome;
  } catch {
    return { status: 500, body: { message: "Could not delete user" } };
  } finally {
    await session.endSession();
  }
}

export async function getUserFullDetails({ userId }) {
  try {
    if (!mongoose.isObjectIdOrHexString(userId)) {
      return { status: 400, body: { message: "Invalid user ID" } };
    }

    const user = await User.findById(userId)
      .select("name email role isBlocked googleId profileImage createdAt updatedAt")
      .lean();

    if (!user) {
      return { status: 404, body: { message: "User not found" } };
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

    return {
      status: 200,
      body: {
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
      },
    };
  } catch (error) {
    return {
      status: 500,
      body: { message: error.message || "Failed to load user details" },
    };
  }
}
