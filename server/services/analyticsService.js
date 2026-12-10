import PDFDocument from "pdfkit";
import Order from "../models/Order.js";
import Product from "../models/Product.js";
import Category from "../models/Category.js";
import StoreSetting from "../models/StoreSetting.js";
import { getNetProfitReport } from "./profitService.js";
import { returnedQuantities } from "../utils/returnItems.js";
import { formatIstDayKey, isIstDayKey, istMidnightUtc, toIstDateParts } from "../utils/istDates.js";

export { formatIstDayKey, istMidnightUtc, toIstDateParts } from "../utils/istDates.js";

const RECOGNIZED_STATUSES = new Set([
  "Confirmed",
  "Shipped",
  "Out for Delivery",
  "Delivered",
  "Returned",
]);

function formatIstMonthKey(date) {
  const { year, month } = toIstDateParts(date);
  return `${year}-${String(month + 1).padStart(2, "0")}`;
}

export function roundMoney(value) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

function recordedCost(value) {
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function resolveDateRange(range = "this_month", startDateStr = "", endDateStr = "", now = new Date()) {
  const { year, month, day } = toIstDateParts(now);
  const todayStart = istMidnightUtc(year, month, day);
  const tomorrowStart = istMidnightUtc(year, month, day + 1);

  if (range === "today") {
    return { range, label: "Today", start: todayStart, end: tomorrowStart };
  }
  if (range === "last_7_days") {
    return {
      range,
      label: "Last 7 Days",
      start: istMidnightUtc(year, month, day - 6),
      end: tomorrowStart,
    };
  }
  if (range === "last_month") {
    return {
      range,
      label: "Last Month",
      start: istMidnightUtc(year, month - 1, 1),
      end: istMidnightUtc(year, month, 1),
    };
  }
  if (range === "this_year") {
    return {
      range,
      label: `Year ${year}`,
      start: istMidnightUtc(year, 0, 1),
      end: istMidnightUtc(year + 1, 0, 1),
    };
  }
  if (range === "custom" && isIstDayKey(startDateStr) && isIstDayKey(endDateStr)) {
    const [sy, sm, sd] = startDateStr.split("-").map(Number);
    const [ey, em, ed] = endDateStr.split("-").map(Number);
    if (sy && sm && sd && ey && em && ed) {
      const start = istMidnightUtc(sy, sm - 1, sd);
      const end = istMidnightUtc(ey, em - 1, ed + 1);
      if (start < end) {
        return {
          range: "custom",
          label: `${startDateStr} to ${endDateStr}`,
          start,
          end,
        };
      }
    }
  }
  return {
    range: "this_month",
    label: "This Month",
    start: istMidnightUtc(year, month, 1),
    end: istMidnightUtc(year, month + 1, 1),
  };
}

function computeOrderFinancials(order, productMap) {
  const items = Array.isArray(order.items) ? order.items : [];
  const returned = returnedQuantities(order);

  const grossSubtotal = items.reduce((sum, item) => {
    const qty = Math.max(0, Number(item.quantity || 0));
    const cancelledQty = Math.min(qty, Math.max(0, Number(item.cancelledQuantity || 0)));
    const activeQty = Math.max(0, qty - cancelledQty);
    return sum + Number(item.unitAmount || 0) * activeQty;
  }, 0);
  const discount = Math.max(0, Number(order.discount ?? order.coupon?.discount ?? 0));
  const shipping = Math.max(0, Number(order.shipping || 0));
  const tax = Math.max(0, Number(order.tax || 0));

  let returnedGross = 0;
  let keptQty = 0;
  let keptCost = 0;
  let unitsMissingCost = 0;

  const itemBreakdown = items.map((item, idx) => {
    const originalQty = Math.max(0, Number(item.quantity || 0));
    const cancelledQty = Math.min(originalQty, Math.max(0, Number(item.cancelledQuantity || 0)));
    const activeBeforeReturn = Math.max(0, originalQty - cancelledQty);
    const retQty = Math.min(activeBeforeReturn, Math.max(0, Number(returned[idx] || 0)));
    const netQty = Math.max(0, activeBeforeReturn - retQty);
    const unitAmt = Number(item.unitAmount || 0);
    const itemGross = unitAmt * activeBeforeReturn;
    const itemReturnedGross = unitAmt * retQty;
    returnedGross += itemReturnedGross;
    keptQty += netQty;

    const prodMeta = productMap.get(String(item.product));
    const unitCost = recordedCost(item.unitCost) ?? recordedCost(prodMeta?.costPrice);
    if (unitCost === null) unitsMissingCost += netQty;
    else keptCost += unitCost * netQty;

    return {
      productId: String(item.product),
      name: item.name || prodMeta?.name || "Plant",
      categoryId: prodMeta?.categoryId || "",
      qty: activeBeforeReturn,
      retQty,
      netQty,
      itemGross,
      itemNetBeforeDiscount: itemGross - itemReturnedGross,
    };
  });

  const approvedRefundSum = (order.returnHistory || [])
    .filter((r) => r.status === "approved")
    .reduce((sum, r) => sum + Number(r.refundAmount || 0), 0);

  const singleApprovedRefund =
    !order.returnHistory?.length && order.returnRequest?.status === "approved"
      ? Number(order.returnRequest.refundAmount || 0)
      : 0;

  const totalRefunded = approvedRefundSum || singleApprovedRefund;
  const returnShare = grossSubtotal > 0 ? Math.min(1, returnedGross / grossSubtotal) : 0;
  const discountRatio = grossSubtotal > 0 ? Math.min(1, discount / grossSubtotal) : 0;
  const productRefunds = Math.max(0, returnedGross * (1 - discountRatio));
  const netTax = tax * (1 - returnShare);
  const netSales = Math.max(0, grossSubtotal - discount - productRefunds);

  return {
    grossSales: roundMoney(grossSubtotal),
    discount: roundMoney(discount),
    productRefunds: roundMoney(productRefunds),
    refundedAmount: roundMoney(totalRefunded || productRefunds),
    netSales: roundMoney(netSales),
    taxLiability: roundMoney(netTax),
    shippingCollected: roundMoney(shipping),
    keptCost: roundMoney(keptCost),
    unitsMissingCost,
    keptQty,
    itemBreakdown,
  };
}

function getPeriodCustomerOrderStats({ start, end }) {
  const recognizedOrders = {
    status: { $in: Array.from(RECOGNIZED_STATUSES) },
    "payment.status": { $nin: ["failed", "void"] },
  };
  return Order.aggregate([
    { $match: { ...recognizedOrders, createdAt: { $gte: start, $lt: end }, user: { $ne: null } } },
    { $group: { _id: "$user" } },
    {
      $lookup: {
        from: Order.collection.name,
        localField: "_id",
        foreignField: "user",
        pipeline: [
          { $match: recognizedOrders },
          { $group: { _id: null, orderCount: { $sum: 1 }, firstOrderAt: { $min: "$createdAt" } } },
          { $project: { _id: 0, orderCount: 1, firstOrderAt: 1 } },
        ],
        as: "orders",
      },
    },
    { $project: { orderCount: { $first: "$orders.orderCount" }, firstOrderAt: { $first: "$orders.firstOrderAt" } } },
  ]);
}

export async function buildAnalyticsPayload({ range, startDate, endDate }) {
  const now = new Date();
  const resolved = resolveDateRange(range, startDate, endDate, now);
  const { year, month } = toIstDateParts(now);

  const thisMonthStart = istMidnightUtc(year, month, 1);
  const nextMonthStart = istMidnightUtc(year, month + 1, 1);
  const lastMonthStart = istMidnightUtc(year, month - 1, 1);
  const yearStart = istMidnightUtc(year, 0, 1);

  const earliestFetch = new Date(
    Math.min(resolved.start.getTime(), lastMonthStart.getTime(), yearStart.getTime())
  );
  const latestFetch = new Date(Math.max(resolved.end.getTime(), nextMonthStart.getTime()));

  const ordersRequest = Order.find({ createdAt: { $gte: earliestFetch, $lt: latestFetch } })
    .select("number user status items.product items.name items.quantity items.cancelledQuantity items.unitAmount items.unitCost discount coupon.code coupon.discount shipping tax total payment.method payment.status payment.capturedAmount returnRequest.status returnRequest.refundAmount returnRequest.items returnHistory.requestId returnHistory.status returnHistory.items returnHistory.refundAmount createdAt")
    .batchSize(10000)
    .lean()
    .exec();
  const settingRequest = StoreSetting.findOne({ key: "global" }).lean().exec();
  const periodStartDay = formatIstDayKey(resolved.start);
  const periodEndDay = formatIstDayKey(new Date(resolved.end.getTime() - 1));
  const [orders, products, categories, setting, repeatCustomersById, actualProfit] = await Promise.all([
    ordersRequest,
    Product.find({ isDeleted: false })
      .select("_id name category price discountPrice stock images +costPrice")
      .slice("images", 1)
      .batchSize(10000)
      .lean(),
    Category.find({ isDeleted: false }).select("_id name").lean(),
    settingRequest,
    getPeriodCustomerOrderStats(resolved),
    getNetProfitReport({
      startDate: periodStartDay,
      endDate: periodEndDay,
      orders: ordersRequest,
      coverage: settingRequest.then((settings) => settings?.financeCoverage ?? null),
      now,
    }),
  ]);

  const categoryMap = new Map(categories.map((c) => [String(c._id), c.name]));
  const productMap = new Map(
    products.map((p) => [
      String(p._id),
      {
        name: p.name,
        costPrice: p.costPrice ?? null,
        image: Array.isArray(p.images) ? p.images[0] || "" : "",
        categoryId: String(p.category || ""),
      },
    ])
  );

  const userOrderStats = new Map(repeatCustomersById.map((r) => [String(r._id), r]));

  let grossSales = 0;
  let netSales = 0;
  let costOfGoods = 0;
  let unitsMissingCost = 0;
  let totalDiscount = 0;
  let totalTax = 0;
  let totalShipping = 0;
  let totalProductRefunds = 0;
  let totalRefunded = 0;
  let recognizedOrders = 0;
  let productsSold = 0;
  let returnedOrdersCount = 0;
  let returnedItemsCount = 0;
  let partialReturnsCount = 0;
  let refundRequestsCount = 0;
  const recentRefunds = [];

  const statusBreakdown = {
    Pending: { count: 0, amount: 0 },
    Confirmed: { count: 0, amount: 0 },
    Shipped: { count: 0, amount: 0 },
    "Out for Delivery": { count: 0, amount: 0 },
    Delivered: { count: 0, amount: 0 },
    Cancelled: { count: 0, amount: 0 },
    Returned: { count: 0, amount: 0 },
  };

  const paymentBreakdown = {
    cod: { count: 0, netSales: 0 },
    razorpay: { count: 0, netSales: 0 },
    wallet: { count: 0, netSales: 0 },
  };

  const dailyMap = new Map();
  const productPerfMap = new Map();
  const categoryPerfMap = new Map();
  const couponMap = new Map();
  const hourHistogram = Array.from({ length: 24 }, () => 0);
  const customerPeriodRevenue = new Map();
  const periodCustomers = new Set();

  let thisMonthNetSales = 0;
  let lastMonthNetSales = 0;
  const monthlySeriesMap = new Map();

  for (const order of orders) {
    const createdAt = new Date(order.createdAt);
    const inSelectedRange = createdAt >= resolved.start && createdAt < resolved.end;
    const isFailedPayment = ["failed", "void"].includes(order.payment?.status);
    const isRecognized = RECOGNIZED_STATUSES.has(order.status) && !isFailedPayment;

    if (inSelectedRange && statusBreakdown[order.status]) {
      statusBreakdown[order.status].count += 1;
      statusBreakdown[order.status].amount = roundMoney(
        statusBreakdown[order.status].amount + Number(order.total || 0)
      );
    }

    if (!isRecognized) continue;

    const fin = computeOrderFinancials(order, productMap);

    if (createdAt >= thisMonthStart && createdAt < nextMonthStart) {
      thisMonthNetSales += fin.netSales;
    } else if (createdAt >= lastMonthStart && createdAt < thisMonthStart) {
      lastMonthNetSales += fin.netSales;
    }

    if (createdAt >= yearStart && createdAt < nextMonthStart) {
      const mKey = formatIstMonthKey(createdAt);
      const prevM = monthlySeriesMap.get(mKey) || { month: mKey, netSales: 0, orders: 0 };
      prevM.netSales = roundMoney(prevM.netSales + fin.netSales);
      prevM.orders += 1;
      monthlySeriesMap.set(mKey, prevM);
    }

    if (!inSelectedRange) continue;

    recognizedOrders += 1;
    grossSales += fin.grossSales;
    netSales += fin.netSales;
    costOfGoods += fin.keptCost;
    unitsMissingCost += fin.unitsMissingCost;
    totalDiscount += fin.discount;
    totalTax += fin.taxLiability;
    totalShipping += fin.shippingCollected;
    totalProductRefunds += fin.productRefunds;
    totalRefunded += fin.refundedAmount;
    productsSold += fin.keptQty;
    if (fin.refundedAmount > 0 || order.status === "Returned") {
      returnedOrdersCount += 1;
      const orderRetQty = fin.itemBreakdown.reduce((s, it) => s + it.retQty, 0);
      returnedItemsCount += orderRetQty;
      if (order.status === "Delivered" && fin.keptQty > 0 && orderRetQty > 0) {
        partialReturnsCount += 1;
      }
      if (fin.refundedAmount > 0) {
        recentRefunds.push({
          orderId: String(order._id),
          number: order.number,
          amount: fin.refundedAmount,
          date: order.createdAt,
        });
      }
    }
    if (order.returnRequest?.status === "requested") {
      refundRequestsCount += 1;
    }

    const method = order.payment?.method || "cod";
    if (paymentBreakdown[method]) {
      paymentBreakdown[method].count += 1;
      paymentBreakdown[method].netSales = roundMoney(paymentBreakdown[method].netSales + fin.netSales);
    }

    const dayKey = formatIstDayKey(createdAt);
    const dayEntry = dailyMap.get(dayKey) || { date: dayKey, netSales: 0, grossSales: 0, orders: 0 };
    dayEntry.netSales = roundMoney(dayEntry.netSales + fin.netSales);
    dayEntry.grossSales = roundMoney(dayEntry.grossSales + fin.grossSales);
    dayEntry.orders += 1;
    dailyMap.set(dayKey, dayEntry);

    const { hour } = toIstDateParts(createdAt);
    hourHistogram[hour] += 1;

    const uid = String(order.user);
    periodCustomers.add(uid);
    customerPeriodRevenue.set(uid, roundMoney((customerPeriodRevenue.get(uid) || 0) + fin.netSales));

    if (order.coupon?.code) {
      const code = order.coupon.code;
      const cEntry = couponMap.get(code) || {
        code,
        orders: 0,
        discountGiven: 0,
        netRevenue: 0,
      };
      cEntry.orders += 1;
      cEntry.discountGiven = roundMoney(cEntry.discountGiven + fin.discount);
      cEntry.netRevenue = roundMoney(cEntry.netRevenue + fin.netSales);
      couponMap.set(code, cEntry);
    }

    const totalItemBeforeDiscount = fin.itemBreakdown.reduce((s, it) => s + it.itemNetBeforeDiscount, 0);
    for (const item of fin.itemBreakdown) {
      const itemNetShare =
        totalItemBeforeDiscount > 0
          ? fin.netSales * (item.itemNetBeforeDiscount / totalItemBeforeDiscount)
          : 0;

      const pEntry = productPerfMap.get(item.productId) || {
        productId: item.productId,
        name: item.name,
        image: productMap.get(item.productId)?.image || "",
        categoryName: categoryMap.get(item.categoryId) || "Plant",
        quantitySold: 0,
        returnedQty: 0,
        netRevenue: 0,
      };
      pEntry.quantitySold += item.netQty;
      pEntry.returnedQty += item.retQty;
      pEntry.netRevenue = roundMoney(pEntry.netRevenue + itemNetShare);
      productPerfMap.set(item.productId, pEntry);

      if (item.categoryId) {
        const catName = categoryMap.get(item.categoryId) || "Other";
        const catEntry = categoryPerfMap.get(item.categoryId) || {
          categoryId: item.categoryId,
          name: catName,
          quantitySold: 0,
          netRevenue: 0,
        };
        catEntry.quantitySold += item.netQty;
        catEntry.netRevenue = roundMoney(catEntry.netRevenue + itemNetShare);
        categoryPerfMap.set(item.categoryId, catEntry);
      }
    }
  }

  let newCustomers = 0;
  let repeatCustomers = 0;
  for (const uid of periodCustomers) {
    const stat = userOrderStats.get(uid);
    if (stat && stat.orderCount > 1) repeatCustomers += 1;
    if (stat && stat.firstOrderAt >= resolved.start && stat.firstOrderAt < resolved.end) {
      newCustomers += 1;
    }
  }

  const productPerfList = Array.from(productPerfMap.values()).sort(
    (a, b) => b.quantitySold - a.quantitySold || b.netRevenue - a.netRevenue
  );
  const categoryPerfList = Array.from(categoryPerfMap.values()).sort(
    (a, b) => b.netRevenue - a.netRevenue || b.quantitySold - a.quantitySold
  );

  const bestSellingProduct = productPerfList[0] || null;
  const lowestSellingProduct =
    productPerfList.length > 0 ? productPerfList[productPerfList.length - 1] : null;
  const bestSellingCategory = categoryPerfList[0] || null;

  let peakHour = 0;
  let peakHourOrders = 0;
  hourHistogram.forEach((cnt, hr) => {
    if (cnt > peakHourOrders) {
      peakHourOrders = cnt;
      peakHour = hr;
    }
  });

  const formatHourLabel = (hr) => {
    const h12 = hr % 12 === 0 ? 12 : hr % 12;
    const ampm = hr < 12 ? "AM" : "PM";
    const nextH12 = (hr + 1) % 12 === 0 ? 12 : (hr + 1) % 12;
    const nextAmPm = (hr + 1) % 24 < 12 ? "AM" : "PM";
    return `${h12}:00 ${ampm} – ${nextH12}:00 ${nextAmPm}`;
  };

  const lowStockProducts = products
    .filter((p) => Number(p.stock || 0) <= 5)
    .sort((a, b) => Number(a.stock || 0) - Number(b.stock || 0))
    .slice(0, 12)
    .map((p) => ({
      _id: p._id,
      name: p.name,
      image: Array.isArray(p.images) ? p.images[0] || "" : "",
      stock: Number(p.stock || 0),
      category: categoryMap.get(String(p.category)) || "Uncategorized",
    }));

  const inventoryValuation = products.reduce(
    (acc, p) => {
      const stock = Math.max(0, Number(p.stock || 0));
      const retail = Number(p.discountPrice > 0 && p.discountPrice < p.price ? p.discountPrice : p.price || 0);
      const cost = recordedCost(p.costPrice);
      acc.totalUnits += stock;
      acc.retailValue = roundMoney(acc.retailValue + retail * stock);
      if (cost === null) acc.unitsMissingCost += stock;
      else acc.costValue = roundMoney(acc.costValue + cost * stock);
      return acc;
    },
    { totalUnits: 0, retailValue: 0, costValue: 0, unitsMissingCost: 0 }
  );
  if (inventoryValuation.unitsMissingCost) inventoryValuation.costValue = null;

  const avgOrderValue = recognizedOrders > 0 ? roundMoney(netSales / recognizedOrders) : 0;
  const estimatedProfit = unitsMissingCost ? null : roundMoney(netSales - costOfGoods);
  const estimatedProfitMarginPct = estimatedProfit === null || netSales <= 0
    ? null : roundMoney((estimatedProfit / netSales) * 100);
  const monthlySalesTarget = Number(setting?.monthlySalesTarget ?? 100000);
  const targetAchievementPct =
    monthlySalesTarget > 0 ? roundMoney((thisMonthNetSales / monthlySalesTarget) * 100) : 0;
  const revenueGrowthPct =
    lastMonthNetSales > 0
      ? roundMoney(((thisMonthNetSales - lastMonthNetSales) / lastMonthNetSales) * 100)
      : thisMonthNetSales > 0
        ? 100
        : 0;
  const avgCustomerLtv =
    periodCustomers.size > 0 ? roundMoney(netSales / periodCustomers.size) : 0;

  return {
    meta: {
      range: resolved.range,
      label: resolved.label,
      startDate: periodStartDay,
      endDate: periodEndDay,
      basisNote: "Based on Order Date (IST). Excludes Pending, Failed, and Cancelled orders; deducts partial/full returns.",
      costNote: "Estimated product profit uses recorded order-time or current catalog costs and excludes operating expenses. Actual net profit requires reconciled order costs and expenses.",
    },
    overview: {
      grossSales: roundMoney(grossSales),
      netSales: roundMoney(netSales),
      estimatedProfit,
      estimatedProfitMarginPct,
      unitsMissingCost,
      netProfit: actualProfit.value,
      netProfitMissingData: actualProfit.missingData,
      totalDiscount: roundMoney(totalDiscount),
      productRefunds: roundMoney(totalProductRefunds),
      taxLiability: roundMoney(totalTax),
      shippingCollected: roundMoney(totalShipping),
      totalRefunded: roundMoney(totalRefunded),
      totalOrders: recognizedOrders,
      productsSold,
      avgOrderValue,
      returnedOrdersCount,
    },
    monthlyComparison: {
      thisMonthNetSales: roundMoney(thisMonthNetSales),
      lastMonthNetSales: roundMoney(lastMonthNetSales),
      revenueGrowthPct,
      monthlySalesTarget,
      targetAchievementPct,
    },
    dailySales: Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
    monthlySeries: Array.from(monthlySeriesMap.values()).sort((a, b) => a.month.localeCompare(b.month)),
    topProducts: productPerfList.slice(0, 10),
    lowestProducts: [...productPerfList].sort((a, b) => a.quantitySold - b.quantitySold || a.netRevenue - b.netRevenue).slice(0, 5),
    topCategories: categoryPerfList,
    hourHistogram,
    returnsSummary: {
      returnedOrdersCount,
      returnedItemsCount,
      partialReturnsCount,
      refundRequestsCount,
      recentRefunds: recentRefunds.sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 5),
    },
    highlights: {
      bestSellingProduct,
      lowestSellingProduct,
      bestSellingCategory,
      peakSalesTime: peakHourOrders > 0 ? `${formatHourLabel(peakHour)} (${peakHourOrders} orders)` : "No orders in range",
    },
    statusBreakdown,
    paymentBreakdown,
    couponReport: Array.from(couponMap.values()).sort((a, b) => b.netRevenue - a.netRevenue),
    customers: {
      uniqueCustomers: periodCustomers.size,
      newCustomers,
      repeatCustomers,
      avgCustomerLtv,
    },
    inventory: {
      lowStockCount: lowStockProducts.length,
      lowStockProducts,
      ...inventoryValuation,
    },
  };
}

export async function getSalesAnalytics({ range = "this_month", startDate = "", endDate = "" } = {}) {
  try {
    const data = await buildAnalyticsPayload({
      range: String(range || "this_month"),
      startDate: String(startDate || ""),
      endDate: String(endDate || ""),
    });
    return { status: 200, body: data };
  } catch {
    return { status: 500, body: { message: "Could not compute sales analytics" } };
  }
}

export async function updateSalesTarget({ monthlySalesTarget } = {}) {
  try {
    const target = Number(monthlySalesTarget);
    if (!Number.isFinite(target) || target < 0 || target > 100000000) {
      return { status: 400, body: { message: "Monthly sales target must be a valid non-negative number" } };
    }
    const updated = await StoreSetting.findOneAndUpdate(
      { key: "global" },
      { $set: { monthlySalesTarget: roundMoney(target) } },
      { upsert: true, returnDocument: "after" }
    ).lean();

    return {
      status: 200,
      body: {
        message: "Monthly sales target updated",
        monthlySalesTarget: updated.monthlySalesTarget,
      },
    };
  } catch {
    return { status: 500, body: { message: "Could not update monthly sales target" } };
  }
}

function escapeCsvCell(val) {
  const cell = String(val ?? "");
  const str = typeof val === "string" && /^[\s]*[=+@-]/.test(cell) ? `'${cell}` : cell;
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

export async function generateSalesCsvExport({ range = "this_month", startDate = "", endDate = "" } = {}) {
  const data = await buildAnalyticsPayload({
    range: String(range || "this_month"),
    startDate: String(startDate || ""),
    endDate: String(endDate || ""),
  });

  const lines = [];
  lines.push(["GreenLeaf Sales Analytics Report", data.meta.label, `${data.meta.startDate} to ${data.meta.endDate}`].map(escapeCsvCell).join(","));
  lines.push(["Basis", data.meta.basisNote].map(escapeCsvCell).join(","));
  lines.push("");
  lines.push("FINANCIAL SUMMARY");
  lines.push(["Metric", "Value"].join(","));
  lines.push(["Gross Sales (INR)", data.overview.grossSales].join(","));
  lines.push(["Discounts (INR)", data.overview.totalDiscount].join(","));
  lines.push(["Product Refunds (INR)", data.overview.productRefunds].join(","));
  lines.push(["Net Sales Excl. Tax (INR)", data.overview.netSales].join(","));
  lines.push(["Total Refunded (INR)", data.overview.totalRefunded].join(","));
  lines.push(["Estimated Product Profit (INR)", data.overview.estimatedProfit ?? "Unavailable"].join(","));
  lines.push(["Estimated Product Margin (%)", data.overview.estimatedProfitMarginPct ?? "Unavailable"].join(","));
  lines.push(["Actual Net Profit (INR)", data.overview.netProfit ?? "Unavailable"].join(","));
  lines.push(["Tax Liability GST (INR)", data.overview.taxLiability].join(","));
  lines.push(["Shipping Collected (INR)", data.overview.shippingCollected].join(","));
  lines.push(["Recognized Orders", data.overview.totalOrders].join(","));
  lines.push(["Products Sold (Qty)", data.overview.productsSold].join(","));
  lines.push(["Average Order Value (INR)", data.overview.avgOrderValue].join(","));
  lines.push("");
  lines.push("DAILY SALES");
  lines.push(["Date", "Orders", "Gross Sales", "Net Sales"].join(","));
  data.dailySales.forEach((d) => {
    lines.push([d.date, d.orders, d.grossSales, d.netSales].map(escapeCsvCell).join(","));
  });
  lines.push("");
  lines.push("TOP PRODUCTS");
  lines.push(["Product", "Quantity Sold", "Returned Qty", "Net Revenue"].join(","));
  data.topProducts.forEach((p) => {
    lines.push([p.name, p.quantitySold, p.returnedQty, p.netRevenue].map(escapeCsvCell).join(","));
  });
  lines.push("");
  lines.push("TOP CATEGORIES");
  lines.push(["Category", "Quantity Sold", "Net Revenue"].join(","));
  data.topCategories.forEach((c) => {
    lines.push([c.name, c.quantitySold, c.netRevenue].map(escapeCsvCell).join(","));
  });

  return {
    filename: `greenleaf-sales-${data.meta.startDate}-to-${data.meta.endDate}.csv`,
    csvPayload: "\uFEFF" + lines.join("\r\n"),
  };
}

function formatPdfCurrency(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    return "Unavailable";
  }
  return `INR ${Number(value).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function drawPdfTable(doc, { title, columns, rows }) {
  const startX = doc.page.margins.left;
  const pageBottom = doc.page.height - doc.page.margins.bottom;
  const totalWidth = columns.reduce((sum, col) => sum + col.width, 0);
  const headerHeight = 24;
  const rowPaddingY = 6;
  const minRowHeight = 22;

  const drawHeader = (y) => {
    doc.save();
    doc.rect(startX, y, totalWidth, headerHeight).fill("#173c2a");
    doc.font("Helvetica-Bold").fontSize(9).fillColor("#ffffff");
    let x = startX;
    for (const col of columns) {
      doc.text(col.label, x + 6, y + 7, {
        width: col.width - 12,
        align: col.align || "left",
        lineBreak: false,
        ellipsis: true,
      });
      x += col.width;
    }
    doc.restore();
    return y + headerHeight;
  };

  if (doc.y + 52 > pageBottom) {
    doc.addPage();
  }

  doc.font("Helvetica-Bold").fontSize(11.5).fillColor("#173c2a").text(title, startX, doc.y);
  let y = doc.y + 6;
  y = drawHeader(y);

  doc.font("Helvetica").fontSize(9);

  rows.forEach((row, rowIndex) => {
    let maxTextHeight = 0;
    for (const col of columns) {
      const cellText = String(row[col.key] ?? "");
      const h = doc.heightOfString(cellText, {
        width: col.width - 12,
        align: col.align || "left",
      });
      if (h > maxTextHeight) maxTextHeight = h;
    }
    const rowHeight = Math.max(minRowHeight, Math.ceil(maxTextHeight) + rowPaddingY * 2);

    if (y + rowHeight > pageBottom) {
      doc.addPage();
      y = doc.page.margins.top;
      y = drawHeader(y);
      doc.font("Helvetica").fontSize(9);
    }

    doc.save();
    if (rowIndex % 2 === 1) {
      doc.rect(startX, y, totalWidth, rowHeight).fill("#f4f8f5");
    }
    doc
      .rect(startX, y, totalWidth, rowHeight)
      .lineWidth(0.5)
      .strokeColor("#d8e2dc")
      .stroke();

    let x = startX;
    for (const col of columns) {
      const cellText = String(row[col.key] ?? "");
      doc
        .font(col.bold ? "Helvetica-Bold" : "Helvetica")
        .fontSize(9)
        .fillColor(col.color || "#1e293b")
        .text(cellText, x + 6, y + rowPaddingY, {
          width: col.width - 12,
          align: col.align || "left",
        });
      x += col.width;
    }
    doc.restore();
    y += rowHeight;
  });

  doc.y = y + 14;
}

export async function generateSalesPdfBuffer({ range = "this_month", startDate = "", endDate = "" } = {}) {
  const data = await buildAnalyticsPayload({
    range: String(range || "this_month"),
    startDate: String(startDate || ""),
    endDate: String(endDate || ""),
  });

  const buffer = await new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 44, size: "A4" });
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const startX = doc.page.margins.left;
    const usableWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;

    // Branded Header
    doc.font("Helvetica-Bold").fontSize(19).fillColor("#173c2a").text("GreenLeaf Botanical Sanctuary", startX, 40);
    doc.font("Helvetica-Bold").fontSize(12).fillColor("#2d6a4f").text(`Sales Analytics Report — ${data.meta.label}`, startX, doc.y + 2);
    doc.font("Helvetica").fontSize(8.5).fillColor("#64748b").text(`Period: ${data.meta.startDate} to ${data.meta.endDate}`, startX, doc.y + 3);
    doc.text(data.meta.basisNote, startX, doc.y + 1, { width: usableWidth });
    doc
      .moveTo(startX, doc.y + 8)
      .lineTo(startX + usableWidth, doc.y + 8)
      .lineWidth(1)
      .strokeColor("#173c2a")
      .stroke();
    doc.y = doc.y + 18;

    // 1. Financial Summary Table (width = 507)
    drawPdfTable(doc, {
      title: "Financial Summary",
      columns: [
        { key: "metric", label: "Metric", width: 327, align: "left" },
        { key: "value", label: "Amount / Value", width: 180, align: "right", bold: true },
      ],
      rows: [
        { metric: "Gross Sales", value: formatPdfCurrency(data.overview.grossSales) },
        { metric: "Discounts Given", value: formatPdfCurrency(data.overview.totalDiscount) },
        { metric: "Product Refunds", value: formatPdfCurrency(data.overview.productRefunds) },
        { metric: "Net Sales (Excl. Tax)", value: formatPdfCurrency(data.overview.netSales) },
        { metric: "Total Refunded (incl. GST/shipping if applicable)", value: formatPdfCurrency(data.overview.totalRefunded) },
        { metric: "Estimated Product Profit", value: formatPdfCurrency(data.overview.estimatedProfit) },
        { metric: "Actual Net Profit", value: formatPdfCurrency(data.overview.netProfit) },
        { metric: "Tax Liability (GST)", value: formatPdfCurrency(data.overview.taxLiability) },
        { metric: "Shipping Collected", value: formatPdfCurrency(data.overview.shippingCollected) },
        { metric: "Recognized Orders", value: String(data.overview.totalOrders) },
        { metric: "Products Sold (Units)", value: String(data.overview.productsSold) },
        { metric: "Average Order Value (AOV)", value: formatPdfCurrency(data.overview.avgOrderValue) },
      ],
    });

    // 2. Top Selling Products Table (width = 507)
    if (data.topProducts.length) {
      drawPdfTable(doc, {
        title: "Top Selling Products",
        columns: [
          { key: "rank", label: "#", width: 32, align: "center" },
          { key: "name", label: "Product", width: 225, align: "left" },
          { key: "category", label: "Category", width: 100, align: "left" },
          { key: "qty", label: "Qty Sold", width: 55, align: "right" },
          { key: "revenue", label: "Net Revenue", width: 95, align: "right", bold: true },
        ],
        rows: data.topProducts.slice(0, 10).map((p, idx) => ({
          rank: String(idx + 1),
          name: p.name,
          category: p.categoryName || "Plant",
          qty: String(p.quantitySold),
          revenue: formatPdfCurrency(p.netRevenue),
        })),
      });
    }

    // 3. Category Performance Table (width = 507)
    if (data.topCategories.length) {
      drawPdfTable(doc, {
        title: "Category Performance",
        columns: [
          { key: "name", label: "Category", width: 287, align: "left" },
          { key: "qty", label: "Qty Sold", width: 90, align: "right" },
          { key: "revenue", label: "Net Revenue", width: 130, align: "right", bold: true },
        ],
        rows: data.topCategories.map((c) => ({
          name: c.name,
          qty: String(c.quantitySold),
          revenue: formatPdfCurrency(c.netRevenue),
        })),
      });
    }

    // 4. Daily Sales Breakdown Table (width = 507)
    if (data.dailySales.length) {
      drawPdfTable(doc, {
        title: "Daily Sales Breakdown",
        columns: [
          { key: "date", label: "Date", width: 137, align: "left" },
          { key: "orders", label: "Orders", width: 80, align: "right" },
          { key: "gross", label: "Gross Sales", width: 145, align: "right" },
          { key: "net", label: "Net Sales", width: 145, align: "right", bold: true },
        ],
        rows: data.dailySales.slice(0, 31).map((d) => ({
          date: d.date,
          orders: String(d.orders),
          gross: formatPdfCurrency(d.grossSales),
          net: formatPdfCurrency(d.netSales),
        })),
      });
    }

    doc.end();
  });

  return {
    filename: `greenleaf-sales-${data.meta.startDate}-to-${data.meta.endDate}.pdf`,
    buffer,
  };
}
