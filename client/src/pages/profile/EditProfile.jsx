import { useEffect, useState } from "react";
import "./EditProfile.css";
import Header from "../../components/common/Header.jsx";
import GreenLeafLogo from "../../components/common/GreenLeafLogo.jsx";

import { AUTH_API } from "../../config/api.js";

const profileUrl = `${AUTH_API}/me`;

function getCachedUser() {
  try {
    const raw =
      localStorage.getItem("greenleafUser") ||
      sessionStorage.getItem("greenleafUser");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function getInitials(text) {
  if (!text) return "GL";
  const parts = text.trim().split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }
  return text.slice(0, 2).toUpperCase();
}

export default function EditProfile() {
  const cached = getCachedUser();

  const token =
    typeof window !== "undefined"
      ? localStorage.getItem("greenleafToken") ||
        sessionStorage.getItem("greenleafToken") ||
        localStorage.getItem("token") ||
        sessionStorage.getItem("token")
      : null;

  const [name, setName] = useState(cached?.name || "");
  const [email, setEmail] = useState(cached?.email || "");
  const [role, setRole] = useState(
    cached?.role === "admin" ? "Admin" : "Member"
  );
  const [avatarUrl, setAvatarUrl] = useState(cached?.profileImage || "");
  const [isGoogleAuth, setIsGoogleAuth] = useState(
    Boolean(cached?.googleId || cached?.isGoogleAuth)
  );
  const [loading, setLoading] = useState(!cached);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [isSuccess, setIsSuccess] = useState(false);

  useEffect(() => {
    if (!token) {
      window.location.replace("/login");
      return;
    }

    async function loadProfile() {
      try {
        const response = await fetch(profileUrl, {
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

        if (response.ok && data.user) {
          setName(data.user.name || "");
          setEmail(data.user.email || "");
          setRole(data.user.role === "admin" ? "Admin" : "Member");
          setAvatarUrl(data.user.profileImage || "");
          const isGoogle = Boolean(data.user.googleId || data.user.isGoogleAuth);
          setIsGoogleAuth(isGoogle);
          setMessage("");

          const existing = getCachedUser() || {};
          const merged = {
            ...existing,
            name: data.user.name,
            email: data.user.email,
            role: data.user.role,
            profileImage: data.user.profileImage,
            googleId: data.user.googleId,
            isGoogleAuth: isGoogle,
          };
          localStorage.setItem("greenleafUser", JSON.stringify(merged));
        } else {
          setMessage(data.message || "Could not retrieve your profile details.");
        }
      } catch {
        setMessage("Unable to connect to the sanctuary server.");
      } finally {
        setLoading(false);
      }
    }

    loadProfile();
  }, [token]);

  function syncCachedUser(updatedName) {
    try {
      const existing = getCachedUser() || {};
      const updated = { ...existing, name: updatedName };
      const serialized = JSON.stringify(updated);
      localStorage.setItem("greenleafUser", serialized);
      if (sessionStorage.getItem("greenleafUser")) {
        sessionStorage.setItem("greenleafUser", serialized);
      }
    } catch {
    }
  }

  async function handleSaveProfile(event) {
    event.preventDefault();
    setMessage("");

    const cleanName = name.trim();
    if (!cleanName || cleanName.length < 2 || /\d/.test(cleanName) || !/^[a-zA-Z\s.-]{2,}$/.test(cleanName)) {
      setIsSuccess(false);
      setMessage("Please enter a valid full name without numbers (letters only).");
      return;
    }
    
    setSaving(true);

    try {
      const response = await fetch(profileUrl, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ name: cleanName }),
      });

      if (response.status === 401 || response.status === 403) {
        localStorage.removeItem("greenleafToken");
        sessionStorage.removeItem("greenleafToken");
        localStorage.removeItem("token");
        sessionStorage.removeItem("token");
        window.location.replace("/login");
        return;
      }

      const data = await response.json().catch(() => ({}));

      if (response.ok) {
        setIsSuccess(true);
        setMessage("Your sanctuary profile details have been updated successfully!");
        syncCachedUser(cleanName);
        setTimeout(() => {
          window.location.replace("/profile");
        }, 1200);
      } else {
        setIsSuccess(false);
        setMessage(data.message || "Failed to update profile.");
      }
    } catch {
      setIsSuccess(false);
      setMessage("Connection error. Could not save changes to server.");
    } finally {
      setSaving(false);
    }
  }

  const isAdmin = role === "Admin";

  return (
    <div className="gl-edit-page">
      <Header activeNav="profile" />

      <section className="gl-edit-hero">
        <div className="gl-edit-container">
          <div className="gl-edit-breadcrumb">
            <a href="/">Home</a>
            <span className="gl-edit-breadcrumb-sep">/</span>
            <a href="/profile">Profile</a>
            <span className="gl-edit-breadcrumb-sep">/</span>
            <span className="gl-edit-breadcrumb-current">Edit Profile</span>
          </div>

          <div className="gl-edit-badge">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
              <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
            </svg>
            <span>MEMBER ACCOUNT SETTINGS</span>
          </div>

          <h1 className="gl-edit-title">Edit Botanical Profile</h1>
          <p className="gl-edit-subtitle">
            Update your sanctuary display name, review account permissions, and manage your botanical profile coordinates.
          </p>
        </div>
      </section>

      <main className="gl-edit-main">
        <div className="gl-edit-container">
          {loading ? (
            <div className="gl-edit-loading">
              <div className="gl-edit-spinner" />
              <span>Retrieving your sanctuary details...</span>
            </div>
          ) : (
            <div className="gl-edit-grid">
              <aside className="gl-edit-sidebar">
                <div className="gl-edit-card">
                  <div className="gl-avatar-preview-box">
                    <div className="gl-avatar-ring">
                      {avatarUrl ? (
                        <img
                          src={avatarUrl}
                          alt={name || "Member avatar"}
                          className="gl-avatar-img"
                        />
                      ) : (
                        <span>{getInitials(name)}</span>
                      )}
                    </div>

                    <h2 className="gl-avatar-user-name">
                      {name || "Botanical Member"}
                    </h2>
                    <p className="gl-avatar-user-email">{email}</p>

                    <div
                      className={`gl-avatar-role-tag ${isAdmin ? "admin" : ""}`}
                    >
                      <span className="gl-avatar-role-dot" />
                      <span>
                        {isAdmin ? "Sanctuary Admin" : "Active Botanical Member"}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="gl-edit-card">
                  <h3 className="gl-sidebar-section-title">
                    Account Coordinates
                  </h3>

                  <div className="gl-quick-links-list">
                    <a href="/profile" className="gl-quick-link-item">
                      <div className="gl-quick-link-left">
                        <svg
                          className="gl-quick-link-icon"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                        >
                          <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                          <circle cx="12" cy="13" r="4" />
                        </svg>
                        <span>Change Profile Photo</span>
                      </div>
                      <svg
                        className="gl-quick-link-arrow"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                      >
                        <path d="m9 18 6-6-6-6" />
                      </svg>
                    </a>

                    <a href="/change-email" className="gl-quick-link-item">
                      <div className="gl-quick-link-left">
                        <svg
                          className="gl-quick-link-icon"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                        >
                          <rect width="20" height="16" x="2" y="4" rx="2" />
                          <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                        </svg>
                        <span>Change Email (OTP)</span>
                      </div>
                      <svg
                        className="gl-quick-link-arrow"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                      >
                        <path d="m9 18 6-6-6-6" />
                      </svg>
                    </a>

                    <a href="/change-password" className="gl-quick-link-item">
                      <div className="gl-quick-link-left">
                        <svg
                          className="gl-quick-link-icon"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                        >
                          <rect width="18" height="11" x="3" y="11" rx="2" />
                          <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                        </svg>
                        <span>Change Password</span>
                      </div>
                      <svg
                        className="gl-quick-link-arrow"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                      >
                        <path d="m9 18 6-6-6-6" />
                      </svg>
                    </a>

                    {!isAdmin ? (
                      <a href="/addresses" className="gl-quick-link-item">
                        <div className="gl-quick-link-left">
                          <svg
                            className="gl-quick-link-icon"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                          >
                            <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                            <circle cx="12" cy="10" r="3" />
                          </svg>
                          <span>Manage Addresses</span>
                        </div>
                        <svg
                          className="gl-quick-link-arrow"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                        >
                          <path d="m9 18 6-6-6-6" />
                        </svg>
                      </a>
                    ) : (
                      <a
                        href="/admin"
                        className="gl-quick-link-item"
                        style={{ backgroundColor: "#f0fdf4" }}
                      >
                        <div className="gl-quick-link-left">
                          <svg
                            className="gl-quick-link-icon"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="#16533c"
                            strokeWidth="2.2"
                          >
                            <rect x="3" y="3" width="7" height="7" rx="1" />
                            <rect x="14" y="3" width="7" height="7" rx="1" />
                            <rect x="14" y="14" width="7" height="7" rx="1" />
                            <rect x="3" y="14" width="7" height="7" rx="1" />
                          </svg>
                          <span style={{ color: "#16533c", fontWeight: 700 }}>
                            Admin Console
                          </span>
                        </div>
                        <svg
                          className="gl-quick-link-arrow"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="#16533c"
                          strokeWidth="2.2"
                        >
                          <path d="m9 18 6-6-6-6" />
                        </svg>
                      </a>
                    )}
                  </div>
                </div>
              </aside>

              <section className="gl-form-card">
                <div className="gl-card-section-head">
                  <div className="gl-card-section-icon">
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
                      <circle cx="12" cy="7" r="4" />
                    </svg>
                  </div>
                  <div className="gl-card-section-text">
                    <h2>Personal Identity Details</h2>
                    <p>
                      Modify the display name used on your botanical orders and sanctuary membership.
                    </p>
                  </div>
                </div>

                {message && (
                  <div
                    className={`gl-edit-alert ${
                      isSuccess ? "success" : "error"
                    }`}
                    role="alert"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      {isSuccess ? (
                        <polyline points="20 6 9 17 4 12" />
                      ) : (
                        <>
                          <circle cx="12" cy="12" r="10" />
                          <line x1="12" y1="8" x2="12" y2="12" />
                          <line x1="12" y1="16" x2="12.01" y2="16" />
                        </>
                      )}
                    </svg>
                    <span>{message}</span>
                  </div>
                )}

                <form onSubmit={handleSaveProfile} className="gl-edit-form">
                  <div className="gl-field-block">
                    <div className="gl-field-label-row">
                      <label htmlFor="name-input" className="gl-field-label-title">
                        Full Name
                      </label>
                      <span className="gl-field-label-hint">Required</span>
                    </div>

                    <div className="gl-field-input-wrap">
                      <svg
                        className="gl-field-icon"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                        <circle cx="12" cy="7" r="4" />
                      </svg>
                      <input
                        id="name-input"
                        type="text"
                        required
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        placeholder="Enter your full name"
                        className={`gl-field-input ${
                          name && /\d/.test(name) ? "input-invalid" : ""
                        }`}
                        autoComplete="name"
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
                    <p className="gl-field-support-text">
                      This is the name that appears on your GreenLeaf orders, shipment labels, and account communications.
                    </p>
                  </div>

                  <div className="gl-field-block">
                    <div className="gl-field-label-row">
                      <label className="gl-field-label-title">
                        Registered Email Address
                      </label>
                      <span className="gl-field-label-hint">Primary contact</span>
                    </div>

                    <div className="gl-field-input-wrap readonly">
                      <svg
                        className="gl-field-icon"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <rect width="20" height="16" x="2" y="4" rx="2" />
                        <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                      </svg>
                      <input
                        type="email"
                        disabled
                        value={email}
                        className="gl-field-input readonly"
                      />
                      <span className="gl-readonly-badge">
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.4"
                        >
                          <polyline points="20 6 9 17 4 12" />
                        </svg>
                        <span>VERIFIED</span>
                      </span>
                    </div>

                    <p className="gl-field-support-text">
                      {isGoogleAuth ? (
                        <span>Your email address is securely managed through your Google Account.</span>
                      ) : (
                        <>
                          Email address changes require two-factor verification. Visit{" "}
                          <a href="/change-email">Email Change Verification</a> to update your email.
                        </>
                      )}
                    </p>
                  </div>

                  <div className="gl-field-block">
                    <div className="gl-field-label-row">
                      <label className="gl-field-label-title">
                        Sanctuary Role & Permissions
                      </label>
                      <span className="gl-field-label-hint">System Managed</span>
                    </div>

                    <div className="gl-field-input-wrap readonly">
                      <svg
                        className="gl-field-icon"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                      </svg>
                      <input
                        type="text"
                        disabled
                        value={
                          isAdmin
                            ? "Sanctuary Administrator (Full Management Access)"
                            : "Active Botanical Member (Order & Address Access)"
                        }
                        className="gl-field-input readonly"
                      />
                      <span className="gl-readonly-badge">
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                        >
                          <rect width="18" height="11" x="3" y="11" rx="2" />
                          <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                        </svg>
                        <span>PROTECTED</span>
                      </span>
                    </div>
                  </div>

                  <div className="gl-edit-actions-row">
                    <button
                      type="submit"
                      disabled={saving}
                      className="gl-edit-submit-btn"
                    >
                      {saving ? (
                        <span>Saving Changes...</span>
                      ) : (
                        <>
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.4"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                          <span>Save Changes</span>
                        </>
                      )}
                    </button>

                    <a href="/profile" className="gl-edit-cancel-btn">
                      Cancel
                    </a>
                  </div>
                </form>
              </section>
            </div>
          )}
        </div>
      </main>

      <footer className="gl-footer">
        <div className="gl-container">
          <div className="gl-footer-main">
            <div className="gl-footer-brand-col">
              <div className="gl-footer-logo-badge">
                <GreenLeafLogo className="gl-footer-logo-img" />
              </div>
              <p className="gl-footer-about">
                Cultivating tranquil botanical sanctuaries for mindful modern living.
              </p>
            </div>

            <div className="gl-footer-contact-col">
              <h3 className="gl-contact-heading">Direct Contact</h3>
              <ul className="gl-contact-list">
                <li>
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <rect width="20" height="16" x="2" y="4" rx="2" />
                    <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                  </svg>
                  <a href="mailto:support@greenleafplants.com">
                    support@greenleafplants.com
                  </a>
                </li>
                <li>
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <circle cx="12" cy="12" r="10" />
                    <polyline points="12 6 12 12 16 14" />
                  </svg>
                  <span>Mon-Fri 9am–6pm EST</span>
                </li>
              </ul>
            </div>
          </div>

          <div className="gl-footer-bottom">
            <p className="gl-copyright">
              © 2025 GreenLeaf Botanical Sanctuary Inc. All rights reserved.
            </p>
            <div className="gl-legal-links">
              <a href="#privacy">Privacy Policy</a>
              <a href="#terms">Terms of Service</a>
              <a href="#standards">Botanical Standards</a>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
