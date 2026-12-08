import "./config/loadEnv.js";
import { existsSync } from "node:fs";
import mongoose from "mongoose";

import app from "./app.js";
import Order from "./models/Order.js";
import Coupon from "./models/Coupon.js";
import Review from "./models/Review.js";
import Notification from "./models/Notification.js";
import FinanceExpense from "./models/FinanceExpense.js";
import StoreSetting from "./models/StoreSetting.js";
import Wallet from "./models/Wallet.js";
import { seedCatalogIfNeeded } from "./utils/seedCatalog.js";
import { migrateDatabaseImagesToCloudinary } from "./utils/cloudinaryManifest.js";
import { closeAllCatalogEventStreams } from "./utils/catalogEvents.js";
import { closeAllOrderEventStreams } from "./utils/orderEvents.js";
import { warmCatalogCache } from "./services/productService.js";
import { warmCategoryCache } from "./services/categoryService.js";
import {
  startReviewReminderScheduler,
  stopReviewReminderScheduler,
} from "./utils/reviewReminderScheduler.js";

const PORT = Number(process.env.GREENLEAF_SLOT_PORT || process.env.PORT || 5001);

let server;
let shuttingDown = false;

export async function initializeDatabaseAndCaches() {
  await Promise.all([
    seedCatalogIfNeeded().then(() => migrateDatabaseImagesToCloudinary()),
    Order.init(),
    FinanceExpense.init(),
    StoreSetting.init(),
    Wallet.init(),
    Review.init().catch(() => {}),
    Notification.init().catch(() => {}),
    Coupon.syncIndexes().catch(() => {}),
    mongoose.model("Product").init().catch(() => {}),
    mongoose.model("Offer").init().catch(() => {}),
    mongoose.model("Product").updateMany({ isBlocked: { $exists: false } }, { $set: { isBlocked: false } }),
    mongoose.model("Product").updateMany({ isDeleted: { $exists: false } }, { $set: { isDeleted: false } }),
    mongoose.model("Category").updateMany({ isDeleted: { $exists: false } }, { $set: { isDeleted: false } }),
  ]);
  await Promise.all([warmCatalogCache(), warmCategoryCache()]);
}

export async function startServer() {
  try {
    await mongoose.connect(process.env.MONGO_URI, {
      maxPoolSize: 20,
      minPoolSize: 5,
    });
    console.log("MongoDB connected successfully");
    await initializeDatabaseAndCaches();

    const host = process.env.GREENLEAF_SLOT_PORT ? "127.0.0.1" : undefined;
    server = app.listen(PORT, host, () => {
      console.log(`Server running at http://localhost:${PORT}`);
      const gate = process.env.GREENLEAF_SCHEDULER_GATE;
      startReviewReminderScheduler(() => !gate || existsSync(gate));
    });

    server.on("error", async (error) => {
      if (error.code === "EADDRINUSE") {
        console.error(`Port ${PORT} is already in use by another process.`);
      } else {
        console.error("Server error:", error.message);
      }
      await mongoose.connection.close(false).catch(() => {});
      process.exit(1);
    });

    return server;
  } catch (error) {
    console.log("MongoDB connection failed:", error.message);
    process.exit(1);
  }
}

export async function gracefulShutdown(signal, { rethrow = false } = {}) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Received ${signal}. Shutting down gracefully...`);
  stopReviewReminderScheduler();
  closeAllCatalogEventStreams();
  closeAllOrderEventStreams();

  const finishExit = async (code = 0) => {
    try {
      await mongoose.connection.close(false);
      console.log("MongoDB connection closed.");
    } catch (err) {
      console.error("Error closing MongoDB connection:", err);
      code = 1;
    }
    if (rethrow) {
      process.kill(process.pid, signal);
      return;
    }
    process.exit(code);
  };

  if (server) {
    const forceTimer = setTimeout(() => {
      server.closeAllConnections?.();
      if (rethrow) {
        process.kill(process.pid, signal);
      } else {
        process.exit(1);
      }
    }, 2000);
    forceTimer.unref();

    server.close(async () => {
      clearTimeout(forceTimer);
      console.log("HTTP server closed.");
      await finishExit(0);
    });
    server.closeIdleConnections?.();
  } else {
    await finishExit(0);
  }
}

process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));
process.once("SIGUSR2", () => gracefulShutdown("SIGUSR2", { rethrow: true }));

if (process.env.DISABLE_AUTO_START !== "true") {
  startServer();
}

export default app;
