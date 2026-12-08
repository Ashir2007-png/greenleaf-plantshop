import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import "./AdminUsers.css";
import "../../components/admin/AdminCatalog.css";
import "../../components/admin/AdminOrders.css";
import GreenLeafLogo from "../../components/common/GreenLeafLogo.jsx";
import Modal from "../../components/common/Modal.jsx";
import SignOutModal from "../../components/common/SignOutModal.jsx";
import { formatINR, formatOrderDate, getStatusTone } from "../../utils/orders.js";
import useDebouncedSearch from "../../hooks/useDebouncedSearch.js";
import { ADMIN_DASHBOARD_API, ADMIN_ORDERS_API, ADMIN_USERS_API, AUTH_API } from "../../config/api.js";
import { cachedFetch } from "../../utils/cachedFetch.js";
import { subscribeToAdminOrderEvents } from "../../utils/orderUpdates.js";
import { performSignOutCleanup } from "../../utils/signOut.js";
import {
  clearAuthStorage,
  getAuthToken,
  getStoredUser,
} from "../../utils/auth.js";

const AdminCategories = lazy(() => import("../../components/admin/AdminCategories.jsx"));
const AdminProducts = lazy(() => import("../../components/admin/AdminProducts.jsx"));
const AdminOrders = lazy(() => import("../../components/admin/AdminOrders.jsx"));
const AdminCoupons = lazy(() => import("../../components/admin/AdminCoupons.jsx"));
const AdminOffers = lazy(() => import("../../components/admin/AdminOffers.jsx"));
const AdminReviews = lazy(() => import("../../components/admin/AdminReviews.jsx"));
const AdminAnalytics = lazy(() => import("../../components/admin/AdminAnalytics.jsx"));

function getPaymentBadgeClass(paymentStatus) {
  const normalized = String(paymentStatus || "unpaid").toLowerCase();
  if (normalized === "paid" || normalized === "captured") return "gl-pay-paid";
  if (normalized === "refunded") return "gl-pay-refunded";
  if (normalized === "failed" || normalized === "void") return "gl-pay-failed";
  return "gl-pay-unpaid";
}

const ORDER_NOTIFICATIONS_URL = `${ADMIN_ORDERS_API}/notifications`;
const CURRENT_YEAR = new Date().getFullYear();

function mergeOrderNotifications(current, incoming) {
  const byId = new Map(current.map((item) => [item.id, item]));
  for (const notification of incoming) {
    const read = notification.read || Boolean(byId.get(notification.id)?.read);
    byId.set(notification.id, { ...notification, read });
  }
  return Array.from(byId.values())
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
    .slice(0, 25);
}

function readAdminWelcomeName() {
  if (typeof window === "undefined") return null;
  const justLoggedIn = sessionStorage.getItem("greenleafJustLoggedIn") === "true";
  const urlParams = new URLSearchParams(window.location.search);
  const welcomeParam = urlParams.get("welcome") === "true";
  if (!justLoggedIn && !welcomeParam) return null;

  let name = sessionStorage.getItem("greenleafWelcomeUser") || "";
  if (!name) {
    try {
      const saved =
        localStorage.getItem("greenleafUser") || sessionStorage.getItem("greenleafUser");
      if (saved) {
        name = JSON.parse(saved)?.name || "";
      }
    } catch {
      name = "";
    }
  }
  return name.trim();
}

export default function AdminDashboard({ initialTab = "dashboard" }) {
  const [syncedInitialTab, setSyncedInitialTab] = useState(initialTab);
  const [activeTab, setActiveTab] = useState(initialTab);
  if (syncedInitialTab !== initialTab) {
    setSyncedInitialTab(initialTab);
    setActiveTab(initialTab);
  }
  const [users, setUsers] = useState([]);
  const [totalUsersCount, setTotalUsersCount] = useState(0);
  const [userStats, setUserStats] = useState({
    totalCustomers: 0,
    activeCustomers: 0,
    blockedCustomers: 0,
  });
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [query, setQuery] = useState({ page: 1, search: "", status: "all", refreshKey: 0 });
  const {
    value: searchQuery,
    update: setSearchQuery,
    cancel: cancelSearch,
  } = useDebouncedSearch((search) => {
    setQuery((current) => current.search === search ? current : { ...current, page: 1, search });
  });
  const [tabRefreshKey, setTabRefreshKey] = useState(0);
  const [dashboardData, setDashboardData] = useState(null);
  const [dashboardLoading, setDashboardLoading] = useState(true);
  const [dashboardError, setDashboardError] = useState("");
  const [showProfitDetails, setShowProfitDetails] = useState(false);
  const [loading, setLoading] = useState(false);
  const [usersError, setUsersError] = useState("");
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [message, setMessage] = useState("");
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [signOutOpen, setSignOutOpen] = useState(false);
  const [signOutBusy, setSignOutBusy] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const [selectedUserDetails, setSelectedUserDetails] = useState(null);
  const [userDetailsLoading, setUserDetailsLoading] = useState(false);
  const [userDetailsError, setUserDetailsError] = useState("");
  const [adminWelcomePreference, setAdminWelcomePreference] = useState(readAdminWelcomeName);
  const showWelcomeNotification = adminWelcomePreference !== null;
  const adminWelcomeName = adminWelcomePreference || "";
  const setShowWelcomeNotification = useCallback((visible) => {
    if (!visible) setAdminWelcomePreference(null);
  }, []);
  const [adminUser, setAdminUser] = useState(() => getStoredUser());
  const [failedAdminAvatar, setFailedAdminAvatar] = useState("");
  const [orderNotifications, setOrderNotifications] = useState([]);
  const [liveOrderPopups, setLiveOrderPopups] = useState([]);
  const [notifMenuOpen, setNotifMenuOpen] = useState(false);
  const [focusOrderId, setFocusOrderId] = useState(() => {
    if (typeof window === "undefined") return "";
    return new URLSearchParams(window.location.search).get("orderId") || "";
  });
  const [ordersLiveRefreshKey, setOrdersLiveRefreshKey] = useState(0);
  const messageTimerRef = useRef(null);
  const popupTimersRef = useRef(new Map());
  const notifWrapRef = useRef(null);
  const usersRequestRef = useRef(0);
  const dashboardRequestRef = useRef(0);

  const token = typeof window !== "undefined" ? getAuthToken() : null;

  const dismissLivePopup = useCallback((popupId) => {
    const existingTimer = popupTimersRef.current.get(popupId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      popupTimersRef.current.delete(popupId);
    }
    setLiveOrderPopups((prev) => prev.filter((item) => item.id !== popupId));
  }, []);

  const markNotificationsRead = useCallback(async (ids) => {
    if (!ids.length) return;
    try {
      const response = await fetch(`${ORDER_NOTIFICATIONS_URL}/read`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      if (!response.ok) throw new Error("Could not mark order notifications as read");
      const markedIds = new Set(ids);
      setOrderNotifications((current) =>
        current.map((item) => markedIds.has(item.id) ? { ...item, read: true } : item)
      );
    } catch {
      setMessage("Could not mark order notifications as read. Please try again.");
    }
  }, [token]);

  const handleOpenNotifOrder = useCallback(
    (notif) => {
      if (!notif) return;
      if (!notif.read) void markNotificationsRead([notif.id]);
      dismissLivePopup(notif.id);
      setNotifMenuOpen(false);
      if (notif.orderId) {
        setFocusOrderId(notif.orderId);
      }
      if (activeTab !== "orders") {
        window.history.pushState(null, "", "/admin/orders");
        setActiveTab("orders");
      }
    },
    [activeTab, dismissLivePopup, markNotificationsRead]
  );

  const handleFocusOrderHandled = useCallback(() => {
    setFocusOrderId("");
  }, []);

  useEffect(() => {
    const timers = popupTimersRef.current;
    return () => {
      if (messageTimerRef.current) clearTimeout(messageTimerRef.current);
      timers.forEach((timerId) => clearTimeout(timerId));
      timers.clear();
    };
  }, []);

  useEffect(() => {
    if (!notifMenuOpen) return;
    function onDocClick(event) {
      if (notifWrapRef.current && !notifWrapRef.current.contains(event.target)) {
        setNotifMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [notifMenuOpen]);

  useEffect(() => {
    if (!token) return;
    let role = getStoredUser()?.role;
    if (!role) {
      try {
        role = JSON.parse(atob(token.split(".")[1])).role;
      } catch {
        role = null;
      }
    }
    if (role && role !== "admin") return;

    const request = new AbortController();
    async function loadNotifications() {
      try {
        const response = await fetch(ORDER_NOTIFICATIONS_URL, {
          headers: { Authorization: `Bearer ${token}` },
          signal: request.signal,
        });
        if (!response.ok) return;
        const { notifications } = await response.json();
        if (!request.signal.aborted && Array.isArray(notifications)) {
          setOrderNotifications((prev) => mergeOrderNotifications(prev, notifications));
        }
      } catch {
        // Reconnecting to the stream retries loading notification history.
      }
    }

    void loadNotifications();
    const unsubscribe = subscribeToAdminOrderEvents({
      url: `${ADMIN_ORDERS_API}/events`,
      getToken: () => getAuthToken(),
      onConnect: loadNotifications,
      onEvent: (eventData) => {
        if (!eventData?.type || !eventData.id) return;
        const entry = eventData;
        setOrderNotifications((prev) => mergeOrderNotifications(prev, [entry]));
        setLiveOrderPopups((prev) => [entry, ...prev].slice(0, 3));
        setOrdersLiveRefreshKey((prev) => prev + 1);

        const timerId = setTimeout(() => {
          popupTimersRef.current.delete(entry.id);
          setLiveOrderPopups((prev) => prev.filter((item) => item.id !== entry.id));
        }, 9000);
        popupTimersRef.current.set(entry.id, timerId);
      },
      onReconnect: () => {
        setOrdersLiveRefreshKey((prev) => prev + 1);
      },
    });

    return () => {
      request.abort();
      unsubscribe();
    };
  }, [token]);

  useEffect(() => {
    if (!showWelcomeNotification) return;
    sessionStorage.removeItem("greenleafJustLoggedIn");
    sessionStorage.removeItem("greenleafWelcomeUser");
  }, [showWelcomeNotification]);

  useEffect(() => {
    function handlePopState() {
      const path = window.location.pathname.replace(/\/+$/, "") || "/";
      const tabs = ["users", "categories", "products", "orders", "coupons", "offers", "reviews", "analytics"];
      const tab = path === "/admin" ? "dashboard" : path.slice("/admin/".length);
      if (path === "/admin" || (path.startsWith("/admin/") && tabs.includes(tab))) {
        setActiveTab(tab);
      }
    }

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  function navigateToTab(tab) {
    if (tab === activeTab) return;
    const path = tab === "dashboard" ? "/admin" : `/admin/${tab}`;
    window.history.pushState(null, "", path);
    setActiveTab(tab);
  }

  useEffect(() => {
    if (!showWelcomeNotification) return;
    const timer = setTimeout(() => {
      setAdminWelcomePreference(null);
    }, 5000);
    return () => clearTimeout(timer);
  }, [showWelcomeNotification]);

  useEffect(() => {
    if (!token) return;
    let active = true;
    async function loadAdminProfile() {
      try {
        const response = await cachedFetch(
          `${AUTH_API}/me`,
          {
            headers: { Authorization: `Bearer ${token}` },
          },
          15000
        );
        if (!response.ok || !active) return;
        const data = await response.json();
        if (active && data.user) {
          setAdminUser(data.user);
          if (data.user.name) {
            setAdminWelcomePreference((prev) => (prev !== null ? data.user.name.trim() : null));
          }
        }
      } catch {
      }
    }
    loadAdminProfile();
    return () => {
      active = false;
    };
  }, [token]);

  useEffect(() => {
    if (!token || activeTab !== "dashboard") return;

    let isMounted = true;
    const controller = new AbortController();
    const requestId = ++dashboardRequestRef.current;

    async function loadDashboard() {
      setDashboardLoading(true);
      setDashboardError("");
      try {
        const response = await fetch(ADMIN_DASHBOARD_API, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (response.status === 401 || response.status === 403) {
          clearAuthStorage();
          window.location.replace("/login");
          return;
        }
        const data = await response.json().catch(() => ({}));
        if (!isMounted || requestId !== dashboardRequestRef.current) return;
        if (!response.ok) {
          throw new Error(data.message || "Could not load dashboard summary.");
        }
        setDashboardData(data);
      } catch (err) {
        if (err?.name === "AbortError" || !isMounted || requestId !== dashboardRequestRef.current) {
          return;
        }
        setDashboardError(err.message || "Connection error loading dashboard summary.");
      } finally {
        if (isMounted && requestId === dashboardRequestRef.current) {
          setDashboardLoading(false);
        }
      }
    }

    loadDashboard();
    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [token, activeTab, tabRefreshKey, ordersLiveRefreshKey, query.refreshKey]);

  useEffect(() => {
    if (!token) {
      window.location.replace("/login");
      return;
    }

    let role = null;
    try {
      role = getStoredUser()?.role;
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

    if (activeTab !== "users") return;

    let isMounted = true;
    const controller = new AbortController();
    const requestId = ++usersRequestRef.current;

    async function loadData() {
      setLoading(true);
      setUsersError("");
      try {
        const params = new URLSearchParams({
          page: String(query.page),
          search: query.search.trim(),
          status: query.status,
        });

        const response = await fetch(`${ADMIN_USERS_API}?${params}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });

        if (response.status === 401 || response.status === 403) {
          clearAuthStorage();
          window.location.replace("/login");
          return;
        }

        const data = await response.json().catch(() => ({}));
        if (isMounted && requestId === usersRequestRef.current) {
          if (response.ok && Array.isArray(data.users)) {
            setUsers(data.users);
            setTotalUsersCount(data.totalUsers ?? data.users.length);
            if (data.stats) {
              setUserStats({
                totalCustomers: data.stats.totalCustomers ?? (data.totalUsers || 0),
                activeCustomers: data.stats.activeCustomers ?? 0,
                blockedCustomers: data.stats.blockedCustomers ?? 0,
              });
            }
            setCurrentPage(data.currentPage || 1);
            setTotalPages(data.totalPages || 1);
          } else {
            setUsers([]);
            setTotalUsersCount(0);
            setUsersError(data.message || "Could not load users from database.");
          }
        }
      } catch (err) {
        if (err?.name === "AbortError") return;
        if (isMounted && requestId === usersRequestRef.current) {
          setUsers([]);
          setTotalUsersCount(0);
          setUsersError("Connection error loading users from database.");
        }
      } finally {
        if (isMounted && requestId === usersRequestRef.current) {
          setLoading(false);
        }
      }
    }

    loadData();

    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [token, activeTab, query]);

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
      const response = await fetch(`${ADMIN_USERS_API}/${targetId}/block`, {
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
        setSelectedUserDetails((prev) =>
          prev && (prev.user?._id || prev.user?.id) === targetId
            ? { ...prev, user: { ...prev.user, isBlocked: !user.isBlocked } }
            : prev
        );
        setMessage(data.message || "User status updated successfully.");
      } else {
        setMessage(data.message || "Failed to update user status.");
      }
    } catch {
      setMessage("Connection error. Could not update user.");
    } finally {
      setActionLoadingId(null);
      if (messageTimerRef.current) clearTimeout(messageTimerRef.current);
      messageTimerRef.current = setTimeout(() => setMessage(""), 3000);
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
      const response = await fetch(`${ADMIN_USERS_API}/${targetId}`, {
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
      if (messageTimerRef.current) clearTimeout(messageTimerRef.current);
      messageTimerRef.current = setTimeout(() => setMessage(""), 3000);
    }
  }

  function handleSearchSubmit(e) {
    e.preventDefault();
    cancelSearch();
    setQuery((q) => ({ ...q, page: 1, search: searchQuery.trim() }));
  }

  function handleResetSearch() {
    setSearchQuery("");
    setQuery((q) => ({ ...q, page: 1, search: "" }));
  }

  function handleStatusChange(status) {
    setQuery((q) => ({ ...q, page: 1, status }));
  }

  function handleRefresh() {
    if (activeTab === "dashboard" || activeTab === "users") {
      setQuery((q) => ({ ...q, refreshKey: q.refreshKey + 1 }));
    } else {
      setTabRefreshKey((k) => k + 1);
    }
  }

  async function handleOpenUserDetails(userId) {
    if (!token || !userId) return;
    setUserDetailsLoading(true);
    setUserDetailsError("");
    setSelectedUserDetails(null);
    try {
      const res = await fetch(`${ADMIN_USERS_API}/${userId}`, {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || "Failed to load user details");
      }
      setSelectedUserDetails(data);
    } catch (err) {
      setUserDetailsError(err.message || "Failed to load user details");
    } finally {
      setUserDetailsLoading(false);
    }
  }

  function handleSignOut() {
    setSignOutError("");
    setSignOutOpen(true);
  }

  function handleConfirmSignOut() {
    if (signOutBusy) return;
    setSignOutBusy(true);
    setSignOutError("");
    try {
      performSignOutCleanup({ redirectTo: "/login" });
    } catch {
      setSignOutError("Could not complete sign out. Please try again.");
      setSignOutBusy(false);
    }
  }

  function openRecentOrderDetails(orderId) {
    if (!orderId) return;
    setFocusOrderId(String(orderId));
    window.history.pushState(null, "", `/admin/orders?orderId=${encodeURIComponent(orderId)}`);
    setActiveTab("orders");
  }

  const customerUsers = users.filter((u) => u.role !== "admin");
  const totalCustomersMetric = userStats.totalCustomers || totalUsersCount || customerUsers.length;
  const activeUsersCount = userStats.activeCustomers ?? customerUsers.filter((u) => !u.isBlocked).length;
  const blockedUsersCount = userStats.blockedCustomers ?? customerUsers.filter((u) => u.isBlocked).length;

  const unreadOrderNotifCount = orderNotifications.filter((n) => !n.read).length;

  function formatNotifTitle(notif) {
    if (notif?.type === "return_requested") return "Return Requested";
    if (notif?.type === "order_cancelled") return "Order Cancelled";
    return "New Order Placed";
  }

  function formatNotifSummary(notif) {
    const who = notif?.customerName || "A customer";
    const orderRef = notif?.orderNumber ? `#${notif.orderNumber}` : "an order";
    if (notif?.type === "return_requested") {
      const refundText = notif?.refundAmount > 0 ? ` · ${formatINR(notif.refundAmount)}` : "";
      return `${who} requested return on ${orderRef}${refundText}`;
    }
    if (notif?.type === "order_cancelled") {
      return `${who} cancelled ${orderRef} · ${formatINR(notif?.total || 0)}`;
    }
    return `${who} placed ${orderRef} · ${formatINR(notif?.total || 0)}`;
  }

  return (
    <div className="gl-admin-page gl-admin-layout-sidebar">
      <aside className="gl-admin-sidebar">
        <div className="gl-admin-sidebar-top">
          <a
            href="/admin"
            onClick={(e) => {
              e.preventDefault();
              navigateToTab("dashboard");
            }}
            className="gl-admin-brand"
            style={{ gap: "8px" }}
          >
            <GreenLeafLogo variant="dark" className="gl-admin-logo-img" />
            <span className="gl-admin-badge-pill">Admin</span>
          </a>
          <span className="gl-admin-sidebar-sub">Sanctuary Control</span>
        </div>

        <div className="gl-admin-sidebar-section-title">Navigation</div>
        <nav className="gl-admin-sidebar-nav" aria-label="Admin navigation">
          <button
            type="button"
            onClick={() => navigateToTab("dashboard")}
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
            onClick={() => navigateToTab("users")}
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
              {totalCustomersMetric}
            </span>
          </button>

          <button
            type="button"
            onClick={() => navigateToTab("categories")}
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
            onClick={() => navigateToTab("products")}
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
            onClick={() => navigateToTab("orders")}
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
            {unreadOrderNotifCount > 0 && (
              <span className="gl-admin-sidebar-count-pill gl-admin-sidebar-notif-pill">
                {unreadOrderNotifCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => navigateToTab("coupons")}
            className={`gl-admin-sidebar-item ${
              activeTab === "coupons" ? "active" : ""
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
              <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
              <line x1="7" y1="7" x2="7.01" y2="7" />
            </svg>
            <span>Coupons</span>
          </button>

          <button
            type="button"
            onClick={() => navigateToTab("offers")}
            className={`gl-admin-sidebar-item ${
              activeTab === "offers" ? "active" : ""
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
              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
            </svg>
            <span>Offers</span>
          </button>

          <button
            type="button"
            onClick={() => navigateToTab("reviews")}
            className={`gl-admin-sidebar-item ${
              activeTab === "reviews" ? "active" : ""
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
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
            <span>Reviews</span>
          </button>

          <button
            type="button"
            onClick={() => navigateToTab("analytics")}
            className={`gl-admin-sidebar-item ${
              activeTab === "analytics" ? "active" : ""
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
              <line x1="18" y1="20" x2="18" y2="10" />
              <line x1="12" y1="20" x2="12" y2="4" />
              <line x1="6" y1="20" x2="6" y2="14" />
            </svg>
            <span>Sales Analytics</span>
          </button>
        </nav>

        <div className="gl-admin-sidebar-section-title">Quick Links</div>
        <nav className="gl-admin-sidebar-nav" aria-label="Admin quick links">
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
              {adminUser?.profileImage && failedAdminAvatar !== adminUser.profileImage ? (
                <img
                  src={adminUser.profileImage}
                  alt={adminUser.name || "Admin"}
                  className="gl-admin-sidebar-avatar-img"
                  onError={() => setFailedAdminAvatar(adminUser.profileImage)}
                />
              ) : (
                <span>
                  {(adminUser?.name || "Admin").trim().slice(0, 1).toUpperCase()}
                </span>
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
                    : activeTab === "coupons"
                    ? "Coupons & Discounts"
                    : activeTab === "offers"
                    ? "Promotional Offers"
                    : activeTab === "reviews"
                    ? "Reviews & Ratings"
                    : activeTab === "analytics"
                    ? "Sales Analytics"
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
                  : activeTab === "coupons"
                  ? "Coupons & Discounts"
                  : activeTab === "offers"
                  ? "Promotional Offers"
                  : activeTab === "reviews"
                  ? "Ratings & Review Moderation"
                  : activeTab === "analytics"
                  ? "Sales Analytics & Reports"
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
                  : activeTab === "coupons"
                  ? "Manage promotional coupon codes, discounts, usage limits, and validity periods."
                  : activeTab === "offers"
                  ? "Launch and curate plant-specific or category-wide promotional sales."
                  : activeTab === "reviews"
                  ? "Monitor customer product ratings, hide inappropriate feedback with reasons, and remove abusive reviews."
                  : activeTab === "analytics"
                  ? "Track Gross Sales, Net Sales, Net Profit, GST, returns, top products, and export PDF/Excel reports."
                  : "Overview of customer accounts, security status, and operational metrics."}
              </p>
            </div>

            <div className="gl-admin-header-actions">
              <div className="gl-admin-notif-bell-wrap" ref={notifWrapRef}>
                <button
                  type="button"
                  onClick={() => setNotifMenuOpen((prev) => !prev)}
                  className="gl-admin-notif-bell-btn"
                  aria-label="Live order notifications"
                  aria-expanded={notifMenuOpen}
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                    <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                  </svg>
                  {unreadOrderNotifCount > 0 && (
                    <span className="gl-admin-notif-bell-badge">
                      {unreadOrderNotifCount > 9 ? "9+" : unreadOrderNotifCount}
                    </span>
                  )}
                </button>

                {notifMenuOpen && (
                  <div className="gl-admin-notif-popover" role="region" aria-label="Order notifications">
                    <div className="gl-admin-notif-popover-head">
                      <strong>Live Order Alerts</strong>
                      {unreadOrderNotifCount > 0 && (
                        <button
                          type="button"
                          className="gl-admin-notif-mark-btn"
                          onClick={() => markNotificationsRead(
                            orderNotifications.filter((item) => !item.read).map((item) => item.id)
                          )}
                        >
                          Mark all read
                        </button>
                      )}
                    </div>

                    {orderNotifications.length === 0 ? (
                      <div className="gl-admin-notif-empty">
                        New customer orders and return requests will pop up here live.
                      </div>
                    ) : (
                      <div className="gl-admin-notif-list">
                        {orderNotifications.map((notif) => (
                          <button
                            key={notif.id}
                            type="button"
                            className={`gl-admin-notif-row ${notif.read ? "" : "unread"}`}
                            onClick={() => handleOpenNotifOrder(notif)}
                          >
                            <span
                              className={`gl-admin-notif-dot ${
                                notif.type === "return_requested"
                                  ? "is-return"
                                  : notif.type === "order_cancelled"
                                  ? "is-cancel"
                                  : "is-order"
                              }`}
                            />
                            <div className="gl-admin-notif-row-body">
                              <div className="gl-admin-notif-row-title">{formatNotifTitle(notif)}</div>
                              <div className="gl-admin-notif-row-desc">{formatNotifSummary(notif)}</div>
                              {notif.reason && (
                                <div className="gl-admin-notif-row-reason">Reason: {notif.reason}</div>
                              )}
                              <div className="gl-admin-notif-row-time">
                                {formatOrderDate(notif.createdAt, true)}
                              </div>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={handleRefresh}
                className="gl-admin-btn-refresh"
                disabled={activeTab === "dashboard" ? dashboardLoading : activeTab === "users" ? loading : false}
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={(activeTab === "dashboard" ? dashboardLoading : activeTab === "users" ? loading : false) ? "gl-admin-spin-icon" : ""}
                  aria-hidden="true"
                >
                  <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                  <path d="M3 3v5h5" />
                  <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
                  <path d="M16 21h5v-5" />
                </svg>
                <span>{(activeTab === "dashboard" ? dashboardLoading : activeTab === "users" ? loading : false) ? "Refreshing..." : "Refresh"}</span>
              </button>
            </div>
          </div>

          {activeTab === "dashboard" && (() => {
            const cards = dashboardData?.cards;
            const totalOrdersCard = cards?.totalOrders;
            const totalProductsCard = cards?.totalProducts;
            const usersCard = cards?.users;
            const netProfitCard = cards?.netProfit;
            return (
              <>
                <div className="gl-admin-metric-grid" aria-label="Dashboard summary cards">
                  <div className="gl-admin-metric-card">
                    <div className="gl-admin-metric-top">
                      <span className="gl-admin-metric-label">Total Orders</span>
                      <div className="gl-admin-metric-icon gl-icon-active">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
                          <line x1="3" y1="6" x2="21" y2="6" />
                          <path d="M16 10a4 4 0 0 1-8 0" />
                        </svg>
                      </div>
                    </div>
                    <div className="gl-admin-metric-val">
                      {dashboardLoading && !dashboardData ? "..." : totalOrdersCard?.value ?? 0}
                    </div>
                    <div className="gl-admin-metric-foot">
                      <span className="gl-admin-metric-sub">
                        {totalOrdersCard
                          ? `${totalOrdersCard.recognizedOrders} active · ${totalOrdersCard.cancelledOrders} cancelled`
                          : "All customer orders"}
                      </span>
                      <button
                        type="button"
                        className="gl-admin-metric-action"
                        onClick={() => navigateToTab("orders")}
                      >
                        Orders →
                      </button>
                    </div>
                  </div>

                  <div className="gl-admin-metric-card">
                    <div className="gl-admin-metric-top">
                      <span className="gl-admin-metric-label">Total Products</span>
                      <div className="gl-admin-metric-icon gl-icon-catalog">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                        </svg>
                      </div>
                    </div>
                    <div className="gl-admin-metric-val">
                      {dashboardLoading && !dashboardData ? "..." : totalProductsCard?.value ?? 0}
                    </div>
                    <div className="gl-admin-metric-foot">
                      <span className="gl-admin-metric-sub">
                        {totalProductsCard
                          ? `${totalProductsCard.publishedProducts} published · ${totalProductsCard.outOfStockProducts} out of stock`
                          : "Active catalog items"}
                      </span>
                      <button
                        type="button"
                        className="gl-admin-metric-action"
                        onClick={() => navigateToTab("products")}
                      >
                        Catalog →
                      </button>
                    </div>
                  </div>

                  <div className="gl-admin-metric-card gl-admin-netprofit-card">
                    <div className="gl-admin-metric-top">
                      <span className="gl-admin-metric-label">Net Profit</span>
                      <div className={`gl-admin-metric-icon ${netProfitCard?.available ? "gl-icon-active" : "gl-icon-warn"}`}>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
                          <polyline points="17 6 23 6 23 12" />
                        </svg>
                      </div>
                    </div>
                    <div className={`gl-admin-metric-val ${netProfitCard?.available ? "" : "gl-admin-netprofit-na"}`}>
                      {dashboardLoading && !dashboardData
                        ? "..."
                        : netProfitCard?.available && netProfitCard?.value != null
                          ? formatINR(netProfitCard.value)
                          : "Unavailable"}
                    </div>
                    <div className="gl-admin-metric-foot">
                      {!netProfitCard?.available ? (
                        <span className="gl-admin-unavailable-pill">Records incomplete</span>
                      ) : (
                        <span className="gl-admin-metric-sub">Through {netProfitCard.endDate}</span>
                      )}
                      <button
                        type="button"
                        className="gl-admin-netprofit-why-btn"
                        onClick={() => setShowProfitDetails((prev) => !prev)}
                        aria-expanded={showProfitDetails}
                      >
                        {showProfitDetails ? "Hide calculation details" : "View calculation details"}
                      </button>
                    </div>
                  </div>

                  <div className="gl-admin-metric-card">
                    <div className="gl-admin-metric-top">
                      <span className="gl-admin-metric-label">Users</span>
                      <div className="gl-admin-metric-icon gl-icon-users">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                          <circle cx="9" cy="7" r="4" />
                        </svg>
                      </div>
                    </div>
                    <div className="gl-admin-metric-val">
                      {dashboardLoading && !dashboardData ? "..." : usersCard?.value ?? 0}
                    </div>
                    <div className="gl-admin-metric-foot">
                      <span className="gl-admin-metric-sub">
                        {usersCard
                          ? `${usersCard.activeUsers} active · ${usersCard.blockedUsers} blocked`
                          : "Registered customers"}
                      </span>
                      <button
                        type="button"
                        className="gl-admin-metric-action"
                        onClick={() => navigateToTab("users")}
                      >
                        Users →
                      </button>
                    </div>
                  </div>
                </div>

                {showProfitDetails && netProfitCard && (
                  <div className="gl-admin-profit-disclosure" role="region" aria-label="Net profit calculation disclosure">
                    <div className="gl-admin-profit-disclosure-head">
                      <strong>Net profit calculation</strong>
                      {!netProfitCard.available && (
                        <span className="gl-admin-unavailable-pill">Action required for verified figure</span>
                      )}
                    </div>
                    <p className="gl-admin-profit-reason">{netProfitCard.reason}</p>
                    <div className="gl-admin-profit-stats">
                      <div className="gl-admin-profit-stat">
                        <span>Recognized revenue</span>
                        <strong>{formatINR(netProfitCard.recognizedRevenue)}</strong>
                      </div>
                      <div className="gl-admin-profit-stat">
                        <span>Documented product cost</span>
                        <strong>{formatINR(netProfitCard.documentedCostOfGoods)}</strong>
                      </div>
                      <div className="gl-admin-profit-stat">
                        <span>Recorded expenses</span>
                        <strong>{formatINR(netProfitCard.totalExpenses)}</strong>
                      </div>
                    </div>
                    {netProfitCard.missingData?.length > 0 && (
                      <ul className="gl-admin-profit-missing-list">
                        {netProfitCard.missingData.map((item) => <li key={item}>{item}</li>)}
                      </ul>
                    )}
                    <p className="gl-admin-profit-basis">{netProfitCard.basis}</p>
                  </div>
                )}

                {dashboardData?.meta && (
                  <div className="gl-admin-overview-bar">
                    <span className="gl-admin-rules-caption">
                      Counting basis: {dashboardData.meta.dateRangeLabel} · Timezone: {dashboardData.meta.timezone}
                    </span>
                    <div className="gl-admin-overview-pills">
                      <button
                        type="button"
                        className={`gl-admin-overview-pill ${Number(totalOrdersCard?.pendingOrders || 0) > 0 ? "is-attention" : ""}`}
                        onClick={() => navigateToTab("orders")}
                      >
                        {totalOrdersCard?.pendingOrders || 0} pending orders
                      </button>
                      <button
                        type="button"
                        className={`gl-admin-overview-pill ${Number(totalProductsCard?.outOfStockProducts || 0) > 0 ? "is-alert" : ""}`}
                        onClick={() => navigateToTab("products")}
                      >
                        {totalProductsCard?.outOfStockProducts || 0} out of stock
                      </button>
                      <button
                        type="button"
                        className="gl-admin-overview-pill is-accent"
                        onClick={() => navigateToTab("analytics")}
                      >
                        Sales Analytics →
                      </button>
                    </div>
                  </div>
                )}
              </>
            );
          })()}

          {activeTab === "users" && (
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
                <div className="gl-admin-metric-val">{totalCustomersMetric}</div>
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
          )}
        </div>

        {activeTab === "dashboard" && (() => {
          const recentOrders = dashboardData?.recentOrders || [];
          return (
            <div>
              <div className="gl-admin-table-card">
                <div className="gl-admin-table-header-bar">
                  <div className="gl-admin-table-title-wrap">
                    <h2 className="gl-admin-table-heading">Recent Orders</h2>
                    <span className="gl-admin-user-count-pill">Newest First</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigateToTab("orders")}
                    className="gl-admin-link-btn"
                  >
                    View All Orders →
                  </button>
                </div>

                <div className="gl-admin-table-wrap">
                  {dashboardLoading && !dashboardData ? (
                    <div className="gl-admin-loading-state">
                      <div className="gl-admin-spinner" />
                      <p className="gl-admin-loading-text">Loading recent orders...</p>
                    </div>
                  ) : dashboardError && !dashboardData ? (
                    <div className="gl-admin-empty-state">
                      <h3 className="gl-admin-empty-title">Could not load recent orders</h3>
                      <p className="gl-admin-empty-desc">{dashboardError}</p>
                      <button type="button" onClick={handleRefresh} className="gl-admin-btn-reset">
                        Retry
                      </button>
                    </div>
                  ) : recentOrders.length === 0 ? (
                    <div className="gl-admin-empty-state">
                      <h3 className="gl-admin-empty-title">No orders placed yet</h3>
                      <p className="gl-admin-empty-desc">
                        Recent customer orders from the live database will appear here.
                      </p>
                    </div>
                  ) : (
                    <table className="gl-admin-table">
                      <thead>
                        <tr>
                          <th>Order ID</th>
                          <th>Customer</th>
                          <th>Order Date</th>
                          <th>Amount</th>
                          <th>Payment</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {recentOrders.map((ord) => (
                          <tr key={ord._id}>
                            <td>
                              <a
                                href={`/admin/orders?orderId=${encodeURIComponent(ord._id)}`}
                                className="gl-admin-order-id-link"
                                onClick={(e) => {
                                  e.preventDefault();
                                  openRecentOrderDetails(ord._id);
                                }}
                              >
                                {ord.number}
                              </a>
                            </td>
                            <td>
                              <div className="gl-admin-recent-customer">
                                {ord.customer?.name || "Customer"}
                              </div>
                              {ord.customer?.email && (
                                <div className="gl-admin-email-cell gl-admin-recent-email">
                                  {ord.customer.email}
                                </div>
                              )}
                            </td>
                            <td className="gl-admin-recent-date">
                              <div>{formatOrderDate(ord.createdAt, true, dashboardData.meta?.timezone || "Asia/Kolkata")}</div>
                              <div className="gl-admin-recent-items">
                                {ord.itemsCount ?? 0} item{Number(ord.itemsCount || 0) === 1 ? "" : "s"}
                              </div>
                            </td>
                            <td className="gl-admin-recent-amount">
                              <strong>{formatINR(ord.amount)}</strong>
                              {Number(ord.refundedAmount || 0) > 0 && (
                                <div className="gl-admin-recent-refund">
                                  Refunded: {formatINR(ord.refundedAmount)}
                                </div>
                              )}
                            </td>
                            <td>
                              <span className={`gl-pay-badge ${getPaymentBadgeClass(ord.paymentStatus)}`}>
                                {(ord.paymentMethod || "cod").toUpperCase()} ·{" "}
                                {(ord.paymentStatus || "unpaid").toUpperCase()}
                              </span>
                            </td>
                            <td>
                              <span
                                className={`gl-status-chip gl-status-${getStatusTone(ord.orderStatus)}`}
                              >
                                {ord.orderStatus}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </div>
          );
        })()}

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
                    All ({totalCustomersMetric})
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
              ) : usersError && customerUsers.length === 0 ? (
                <div className="gl-admin-empty-state">
                  <h3 className="gl-admin-empty-title">Could not load user records</h3>
                  <p className="gl-admin-empty-desc">{usersError}</p>
                  <button type="button" onClick={handleRefresh} className="gl-admin-btn-reset">
                    Retry
                  </button>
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
                          <td>
                            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                              {u.profileImage ? (
                                <img
                                  src={u.profileImage}
                                  alt={u.name}
                                  style={{
                                    width: "36px",
                                    height: "36px",
                                    borderRadius: "50%",
                                    objectFit: "cover",
                                    border: "2px solid #c8dcb9",
                                    boxShadow: "0 2px 5px rgba(0, 0, 0, 0.08)",
                                    flexShrink: 0,
                                  }}
                                  onError={(e) => {
                                    e.currentTarget.style.display = "none";
                                    if (e.currentTarget.nextSibling) {
                                      e.currentTarget.nextSibling.style.display = "flex";
                                    }
                                  }}
                                />
                              ) : null}
                              <div
                                style={{
                                  display: u.profileImage ? "none" : "flex",
                                  width: "36px",
                                  height: "36px",
                                  borderRadius: "50%",
                                  backgroundColor: "#214c34",
                                  color: "#ffffff",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  fontWeight: 800,
                                  fontSize: "14px",
                                  flexShrink: 0,
                                  border: "2px solid #c8dcb9",
                                  boxShadow: "0 2px 5px rgba(0, 0, 0, 0.08)",
                                }}
                              >
                                {u.name ? u.name.trim()[0].toUpperCase() : "U"}
                              </div>
                              <span style={{ fontWeight: 700, color: "#214c34" }}>
                                {u.name}
                              </span>
                            </div>
                          </td>
                          <td style={{ color: "#64776a" }}>{u.email}</td>
                          <td>
                            <span
                              className="gl-admin-user-count-pill"
                              style={{
                                background: u.role === "admin" ? "#214c34" : "#f5f8f1",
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
                                  background: "#e3efdf",
                                  border: "1px solid #c8dcb9",
                                  color: "#47764d",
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
                                  onClick={() => handleOpenUserDetails(u._id || u.id)}
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: "6px",
                                    padding: "6px 12px",
                                    borderRadius: "8px",
                                    fontSize: "12px",
                                    fontWeight: 600,
                                    cursor: "pointer",
                                    border: "1px solid #c7d2fe",
                                    background: "#eef2ff",
                                    color: "#3730a3",
                                    transition: "all 0.15s ease",
                                  }}
                                  title="View Full Customer Profile & Activity"
                                >
                                  <svg
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2.2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    style={{ width: "13px", height: "13px" }}
                                    aria-hidden="true"
                                  >
                                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                                    <circle cx="12" cy="12" r="3" />
                                  </svg>
                                  <span>View Details</span>
                                </button>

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
                                    background: u.isBlocked ? "#edf3e9" : "#fff5f5",
                                    borderColor: u.isBlocked ? "#c1d4b8" : "#fca5a5",
                                    color: u.isBlocked ? "#47764d" : "#dc2626",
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

        <Suspense
          fallback={
            <div className="gl-admin-loading-state">
              <div className="gl-admin-spinner" />
              <p className="gl-admin-loading-text">Loading section...</p>
            </div>
          }
        >
          {activeTab === "categories" && (
            <AdminCategories token={token} refreshKey={tabRefreshKey} />
          )}

          {activeTab === "products" && (
            <AdminProducts token={token} refreshKey={tabRefreshKey} />
          )}

          {activeTab === "orders" && (
            <AdminOrders
              token={token}
              refreshKey={tabRefreshKey + ordersLiveRefreshKey}
              focusOrderId={focusOrderId}
              onFocusOrderHandled={handleFocusOrderHandled}
            />
          )}

          {activeTab === "coupons" && (
            <AdminCoupons token={token} refreshKey={tabRefreshKey} />
          )}

          {activeTab === "offers" && (
            <AdminOffers token={token} refreshKey={tabRefreshKey} />
          )}

          {activeTab === "reviews" && (
            <AdminReviews token={token} refreshKey={tabRefreshKey} />
          )}

          {activeTab === "analytics" && (
            <AdminAnalytics token={token} refreshKey={tabRefreshKey} />
          )}
        </Suspense>

      </main>
      <footer className="gl-admin-page-footer">
        <div className="gl-admin-page-footer-inner">
          <span className="gl-admin-page-footer-brand">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M20 4C12 4 5 7 5 14a5 5 0 0 0 5 5c7 0 10-7 10-15Z" />
              <path d="M4 21c2-5 5-8 11-11" />
            </svg>
            GreenLeaf <span>Admin</span>
          </span>
          <span>© {CURRENT_YEAR} GreenLeaf</span>
        </div>
      </footer>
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

      {(selectedUserDetails || userDetailsLoading || userDetailsError) && (
        <div
          className="gl-admin-order-modal-backdrop"
          onClick={() => {
            if (!userDetailsLoading) {
              setSelectedUserDetails(null);
              setUserDetailsError("");
            }
          }}
        >
          <div
            className="gl-admin-order-modal"
            style={{ maxWidth: "860px" }}
            role="dialog"
            aria-modal="true"
            aria-label="Customer Profile & Activity Details"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="gl-admin-order-modal-head">
              <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
                {selectedUserDetails?.user?.profileImage ? (
                  <img
                    src={selectedUserDetails.user.profileImage}
                    alt={selectedUserDetails.user.name}
                    style={{
                      width: "64px",
                      height: "64px",
                      borderRadius: "50%",
                      objectFit: "cover",
                      border: "3px solid #214c34",
                      boxShadow: "0 4px 14px rgba(22, 83, 60, 0.2)",
                      flexShrink: 0,
                    }}
                    onError={(e) => {
                      e.currentTarget.style.display = "none";
                      if (e.currentTarget.nextSibling) {
                        e.currentTarget.nextSibling.style.display = "flex";
                      }
                    }}
                  />
                ) : null}
                <div
                  style={{
                    display: selectedUserDetails?.user?.profileImage ? "none" : "flex",
                    width: "64px",
                    height: "64px",
                    borderRadius: "50%",
                    backgroundColor: "#214c34",
                    color: "#ffffff",
                    alignItems: "center",
                    justifyContent: "center",
                    fontWeight: 800,
                    fontSize: "26px",
                    flexShrink: 0,
                    border: "3px solid #c8dcb9",
                    boxShadow: "0 4px 14px rgba(22, 83, 60, 0.2)",
                  }}
                >
                  {selectedUserDetails?.user?.name ? selectedUserDetails.user.name.trim()[0].toUpperCase() : "U"}
                </div>
                <div>
                  <h3 style={{ margin: "0 0 4px", fontSize: "20px", color: "#183f2b" }}>
                    {selectedUserDetails?.user?.name || "Customer Profile Details"}
                  </h3>
                  <div style={{ fontSize: "12.5px", color: "#64776a" }}>
                    {selectedUserDetails?.user?.email} · Joined {formatOrderDate(selectedUserDetails?.user?.createdAt, false)}
                  </div>
                  {selectedUserDetails?.user?.phone && (
                    <div style={{ fontSize: "12px", color: "#214c34", fontWeight: 600, marginTop: "2px" }}>
                      Phone: {selectedUserDetails.user.phone}
                    </div>
                  )}
                </div>
              </div>
              <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                {selectedUserDetails?.user && (
                  <span
                    className="gl-admin-user-count-pill"
                    style={{
                      background: selectedUserDetails.user.isBlocked ? "#fee2e2" : "#e3efdf",
                      color: selectedUserDetails.user.isBlocked ? "#b91c1c" : "#47764d",
                      fontWeight: 700,
                    }}
                  >
                    {selectedUserDetails.user.isBlocked ? "Blocked Account" : "Active Member"}
                  </span>
                )}
                <button
                  type="button"
                  className="gl-admin-secondary-btn"
                  onClick={() => {
                    setSelectedUserDetails(null);
                    setUserDetailsError("");
                  }}
                  disabled={userDetailsLoading}
                >
                  Close
                </button>
              </div>
            </div>

            {userDetailsLoading && (
              <div className="gl-admin-loading-state" style={{ padding: "40px 0" }}>
                <div className="gl-admin-spinner" />
                <p className="gl-admin-loading-text">Loading comprehensive customer record...</p>
              </div>
            )}

            {userDetailsError && (
              <div className="gl-admin-error-banner" style={{ margin: "20px 0" }}>
                {userDetailsError}
              </div>
            )}

            {selectedUserDetails && !userDetailsLoading && (
              <div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))",
                    gap: "12px",
                    marginBottom: "18px",
                  }}
                >
                  <div className="gl-admin-order-box" style={{ textAlign: "center", padding: "14px 10px" }}>
                    <div style={{ fontSize: "11.5px", textTransform: "uppercase", color: "#64776a", fontWeight: 700, letterSpacing: "0.5px" }}>Lifetime Orders</div>
                    <div style={{ fontSize: "22px", fontWeight: 800, color: "#214c34", marginTop: "4px" }}>{selectedUserDetails.stats?.totalOrders || 0}</div>
                  </div>
                  <div className="gl-admin-order-box" style={{ textAlign: "center", padding: "14px 10px" }}>
                    <div style={{ fontSize: "11.5px", textTransform: "uppercase", color: "#64776a", fontWeight: 700, letterSpacing: "0.5px" }}>Total Spent</div>
                    <div style={{ fontSize: "22px", fontWeight: 800, color: "#47764d", marginTop: "4px" }}>{formatINR(selectedUserDetails.stats?.totalSpent || 0)}</div>
                  </div>
                  <div className="gl-admin-order-box" style={{ textAlign: "center", padding: "14px 10px" }}>
                    <div style={{ fontSize: "11.5px", textTransform: "uppercase", color: "#64776a", fontWeight: 700, letterSpacing: "0.5px" }}>Wallet Balance</div>
                    <div style={{ fontSize: "22px", fontWeight: 800, color: "#0284c7", marginTop: "4px" }}>{formatINR(selectedUserDetails.stats?.walletBalance || 0)}</div>
                  </div>
                  <div className="gl-admin-order-box" style={{ textAlign: "center", padding: "14px 10px" }}>
                    <div style={{ fontSize: "11.5px", textTransform: "uppercase", color: "#64776a", fontWeight: 700, letterSpacing: "0.5px" }}>Saved Addresses</div>
                    <div style={{ fontSize: "22px", fontWeight: 800, color: "#7c3aed", marginTop: "4px" }}>{selectedUserDetails.stats?.addressesCount || 0}</div>
                  </div>
                </div>

                <div className="gl-admin-order-modal-grid">
                  <div className="gl-admin-order-box">
                    <h4>Account Profile</h4>
                    <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                      <div><strong>Full Name:</strong> {selectedUserDetails.user.name}</div>
                      <div><strong>Email Address:</strong> {selectedUserDetails.user.email}</div>
                      <div><strong>Contact Phone:</strong> {selectedUserDetails.user.phone || "Not provided"}</div>
                      <div><strong>Customer ID:</strong> <code>{selectedUserDetails.user._id}</code></div>
                      <div><strong>Account Role:</strong> {selectedUserDetails.user.role === "admin" ? "Administrator" : "Customer"}</div>
                      <div><strong>Auth Provider:</strong> {selectedUserDetails.user.googleId ? "Google Account (OAuth)" : "Email & Password"}</div>
                      <div><strong>Profile Photo:</strong> {selectedUserDetails.user.profileImage ? "Custom Uploaded Avatar" : "Default Initial Avatar"}</div>
                      <div><strong>Member Since:</strong> {formatOrderDate(selectedUserDetails.user.createdAt, true)}</div>
                      <div style={{ marginTop: "10px" }}>
                        <button
                          type="button"
                          disabled={actionLoadingId === selectedUserDetails.user._id}
                          onClick={() => {
                            promptToggleBlock(selectedUserDetails.user);
                          }}
                          style={{
                            padding: "6px 14px",
                            borderRadius: "8px",
                            fontSize: "12px",
                            fontWeight: 700,
                            cursor: "pointer",
                            border: "1px solid",
                            background: selectedUserDetails.user.isBlocked ? "#edf3e9" : "#fff5f5",
                            borderColor: selectedUserDetails.user.isBlocked ? "#c1d4b8" : "#fca5a5",
                            color: selectedUserDetails.user.isBlocked ? "#47764d" : "#dc2626",
                          }}
                        >
                          {selectedUserDetails.user.isBlocked ? "Unblock Customer" : "Block Customer"}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="gl-admin-order-box">
                    <h4>Saved Delivery Addresses ({selectedUserDetails.addresses?.length || 0})</h4>
                    {(!selectedUserDetails.addresses || selectedUserDetails.addresses.length === 0) ? (
                      <p style={{ color: "#64776a", margin: 0 }}>No saved addresses found for this customer.</p>
                    ) : (
                      <div style={{ display: "flex", flexDirection: "column", gap: "8px", maxHeight: "190px", overflowY: "auto" }}>
                        {selectedUserDetails.addresses.map((addr) => (
                          <div key={addr._id} style={{ background: "#ffffff", padding: "8px 10px", borderRadius: "8px", border: "1px solid #e2e9df" }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                              <strong>{addr.fullName}</strong>
                              {addr.isDefault && (
                                <span style={{ fontSize: "10px", background: "#edf3e9", color: "#47764d", padding: "1px 6px", borderRadius: "4px", fontWeight: 700 }}>
                                  DEFAULT
                                </span>
                              )}
                            </div>
                            <div style={{ color: "#64776a", fontSize: "12px", marginTop: "2px" }}>
                              {addr.addressLine1}{addr.addressLine2 ? `, ${addr.addressLine2}` : ""}, {addr.city}, {addr.state} - {addr.postalCode}
                            </div>
                            <div style={{ color: "#64776a", fontSize: "11.5px", marginTop: "2px" }}>Phone: {addr.phone}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="gl-admin-order-box" style={{ marginBottom: "18px" }}>
                  <h4>Order History ({selectedUserDetails.orders?.length || 0})</h4>
                  {(!selectedUserDetails.orders || selectedUserDetails.orders.length === 0) ? (
                    <p style={{ color: "#64776a", margin: 0 }}>No orders have been placed by this customer yet.</p>
                  ) : (
                    <div style={{ maxHeight: "240px", overflowY: "auto" }}>
                      <table className="gl-admin-table" style={{ fontSize: "12.5px" }}>
                        <thead>
                          <tr>
                            <th>Order #</th>
                            <th>Date</th>
                            <th>Items</th>
                            <th>Amount</th>
                            <th>Payment</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedUserDetails.orders.map((ord) => (
                            <tr key={ord._id}>
                              <td style={{ fontWeight: 700 }}>{ord.number}</td>
                              <td style={{ color: "#64776a" }}>{formatOrderDate(ord.createdAt, false)}</td>
                              <td>{ord.items?.map((it) => `${it.name} (${it.quantity})`).join(", ") || `${ord.items?.length || 0} items`}</td>
                              <td style={{ fontWeight: 700, color: "#214c34" }}>{formatINR(ord.total)}</td>
                              <td>
                                <span style={{ textTransform: "uppercase", fontSize: "11px", fontWeight: 600 }}>
                                  {ord.payment?.method || "—"} ({ord.payment?.status || "—"})
                                </span>
                              </td>
                              <td>
                                <span
                                  className="gl-admin-user-count-pill"
                                  style={{
                                    fontSize: "11px",
                                    background: ord.status === "Delivered" ? "#e3efdf" : ord.status === "Cancelled" ? "#fee2e2" : "#edf3e9",
                                    color: ord.status === "Delivered" ? "#47764d" : ord.status === "Cancelled" ? "#b91c1c" : "#334155",
                                    fontWeight: 700,
                                  }}
                                >
                                  {ord.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="gl-admin-order-box">
                  <h4>Wallet Activity ({selectedUserDetails.wallet?.transactions?.length || 0})</h4>
                  {(!selectedUserDetails.wallet?.transactions || selectedUserDetails.wallet.transactions.length === 0) ? (
                    <p style={{ color: "#64776a", margin: 0 }}>No wallet transactions recorded for this customer.</p>
                  ) : (
                    <div style={{ maxHeight: "180px", overflowY: "auto", display: "flex", flexDirection: "column", gap: "6px" }}>
                      {selectedUserDetails.wallet.transactions.map((tx, idx) => (
                        <div
                          key={tx._id || idx}
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            padding: "6px 10px",
                            background: "#ffffff",
                            borderRadius: "6px",
                            border: "1px solid #eef2ee",
                            fontSize: "12px",
                          }}
                        >
                          <div>
                            <strong style={{ color: tx.type === "credit" ? "#214c34" : "#b91c1c" }}>
                              {tx.type === "credit" ? "+" : "-"}{formatINR(tx.amount)}
                            </strong>{" "}
                            <span style={{ color: "#64776a" }}>· {tx.description || tx.source}</span>
                          </div>
                          <span style={{ color: "#8b9b8d", fontSize: "11px" }}>
                            {formatOrderDate(tx.createdAt, true)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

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

      {liveOrderPopups.length > 0 && (
        <div className="gl-admin-live-toast-stack" aria-live="polite" aria-label="Incoming order alerts">
          {liveOrderPopups.map((notif) => (
            <div
              key={notif.id}
              className={`gl-admin-live-toast ${
                notif.type === "return_requested"
                  ? "is-return"
                  : notif.type === "order_cancelled"
                  ? "is-cancel"
                  : "is-order"
              }`}
              role="status"
            >
              <div className="gl-admin-live-toast-icon" aria-hidden="true">
                {notif.type === "return_requested" ? (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="1 4 1 10 7 10" />
                    <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
                  </svg>
                ) : notif.type === "order_cancelled" ? (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="12" cy="12" r="10" />
                    <line x1="15" y1="9" x2="9" y2="15" />
                    <line x1="9" y1="9" x2="15" y2="15" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z" />
                    <line x1="3" y1="6" x2="21" y2="6" />
                    <path d="M16 10a4 4 0 0 1-8 0" />
                  </svg>
                )}
              </div>

              <div className="gl-admin-live-toast-body">
                <div className="gl-admin-live-toast-title">{formatNotifTitle(notif)}</div>
                <div className="gl-admin-live-toast-desc">{formatNotifSummary(notif)}</div>
                {notif.reason && (
                  <div className="gl-admin-live-toast-reason">{notif.reason}</div>
                )}
                <button
                  type="button"
                  className="gl-admin-live-toast-action"
                  onClick={() => handleOpenNotifOrder(notif)}
                >
                  Open Order Details →
                </button>
              </div>

              <button
                type="button"
                className="gl-admin-welcome-notif-close"
                onClick={() => dismissLivePopup(notif.id)}
                aria-label="Close alert"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
          ))}
        </div>
      )}
      <SignOutModal
        isOpen={signOutOpen}
        onClose={() => !signOutBusy && setSignOutOpen(false)}
        onConfirm={handleConfirmSignOut}
        isLoading={signOutBusy}
        error={signOutError}
        userRole="admin"
        userName={adminUser?.name || "Admin"}
      />
    </div>
  );
}
