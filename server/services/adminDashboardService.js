import Order from "../models/Order.js";
import Product from "../models/Product.js";
import User from "../models/User.js";
import { getNetProfitReport } from "./profitService.js";
import { istMidnightUtc, toIstDateParts } from "../utils/istDates.js";

const RECOGNIZED_STATUSES = ["Confirmed", "Shipped", "Out for Delivery", "Delivered", "Returned"];
const DASHBOARD_RECENT_LIMIT = 8;
const DASHBOARD_TIMEZONE = "Asia/Kolkata";

function roundMoney(value) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

export async function getDashboardSummary() {
  try {
    const { year, month, day } = toIstDateParts(new Date());
    const todayStartIst = istMidnightUtc(year, month, day);
    const tomorrowStartIst = istMidnightUtc(year, month, day + 1);

    const [
      recentOrdersRaw,
      totalOrdersCount,
      cancelledOrdersCount,
      pendingOrdersCount,
      returnedOrdersCount,
      recognizedOrdersRaw,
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
      Order.find({
        status: { $in: RECOGNIZED_STATUSES },
        "payment.status": { $nin: ["failed", "void"] },
      })
        .select("total createdAt returnRequest.status returnRequest.refundAmount returnHistory.requestId returnHistory.status returnHistory.refundAmount")
        .batchSize(10000)
        .lean(),
      getNetProfitReport(),
      Product.countDocuments({ isDeleted: false }),
      Product.countDocuments({ isDeleted: false, isPublished: true, isBlocked: false }),
      Product.countDocuments({ isDeleted: false, stock: { $lte: 0 } }),
      Product.estimatedDocumentCount(),
      User.countDocuments({ role: "customer" }),
      User.countDocuments({ role: "customer", isBlocked: true }),
    ]);

    const recognizedOrdersCount = recognizedOrdersRaw.length;
    let totalRevenuePaise = 0;
    let todayRevenuePaise = 0;
    for (const order of recognizedOrdersRaw) {
      let approvedReturnPaise = 0;
      const seenReturnIds = new Set();
      for (const rec of order.returnHistory || []) {
        if (rec.status !== "approved") continue;
        const rid = rec.requestId ? String(rec.requestId) : null;
        if (rid && seenReturnIds.has(rid)) continue;
        if (rid) seenReturnIds.add(rid);
        approvedReturnPaise += Math.max(0, Math.round(Number(rec.refundAmount || 0) * 100));
      }
      if (!order.returnHistory?.length && order.returnRequest?.status === "approved") {
        approvedReturnPaise += Math.max(0, Math.round(Number(order.returnRequest.refundAmount || 0) * 100));
      }
      const orderTotalPaise = Math.max(0, Math.round(Number(order.total || 0) * 100));
      const netOrderPaise = Math.max(0, orderTotalPaise - approvedReturnPaise);
      totalRevenuePaise += netOrderPaise;
      const createdAt = order.createdAt ? new Date(order.createdAt) : null;
      if (createdAt && createdAt >= todayStartIst && createdAt < tomorrowStartIst) {
        todayRevenuePaise += netOrderPaise;
      }
    }
    const totalRevenue = Math.round(totalRevenuePaise) / 100;
    const todayRevenue = Math.round(todayRevenuePaise) / 100;
    const avgOrderValue = recognizedOrdersCount > 0 ? roundMoney(totalRevenue / recognizedOrdersCount) : 0;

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
          revenue: {
            value: totalRevenue,
            todayValue: todayRevenue,
            avgOrderValue,
            recognizedOrdersCount,
            rule: "Recognized order totals (excluding Pending, Cancelled, and failed/void payments), net of item cancellations and approved return refunds (Asia/Kolkata).",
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
