import FinanceExpense, { expenseCategories } from "../models/FinanceExpense.js";
import Order from "../models/Order.js";
import StoreSetting from "../models/StoreSetting.js";
import { activeItemQuantity, returnedQuantities } from "../utils/returnItems.js";
import { formatIstDayKey, isIstDayKey, istMidnightUtc } from "../utils/istDates.js";

const earningStatuses = ["Delivered", "Returned"];
const paymentStatuses = ["paid", "refunded"];
const basis =
  "Order dates and expense dates use IST. Recognized sales are paid, delivered orders after cancellation adjustments, including collected shipping and excluding GST. Approved return liabilities reduce sales once. Product cost comes from verified order-time snapshots for kept units.";

function toPaise(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100);
}

function hasAmount(value) {
  return typeof value === "number" && Number.isSafeInteger(toPaise(value)) && value >= 0;
}

function proratedAmount(amount, weights, quantities, returned) {
  const totalWeight = weights.reduce((sum, weight, index) => sum + weight * quantities[index], 0);
  if (totalWeight <= 0 || amount <= 0) return 0;
  const roundedShare = (weight) => {
    const denominator = BigInt(totalWeight);
    return Number((2n * BigInt(amount) * BigInt(weight) + denominator) / (2n * denominator));
  };
  let offset = 0;
  let allocated = 0;
  for (let index = 0; index < weights.length; index++) {
    allocated += roundedShare(offset + returned[index] * weights[index]) - roundedShare(offset);
    offset += quantities[index] * weights[index];
  }
  return allocated;
}

export function calculateRecognizedOrder(order) {
  if (!earningStatuses.includes(order.status) || !paymentStatuses.includes(order.payment?.status)) {
    return null;
  }
  const items = order.items || [];
  const history = [];
  const seenReturns = new Set();
  for (const record of order.returnHistory || []) {
    if (record.status !== "approved") continue;
    const requestId = record.requestId ? String(record.requestId) : null;
    if (requestId && seenReturns.has(requestId)) continue;
    if (requestId) seenReturns.add(requestId);
    history.push(record);
  }
  if (!history.length && order.returnRequest?.status === "approved") {
    history.push(order.returnRequest);
  }
  const returnTotals = returnedQuantities({ items, returnHistory: history });
  const quantities = items.map((item) => activeItemQuantity(item));
  const returned = returnTotals.map((qty, index) => Math.min(qty, quantities[index]));
  const itemWeights = items.map((item) => toPaise(item.unitAmount || 0));
  const weights = itemWeights.some((weight, index) => weight > 0 && quantities[index] > 0)
    ? itemWeights
    : items.map(() => 1);
  let incomplete =
    !items.length ||
    !hasAmount(order.total) ||
    !hasAmount(order.tax) ||
    !hasAmount(order.shipping) ||
    (order.status === "Returned" && !history.length);
  let unitsMissingCost = 0;
  let unitsKept = 0;
  let costPaise = 0;
  items.forEach((item, index) => {
    if (!Number.isSafeInteger(quantities[index]) || !Number.isSafeInteger(returned[index]) ||
        !hasAmount(item.unitAmount) || returnTotals[index] > quantities[index]) {
      incomplete = true;
      return;
    }
    const kept = quantities[index] - returned[index];
    unitsKept += kept;
    if (kept === 0) return;
    if (hasAmount(item.unitCost)) {
      costPaise += toPaise(item.unitCost) * kept;
    } else {
      unitsMissingCost += kept;
    }
  });

  let refundsPaise = 0;
  for (const record of history) {
    if (!hasAmount(record.refundAmount) ||
        record.items?.some((item) => !Number.isInteger(item.itemIndex) || !items[item.itemIndex] ||
          !Number.isInteger(item.quantity) || item.quantity < 1)) {
      incomplete = true;
    } else {
      refundsPaise += toPaise(record.refundAmount);
    }
  }

  const totalPaise = hasAmount(order.total) ? toPaise(order.total) : 0;
  const taxPaise = hasAmount(order.tax) ? toPaise(order.tax) : 0;
  const shippingPaise = hasAmount(order.shipping) ? toPaise(order.shipping) : 0;
  if ((order.status === "Returned" && unitsKept !== 0) ||
      (order.payment.status === "refunded" && refundsPaise !== totalPaise) ||
      (hasAmount(order.payment.capturedAmount) && toPaise(order.payment.capturedAmount) < totalPaise) ||
      refundsPaise > totalPaise || taxPaise + shippingPaise > totalPaise || !Number.isSafeInteger(costPaise)) {
    incomplete = true;
  }

  let refundedTaxPaise = 0;
  let refundedShippingPaise = 0;
  if (!incomplete && returned.some(Boolean)) {
    const totalWeight = weights.reduce((sum, weight, index) => sum + weight * quantities[index], 0);
    if (Number.isSafeInteger(totalWeight)) {
      refundedTaxPaise = Math.min(refundsPaise, proratedAmount(taxPaise, weights, quantities, returned));
      refundedShippingPaise = proratedAmount(shippingPaise, weights, quantities, returned);
    } else {
      incomplete = true;
    }
  }
  const returnAdjustmentsPaise = refundsPaise - refundedTaxPaise;
  const netRevenuePaise = totalPaise - taxPaise - returnAdjustmentsPaise;
  return {
    incomplete,
    refundsPaise,
    returnAdjustmentsPaise,
    netRevenuePaise,
    netProductSalesPaise: netRevenuePaise - (shippingPaise - refundedShippingPaise),
    costPaise,
    unitsKept,
    unitsMissingCost,
  };
}

export async function getNetProfitReport({ startDate, endDate, orders, coverage, now = new Date() } = {}) {
  const today = formatIstDayKey(now);
  const end = endDate && endDate < today ? endDate : today;
  const orderPeriod = {};
  const expensePeriod = { $lte: end };
  if (startDate) {
    const [year, month, day] = startDate.split("-").map(Number);
    orderPeriod.$gte = istMidnightUtc(year, month - 1, day);
    expensePeriod.$gte = startDate;
  }
  const [year, month, day] = end.split("-").map(Number);
  orderPeriod.$lt = istMidnightUtc(year, month - 1, day + 1);

  const orderSource = orders ?? Order.find({
    status: { $in: earningStatuses },
    "payment.status": { $in: paymentStatuses },
    createdAt: orderPeriod,
  })
    .select("status payment.status payment.capturedAmount total tax shipping items.quantity items.cancelledQuantity items.unitAmount items.unitCost returnHistory returnRequest createdAt")
    .lean()
    .cursor({ batchSize: 10000 });

  const totals = {
    netRevenuePaise: 0,
    netProductSalesPaise: 0,
    refundsPaise: 0,
    returnAdjustmentsPaise: 0,
    costPaise: 0,
    unitsKept: 0,
    unitsMissingCost: 0,
    incompleteOrders: 0,
  };

  async function totalOrders() {
    for await (const order of await orderSource) {
      const placedAt = new Date(order.createdAt);
      if (placedAt >= orderPeriod.$lt || (orderPeriod.$gte && placedAt < orderPeriod.$gte)) continue;
      const current = calculateRecognizedOrder(order);
      if (!current) continue;
      if (current.incomplete) {
        totals.incompleteOrders++;
        continue;
      }
      for (const field of Object.keys(current)) {
        if (field !== "incomplete") totals[field] += current[field];
      }
    }
  }

  const [expenses, storedCoverage, firstOrder] = await Promise.all([
    FinanceExpense.aggregate([
      { $match: { occurredOn: expensePeriod } },
      {
        $group: {
          _id: "$category",
          paise: { $sum: { $cond: ["$active", "$amountPaise", 0] } },
          firstDate: { $min: { $cond: ["$active", "$occurredOn", null] } },
          lastChange: { $max: "$updatedAt" },
        },
      },
    ]),
    coverage === undefined
      ? StoreSetting.findOne({ key: "global" }).select("financeCoverage").lean().then((setting) => setting?.financeCoverage)
      : coverage,
    startDate ? null : Order.findOne().sort({ createdAt: 1, _id: 1 }).select("createdAt").lean(),
    totalOrders(),
  ]);

  const start = startDate ?? [
    ...expenses.map((row) => row.firstDate),
    firstOrder?.createdAt ? formatIstDayKey(new Date(firstOrder.createdAt)) : null,
    end,
  ].filter(Boolean).sort()[0];
  const expenseTotals = Object.fromEntries(expenseCategories.map((category) => [category, 0]));
  let expensesPaise = 0;
  for (const row of expenses) {
    expenseTotals[row._id] = row.paise / 100;
    expensesPaise += row.paise;
  }

  const missingData = [];
  if (totals.unitsMissingCost) {
    missingData.push(`Historical unit costs are missing for ${totals.unitsMissingCost} kept unit(s).`);
  }
  if (totals.incompleteOrders) {
    missingData.push(`Payment, tax, or refund records need reconciliation on ${totals.incompleteOrders} order(s).`);
  }
  const reviewedAt = new Date(storedCoverage?.reviewedAt);
  if (start > end) {
    missingData.push("This period starts after today.");
  } else if (!isIstDayKey(storedCoverage?.startDate) || !isIstDayKey(storedCoverage?.endDate) ||
      !storedCoverage?.reviewedAt ||
      !Number.isFinite(reviewedAt.getTime()) || storedCoverage.startDate > start ||
      storedCoverage.endDate < end || storedCoverage.endDate > today) {
    missingData.push(`Expense records need reconciliation for the full period ${start} to ${end}.`);
  } else if (expenses.some((row) => row.lastChange > reviewedAt)) {
    missingData.push("Expenses changed since the last reconciliation. Review the coverage again.");
  }

  const available = missingData.length === 0;
  const value = available ? (totals.netRevenuePaise - totals.costPaise - expensesPaise) / 100 : null;
  return {
    available,
    value,
    statusLabel: available ? "Reconciled" : "Unavailable",
    reason: available ? "Order and expense records cover this period." : "The available records give a partial financial picture.",
    basis,
    missingData,
    startDate: start,
    endDate: end,
    recognizedRevenue: totals.netRevenuePaise / 100,
    returnAdjustments: totals.returnAdjustmentsPaise / 100,
    documentedCostOfGoods: totals.costPaise / 100,
    expenses: expenseTotals,
    totalExpenses: expensesPaise / 100,
    documentedBasis: {
      documentedNetProductSales: totals.netProductSalesPaise / 100,
      documentedTotalReturnRefunds: totals.refundsPaise / 100,
      totalActiveUnitsSold: totals.unitsKept,
      unitsMissingOrderTimeCost: totals.unitsMissingCost,
    },
  };
}
