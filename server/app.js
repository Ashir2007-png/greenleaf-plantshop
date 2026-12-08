import "./config/loadEnv.js";
import { performance } from "node:perf_hooks";
import express from "express";
import cors from "cors";
import compression from "compression";
import mongoose from "mongoose";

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
import { handleRazorpayWebhook } from "./controllers/orderController.js";

function getAllowedOrigins() {
  return (process.env.SHOP_ORIGIN || process.env.CLIENT_URL || "http://localhost:5173")
    .split(",")
    .map((origin) => origin.trim().replace(/\/$/, ""))
    .filter(Boolean);
}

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

export function notFoundHandler(req, res) {
  return res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
}

export function errorHandler(err, _req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  if (err?.message === "Origin not allowed by CORS") {
    return res.status(403).json({
      success: false,
      message: "Origin not allowed by CORS",
    });
  }

  if (err?.type === "entity.parse.failed" || (err instanceof SyntaxError && err.status === 400)) {
    return res.status(400).json({
      success: false,
      message: "Invalid JSON request payload.",
    });
  }

  if (err?.type === "entity.too.large") {
    return res.status(413).json({
      success: false,
      message: "Request payload exceeds the maximum allowed size.",
    });
  }

  const statusCode = Number.isInteger(err?.statusCode)
    ? err.statusCode
    : Number.isInteger(err?.status)
      ? err.status
      : 500;

  if (statusCode >= 500) {
    console.error("Unhandled Express error:", err);
  }

  return res.status(statusCode).json({
    success: false,
    message: statusCode >= 500 && process.env.NODE_ENV === "production"
      ? "Internal server error"
      : err?.message || "Internal server error",
  });
}

export function createApp({ serverTiming = process.env.SERVER_TIMING_ENABLED === "true" } = {}) {
  const app = express();
  const allowedOrigins = getAllowedOrigins();

  app.set("trust proxy", 1);

  if (serverTiming) {
    app.use((_req, res, next) => {
      const start = performance.now();
      const writeHead = res.writeHead;
      res.writeHead = function writeTimedHead(...args) {
        if (!this.headersSent) {
          this.append("Server-Timing", `app;dur=${(performance.now() - start).toFixed(2)}`);
        }
        return writeHead.apply(this, args);
      };
      next();
    });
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

  app.get("/", (_req, res) => {
    res.json({
      message: "GreenLeaf backend is running!",
    });
  });

  app.get("/readyz", (req, res) => {
    res.set("Cache-Control", "no-store");
    if (!["127.0.0.1", "::ffff:127.0.0.1", "::1"].includes(req.socket.remoteAddress)) {
      return res.sendStatus(404);
    }
    const ready = mongoose.connection.readyState === 1;
    return res.status(ready ? 200 : 503).json({ ready, release: process.env.GREENLEAF_RELEASE || null });
  });

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

const app = createApp();
export default app;
