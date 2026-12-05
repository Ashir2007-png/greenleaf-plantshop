import { lazy, Suspense, useEffect, useState } from "react";
import ProtectedRoute from "./components/common/ProtectedRoute.jsx";
import Footer from "./components/common/Footer.jsx";
import { getAuthRedirectPath } from "./utils/auth.js";
import { navigateTo } from "./utils/navigation.js";

const Login = lazy(() => import("./pages/auth/Login.jsx"));
const ForgotPassword = lazy(() => import("./pages/auth/ForgotPassword.jsx"));
const ResetPassword = lazy(() => import("./pages/auth/ResetPassword.jsx"));
const VerifyEmail = lazy(() => import("./pages/auth/VerifyEmail.jsx"));
const ChangeEmail = lazy(() => import("./pages/profile/ChangeEmail.jsx"));
const Profile = lazy(() => import("./pages/profile/Profile.jsx"));
const EditProfile = lazy(() => import("./pages/profile/EditProfile.jsx"));
const ChangePassword = lazy(() => import("./pages/profile/ChangePassword.jsx"));
const SavedAddresses = lazy(() => import("./pages/profile/SavedAddresses.jsx"));
const Register = lazy(() => import("./pages/auth/Register.jsx"));
const AdminUsers = lazy(() => import("./pages/admin/AdminUsers.jsx"));
const AdminDashboard = lazy(() => import("./pages/admin/AdminDashboard.jsx"));
const Home = lazy(() => import("./pages/shop/Home.jsx"));
const Shop = lazy(() => import("./pages/shop/Shop.jsx"));
const ProductDetails = lazy(() => import("./pages/shop/ProductDetails.jsx"));
const Cart = lazy(() => import("./pages/shop/Cart.jsx"));
const Wishlist = lazy(() => import("./pages/shop/Wishlist.jsx"));
const Checkout = lazy(() => import("./pages/shop/Checkout.jsx"));
const PaymentResult = lazy(() => import("./pages/shop/PaymentResult.jsx"));
const Orders = lazy(() => import("./pages/shop/Orders.jsx"));
const Wallet = lazy(() => import("./pages/shop/Wallet.jsx"));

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

function RedirectTo({ to, onNavigate }) {
  useEffect(() => {
    const cleanTarget = to.split("?")[0] || "/";
    window.history.replaceState({}, "", to);
    onNavigate(normalizePath(cleanTarget));
  }, [to, onNavigate]);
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

function renderContent(path, onNavigate) {
  const authRedirect = getAuthRedirectPath();
  const isAuthPage =
    path === "/login" ||
    path === "/admin/login" ||
    path === "/register";

  if (authRedirect && isAuthPage) {
    return <RedirectTo to={authRedirect} onNavigate={onNavigate} />;
  }

  if (path === "/forgot-password") return <ForgotPassword />;
  if (path === "/reset-password") return <ResetPassword />;
  if (path === "/verify-email") return <VerifyEmail />;
  if (path === "/register") return <Register />;
  if (path === "/admin/login") return <Login />;
  if (path === "/") return <Home />;

  if (path === "/shop") return <Shop />;

  if (path === "/product" || path.startsWith("/product/")) {
    const id = path === "/product" ? "" : path.replace("/product/", "");
    return <ProductDetails productId={id} />;
  }

  if (path === "/cart" || path === "/wishlist") {
    if (authRedirect === "/admin") {
      return <RedirectTo to="/admin" onNavigate={onNavigate} />;
    }
    return path === "/cart" ? <Cart /> : <Wishlist />;
  }

  if (path === "/checkout") {
    if (authRedirect === "/admin") {
      return <RedirectTo to="/admin" onNavigate={onNavigate} />;
    }
    return (
      <ProtectedRoute>
        <Checkout />
      </ProtectedRoute>
    );
  }

  if (path === "/payment/success" || path === "/payment/failed") {
    if (authRedirect === "/admin") {
      return <RedirectTo to="/admin" onNavigate={onNavigate} />;
    }
    return (
      <ProtectedRoute>
        <PaymentResult mode={path === "/payment/success" ? "success" : "failed"} />
      </ProtectedRoute>
    );
  }

  if (path === "/orders") {
    if (authRedirect === "/admin") {
      return <RedirectTo to="/admin/orders" onNavigate={onNavigate} />;
    }
    return (
      <ProtectedRoute>
        <Orders />
      </ProtectedRoute>
    );
  }

  if (path.startsWith("/orders/")) {
    if (authRedirect === "/admin") {
      return <RedirectTo to="/admin/orders" onNavigate={onNavigate} />;
    }
    const orderId = path.replace("/orders/", "").replace(/\/$/, "");
    return (
      <ProtectedRoute>
        <Orders orderId={orderId} />
      </ProtectedRoute>
    );
  }

  if (path === "/wallet") {
    if (authRedirect === "/admin") {
      return <RedirectTo to="/admin" onNavigate={onNavigate} />;
    }
    return (
      <ProtectedRoute>
        <Wallet />
      </ProtectedRoute>
    );
  }

  if (path === "/profile") {
    return (
      <ProtectedRoute>
        <Profile />
      </ProtectedRoute>
    );
  }

  if (path === "/profile/edit") {
    return (
      <ProtectedRoute>
        <EditProfile />
      </ProtectedRoute>
    );
  }

  if (path === "/change-email") {
    return (
      <ProtectedRoute>
        <ChangeEmail />
      </ProtectedRoute>
    );
  }

  if (path === "/change-password") {
    return (
      <ProtectedRoute>
        <ChangePassword />
      </ProtectedRoute>
    );
  }

  if (path === "/addresses" || path === "/saved-addresses") {
    return (
      <ProtectedRoute>
        <SavedAddresses />
      </ProtectedRoute>
    );
  }

  if (path === "/admin") {
    return (
      <ProtectedRoute adminOnly={true}>
        <AdminDashboard />
      </ProtectedRoute>
    );
  }

  if (path === "/admin/categories") {
    return (
      <ProtectedRoute adminOnly={true}>
        <AdminDashboard initialTab="categories" />
      </ProtectedRoute>
    );
  }

  if (path === "/admin/products") {
    return (
      <ProtectedRoute adminOnly={true}>
        <AdminDashboard initialTab="products" />
      </ProtectedRoute>
    );
  }

  if (path === "/admin/orders") {
    return (
      <ProtectedRoute adminOnly={true}>
        <AdminDashboard initialTab="orders" />
      </ProtectedRoute>
    );
  }

  if (path === "/admin/coupons") {
    return (
      <ProtectedRoute adminOnly={true}>
        <AdminDashboard initialTab="coupons" />
      </ProtectedRoute>
    );
  }

  if (path === "/admin/offers") {
    return (
      <ProtectedRoute adminOnly={true}>
        <AdminDashboard initialTab="offers" />
      </ProtectedRoute>
    );
  }

  if (path === "/admin/reviews") {
    return (
      <ProtectedRoute adminOnly={true}>
        <AdminDashboard initialTab="reviews" />
      </ProtectedRoute>
    );
  }

  if (path === "/admin/analytics") {
    return (
      <ProtectedRoute adminOnly={true}>
        <AdminDashboard initialTab="analytics" />
      </ProtectedRoute>
    );
  }

  if (path === "/admin/users") {
    return (
      <ProtectedRoute adminOnly={true}>
        <AdminUsers />
      </ProtectedRoute>
    );
  }

  return <Login />;
}

export default function App() {
  const [path, setPath] = useState(() => normalizePath(window.location.pathname));

  useEffect(() => {
    function syncLocation() {
      setPath(normalizePath(window.location.pathname));
    }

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

    window.addEventListener("popstate", syncLocation);
    window.addEventListener("greenleaf-navigate", syncLocation);
    document.addEventListener("click", handleDocumentClick);
    return () => {
      window.removeEventListener("popstate", syncLocation);
      window.removeEventListener("greenleaf-navigate", syncLocation);
      document.removeEventListener("click", handleDocumentClick);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const warm = () => {
      import("./pages/shop/Shop.jsx");
      import("./pages/shop/ProductDetails.jsx");
    };
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(warm, { timeout: 1500 });
      return () => window.cancelIdleCallback?.(id);
    }
    const timer = setTimeout(warm, 600);
    return () => clearTimeout(timer);
  }, []);

  const isAdminPage = path === "/admin" || path.startsWith("/admin/");

  return (
    <Suspense fallback={<PageLoader />}>
      {renderContent(path, setPath)}
      {!isAdminPage && <Footer />}
    </Suspense>
  );
}

