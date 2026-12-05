import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import mongoose from "mongoose";
import compression from "compression";

import authRoutes from "./routes/authRoutes.js";
import adminRoutes from "./routes/adminRoutes.js";
import addressRoutes from "./routes/addressRoutes.js";
import categoryRoutes from "./routes/categoryRoutes.js";
import productRoutes from "./routes/productRoutes.js";
import cartRoutes from "./routes/cartRoutes.js";
import wishlistRoutes from "./routes/wishlistRoutes.js";
import orderRoutes from "./routes/orderRoutes.js";
import walletRoutes from "./routes/walletRoutes.js";
import couponRoutes from "./routes/couponRoutes.js";
import offerRoutes from "./routes/offerRoutes.js";
import reviewRoutes from "./routes/reviewRoutes.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import Order from "./models/Order.js";
import Coupon from "./models/Coupon.js";
import Review from "./models/Review.js";
import Notification from "./models/Notification.js";
import { handleRazorpayWebhook } from "./controllers/orderController.js";
import { seedCatalogIfNeeded } from "./utils/seedCatalog.js";
import { migrateDatabaseImagesToCloudinary } from "./utils/cloudinaryManifest.js";
import { closeAllCatalogEventStreams } from "./utils/catalogEvents.js";
import { closeAllOrderEventStreams } from "./utils/orderEvents.js";
import { warmCatalogCache } from "./controllers/productController.js";
import { warmCategoryCache } from "./controllers/categoryController.js";
import {
  startReviewReminderScheduler,
  stopReviewReminderScheduler,
} from "./utils/reviewReminderScheduler.js";

dotenv.config({ quiet: true });

const app = express();
const PORT = process.env.PORT || 5001;

app.set("trust proxy", 1);

const allowedOrigins = (process.env.SHOP_ORIGIN || process.env.CLIENT_URL || "http://localhost:5173")
  .split(",")
  .map((origin) => origin.trim().replace(/\/$/, ""))
  .filter(Boolean);

function isSameRequestHost(req, origin) {
  const host = String(req.get("x-forwarded-host") || req.get("host") || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  if (!host) return false;
  try {
    return new URL(origin).host.toLowerCase() === host;
  } catch {
    return false;
  }
}

app.use(
  compression({
    threshold: 1024,
    filter: (req, res) => {
      if (req.path.endsWith("/events") || req.headers.accept?.includes("text/event-stream")) {
        return false;
      }
      return compression.filter(req, res);
    },
  })
);
app.use((_req, res, next) => {
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  next();
});
app.use(
  cors((req, callback) => {
    const origin = req.header("Origin");
    const normalizedOrigin = origin ? origin.replace(/\/$/, "") : "";
    if (!origin || allowedOrigins.includes(normalizedOrigin) || isSameRequestHost(req, origin)) {
      return callback(null, { origin: true });
    }
    return callback(new Error("Origin not allowed by CORS"));
  })
);
app.post(
  "/api/razorpay/webhook",
  express.raw({ type: "application/json", limit: "1mb" }),
  (req, _res, next) => {
    req.rawBody = req.body;
    try {
      req.body = JSON.parse(req.body.toString("utf8"));
    } catch {
      req.body = {};
    }
    next();
  },
  handleRazorpayWebhook
);
app.use(
  express.json({
    limit: "50mb",
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  })
);

app.use("/api/auth", authRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/addresses", addressRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/products", productRoutes);
app.use("/api/cart", cartRoutes);
app.use("/api/wishlist", wishlistRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/wallet", walletRoutes);
app.use("/api/coupons", couponRoutes);
app.use("/api/offers", offerRoutes);
app.use("/api/reviews", reviewRoutes);
app.use("/api/notifications", notificationRoutes);

app.get("/", (req, res) => {
  res.json({
    message: "GreenLeaf backend is running!",
  });
});

let server;
let shuttingDown = false;

async function startServer() {
  try {
    await mongoose.connect(process.env.MONGO_URI, {
      maxPoolSize: 20,
      minPoolSize: 5,
    });
    console.log("MongoDB connected successfully");
    await Promise.all([
      seedCatalogIfNeeded().then(() => migrateDatabaseImagesToCloudinary()),
      Order.init(),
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

    server = app.listen(PORT, () => {
      console.log(`Server running at http://localhost:${PORT}`);
      startReviewReminderScheduler();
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
  } catch (error) {
    console.log("MongoDB connection failed:", error.message);
    process.exit(1);
  }
}

async function gracefulShutdown(signal, { rethrow = false } = {}) {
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
    server.closeAllConnections?.();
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
