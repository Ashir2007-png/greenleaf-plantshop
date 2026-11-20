import { lazy, Suspense } from "react";
import ProtectedRoute from "./ProtectedRoute.jsx";

const Login = lazy(() => import("./Login.jsx"));
const ForgotPassword = lazy(() => import("./ForgotPassword.jsx"));
const ResetPassword = lazy(() => import("./ResetPassword.jsx"));
const VerifyEmail = lazy(() => import("./VerifyEmail.jsx"));
const ChangeEmail = lazy(() => import("./ChangeEmail.jsx"));
const Profile = lazy(() => import("./Profile.jsx"));
const EditProfile = lazy(() => import("./EditProfile.jsx"));
const ChangePassword = lazy(() => import("./ChangePassword.jsx"));
const SavedAddresses = lazy(() => import("./SavedAddresses.jsx"));
const Register = lazy(() => import("./Register.jsx"));
const AdminUsers = lazy(() => import("./AdminUsers.jsx"));
const AdminDashboard = lazy(() => import("./AdminDashboard.jsx"));
const Home = lazy(() => import("./Home.jsx"));
const Shop = lazy(() => import("./Shop.jsx"));
const ProductDetails = lazy(() => import("./ProductDetails.jsx"));
const Cart = lazy(() => import("./Cart.jsx"));
const Wishlist = lazy(() => import("./Wishlist.jsx"));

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
  const path = window.location.pathname;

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

  if (path.startsWith("/product/")) {
    const id = path.replace("/product/", "").replace(/\/$/, "");
    return <ProductDetails productId={id} />;
  }

  if (path === "/cart" || path === "/wishlist") {
    if (authRedirect === "/admin") {
      window.location.replace("/admin");
      return null;
    }
    return path === "/cart" ? <Cart /> : <Wishlist />;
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

