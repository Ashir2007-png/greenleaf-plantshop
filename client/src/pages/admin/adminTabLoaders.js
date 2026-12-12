export const adminTabLoaders = {
  categories: () => import("../../components/admin/AdminCategories.jsx"),
  products: () => import("../../components/admin/AdminProducts.jsx"),
  orders: () => import("../../components/admin/AdminOrders.jsx"),
  coupons: () => import("../../components/admin/AdminCoupons.jsx"),
  offers: () => import("../../components/admin/AdminOffers.jsx"),
  reviews: () => import("../../components/admin/AdminReviews.jsx"),
  analytics: () => import("../../components/admin/AdminAnalytics.jsx"),
};
