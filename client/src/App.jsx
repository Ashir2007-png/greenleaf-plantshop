import { lazy, Suspense } from "react";
import ProtectedRoute from "./components/common/ProtectedRoute.jsx";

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
        color: "#2d6a4f",
        fontFamily: "'Plus Jakarta Sans', sans-serif",
        fontSize: "1rem",
        fontWeight: 500,
      }}
    >
      <div
        style={{
          width: "28px",
          height: "28px",
          border: "3px solid #d8f3dc",
          borderTopColor: "#2d6a4f",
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

function getAuthToken() {
  return (
    localStorage.getItem("greenleafToken") ||
    sessionStorage.getItem("greenleafToken") ||
    localStorage.getItem("token") ||
    sessionStorage.getItem("token")
  );
}

function getAuthRedirectPath() {
  const token = getAuthToken();
  if (!token) return null;
  try {
    const raw =
      localStorage.getItem("greenleafUser") ||
      sessionStorage.getItem("greenleafUser");
    if (raw && JSON.parse(raw).role === "admin") {
      return "/admin";
    }
  } catch {}
  return "/";
}

function renderContent() {
  const rawPath = window.location.pathname;
  const path = rawPath.length > 1 ? rawPath.replace(/\/+$/, "") : rawPath;

  const authRedirect = getAuthRedirectPath();
  const isAuthPage =
    path === "/login" ||
    path === "/admin/login" ||
    path === "/register" ||
    path === "/forgot-password" ||
    path === "/reset-password";

  if (authRedirect && isAuthPage) {
    window.location.replace(authRedirect);
    return authRedirect === "/admin" ? (
      <ProtectedRoute adminOnly={true}>
        <AdminDashboard />
      </ProtectedRoute>
    ) : (
      <Home />
    );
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
      window.location.replace("/admin");
      return null;
    }
    return path === "/cart" ? <Cart /> : <Wishlist />;
  }

  if (path === "/checkout") {
    if (authRedirect === "/admin") {
      window.location.replace("/admin");
      return null;
    }
    return (
      <ProtectedRoute>
        <Checkout />
      </ProtectedRoute>
    );
  }

  if (path === "/payment/success" || path === "/payment/failed") {
    if (authRedirect === "/admin") {
      window.location.replace("/admin");
      return null;
    }
    return (
      <ProtectedRoute>
        <PaymentResult mode={path === "/payment/success" ? "success" : "failed"} />
      </ProtectedRoute>
    );
  }

  if (path === "/orders") {
    if (authRedirect === "/admin") {
      window.location.replace("/admin/orders");
      return null;
    }
    return (
      <ProtectedRoute>
        <Orders />
      </ProtectedRoute>
    );
  }

  if (path.startsWith("/orders/")) {
    if (authRedirect === "/admin") {
      window.location.replace("/admin/orders");
      return null;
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
      window.location.replace("/admin");
      return null;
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
  return <Suspense fallback={<PageLoader />}>{renderContent()}</Suspense>;
}

