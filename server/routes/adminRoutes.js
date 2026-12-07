import express from "express";
import User from "../models/User.js";
import { protect, adminOnly } from "../middleware/authMiddleware.js";
import { changeBlockStatus, deleteUser, getUserFullDetails } from "../controllers/adminController.js";
import {
  getAdminCategories,
  createCategory,
  updateCategory,
  softDeleteCategory,
  restoreCategory,
  uploadCategoryImage,
} from "../controllers/categoryController.js";
import {
  getAdminProducts,
  createProduct,
  updateProduct,
  softDeleteProduct,
  restoreProduct,
  togglePublishProduct,
  updateProductStock,
  uploadProductImage,
} from "../controllers/productController.js";
import {
  getAdminOrders,
  getAdminOrderDetails,
  updateAdminOrderStatus,
  reviewAdminReturnRequest,
  syncAdminOrderRefund,
} from "../controllers/adminOrderController.js";
import { streamAdminOrderEvents } from "../utils/orderEvents.js";
import {
  getAdminOrderNotifications,
  markAdminOrderNotificationsRead,
} from "../controllers/adminOrderNotificationController.js";
import {
  getAdminCoupons,
  createCoupon,
  updateCoupon,
  toggleCouponStatus,
  deleteCoupon,
} from "../controllers/couponController.js";
import {
  getAdminOffers,
  createOffer,
  updateOffer,
  toggleOfferStatus,
  deleteOffer,
} from "../controllers/offerController.js";
import {
  deleteAdminReview,
  getAdminReviews,
  moderateReview,
  removeAdminReviewImage,
} from "../controllers/reviewController.js";
import {
  exportSalesReport,
  getSalesAnalytics,
  updateSalesTarget,
} from "../controllers/analyticsController.js";

const router = express.Router();

router.use(protect);
router.use(adminOnly);

router.get("/users", async (req, res) => {
  try {
    const page = Number(req.query.page || 1);
    const limit = 5;

    if (!Number.isSafeInteger(page) || page < 1) {
      return res.status(400).json({
        message: "Page must be a positive whole number",
      });
    }

    let search = "";

    if (typeof req.query.search === "string") {
      search = req.query.search.trim().slice(0, 100);
    }

    let filter = {
      role: { $ne: "admin" },
    };

    if (search) {
      const safeSearch = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

      filter.$or = [
        { name: { $regex: safeSearch, $options: "i" } },
        { email: { $regex: safeSearch, $options: "i" } },
      ];
    }
    const status = req.query.status ?? "all";

    if (!["all", "active", "blocked"].includes(status)) {
      return res.status(400).json({
        message: "Status must be all, active, or blocked",
      });
    }

    if (status === "active") {
      filter.isBlocked = { $ne: true };
    }

    if (status === "blocked") {
      filter.isBlocked = true;
    }

    const [totalUsers, allCustomersCount, activeCustomersCount, blockedCustomersCount] = await Promise.all([
      User.countDocuments(filter),
      User.countDocuments({ role: { $ne: "admin" } }),
      User.countDocuments({ role: { $ne: "admin" }, isBlocked: { $ne: true } }),
      User.countDocuments({ role: { $ne: "admin" }, isBlocked: true }),
    ]);
    const skip = (page - 1) * limit;

    const users = await User.find(filter)
      .select("name email role isBlocked profileImage createdAt")
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit);

    return res.json({
      users,
      currentPage: page,
      totalPages: Math.ceil(totalUsers / limit),
      totalUsers,
      stats: {
        totalCustomers: allCustomersCount,
        activeCustomers: activeCustomersCount,
        blockedCustomers: blockedCustomersCount,
      },
    });
  } catch {
    return res.status(500).json({
      message: "Could not load users",
    });
  }
});

router.get("/users/:userId", getUserFullDetails);
router.patch("/users/:userId/block", changeBlockStatus);
router.put("/users/:userId/block", changeBlockStatus);
router.put("/users/:userId/unblock", changeBlockStatus);
router.delete("/users/:userId", deleteUser);

router.get("/categories", getAdminCategories);
router.post("/categories", createCategory);
router.post("/categories/upload-image", uploadCategoryImage);
router.put("/categories/:id", updateCategory);
router.delete("/categories/:id", softDeleteCategory);
router.patch("/categories/:id/restore", restoreCategory);

router.get("/products", getAdminProducts);
router.post("/products", createProduct);
router.put("/products/:id", updateProduct);
router.delete("/products/:id", softDeleteProduct);
router.patch("/products/:id/restore", restoreProduct);
router.patch("/products/:id/publish", togglePublishProduct);
router.patch("/products/:id/stock", updateProductStock);
router.post("/products/upload-image", uploadProductImage);

router.use("/orders", (_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});
router.get("/orders", getAdminOrders);
router.get("/orders/events", streamAdminOrderEvents);
router.get("/orders/notifications", getAdminOrderNotifications);
router.patch("/orders/notifications/read", markAdminOrderNotificationsRead);
router.get("/orders/:orderId", getAdminOrderDetails);
router.patch("/orders/:orderId/status", updateAdminOrderStatus);
router.patch("/orders/:orderId/return", reviewAdminReturnRequest);
router.post("/orders/:orderId/refund-sync", syncAdminOrderRefund);

router.get("/coupons", getAdminCoupons);
router.post("/coupons", createCoupon);
router.put("/coupons/:id", updateCoupon);
router.patch("/coupons/:id/toggle", toggleCouponStatus);
router.delete("/coupons/:id", deleteCoupon);

router.get("/offers", getAdminOffers);
router.post("/offers", createOffer);
router.put("/offers/:id", updateOffer);
router.patch("/offers/:id/toggle", toggleOfferStatus);
router.delete("/offers/:id", deleteOffer);

router.get("/reviews", getAdminReviews);
router.patch("/reviews/:reviewId/moderate", moderateReview);
router.delete("/reviews/:reviewId", deleteAdminReview);
router.delete("/reviews/:reviewId/images", removeAdminReviewImage);

router.get("/analytics", getSalesAnalytics);
router.patch("/analytics/target", updateSalesTarget);
router.get("/analytics/export", exportSalesReport);

export default router;
