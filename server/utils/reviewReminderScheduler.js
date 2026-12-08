import Order from "../models/Order.js";
import Review from "../models/Review.js";
import { returnedQuantities } from "./returnItems.js";
import { notifyCustomerOrderEvent } from "./orderNotifications.js";

const DEFAULT_DELAY_MINUTES = 120;
const POLL_INTERVAL_MS = 60 * 1000;
const LOOKBACK_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

let schedulerTimer = null;
let processingRun = false;

export function getReviewReminderDelayMs() {
  const configured = Number(process.env.REVIEW_REMINDER_DELAY_MINUTES);
  const minutes = Number.isFinite(configured) && configured >= 0 ? configured : DEFAULT_DELAY_MINUTES;
  return Math.round(minutes * 60 * 1000);
}

export async function processPendingReviewReminders({ delayMs = getReviewReminderDelayMs(), now = new Date() } = {}) {
  if (processingRun) return { processed: 0, sent: 0 };
  processingRun = true;

  let processed = 0;
  let sent = 0;

  try {
    const cutoff = new Date(now.getTime() - Math.max(0, delayMs));
    const oldestAllowed = new Date(now.getTime() - LOOKBACK_WINDOW_MS);

    const candidates = await Order.find({
      status: "Delivered",
      reviewReminderSentAt: null,
      deliveredAt: { $lte: cutoff, $gte: oldestAllowed },
    })
      .select("_id number user customer address items status deliveredAt returnHistory total")
      .sort({ deliveredAt: 1 })
      .limit(25)
      .lean();

    for (const candidate of candidates) {
      const claimed = await Order.findOneAndUpdate(
        {
          _id: candidate._id,
          status: "Delivered",
          reviewReminderSentAt: null,
        },
        { $set: { reviewReminderSentAt: now } },
        { returnDocument: "after" }
      ).lean();

      if (!claimed) continue;
      processed += 1;

      const returned = returnedQuantities(claimed);
      const keptItems = (claimed.items || []).filter(
        (item, idx) => Number(item?.quantity || 0) - Number(returned[idx] || 0) > 0
      );
      if (!keptItems.length) continue;

      const keptProductIds = keptItems.map((item) => item.product);
      const existingReviews = await Review.find({
        user: claimed.user,
        product: { $in: keptProductIds },
      })
        .select("product")
        .lean();

      const reviewedIds = new Set(existingReviews.map((entry) => String(entry.product)));
      const unreviewedItems = keptItems.filter((item) => !reviewedIds.has(String(item.product)));
      if (!unreviewedItems.length) continue;

      const primaryItem = unreviewedItems[0];
      const extraCount = Math.max(0, unreviewedItems.length - 1);

      const deliveredNotice = await notifyCustomerOrderEvent({
        type: "review_reminder",
        order: claimed,
        product: primaryItem,
        extraCount,
      });

      if (deliveredNotice) {
        sent += 1;
      }
    }
  } catch {
  } finally {
    processingRun = false;
  }

  return { processed, sent };
}

export function startReviewReminderScheduler(isEnabled = () => true) {
  if (schedulerTimer) return;
  const run = () => {
    if (isEnabled()) processPendingReviewReminders().catch(() => {});
  };
  run();
  schedulerTimer = setInterval(run, POLL_INTERVAL_MS);
  if (typeof schedulerTimer.unref === "function") {
    schedulerTimer.unref();
  }
}

export function stopReviewReminderScheduler() {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}
