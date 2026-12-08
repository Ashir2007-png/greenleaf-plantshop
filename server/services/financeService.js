import mongoose from "mongoose";
import FinanceExpense, { expenseCategories } from "../models/FinanceExpense.js";
import Order from "../models/Order.js";
import StoreSetting from "../models/StoreSetting.js";
import { formatIstDayKey, isIstDayKey } from "../utils/istDates.js";

const pageSize = 25;

function result(status, body) {
  return { status, body };
}

function decimalToPaise(value) {
  const raw = typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
  if (!/^\d{1,9}(?:\.\d{1,2})?$/.test(raw)) return null;
  const [rupees, paise = ""] = raw.split(".");
  return Number(rupees) * 100 + Number(paise.padEnd(2, "0"));
}

function cleanText(value, maxLength) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return trimmed.length <= maxLength ? trimmed : "";
}

function expenseResponse(record) {
  return {
    id: record._id,
    category: record.category,
    occurredOn: record.occurredOn,
    amount: record.amountPaise / 100,
    reference: record.reference,
    description: record.description,
    active: record.active,
    voidReason: record.voidReason,
  };
}

export async function listFinanceRecords({ month, page }) {
  const selectedMonth = month || formatIstDayKey(new Date()).slice(0, 7);
  const day = `${selectedMonth}-01`;
  const selectedPage = Number(page ?? 1);
  if (!isIstDayKey(day) || !Number.isInteger(selectedPage) || selectedPage < 1 || selectedPage > 10000) {
    return result(400, { message: "Choose a valid month and page." });
  }
  const filter = { occurredOn: { $gte: day, $lte: `${selectedMonth}-31` } };
  const [records, count, settings] = await Promise.all([
    FinanceExpense.find(filter).sort({ occurredOn: -1, _id: -1 }).skip((selectedPage - 1) * pageSize).limit(pageSize).lean(),
    FinanceExpense.countDocuments(filter),
    StoreSetting.findOne({ key: "global" }).select("financeCoverage").lean(),
  ]);
  return result(200, {
    records: records.map(expenseResponse),
    page: selectedPage,
    totalPages: Math.max(1, Math.ceil(count / pageSize)),
    coverage: settings?.financeCoverage ?? null,
  });
}

export async function addExpense({ category, occurredOn, amount, reference, description = "", adminId }) {
  const amountPaise = decimalToPaise(amount);
  const cleanReference = cleanText(reference, 120);
  const cleanDescription = cleanText(description, 300);
  const today = formatIstDayKey(new Date());
  if (!expenseCategories.includes(category) || !isIstDayKey(occurredOn) || occurredOn > today ||
      amountPaise === null || amountPaise === 0 || !cleanReference ||
      (description && !cleanDescription)) {
    return result(400, { message: "Enter a valid category, expense date, positive INR amount, and document reference." });
  }
  try {
    await FinanceExpense.init();
    const expense = await FinanceExpense.create({
      category,
      occurredOn,
      amountPaise,
      reference: cleanReference,
      referenceKey: cleanReference.normalize("NFKC").toLowerCase().replace(/\s+/g, " "),
      description: cleanDescription,
      recordedBy: adminId,
    });
    return result(201, { expense: expenseResponse(expense) });
  } catch (error) {
    if (error?.code === 11000) {
      return result(409, { message: "This document reference already has an active expense in that category." });
    }
    throw error;
  }
}

export async function voidExpense({ id, reason, adminId }) {
  const voidReason = cleanText(reason, 300);
  if (!mongoose.isObjectIdOrHexString(id) || !voidReason) {
    return result(400, { message: "Enter a reason to void this expense." });
  }
  const expense = await FinanceExpense.findOneAndUpdate(
    { _id: id, active: true },
    { $set: { active: false, voidReason, voidedBy: adminId, voidedAt: new Date() } },
    { returnDocument: "after" }
  ).lean();
  if (!expense) return result(404, { message: "Active expense was not found." });
  return result(200, { expense: expenseResponse(expense) });
}

export async function reconcileFinanceCoverage({ startDate, endDate, reviewed, adminId }) {
  const today = formatIstDayKey(new Date());
  if (!isIstDayKey(startDate) || !isIstDayKey(endDate) || startDate > endDate || endDate > today || reviewed !== true) {
    return result(400, { message: "Choose valid dates and confirm the expense records for that period." });
  }
  const coverage = { startDate, endDate, reviewedAt: new Date(), reviewedBy: adminId };
  const settings = await StoreSetting.findOneAndUpdate(
    { key: "global" },
    { $set: { financeCoverage: coverage } },
    { upsert: true, returnDocument: "after", runValidators: true }
  ).select("financeCoverage").lean();
  return result(200, { coverage: settings.financeCoverage });
}

function costLines(order) {
  const recordedLines = new Map((order.historicalCostEvidence || []).map((entry) => [entry.itemIndex, entry]));
  return {
    id: order._id,
    number: order.number,
    items: order.items.map((item, itemIndex) => ({
      itemIndex,
      name: item.name,
      unitCost: item.unitCost ?? null,
      editable: item.unitCost == null || recordedLines.has(itemIndex),
      sourceReference: recordedLines.get(itemIndex)?.reference ?? null,
    })),
  };
}

export async function findHistoricalOrder({ number }) {
  const lookup = cleanText(number, 80);
  if (!lookup) return result(400, { message: "Enter an order number." });
  const order = await Order.findOne({ number: lookup })
    .select("number items.name items.unitCost +historicalCostEvidence")
    .lean();
  if (!order) return result(404, { message: "Order not found." });
  return result(200, { order: costLines(order) });
}

export async function saveHistoricalCost({ id, itemIndex, amount, reference, adminId }) {
  const index = typeof itemIndex === "string" && /^\d+$/.test(itemIndex) ? Number(itemIndex) : NaN;
  const amountPaise = decimalToPaise(amount);
  const cleanReference = cleanText(reference, 120);
  if (!mongoose.isObjectIdOrHexString(id) || !Number.isSafeInteger(index) ||
      amountPaise === null || !cleanReference) {
    return result(400, { message: "Enter an exact unit cost and a source document reference." });
  }
  const order = await Order.findById(id).select("number items.name items.unitCost __v +historicalCostEvidence").lean();
  const item = order?.items[index];
  if (!item) return result(404, { message: "Order item not found." });
  const hasEvidence = order.historicalCostEvidence?.some((entry) => entry.itemIndex === index);
  if (item.unitCost != null && !hasEvidence) {
    return result(409, { message: "This order already has its original checkout cost snapshot." });
  }
  const updated = await Order.findOneAndUpdate(
    { _id: id, __v: order.__v ?? { $exists: false } },
    {
      $set: { [`items.${index}.unitCost`]: amountPaise / 100 },
      $inc: { __v: 1 },
      $push: {
        historicalCostEvidence: {
          itemIndex: index,
          previousPaise: item.unitCost == null ? null : Math.round(item.unitCost * 100),
          amountPaise,
          reference: cleanReference,
          recordedBy: adminId,
          recordedAt: new Date(),
        },
      },
    },
    { returnDocument: "after", runValidators: true }
  ).select("number items.name items.unitCost +historicalCostEvidence").lean();
  if (!updated) return result(409, { message: "The order changed. Look it up again before saving." });
  return result(200, { order: costLines(updated) });
}
