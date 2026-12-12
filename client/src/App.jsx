import { lazy, Suspense, useEffect, useSyncExternalStore } from "react";
import ProtectedRoute from "./components/common/ProtectedRoute.jsx";
import Footer from "./components/common/Footer.jsx";
import { getAuthRedirectPath, getSignedInPath } from "./utils/auth.js";
import { navigateTo } from "./utils/navigation.js";
import { adminTabLoaders } from "./pages/admin/adminTabLoaders.js";

const Login = lazy(() => import("./pages/auth/Login.jsx"));
const ForgotPassword = lazy(() => import("./pages/auth/ForgotPassword.jsx"));
const ResetPassword = lazy(() => import("./pages/auth/ResetPassword.jsx"));
const VerifyEmail = lazy(() => import("./pages/auth/VerifyEmail.jsx"));
const ChangeEmail = lazyRoute(() => import("./pages/profile/ChangeEmail.jsx"));
const Profile = lazyRoute(() => import("./pages/profile/Profile.jsx"));
const EditProfile = lazyRoute(() => import("./pages/profile/EditProfile.jsx"));
const ChangePassword = lazyRoute(() => import("./pages/profile/ChangePassword.jsx"));
const SavedAddresses = lazyRoute(() => import("./pages/profile/SavedAddresses.jsx"));
const Register = lazy(() => import("./pages/auth/Register.jsx"));
const AdminUsers = lazyRoute(() => import("./pages/admin/AdminUsers.jsx"));
const AdminDashboard = lazyRoute(() => import("./pages/admin/AdminDashboard.jsx"));
const Home = lazyRoute(() => import("./pages/shop/Home.jsx"));
const Shop = lazyRoute(() => import("./pages/shop/Shop.jsx"));
const ProductDetails = lazyRoute(() => import("./pages/shop/ProductDetails.jsx"));
const Cart = lazy(() => import("./pages/shop/Cart.jsx"));
const Wishlist = lazy(() => import("./pages/shop/Wishlist.jsx"));
const Checkout = lazyRoute(() => import("./pages/shop/Checkout.jsx"));
const PaymentResult = lazyRoute(() => import("./pages/shop/PaymentResult.jsx"));
const Orders = lazyRoute(() => import("./pages/shop/Orders.jsx"));
const Wallet = lazyRoute(() => import("./pages/shop/Wallet.jsx"));

function lazyRoute(importPage) {
  let pending;
  const preload = () => {
    pending ??= importPage().catch((error) => {
      pending = undefined;
      throw error;
    });
    return pending;
  };
  return { Page: lazy(preload), preload };
}

function protectedPage({ Page, preload }, props = {}, adminOnly = false) {
  return (
    <ProtectedRoute
      key={adminOnly ? "admin" : "account"}
      adminOnly={adminOnly}
      preload={preload}
      preloadTab={adminOnly ? adminTabLoaders[props.initialTab] : undefined}
    >
      <Page {...props} />
    </ProtectedRoute>
  );
}

function PageLoader() {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        minHeight: "60vh",
        color: "#47764d",
        fontFamily: "'Plus Jakarta Sans', sans-serif",
        fontSize: "1rem",
        fontWeight: 500,
      }}
    >
      <div
        style={{
          width: "28px",
          height: "28px",
          border: "3px solid #e3efdf",
          borderTopColor: "#47764d",
          borderRadius: "50%",
          animation: "gl-spin 0.8s linear infinite",
          marginRight: "12px",
        }}
      />
      Loading...
      <style>{`@keyframes gl-spin { to { transform: rotate(360deg); } }`}</style>
    </div>
  );
}

function RedirectTo({ to }) {
  useEffect(() => {
    navigateTo(to, { replace: true });
  }, [to]);
  return <PageLoader />;
}

function isInternalSpaTarget(anchor) {
  const rawHref = anchor.getAttribute("href");
  if (!rawHref) return null;
  if (
    rawHref.startsWith("#") ||
    rawHref.startsWith("mailto:") ||
    rawHref.startsWith("tel:") ||
    rawHref.startsWith("javascript:")
  ) {
    return null;
  }
  if (anchor.target && anchor.target !== "_self") return null;
  if (anchor.hasAttribute("download")) return null;
  try {
    const resolved = new URL(rawHref, window.location.origin);
    if (resolved.origin !== window.location.origin) return null;
    if (resolved.pathname.startsWith("/api/")) {
      return null;
    }
    return `${resolved.pathname}${resolved.search}${resolved.hash}`;
  } catch {
    return null;
  }
}

function normalizePath(rawPath) {
  return rawPath.length > 1 ? rawPath.replace(/\/+$/, "") : rawPath;
}

function getCurrentPath() {
  return normalizePath(window.location.pathname);
}

function subscribeToPath(onChange) {
  window.addEventListener("popstate", onChange);
  window.addEventListener("greenleaf-navigate", onChange);
  return () => {
    window.removeEventListener("popstate", onChange);
    window.removeEventListener("greenleaf-navigate", onChange);
  };
}

function getPublicPreload(target) {
  const path = normalizePath(new URL(target, window.location.origin).pathname);
  if (path === "/") return Home.preload;
  if (path === "/shop") return Shop.preload;
  if (path.startsWith("/product/")) return ProductDetails.preload;
  return null;
}

function renderContent(path) {
  const authRedirect = getAuthRedirectPath();
  const isAuthPage =
    path === "/login" ||
    path === "/admin/login" ||
    path === "/register";

  if (authRedirect && isAuthPage) {
    return <RedirectTo to={getSignedInPath(authRedirect === "/admin" ? "admin" : undefined)} />;
  }

  if (path === "/forgot-password") return <ForgotPassword />;
  if (path === "/reset-password") return <ResetPassword />;
  if (path === "/verify-email") return <VerifyEmail />;
  if (path === "/register") return <Register />;
  if (path === "/admin/login") return <Login />;
  if (path === "/") return <Home.Page />;

  if (path === "/shop") return <Shop.Page />;

  if (path === "/product" || path.startsWith("/product/")) {
    const id = path === "/product" ? "" : path.replace("/product/", "");
    return <ProductDetails.Page productId={id} />;
  }

  if (path === "/cart" || path === "/wishlist") {
    if (authRedirect === "/admin") {
      return <RedirectTo to="/admin" />;
    }
    return path === "/cart" ? <Cart /> : <Wishlist />;
  }

  if (path === "/checkout") {
    if (authRedirect === "/admin") {
      return <RedirectTo to="/admin" />;
    }
    return protectedPage(Checkout);
  }

  if (path === "/payment/success" || path === "/payment/failed") {
    if (authRedirect === "/admin") {
      return <RedirectTo to="/admin" />;
    }
    return protectedPage(PaymentResult, { mode: path === "/payment/success" ? "success" : "failed" });
  }

  if (path === "/orders") {
    if (authRedirect === "/admin") {
      return <RedirectTo to="/admin/orders" />;
    }
    return protectedPage(Orders);
  }

  if (path.startsWith("/orders/")) {
    if (authRedirect === "/admin") {
      return <RedirectTo to="/admin/orders" />;
    }
    const orderId = path.replace("/orders/", "").replace(/\/$/, "");
    return protectedPage(Orders, { orderId });
  }

  if (path === "/wallet") {
    if (authRedirect === "/admin") {
      return <RedirectTo to="/admin" />;
    }
    return protectedPage(Wallet);
  }

  if (path === "/profile") {
    return protectedPage(Profile);
  }

  if (path === "/profile/edit") {
    return protectedPage(EditProfile);
  }

  if (path === "/change-email") {
    return protectedPage(ChangeEmail);
  }

  if (path === "/change-password") {
    return protectedPage(ChangePassword);
  }

  if (path === "/addresses" || path === "/saved-addresses") {
    return protectedPage(SavedAddresses);
  }

  if (path === "/admin") {
    return protectedPage(AdminDashboard, {}, true);
  }

  if (path === "/admin/categories") {
    return protectedPage(AdminDashboard, { initialTab: "categories" }, true);
  }

  if (path === "/admin/products") {
    return protectedPage(AdminDashboard, { initialTab: "products" }, true);
  }

  if (path === "/admin/orders") {
    return protectedPage(AdminDashboard, { initialTab: "orders" }, true);
  }

  if (path === "/admin/coupons") {
    return protectedPage(AdminDashboard, { initialTab: "coupons" }, true);
  }

  if (path === "/admin/offers") {
    return protectedPage(AdminDashboard, { initialTab: "offers" }, true);
  }

  if (path === "/admin/reviews") {
    return protectedPage(AdminDashboard, { initialTab: "reviews" }, true);
  }

  if (path === "/admin/analytics") {
    return protectedPage(AdminDashboard, { initialTab: "analytics" }, true);
  }

  if (path === "/admin/users") {
    return protectedPage(AdminUsers, {}, true);
  }

  return <Login />;
}

export default function App() {
  const path = useSyncExternalStore(subscribeToPath, getCurrentPath);

  useEffect(() => {
    function handleDocumentClick(event) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }
      const anchor = event.target?.closest?.("a[href]");
      if (!anchor) return;
      const target = isInternalSpaTarget(anchor);
      if (!target) return;
      event.preventDefault();
      navigateTo(target);
    }

    function preloadLink(event) {
      if (navigator.connection?.saveData) return;
      const anchor = event.target?.closest?.("a[href]");
      const target = anchor && isInternalSpaTarget(anchor);
      const preload = target && getPublicPreload(target);
      if (preload) void preload().catch(() => {});
    }

    document.addEventListener("click", handleDocumentClick);
    document.addEventListener("pointerover", preloadLink);
    document.addEventListener("focusin", preloadLink);
    return () => {
      document.removeEventListener("click", handleDocumentClick);
      document.removeEventListener("pointerover", preloadLink);
      document.removeEventListener("focusin", preloadLink);
    };
  }, []);

  const isAdminPage = path === "/admin" || path.startsWith("/admin/");

  return (
    <Suspense fallback={<PageLoader />}>
      {renderContent(path)}
      {!isAdminPage && <Footer />}
    </Suspense>
  );
}

