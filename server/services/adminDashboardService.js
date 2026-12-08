import Order from "../models/Order.js";
import Product from "../models/Product.js";
import User from "../models/User.js";
import { getNetProfitReport } from "./profitService.js";

const RECOGNIZED_STATUSES = ["Confirmed", "Shipped", "Out for Delivery", "Delivered", "Returned"];
const DASHBOARD_RECENT_LIMIT = 8;
const DASHBOARD_TIMEZONE = "Asia/Kolkata";

function roundMoney(value) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

export async function getDashboardSummary() {
  try {
    const [
      recentOrdersRaw,
      totalOrdersCount,
      cancelledOrdersCount,
      pendingOrdersCount,
      returnedOrdersCount,
      recognizedOrdersCount,
      netProfit,
      totalProductsCount,
      publishedProductsCount,
      outOfStockProductsCount,
      allProductsIncludingDeletedCount,
      totalUsersCount,
      blockedUsersCount,
    ] = await Promise.all([
      Order.aggregate([
        { $sort: { createdAt: -1, _id: -1 } },
        { $limit: DASHBOARD_RECENT_LIMIT },
        {
          $project: {
            number: 1, user: 1, "address.fullName": 1, createdAt: 1,
            originalTotal: 1, total: 1, refundedAmount: 1, "payment.status": 1,
            "payment.method": 1, status: 1, "items.quantity": 1, "items.cancelledQuantity": 1,
          },
        },
        {
          $lookup: {
            from: User.collection.name,
            localField: "user",
            foreignField: "_id",
            pipeline: [{ $project: { name: 1, email: 1 } }],
            as: "user",
          },
        },
        { $set: { user: { $first: "$user" } } },
      ]),
      Order.estimatedDocumentCount(),
      Order.countDocuments({ status: "Cancelled" }),
      Order.countDocuments({ status: "Pending" }),
      Order.countDocuments({ status: "Returned" }),
      Order.countDocuments({
        status: { $in: RECOGNIZED_STATUSES },
        "payment.status": { $nin: ["failed", "void"] },
      }),
      getNetProfitReport(),
      Product.countDocuments({ isDeleted: false }),
      Product.countDocuments({ isDeleted: false, isPublished: true, isBlocked: false }),
      Product.countDocuments({ isDeleted: false, stock: { $lte: 0 } }),
      Product.estimatedDocumentCount(),
      User.countDocuments({ role: "customer" }),
      User.countDocuments({ role: "customer", isBlocked: true }),
    ]);

    const orderStats = {
      totalOrders: totalOrdersCount,
      recognizedOrders: recognizedOrdersCount,
      cancelledOrders: cancelledOrdersCount,
      pendingOrders: pendingOrdersCount,
      returnedOrders: returnedOrdersCount,
    };
    const productStats = {
      totalProducts: totalProductsCount,
      publishedProducts: publishedProductsCount,
      outOfStockProducts: outOfStockProductsCount,
      allProductsIncludingDeleted: allProductsIncludingDeletedCount,
    };
    const userStats = {
      totalUsers: totalUsersCount,
      activeUsers: Math.max(0, totalUsersCount - blockedUsersCount),
      blockedUsers: blockedUsersCount,
    };

    const recentOrders = recentOrdersRaw.map((order) => {
      const activeItemsCount = (order.items || []).reduce((sum, item) => {
        const qty = Math.max(0, Number(item.quantity || 0));
        const cancelled = Math.min(qty, Math.max(0, Number(item.cancelledQuantity || 0)));
        return sum + Math.max(0, qty - cancelled);
      }, 0);
      return {
        _id: order._id,
        number: order.number,
        customer: {
          _id: order.user?._id || null,
          name: order.user?.name || order.address?.fullName || "Customer",
          email: order.user?.email || "",
        },
        createdAt: order.createdAt,
        amount: roundMoney(order.total || 0),
        originalAmount: roundMoney(order.originalTotal ?? order.total ?? 0),
        refundedAmount: roundMoney(order.refundedAmount || 0),
        paymentStatus: order.payment?.status || "unpaid",
        paymentMethod: order.payment?.method || "cod",
        orderStatus: order.status || "Pending",
        itemsCount: activeItemsCount,
      };
    });

    return {
      status: 200,
      body: {
        meta: {
          timezone: DASHBOARD_TIMEZONE,
          dateRange: "all_time",
          dateRangeLabel: "All time (Asia/Kolkata)",
          generatedAt: new Date().toISOString(),
        },
        cards: {
          totalOrders: {
            value: orderStats.totalOrders || 0,
            recognizedOrders: orderStats.recognizedOrders || 0,
            cancelledOrders: orderStats.cancelledOrders || 0,
            pendingOrders: orderStats.pendingOrders || 0,
            returnedOrders: orderStats.returnedOrders || 0,
            rule: "All customer orders stored in the orders collection (all time, Asia/Kolkata), with breakdown of active/fulfilled vs pending/cancelled/returned.",
          },
          totalProducts: {
            value: productStats.totalProducts || 0,
            publishedProducts: productStats.publishedProducts || 0,
            outOfStockProducts: productStats.outOfStockProducts || 0,
            allIncludingDeleted: productStats.allProductsIncludingDeleted || 0,
            rule: "Active catalog products where isDeleted is false (all time), alongside published and out-of-stock breakdowns.",
          },
          users: {
            value: userStats.totalUsers || 0,
            activeUsers: userStats.activeUsers || 0,
            blockedUsers: userStats.blockedUsers || 0,
            rule: "Registered customer accounts (role = 'customer', all time), showing active and blocked counts.",
          },
          netProfit,
        },
        recentOrders,
      },
    };
  } catch {
    return { status: 500, body: { message: "Could not load admin dashboard summary" } };
  }
}
