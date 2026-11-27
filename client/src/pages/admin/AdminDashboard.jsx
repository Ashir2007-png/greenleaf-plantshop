import { useEffect, useState } from "react";
import "./AdminUsers.css";
import "../../components/admin/AdminCatalog.css";
import GreenLeafLogo from "../../components/common/GreenLeafLogo.jsx";
import Modal from "../../components/common/Modal.jsx";
import AdminCategories from "../../components/admin/AdminCategories.jsx";
import AdminProducts from "../../components/admin/AdminProducts.jsx";
import AdminOrders from "../../components/admin/AdminOrders.jsx";

import { ADMIN_API, API_BASE } from "../../config/api.js";

const usersUrl = `${ADMIN_API}/users`;

const previewUsersList = [
  {
    _id: "demo-2",
    name: "Eleanor Vance",
    email: "eleanor.vance@example.com",
    role: "customer",
    isBlocked: false,
  },
  {
    _id: "demo-3",
    name: "Marcus Aurelius",
    email: "marcus@example.com",
    role: "customer",
    isBlocked: true,
  },
  {
    _id: "demo-4",
    name: "Beatrix Potter",
    email: "beatrix@example.com",
    role: "customer",
    isBlocked: false,
  },
  {
    _id: "demo-5",
    name: "Carl Linnaeus",
    email: "carl@example.com",
    role: "customer",
    isBlocked: false,
  },
];

export default function AdminDashboard({ initialTab = "dashboard" }) {
  const [activeTab, setActiveTab] = useState(initialTab);
  const [users, setUsers] = useState(previewUsersList);
  const [totalUsersCount, setTotalUsersCount] = useState(previewUsersList.length);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [searchQuery, setSearchQuery] = useState("");
  const [query, setQuery] = useState({ page: 1, search: "", status: "all", refreshKey: 0 });
  const [loading, setLoading] = useState(false);
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [message, setMessage] = useState("");
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [showWelcomeNotification, setShowWelcomeNotification] = useState(false);
  const [adminWelcomeName, setAdminWelcomeName] = useState("");
  const [adminUser, setAdminUser] = useState(() => {
    try {
      const stored =
        localStorage.getItem("greenleafUser") ||
        sessionStorage.getItem("greenleafUser");
      return stored ? JSON.parse(stored) : null;
    } catch {
      return null;
    }
  });

  const token =
    typeof window !== "undefined"
      ? localStorage.getItem("greenleafToken") ||
        sessionStorage.getItem("greenleafToken") ||
        localStorage.getItem("token") ||
        sessionStorage.getItem("token")
      : null;

  useEffect(() => {
    const justLoggedIn =
      sessionStorage.getItem("greenleafJustLoggedIn") === "true";
    const urlParams = new URLSearchParams(window.location.search);
    const welcomeParam = urlParams.get("welcome") === "true";

    if (justLoggedIn || welcomeParam) {
      sessionStorage.removeItem("greenleafJustLoggedIn");
      let name = sessionStorage.getItem("greenleafWelcomeUser") || "";
      sessionStorage.removeItem("greenleafWelcomeUser");

      if (!name && adminUser?.name) {
        name = adminUser.name;
      }

      const trimmed = (name || "Administrator").trim();
      setAdminWelcomeName(trimmed);
      setShowWelcomeNotification(true);
    }
  }, [adminUser]);

  useEffect(() => {
    window.history.pushState(null, "", window.location.href);

    function handlePopState() {
      const activeToken =
        localStorage.getItem("greenleafToken") ||
        sessionStorage.getItem("greenleafToken") ||
        localStorage.getItem("token") ||
        sessionStorage.getItem("token");

      if (activeToken) {
        window.history.pushState(null, "", window.location.href);
      }
    }

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => {
    if (!showWelcomeNotification) return;
    const timer = setTimeout(() => {
      setShowWelcomeNotification(false);
    }, 5000);
    return () => clearTimeout(timer);
  }, [showWelcomeNotification]);

  useEffect(() => {
    if (!token) return;
    async function loadAdminProfile() {
      try {
        const response = await fetch(`${API_BASE}/auth/me`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!response.ok) return;
        const data = await response.json();
        if (data.user) {
          setAdminUser(data.user);
          if (data.user.name) {
            setAdminWelcomeName(data.user.name.trim());
          }
        }
      } catch {
      }
    }
    loadAdminProfile();
  }, [token]);

  useEffect(() => {
    if (!token) {
      window.location.replace("/login");
      return;
    }

    let role = null;
    try {
      const storedUser =
        localStorage.getItem("greenleafUser") ||
        sessionStorage.getItem("greenleafUser");
      if (storedUser) {
        role = JSON.parse(storedUser)?.role;
      }
      if (!role && token) {
        const payload = JSON.parse(atob(token.split(".")[1]));
        role = payload.role;
      }
    } catch {
    }

    if (role && role !== "admin") {
      window.location.replace("/");
      return;
    }

    let isMounted = true;

    async function loadData() {
      try {
        const params = new URLSearchParams({
          page: String(query.page),
          search: query.search.trim(),
          status: query.status,
        });

        const response = await fetch(`${usersUrl}?${params}`, {
          headers: { Authorization: `Bearer ${token}` },
        });

        if (response.status === 401 || response.status === 403) {
          localStorage.removeItem("greenleafToken");
          sessionStorage.removeItem("greenleafToken");
          localStorage.removeItem("token");
          sessionStorage.removeItem("token");
          window.location.replace("/login");
          return;
        }

        const data = await response.json();
        if (isMounted) {
          if (response.ok && data.users) {
            setUsers(data.users);
            setTotalUsersCount(data.totalUsers || data.users.length);
            setCurrentPage(data.currentPage || 1);
            setTotalPages(data.totalPages || 1);
          } else {
            setUsers(previewUsersList);
          }
        }
      } catch {
        if (isMounted) {
          setUsers(previewUsersList);
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    }

    loadData();

    return () => {
      isMounted = false;
    };
  }, [token, query]);

  useEffect(() => {
    function handleKeyDown(e) {
      if (e.key === "Escape" && confirmDialog) {
        setConfirmDialog(null);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [confirmDialog]);

  function promptToggleBlock(user) {
    if (user.role === "admin") {
      setMessage("Admin accounts cannot be blocked.");
      return;
    }

    const willBlock = !user.isBlocked;
    setConfirmDialog({
      type: willBlock ? "block" : "unblock",
      user,
      title: willBlock ? "Block User Account?" : "Unblock User Account?",
      subtitle: willBlock
        ? `Restrict access for ${user.name}`
        : `Restore access for ${user.name}`,
      description: willBlock
        ? `Do you agree to block "${user.name}" (${user.email})? Blocked users will immediately be denied login and cannot access protected customer features.`
        : `Do you agree to unblock "${user.name}" (${user.email})? This user will regain full access to sign in, view botanical orders, and manage addresses.`,
      agreeText: "Agree",
      denyText: "Deny",
      isDanger: willBlock,
    });
  }

  function promptDeleteUser(user) {
    if (user.role === "admin") {
      setMessage("Admin accounts cannot be deleted.");
      return;
    }

    setConfirmDialog({
      type: "delete",
      user,
      title: "Delete Customer Account?",
      subtitle: `Permanently remove ${user.name}`,
      description: `Do you agree to permanently delete "${user.name}" (${user.email})? This action cannot be undone and will delete all user records and addresses.`,
      agreeText: "Agree",
      denyText: "Deny",
      isDanger: true,
    });
  }

  async function handleConfirmAgree() {
    if (!confirmDialog) return;
    const { type, user } = confirmDialog;
    setConfirmDialog(null);

    if (type === "block" || type === "unblock") {
      await executeToggleBlock(user);
    } else if (type === "delete") {
      await executeDeleteUser(user);
    }
  }

  function handleConfirmDeny() {
    setConfirmDialog(null);
  }

  async function executeToggleBlock(user) {
    const targetId = user._id || user.id;

    if (!token) {
      window.location.replace("/login");
      return;
    }

    setActionLoadingId(targetId);
    try {
      const response = await fetch(`${usersUrl}/${targetId}/block`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ isBlocked: !user.isBlocked }),
      });

      const data = await response.json();
      if (response.ok) {
        setUsers((prev) =>
          prev.map((u) =>
            (u._id || u.id) === targetId ? { ...u, isBlocked: !user.isBlocked } : u
          )
        );
        setMessage(data.message || "User status updated successfully.");
      } else {
        setMessage(data.message || "Failed to update user status.");
      }
    } catch {
      setMessage("Connection error. Could not update user.");
    } finally {
      setActionLoadingId(null);
      setTimeout(() => setMessage(""), 3000);
    }
  }

  async function executeDeleteUser(user) {
    const targetId = user._id || user.id;

    if (!token) {
      window.location.replace("/login");
      return;
    }

    setActionLoadingId(targetId);
    try {
      const response = await fetch(`${usersUrl}/${targetId}`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      const data = await response.json();
      if (response.ok) {
        setUsers((prev) => prev.filter((u) => (u._id || u.id) !== targetId));
        setTotalUsersCount((prev) => Math.max(0, prev - 1));
        setMessage(data.message || "User deleted successfully.");
      } else {
        setMessage(data.message || "Failed to delete user.");
      }
    } catch {
      setMessage("Connection error. Could not delete user.");
    } finally {
      setActionLoadingId(null);
      setTimeout(() => setMessage(""), 3000);
    }
  }

  function handleSearchSubmit(e) {
    e.preventDefault();
    setQuery((q) => ({ ...q, page: 1, search: searchQuery }));
  }

  function handleResetSearch() {
    setSearchQuery("");
    setQuery((q) => ({ ...q, page: 1, search: "" }));
  }

  function handleStatusChange(status) {
    setQuery((q) => ({ ...q, page: 1, status }));
  }

  function handleRefresh() {
    setQuery((q) => ({ ...q, refreshKey: q.refreshKey + 1 }));
  }

  function handleSignOut() {
    localStorage.removeItem("greenleafToken");
    sessionStorage.removeItem("greenleafToken");
    localStorage.removeItem("token");
    sessionStorage.removeItem("token");
    localStorage.removeItem("greenleafUser");
    sessionStorage.removeItem("greenleafUser");
    window.location.replace("/login");
  }

  const customerUsers = users.filter((u) => u.role !== "admin");
  const activeUsersCount = customerUsers.filter((u) => !u.isBlocked).length;
  const blockedUsersCount = customerUsers.filter((u) => u.isBlocked).length;

  return (
    <div className="gl-admin-page gl-admin-layout-sidebar">
      <aside className="gl-admin-sidebar">
        <div className="gl-admin-sidebar-top">
          <a href="/admin" className="gl-admin-brand" style={{ gap: "8px" }}>
            <GreenLeafLogo variant="dark" className="gl-admin-logo-img" />
            <span className="gl-admin-badge-pill">Admin</span>
          </a>
          <span className="gl-admin-sidebar-sub">Sanctuary Control</span>
        </div>

        <div className="gl-admin-sidebar-section-title">Navigation</div>
        <nav className="gl-admin-sidebar-nav">
          <button
            type="button"
            onClick={() => setActiveTab("dashboard")}
            className={`gl-admin-sidebar-item ${
              activeTab === "dashboard" ? "active" : ""
            }`}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="3" width="7" height="7" rx="1" />
              <rect x="14" y="3" width="7" height="7" rx="1" />
              <rect x="14" y="14" width="7" height="7" rx="1" />
              <rect x="3" y="14" width="7" height="7" rx="1" />
            </svg>
            <span>Dashboard</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("users")}
            className={`gl-admin-sidebar-item ${
              activeTab === "users" ? "active" : ""
            }`}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
              <circle cx="9" cy="7" r="4" />
              <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
              <path d="M16 3.13a4 4 0 0 1 0 7.75" />
            </svg>
            <span>User Management</span>
            <span className="gl-admin-sidebar-count-pill">
              {totalUsersCount || customerUsers.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("categories")}
            className={`gl-admin-sidebar-item ${
              activeTab === "categories" ? "active" : ""
            }`}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="3" width="7" height="7" rx="1" />
              <rect x="14" y="3" width="7" height="7" rx="1" />
              <rect x="14" y="14" width="7" height="7" rx="1" />
              <rect x="3" y="14" width="7" height="7" rx="1" />
            </svg>
            <span>Categories</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("products")}
            className={`gl-admin-sidebar-item ${
              activeTab === "products" ? "active" : ""
            }`}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
            </svg>
            <span>Products</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("orders")}
            className={`gl-admin-sidebar-item ${
              activeTab === "orders" ? "active" : ""
            }`}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
              <line x1="3" y1="6" x2="21" y2="6" />
              <path d="M16 10a4 4 0 0 1-8 0" />
            </svg>
            <span>Orders</span>
          </button>
        </nav>

        <div className="gl-admin-sidebar-section-title">Quick Links</div>
        <nav className="gl-admin-sidebar-nav">
          <a href="/" className="gl-admin-sidebar-item">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
              <polyline points="9 22 9 12 15 12 15 22" />
            </svg>
            <span>View Storefront</span>
          </a>

          <button
            type="button"
            onClick={handleSignOut}
            className="gl-admin-sidebar-item gl-admin-sidebar-signout"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" x2="9" y1="12" y2="12" />
            </svg>
            <span>Sign Out</span>
          </button>
        </nav>

        <div className="gl-admin-sidebar-footer">
          <div className="gl-admin-sidebar-profile-card">
            <div className="gl-admin-sidebar-avatar">
              {adminUser?.profileImage ? (
                <img
                  src={adminUser.profileImage}
                  alt={adminUser.name || "Admin"}
                  className="gl-admin-sidebar-avatar-img"
                />
              ) : (
                <img
                  src={`https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(adminUser?.name || "Admin")}&backgroundColor=16533c&textColor=ffffff`}
                  alt={adminUser?.name || "Admin"}
                  className="gl-admin-sidebar-avatar-img"
                />
              )}
            </div>
            <div className="gl-admin-sidebar-user-details">
              <span className="gl-admin-sidebar-username">
                {adminUser?.name || "Sanctuary Admin"}
              </span>
              <span className="gl-admin-sidebar-useremail">
                {adminUser?.email || "admin@greenleaf.com"}
              </span>
            </div>
          </div>
        </div>
      </aside>

      <div className="gl-admin-main-wrap">
        <header className="gl-admin-navbar">
        <div className="gl-admin-nav-inner">
          <div className="gl-admin-nav-left">
            <a href="/admin" className="gl-admin-brand">
              <GreenLeafLogo variant="light" className="gl-admin-logo-img" />
              <span className="gl-admin-badge-pill">Admin</span>
            </a>
          </div>

          <nav className="gl-admin-nav-links">
            <button
              type="button"
              onClick={() => setActiveTab("dashboard")}
              className={`gl-admin-nav-link ${
                activeTab === "dashboard" ? "active" : ""
              }`}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="3" y="3" width="7" height="7" rx="1" />
                <rect x="14" y="3" width="7" height="7" rx="1" />
                <rect x="14" y="14" width="7" height="7" rx="1" />
                <rect x="3" y="14" width="7" height="7" rx="1" />
              </svg>
              <span>Dashboard</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("users")}
              className={`gl-admin-nav-link ${
                activeTab === "users" ? "active" : ""
              }`}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
              <span>User Management</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("categories")}
              className={`gl-admin-nav-link ${
                activeTab === "categories" ? "active" : ""
              }`}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect x="3" y="3" width="7" height="7" rx="1" />
                <rect x="14" y="3" width="7" height="7" rx="1" />
                <rect x="14" y="14" width="7" height="7" rx="1" />
                <rect x="3" y="14" width="7" height="7" rx="1" />
              </svg>
              <span>Categories</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("products")}
              className={`gl-admin-nav-link ${
                activeTab === "products" ? "active" : ""
              }`}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
              </svg>
              <span>Products</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("orders")}
              className={`gl-admin-nav-link ${
                activeTab === "orders" ? "active" : ""
              }`}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
                <line x1="3" y1="6" x2="21" y2="6" />
                <path d="M16 10a4 4 0 0 1-8 0" />
              </svg>
              <span>Orders</span>
            </button>

            <a href="/" className="gl-admin-nav-link">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                <polyline points="9 22 9 12 15 12 15 22" />
              </svg>
              <span>View Store</span>
            </a>

            <button
              type="button"
              onClick={handleSignOut}
              className="gl-admin-nav-link"
              title="Sign Out"
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" x2="9" y1="12" y2="12" />
              </svg>
              <span>Sign Out</span>
            </button>
          </nav>
        </div>
      </header>

      {message && (
        <div className="gl-admin-toast-banner" style={{ margin: "16px auto", maxWidth: "1180px" }}>
          <div className="gl-admin-toast-content">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
              <polyline points="22 4 12 14.01 9 11.01" />
            </svg>
            <span>{message}</span>
          </div>
          <button
            type="button"
            onClick={() => setMessage("")}
            className="gl-admin-toast-close"
          >
            ✕
          </button>
        </div>
      )}

      <main className="gl-admin-container">
        <div className="gl-admin-header-section">
          <div className="gl-admin-header-title-row">
            <div>
              <div className="gl-admin-breadcrumb">
                <span>GreenLeaf</span>
                <span className="gl-admin-breadcrumb-sep">/</span>
                <span className="gl-admin-breadcrumb-curr">
                  {activeTab === "users"
                    ? "User Management"
                    : activeTab === "categories"
                    ? "Category Management"
                    : activeTab === "products"
                    ? "Product Management"
                    : activeTab === "orders"
                    ? "Order Management"
                    : "Overview"}
                </span>
              </div>
              <h1 className="gl-admin-page-title">
                {activeTab === "users"
                  ? "User Accounts"
                  : activeTab === "categories"
                  ? "Category Management"
                  : activeTab === "products"
                  ? "Product Catalog"
                  : activeTab === "orders"
                  ? "Orders & Fulfillment"
                  : "Admin Overview"}
              </h1>
              <p className="gl-admin-page-subtitle">
                {activeTab === "users"
                  ? "Manage customer accounts, search directories, and configure access permissions."
                  : activeTab === "categories"
                  ? "Organize plant categories, botanical collections, and display structures."
                  : activeTab === "products"
                  ? "Curate plant catalog items, manage inventory, pricing, and visual galleries."
                  : activeTab === "orders"
                  ? "Process customer orders, update fulfillment stages, and review return requests."
                  : "Overview of customer accounts, security status, and operational metrics."}
              </p>
            </div>

            <div className="gl-admin-header-actions">
              <button
                type="button"
                onClick={handleRefresh}
                className="gl-admin-btn-refresh"
                disabled={loading}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={loading ? "gl-admin-spin-icon" : ""}
                  aria-hidden="true"
                >
                  <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                  <path d="M3 3v5h5" />
                  <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
                  <path d="M16 21h5v-5" />
                </svg>
                <span>{loading ? "Refreshing..." : "Refresh"}</span>
              </button>
            </div>
          </div>

          <div className="gl-admin-metric-grid">
            <div className="gl-admin-metric-card">
              <div className="gl-admin-metric-top">
                <span className="gl-admin-metric-label">Registered Customers</span>
                <div className="gl-admin-metric-icon gl-icon-users">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                  </svg>
                </div>
              </div>
              <div className="gl-admin-metric-val">{totalUsersCount || customerUsers.length}</div>
              <span className="gl-admin-metric-sub">Customer accounts</span>
            </div>

            <div className="gl-admin-metric-card">
              <div className="gl-admin-metric-top">
                <span className="gl-admin-metric-label">Active Customers</span>
                <div className="gl-admin-metric-icon gl-icon-active">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                    <polyline points="22 4 12 14.01 9 11.01" />
                  </svg>
                </div>
              </div>
              <div className="gl-admin-metric-val gl-val-active">{activeUsersCount}</div>
              <span className="gl-admin-metric-sub">Full access</span>
            </div>

            <div className="gl-admin-metric-card">
              <div className="gl-admin-metric-top">
                <span className="gl-admin-metric-label">Blocked Accounts</span>
                <div className="gl-admin-metric-icon gl-icon-blocked">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2" />
                    <line x1="8" y1="12" x2="16" y2="12" />
                  </svg>
                </div>
              </div>
              <div className="gl-admin-metric-val gl-val-blocked">{blockedUsersCount}</div>
              <span className="gl-admin-metric-sub">Access revoked</span>
            </div>
          </div>
        </div>

        {activeTab === "dashboard" && (
          <div>
            <div className="gl-admin-controls-card">
              <div className="gl-admin-controls-top">
                <div>
                  <h3 className="gl-admin-section-subhead">Quick Actions</h3>
                  <p className="gl-admin-section-subdesc">Jump straight to frequent administrative tasks.</p>
                </div>
                <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    onClick={() => setActiveTab("users")}
                    className="gl-admin-btn-search"
                  >
                    <span>Manage User Accounts</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="gl-admin-table-card">
              <div className="gl-admin-table-header-bar">
                <div className="gl-admin-table-title-wrap">
                  <h2 className="gl-admin-table-heading">Recent Registered Users</h2>
                  <span className="gl-admin-user-count-pill">Live Database</span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab("users")}
                  className="gl-admin-link-btn"
                >
                  View All Users →
                </button>
              </div>

              <div className="gl-admin-table-wrap">
                <table className="gl-admin-table">
                  <thead>
                    <tr>
                      <th>User Name</th>
                      <th>Email Address</th>
                      <th>Role</th>
                      <th>Account Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {customerUsers.slice(0, 5).map((u) => (
                      <tr key={u._id}>
                        <td>
                          <div className="gl-admin-user-cell">
                            <div className="gl-admin-avatar">
                              {u.profileImage ? (
                                <img
                                  src={u.profileImage}
                                  alt={u.name}
                                  className="gl-admin-avatar-img"
                                />
                              ) : (
                                <span>{u.name ? u.name[0].toUpperCase() : "U"}</span>
                              )}
                            </div>
                            <span className="gl-admin-user-name">{u.name}</span>
                          </div>
                        </td>
                        <td className="gl-admin-email-cell">{u.email}</td>
                        <td>
                          <span className={`gl-admin-role-badge role-${u.role || "customer"}`}>
                            {u.role === "admin" ? "Admin" : "Customer"}
                          </span>
                        </td>
                        <td>
                          <span
                            className={`gl-admin-status-badge ${
                              u.isBlocked ? "status-blocked" : "status-active"
                            }`}
                          >
                            <span className="gl-status-dot" />
                            {u.isBlocked ? "Blocked" : "Active"}
                          </span>
                        </td>
                        <td>
                          {u.role === "admin" ? (
                            <span className="gl-admin-protected-text">Protected</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => promptToggleBlock(u)}
                              className={u.isBlocked ? "gl-admin-btn-unblock" : "gl-admin-btn-block"}
                              disabled={actionLoadingId === u._id}
                            >
                              {u.isBlocked ? "Unblock" : "Block"}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {activeTab === "users" && (
          <div>
            <div className="gl-admin-controls-card">
              <div className="gl-admin-controls-top">
                <form onSubmit={handleSearchSubmit} className="gl-admin-search-form">
                  <div className="gl-admin-search-wrapper">
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="gl-admin-search-icon"
                      aria-hidden="true"
                    >
                      <circle cx="11" cy="11" r="8" />
                      <line x1="21" y1="21" x2="16.65" y2="16.65" />
                    </svg>
                    <input
                      type="text"
                      placeholder="Search users by name or email..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="gl-admin-search-input"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={handleResetSearch}
                        className="gl-admin-clear-input-btn"
                        title="Clear search"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                  <button type="submit" className="gl-admin-btn-search">
                    <span>Search</span>
                  </button>
                </form>

                <div className="gl-admin-filter-tabs">
                  <button
                    type="button"
                    onClick={() => handleStatusChange("all")}
                    className={`gl-admin-tab-btn ${
                      query.status === "all" ? "active" : ""
                    }`}
                  >
                    All ({totalUsersCount || customerUsers.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStatusChange("active")}
                    className={`gl-admin-tab-btn ${
                      query.status === "active" ? "active" : ""
                    }`}
                  >
                    Active
                  </button>
                  <button
                    type="button"
                    onClick={() => handleStatusChange("blocked")}
                    className={`gl-admin-tab-btn ${
                      query.status === "blocked" ? "active" : ""
                    }`}
                    style={
                      query.status === "blocked"
                        ? { color: "#dc2626", fontWeight: 700 }
                        : {}
                    }
                  >
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      style={{
                        width: "12px",
                        height: "12px",
                        marginRight: "5px",
                        display: "inline-block",
                        verticalAlign: "middle",
                        stroke: "#dc2626",
                      }}
                      aria-hidden="true"
                    >
                      <polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2" />
                      <line x1="8" y1="12" x2="16" y2="12" />
                    </svg>
                    <span>Blocked</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="gl-admin-table-card">
              <div className="gl-admin-table-header-bar">
                <div className="gl-admin-table-title-wrap">
                  <h2 className="gl-admin-table-heading">User Directory</h2>
                  <span className="gl-admin-user-count-pill">
                    {customerUsers.length} Customers Listed
                  </span>
                </div>
                <div className="gl-admin-total-indicator">
                  Page <strong>{currentPage}</strong> of <strong>{totalPages}</strong>
                </div>
              </div>

              {loading ? (
                <div className="gl-admin-loading-state">
                  <div className="gl-admin-spinner" />
                  <p className="gl-admin-loading-text">Loading user records...</p>
                </div>
              ) : customerUsers.length === 0 ? (
                <div className="gl-admin-empty-state">
                  <div className="gl-admin-empty-icon">
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <circle cx="11" cy="11" r="8" />
                      <line x1="21" y1="21" x2="16.65" y2="16.65" />
                    </svg>
                  </div>
                  <h3 className="gl-admin-empty-title">No users found</h3>
                  <p className="gl-admin-empty-desc">
                    No registered user matched your search criteria. Try a different query or reset filters.
                  </p>
                  <button
                    type="button"
                    onClick={handleResetSearch}
                    className="gl-admin-btn-reset"
                  >
                    Reset Search
                  </button>
                </div>
              ) : (
                <div className="gl-admin-table-wrap">
                  <table className="gl-admin-table">
                    <thead>
                      <tr>
                        <th>User Name</th>
                        <th>Email Address</th>
                        <th>Role</th>
                        <th>Account Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {customerUsers.map((u) => (
                        <tr key={u._id || u.id}>
                          <td style={{ fontWeight: 600 }}>{u.name}</td>
                          <td style={{ color: "#4f695b" }}>{u.email}</td>
                          <td>
                            <span
                              className="gl-admin-user-count-pill"
                              style={{
                                background: u.role === "admin" ? "#16533c" : "#eef6f1",
                                color: u.role === "admin" ? "#ffffff" : "#215e41",
                              }}
                            >
                              {u.role === "admin" ? "Admin" : "Customer"}
                            </span>
                          </td>
                          <td>
                            {u.isBlocked ? (
                              <span
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "6px",
                                  padding: "5px 12px",
                                  borderRadius: "999px",
                                  fontSize: "12px",
                                  fontWeight: 700,
                                  background: "#fee2e2",
                                  border: "1px solid #fca5a5",
                                  color: "#b91c1c",
                                  boxShadow: "0 2px 8px rgba(220, 38, 38, 0.12)",
                                }}
                              >
                                <svg
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="2.5"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  style={{
                                    width: "13px",
                                    height: "13px",
                                    stroke: "#dc2626",
                                    flexShrink: 0,
                                  }}
                                  aria-hidden="true"
                                >
                                  <polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2" />
                                  <line x1="8" y1="12" x2="16" y2="12" />
                                </svg>
                                <span>Blocked</span>
                              </span>
                            ) : (
                              <span
                                style={{
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "6px",
                                  padding: "5px 12px",
                                  borderRadius: "999px",
                                  fontSize: "12px",
                                  fontWeight: 700,
                                  background: "#daf5e5",
                                  border: "1px solid #a3e6be",
                                  color: "#0f593b",
                                }}
                              >
                                <span
                                  style={{
                                    width: "6px",
                                    height: "6px",
                                    borderRadius: "50%",
                                    backgroundColor: "#22c55e",
                                    boxShadow: "0 0 6px #22c55e",
                                  }}
                                />
                                <span>Active</span>
                              </span>
                            )}
                          </td>
                          <td>
                            {u.role === "admin" ? (
                              <span style={{ fontSize: "12px", color: "#8a9e93" }}>
                                Protected Admin
                              </span>
                            ) : (
                              <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                                <button
                                  type="button"
                                  disabled={actionLoadingId === (u._id || u.id)}
                                  onClick={() => promptToggleBlock(u)}
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: "6px",
                                    padding: "6px 12px",
                                    borderRadius: "8px",
                                    fontSize: "12px",
                                    fontWeight: 600,
                                    cursor: "pointer",
                                    border: "1px solid",
                                    background: u.isBlocked ? "#ecfdf5" : "#fff5f5",
                                    borderColor: u.isBlocked ? "#a7f3d0" : "#fca5a5",
                                    color: u.isBlocked ? "#065f46" : "#dc2626",
                                    transition: "all 0.15s ease",
                                  }}
                                >
                                  <svg
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2.4"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    style={{ width: "12px", height: "12px" }}
                                    aria-hidden="true"
                                  >
                                    {u.isBlocked ? (
                                      <polyline points="20 6 9 17 4 12" />
                                    ) : (
                                      <>
                                        <polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2" />
                                        <line x1="8" y1="12" x2="16" y2="12" />
                                      </>
                                    )}
                                  </svg>
                                  <span>
                                    {actionLoadingId === (u._id || u.id)
                                      ? "Updating..."
                                      : u.isBlocked
                                      ? "Unblock"
                                      : "Block"}
                                  </span>
                                </button>

                                <button
                                  type="button"
                                  disabled={actionLoadingId === (u._id || u.id)}
                                  onClick={() => promptDeleteUser(u)}
                                  style={{
                                    padding: "6px 12px",
                                    borderRadius: "8px",
                                    fontSize: "12px",
                                    fontWeight: 600,
                                    cursor: "pointer",
                                    border: "1px solid #fee2e2",
                                    background: "#fff5f5",
                                    color: "#dc2626",
                                    transition: "all 0.15s ease",
                                  }}
                                  title="Delete User Account"
                                >
                                  {actionLoadingId === (u._id || u.id)
                                    ? "Deleting..."
                                    : "Delete"}
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {totalPages > 1 && (
                <div className="gl-admin-pagination-bar">
                  <button
                    type="button"
                    disabled={currentPage <= 1 || loading}
                    onClick={() => setQuery((q) => ({ ...q, page: q.page - 1 }))}
                    className="gl-admin-page-btn"
                  >
                    ← Previous
                  </button>
                  <span className="gl-admin-total-indicator">
                    Page <strong>{currentPage}</strong> of <strong>{totalPages}</strong>
                  </span>
                  <button
                    type="button"
                    disabled={currentPage >= totalPages || loading}
                    onClick={() => setQuery((q) => ({ ...q, page: q.page + 1 }))}
                    className="gl-admin-page-btn"
                  >
                    Next →
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === "categories" && (
          <AdminCategories token={token} />
        )}

        {activeTab === "products" && (
          <AdminProducts token={token} />
        )}

        {activeTab === "orders" && (
          <AdminOrders token={token} />
        )}

      </main>
      </div>

      <Modal
        isOpen={Boolean(confirmDialog)}
        onClose={handleConfirmDeny}
        title={confirmDialog?.title}
        subtitle={confirmDialog?.subtitle}
        type={confirmDialog?.isDanger ? "danger" : "safe"}
        confirmText={confirmDialog?.agreeText || "Agree"}
        cancelText={confirmDialog?.denyText || "Cancel"}
        onConfirm={handleConfirmAgree}
      >
        {confirmDialog?.user && (
          <div>
            <div
              className="gl-modal-user-card"
              style={{ marginBottom: "14px" }}
            >
              <div className="gl-modal-user-avatar">
                {confirmDialog.user.name
                  ? confirmDialog.user.name.trim()[0].toUpperCase()
                  : "U"}
              </div>
              <div className="gl-modal-user-info">
                <span className="gl-modal-user-name">
                  {confirmDialog.user.name}
                </span>
                <span className="gl-modal-user-email">
                  {confirmDialog.user.email}
                </span>
              </div>
              <span
                className={`gl-modal-user-status ${
                  confirmDialog.user.isBlocked ? "is-blocked" : "is-active"
                }`}
              >
                {confirmDialog.user.isBlocked
                  ? "Currently Blocked"
                  : "Active Member"}
              </span>
            </div>
            <p className="gl-modal-desc" style={{ margin: 0 }}>
              {confirmDialog.description}
            </p>
          </div>
        )}
      </Modal>

      {showWelcomeNotification && (
        <div
          className="gl-admin-welcome-notif"
          role="status"
          aria-live="polite"
        >
          <div className="gl-admin-welcome-notif-icon" aria-hidden="true">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
              <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
            </svg>
          </div>

          <div className="gl-admin-welcome-notif-text">
            <span className="gl-admin-welcome-notif-title">
              Welcome back, {adminWelcomeName || adminUser?.name || "Administrator"}!
            </span>
            <span className="gl-admin-welcome-notif-sub">
              Admin Sanctuary Console active
            </span>
          </div>

          <button
            type="button"
            className="gl-admin-welcome-notif-close"
            onClick={() => setShowWelcomeNotification(false)}
            aria-label="Dismiss notification"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
      )}
    </div>
  );
}
