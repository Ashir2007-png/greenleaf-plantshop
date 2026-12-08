import { useEffect, useState } from "react";
import { CLOUDINARY_ASSETS } from "../../config/cloudinaryAssets.js";
import "../auth/ForgotPassword.css";
import "./Profile.css";
import Header from "../../components/common/Header.jsx";
import SignOutModal from "../../components/common/SignOutModal.jsx";
import { performSignOutCleanup } from "../../utils/signOut.js";
import { AUTH_API } from "../../config/api.js";
import { cachedFetch } from "../../utils/cachedFetch.js";
import {
  clearAuthStorage,
  getAuthToken,
  getStoredUser,
  syncStoredUser,
} from "../../utils/auth.js";

export default function Profile() {
  const cachedUser = getStoredUser();
  const token = typeof window !== "undefined" ? getAuthToken() : null;

  const [name, setName] = useState(cachedUser?.name || "Botanical Member");
  const [email, setEmail] = useState(
    cachedUser?.email || "member@greenleafplants.com"
  );
  const [role, setRole] = useState(
    cachedUser?.role === "admin" ? "Admin" : "Member"
  );
  const [isLiveMember, setIsLiveMember] = useState(Boolean(token));
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [isSuccess, setIsSuccess] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState(cachedUser?.profileImage || "");
  const [failedAvatarUrl, setFailedAvatarUrl] = useState("");
  const [isGoogleAuth, setIsGoogleAuth] = useState(
    Boolean(cachedUser?.googleId || cachedUser?.isGoogleAuth)
  );
  const [signOutOpen, setSignOutOpen] = useState(false);
  const [signOutBusy, setSignOutBusy] = useState(false);
  const [signOutError, setSignOutError] = useState("");

  function syncCachedUser(updates) {
    try {
      syncStoredUser(updates);
    } catch {
      return;
    }
  }

  async function handleAvatarChange(event) {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file || loading) return;

    const currentToken = getAuthToken();

    if (!currentToken || !isLiveMember) {
      setIsSuccess(false);
      setMessage("Please sign in to change your profile photo.");
      return;
    }

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setIsSuccess(false);
      setMessage("Choose a JPG, PNG, or WebP photo.");
      return;
    }

    setLoading(true);
    setMessage("");

    const imageUrl = URL.createObjectURL(file);

    try {
      const image = new Image();
      image.src = imageUrl;
      await image.decode();

      const scale = Math.min(1, 256 / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));

      const context = canvas.getContext("2d");

      if (!context) {
        throw new Error("Could not prepare your profile photo.");
      }

      context.fillStyle = "white";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);

      const profileImage = canvas.toDataURL("image/jpeg", 0.8);

      if (profileImage.length > 5_000_000) {
        throw new Error("Please choose a smaller photo under 5MB.");
      }

      const response = await cachedFetch(`${AUTH_API}/me/photo`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${currentToken}`,
        },
        body: JSON.stringify({ profileImage }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok || !data.profileImage) {
        throw new Error(data.message || "Could not save your profile photo.");
      }

      setAvatarUrl(data.profileImage);
      syncCachedUser({ profileImage: data.profileImage });
      setIsSuccess(true);
      setMessage(data.message || "Profile photo updated.");
    } catch (error) {
      setIsSuccess(false);
      setMessage(error.message || "Could not update your profile photo.");
    } finally {
      URL.revokeObjectURL(imageUrl);
      setLoading(false);
    }
  }

  useEffect(() => {
    const currentToken = getAuthToken();

    if (!currentToken) return;

    async function fetchUser() {
      try {
        const response = await cachedFetch(
          `${AUTH_API}/me`,
          {
            headers: { Authorization: `Bearer ${currentToken}` },
          },
          15000
        );

        if (response.status === 401 || response.status === 403) {
          clearAuthStorage();
          window.location.replace("/login");
          return;
        }

        const data = await response.json();

        if (response.ok && data.user) {
          setName(data.user.name || "Botanical Member");
          setEmail(data.user.email || "member@greenleafplants.com");
          setAvatarUrl(data.user.profileImage || "");
          const updatedRole = data.user.role === "admin" ? "Admin" : "Member";
          setRole(updatedRole);
          setIsLiveMember(true);
          const isGoogle = Boolean(data.user.googleId || data.user.isGoogleAuth);
          setIsGoogleAuth(isGoogle);
          syncCachedUser({
            name: data.user.name,
            email: data.user.email,
            role: data.user.role,
            profileImage: data.user.profileImage,
            googleId: data.user.googleId,
            isGoogleAuth: isGoogle,
          });
        }
      } catch {
        setIsLiveMember(Boolean(currentToken));
      }
    }

    fetchUser();
  }, []);

  async function handleSaveName(event) {
    event.preventDefault();
    setMessage("");
const cleanName = name.trim();

if (!cleanName || cleanName.length < 2 || /\d/.test(cleanName) || !/^[\p{L}\p{M}\s.-]{2,100}$/u.test(cleanName)) {
  setIsSuccess(false);
  setMessage("Please enter a valid full name without numbers (letters only).");
  return;
}
    

    const currentToken = getAuthToken();

    if (!currentToken) {
      setIsSuccess(true);
      setMessage(
        "Name updated in preview mode! Sign in to sync with your live account."
      );
      return;
    }

    setLoading(true);

    try {
      const response = await cachedFetch(`${AUTH_API}/me`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${currentToken}`,
        },
        body: JSON.stringify({ name: name.trim() }),
      });

      const data = await response.json();

      if (response.ok) {
        setIsSuccess(true);
        setMessage("Your profile name has been updated.");
        syncCachedUser({ name: name.trim() });
      } else {
        setIsSuccess(false);
        setMessage(data.message || "Failed to update profile name.");
      }
    } catch {
      setIsSuccess(false);
      setMessage(
        "Could not connect to the server. Please check your connection."
      );
    } finally {
      setLoading(false);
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

  function getInitials(text) {
    if (!text) return "GL";

    return text
      .split(" ")
      .map((part) => part[0])
      .slice(0, 2)
      .join("")
      .toUpperCase();
  }

  return (
    <div className="gl-page-wrapper profile-page">
      <Header activeNav="profile" />

      <main className="gl-hero-section">
        <div className="gl-container gl-hero-grid">
          <section className="gl-hero-content">
            <div className="gl-recovery-badge">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10z" />
                <path d="M7 21h10" />
              </svg>
              <span>
                {role === "Admin" ? "ADMINISTRATOR" : "MEMBER"}
              </span>
            </div>

            <h1 className="gl-hero-title">
              Welcome to your <em>space.</em>
            </h1>
            <p className="gl-hero-desc">
              Everything you need to manage your GreenLeaf account, in one place.
            </p>

            <div className="profile-plant-card">
              <div className="profile-plant-specimen-badge">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="10" />
                  <path d="m9 12 2 2 4-4" />
                </svg>
                <span>GreenLeaf</span>
              </div>

              <img
                src={CLOUDINARY_ASSETS.profileSanctuary}
                alt="Green leaves"
                className="profile-plant-img"
              />
              <div className="profile-plant-overlay" />

              <div className="profile-plant-caption">
                <div className="profile-plant-badge">
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
                    <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
                  </svg>
                  <span>Your GreenLeaf account</span>
                </div>
                <p className="profile-plant-note">
                  A little space just for you.
                </p>
              </div>
            </div>

          </section>

          <section className="gl-card-column">
            <div className="gl-reset-card">
              <div className="profile-card-heading">
                <div>
                  <span>YOUR ACCOUNT</span>
                  <h2>Personal details</h2>
                  <p>Make this space yours.</p>
                </div>
                <span className="profile-heading-leaf" aria-hidden="true">✳</span>
              </div>
              <div className="profile-user-badge-header">
                <label
                  className="profile-avatar-circle"
                  title="Click to upload profile photo"
                >
                  <input
                    type="file"
                    accept="image/png, image/jpeg, image/webp"
                    onChange={handleAvatarChange}
                    disabled={!isLiveMember || loading}
                    aria-label="Change profile photo"
                    className="profile-avatar-input"
                  />

                  {avatarUrl && failedAvatarUrl !== avatarUrl ? (
                    <img
                      src={avatarUrl}
                      alt={name}
                      className="profile-avatar-img"
                      onError={() => setFailedAvatarUrl(avatarUrl)}
                    />
                  ) : (
                    getInitials(name)
                  )}

                  <span
                    className="profile-avatar-camera-pill"
                    aria-hidden="true"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                      <circle cx="12" cy="13" r="4" />
                    </svg>
                  </span>
                </label>

                <div className="profile-user-info">
                  <h2 className="profile-user-name">{name}</h2>
                  <p className="profile-user-email">{email}</p>
                  <p className="profile-photo-help">{isLiveMember ? "Select your photo to change it" : "Sign in to add a photo"}</p>
                  <div className="profile-status-row">
                    <span
                      className={`profile-status-pill ${
                        role === "Admin" ? "profile-status-admin" : ""
                      }`}
                    >
                      <span className="profile-status-dot" />
                      <span>{role === "Admin" ? "Admin" : "Member"}</span>
                    </span>
                    {isGoogleAuth && (
                      <span
                        className="profile-status-pill"
                        style={{
                          background: "#e8f0fe",
                          color: "#1967d2",
                          borderColor: "#c2e7ff",
                        }}
                      >
                        <svg
                          viewBox="0 0 24 24"
                          style={{ width: 13, height: 13, marginRight: 3 }}
                          aria-hidden="true"
                        >
                          <path
                            fill="#4285F4"
                            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                          />
                          <path
                            fill="#34A853"
                            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                          />
                          <path
                            fill="#EA4335"
                            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                          />
                        </svg>
                        <span>Google Account</span>
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {!isLiveMember && (
                <div className="profile-preview-notice">
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="10" />
                    <line x1="12" x2="12" y1="8" y2="12" />
                    <line x1="12" x2="12.01" y1="16" y2="16" />
                  </svg>
                  <span>
                    Sign in to view your orders and account settings.
                  </span>
                </div>
              )}

              <form onSubmit={handleSaveName} className="gl-form">
                <div className="gl-form-group">
                  <div className="gl-field-header">
                    <label htmlFor="profile-name" className="gl-field-label">
                      Full Name
                    </label>
                    <span className="gl-field-hint">Editable</span>
                  </div>

                  <div className="gl-input-wrapper">
                    <svg
                      className="gl-input-icon"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
                      <circle cx="12" cy="7" r="4" />
                    </svg>
                    <input
                      id="profile-name"
                      type="text"
                      className={`gl-input ${
                        name && /\d/.test(name) ? "input-invalid" : ""
                      }`}
                      placeholder="Your full name"
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      required
                    />
                  </div>
                  {name && /\d/.test(name) && (
                    <div className="gl-field-inline-error">
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <circle cx="12" cy="12" r="10" />
                        <line x1="12" y1="8" x2="12" y2="12" />
                        <line x1="12" y1="16" x2="12.01" y2="16" />
                      </svg>
                      <span>Numbers are not allowed in name</span>
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  className="gl-submit-btn"
                  disabled={loading}
                  style={{ marginTop: "12px" }}
                >
                  <span>{loading ? "Saving..." : "Save Profile Name"}</span>
                  <svg
                    className="gl-btn-arrow"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M5 12h14" />
                    <path d="m12 5 7 7-7 7" />
                  </svg>
                </button>

                {message && (
                  <div
                    className={`gl-status-message ${
                      isSuccess ? "gl-status-success" : "gl-status-error"
                    }`}
                    role="status"
                  >
                    {message}
                  </div>
                )}
              </form>

              <div className="profile-section-divider">
                <span className="profile-divider-line" />
                <span className="profile-divider-label">Account Actions</span>
                <span className="profile-divider-line" />
              </div>

              <div className="profile-quick-actions">
                <a href="/profile/edit" className="profile-action-btn">
                  <div className="profile-action-btn-left">
                    <div className="profile-action-icon-box">
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                        <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                      </svg>
                    </div>
                    <div className="profile-action-text">
                      <span className="profile-action-title">
                        Edit Profile
                      </span>
                      <span className="profile-action-desc">
                        Update your name and profile details
                      </span>
                    </div>
                  </div>
                  <svg
                    className="profile-action-chevron"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="m9 18 6-6-6-6" />
                  </svg>
                </a>

                {role !== "Admin" ? (
                  <>
                    <a href="/orders" className="profile-action-btn">
                      <div className="profile-action-btn-left">
                        <div className="profile-action-icon-box">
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
                        </div>
                        <div className="profile-action-text">
                          <span className="profile-action-title">
                            My Orders
                          </span>
                          <span className="profile-action-desc">
                            View and manage your orders
                          </span>
                        </div>
                      </div>
                      <svg
                        className="profile-action-chevron"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="m9 18 6-6-6-6" />
                      </svg>
                    </a>

                    <a href="/addresses" className="profile-action-btn">
                    <div className="profile-action-btn-left">
                      <div className="profile-action-icon-box">
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                          <circle cx="12" cy="10" r="3" />
                        </svg>
                      </div>
                      <div className="profile-action-text">
                        <span className="profile-action-title">
                          Saved Addresses
                        </span>
                        <span className="profile-action-desc">
                          Manage your delivery addresses
                        </span>
                      </div>
                    </div>
                    <svg
                      className="profile-action-chevron"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="m9 18 6-6-6-6" />
                    </svg>
                  </a>

                  <a href="/wallet" className="profile-action-btn">
                    <div className="profile-action-btn-left">
                      <div className="profile-action-icon-box">
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <rect x="2" y="5" width="20" height="14" rx="2" />
                          <line x1="2" y1="10" x2="22" y2="10" />
                        </svg>
                      </div>
                      <div className="profile-action-text">
                        <span className="profile-action-title">
                          GreenLeaf Wallet
                        </span>
                        <span className="profile-action-desc">
                          View your balance and transactions
                        </span>
                      </div>
                    </div>
                    <svg
                      className="profile-action-chevron"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="m9 18 6-6-6-6" />
                    </svg>
                  </a>
                  </>
                ) : (
                  <a
                    href="/admin"
                    className="profile-action-btn"
                    style={{ borderColor: "#214c34", backgroundColor: "#f0fdf4" }}
                  >
                    <div className="profile-action-btn-left">
                      <div
                        className="profile-action-icon-box"
                        style={{ background: "#214c34", color: "#ffffff" }}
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
                      </div>
                      <div className="profile-action-text">
                        <span
                          className="profile-action-title"
                          style={{ color: "#214c34", fontWeight: 700 }}
                        >
                          Admin Dashboard
                        </span>
                        <span className="profile-action-desc">
                          Access customer directories, account controls, and metrics
                        </span>
                      </div>
                    </div>
                    <svg
                      className="profile-action-chevron"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="#214c34"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="m9 18 6-6-6-6" />
                    </svg>
                  </a>
                )}

                {!isGoogleAuth ? (
                  <>
                    <a href="/change-email" className="profile-action-btn">
                      <div className="profile-action-btn-left">
                        <div className="profile-action-icon-box">
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <rect width="20" height="16" x="2" y="4" rx="2" />
                            <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                          </svg>
                        </div>
                        <div className="profile-action-text">
                          <span className="profile-action-title">
                            Change Email Address
                          </span>
                          <span className="profile-action-desc">
                            Update primary contact & order notification email
                          </span>
                        </div>
                      </div>
                      <svg
                        className="profile-action-chevron"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="m9 18 6-6-6-6" />
                      </svg>
                    </a>

                    <a href="/change-password" className="profile-action-btn">
                      <div className="profile-action-btn-left">
                        <div className="profile-action-icon-box">
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <rect
                              width="18"
                              height="11"
                              x="3"
                              y="11"
                              rx="2"
                              ry="2"
                            />
                            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                          </svg>
                        </div>
                        <div className="profile-action-text">
                          <span className="profile-action-title">
                            Change Password
                          </span>
                          <span className="profile-action-desc">
                            Change your account password
                          </span>
                        </div>
                      </div>
                      <svg
                        className="profile-action-chevron"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="m9 18 6-6-6-6" />
                      </svg>
                    </a>
                  </>
                ) : (
                  <div
                    className="profile-action-btn"
                    style={{
                      cursor: "default",
                      borderColor: "#c2e7ff",
                      backgroundColor: "#f8fafd",
                    }}
                  >
                    <div className="profile-action-btn-left">
                      <div
                        className="profile-action-icon-box"
                        style={{ background: "#e8f0fe" }}
                      >
                        <svg viewBox="0 0 24 24" style={{ width: 18, height: 18 }}>
                          <path
                            fill="#4285F4"
                            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                          />
                          <path
                            fill="#34A853"
                            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                          />
                          <path
                            fill="#EA4335"
                            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                          />
                        </svg>
                      </div>
                      <div className="profile-action-text">
                        <span className="profile-action-title">
                          Google Account
                        </span>
                        <span className="profile-action-desc">
                          Signed in with Google ({email}). Your email and password are managed by Google.
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {isLiveMember ? (
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="profile-action-btn profile-logout-btn"
                  >
                    <div className="profile-action-btn-left">
                      <div className="profile-action-icon-box profile-action-icon-box-logout">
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
                      </div>
                      <div className="profile-action-text">
                        <span className="profile-action-title">Sign Out</span>
                        <span className="profile-action-desc">
                          Safely end your session on this device
                        </span>
                      </div>
                    </div>
                    <svg
                      className="profile-action-chevron"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="m9 18 6-6-6-6" />
                    </svg>
                  </button>
                ) : (
                  <a href="/login" className="profile-action-btn">
                    <div className="profile-action-btn-left">
                      <div className="profile-action-icon-box">
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
                          <polyline points="10 17 15 12 10 7" />
                          <line x1="15" x2="3" y1="12" y2="12" />
                        </svg>
                      </div>
                      <div className="profile-action-text">
                        <span className="profile-action-title">
                          Sign In to Live Account
                        </span>
                        <span className="profile-action-desc">
                          Access your live order history and delivery settings
                        </span>
                      </div>
                    </div>
                    <svg
                      className="profile-action-chevron"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="m9 18 6-6-6-6" />
                    </svg>
                  </a>
                )}
              </div>
            </div>
          </section>
        </div>
      </main>

      <SignOutModal
        isOpen={signOutOpen}
        onClose={() => !signOutBusy && setSignOutOpen(false)}
        onConfirm={handleConfirmSignOut}
        isLoading={signOutBusy}
        error={signOutError}
        userRole={cachedUser?.role || "customer"}
        userName={name}
      />
    </div>
  );
}
