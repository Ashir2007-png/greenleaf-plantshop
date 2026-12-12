import express from "express";
import { protect, adminOnly } from "../middleware/authMiddleware.js";
import { getDashboardSummary, listUsers, changeBlockStatus, deleteUser, getUserFullDetails } from "../controllers/adminController.js";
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
  cancelAdminOrderItem,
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
  getOfferProductOptions,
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
import * as financeController from "../controllers/financeController.js";

const router = express.Router();

router.use((_req, res, next) => {
  res.set("Cache-Control", "private, no-store");
  next();
});
router.use(protect);
router.use(adminOnly);

router.get("/dashboard", getDashboardSummary);
router.get("/users", listUsers);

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

router.get("/orders", getAdminOrders);
router.get("/orders/events", streamAdminOrderEvents);
router.get("/orders/notifications", getAdminOrderNotifications);
router.patch("/orders/notifications/read", markAdminOrderNotificationsRead);
router.get("/orders/:orderId", getAdminOrderDetails);
router.patch("/orders/:orderId/status", updateAdminOrderStatus);
router.post("/orders/:orderId/items/:itemId/cancel", cancelAdminOrderItem);
router.patch("/orders/:orderId/return", reviewAdminReturnRequest);
router.post("/orders/:orderId/refund-sync", syncAdminOrderRefund);

router.get("/coupons", getAdminCoupons);
router.post("/coupons", createCoupon);
router.put("/coupons/:id", updateCoupon);
router.patch("/coupons/:id/toggle", toggleCouponStatus);
router.delete("/coupons/:id", deleteCoupon);

router.get("/offers", getAdminOffers);
router.get("/offers/product-options", getOfferProductOptions);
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

router.get("/finance", financeController.listFinanceRecords);
router.post("/finance/expenses", financeController.addExpense);
router.patch("/finance/expenses/:id/void", financeController.voidExpense);
router.put("/finance/coverage", financeController.reconcileFinanceCoverage);
router.get("/finance/orders", financeController.findHistoricalOrder);
router.patch("/finance/orders/:id/items/:itemIndex/cost", financeController.saveHistoricalCost);

export default router;
