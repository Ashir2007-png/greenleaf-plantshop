import Login from "./Login.jsx";
import ForgotPassword from "./ForgotPassword.jsx";
import ResetPassword from "./ResetPassword.jsx";
import VerifyEmail from "./VerifyEmail.jsx";
import ChangeEmail from "./ChangeEmail.jsx";
import Profile from "./Profile.jsx";
import EditProfile from "./EditProfile.jsx";
import ChangePassword from "./ChangePassword.jsx";
import SavedAddresses from "./SavedAddresses.jsx";
import Register from "./Register.jsx";
import AdminUsers from "./AdminUsers.jsx";
import AdminDashboard from "./AdminDashboard.jsx";
import Home from "./Home.jsx";
import Shop from "./Shop.jsx";
import ProductDetails from "./ProductDetails.jsx";
import Cart from "./Cart.jsx";
import Wishlist from "./Wishlist.jsx";
import ProtectedRoute from "./ProtectedRoute.jsx";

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

export default function App() {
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
