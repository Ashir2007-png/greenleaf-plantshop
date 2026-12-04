import { useState } from "react";
import { CLOUDINARY_ASSETS } from "../../config/cloudinaryAssets.js";
import "../auth/ForgotPassword.css";
import GreenLeafLogo from "../../components/common/GreenLeafLogo.jsx";
import { AUTH_API } from "../../config/api.js";
import {
  clearAuthStorage,
  getAuthToken,
  getStoredUser,
} from "../../utils/auth.js";

export default function ChangeEmail() {
  const [newEmail, setNewEmail] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [isSuccess, setIsSuccess] = useState(false);

  const token = getAuthToken();

  const storedUser = getStoredUser();
  const isGoogleUser = Boolean(
    storedUser?.isGoogleAuth || storedUser?.googleId
  );

  async function handleSubmit(event) {
    event.preventDefault();
    setMessage("");

    const currentToken = getAuthToken();

    if (!currentToken) {
      window.location.replace("/login");
      return;
    }

    const cleanNewEmail = newEmail.trim().toLowerCase();
    if (!cleanNewEmail) {
      setIsSuccess(false);
      setMessage("Please enter your new email address.");
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanNewEmail)) {
      setIsSuccess(false);
      setMessage("Please enter a valid email address (e.g. name@example.com).");
      return;
    }

    if (cleanNewEmail.length > 254) {
      setIsSuccess(false);
      setMessage("Email address cannot exceed 254 characters.");
      return;
    }

    if (storedUser?.email && cleanNewEmail === storedUser.email.toLowerCase()) {
      setIsSuccess(false);
      setMessage("New email must be different from your current email.");
      return;
    }

    if (!currentPassword) {
      setIsSuccess(false);
      setMessage("Please enter your current password to verify your identity.");
      return;
    }

    setLoading(true);

    try {
      const response = await fetch(
        `${AUTH_API}/request-email-change`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${currentToken}`,
          },
          body: JSON.stringify({
            newEmail: cleanNewEmail,
            currentPassword: currentPassword,
          }),
        }
      );

      if (response.status === 401 || response.status === 403) {
        clearAuthStorage();
        window.location.replace("/login");
        return;
      }

      const data = await response.json();

      if (response.ok) {
        setIsSuccess(true);
        setMessage(
          data.message ||
            "Verification link sent! Please check your new email to confirm the change."
        );
        setNewEmail("");
        setCurrentPassword("");
      } else {
        setIsSuccess(false);
        setMessage(data.message || "Failed to update email. Please try again.");
      }
    } catch {
      setIsSuccess(false);
      setMessage("Unable to connect to the server. Please check your connection.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="gl-page-wrapper">
      <main className="gl-hero-section">
        <div className="gl-container gl-hero-grid">
          <section className="gl-hero-content">
            <a href="/" className="gl-page-brand-badge" title="Back to GreenLeaf Home">
              <GreenLeafLogo className="gl-page-brand-logo" />
            </a>
            <div className="gl-recovery-badge">
              <svg
                className="gl-badge-icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                <path d="m9 12 2 2 4-4" />
              </svg>
              <span>ACCOUNT SETTINGS</span>
            </div>

            <h1 className="gl-hero-title">Update your email address.</h1>

            <p className="gl-hero-desc">
              Keep your account and order notifications connected to your active email address.
            </p>

            <div className="gl-plant-card">
              <img
                src={CLOUDINARY_ASSETS.recoveryLeaves}
                alt="Curated green fittonia botanical specimen"
                className="gl-plant-img"
              />
              <div className="gl-plant-overlay" />
            </div>
          </section>

          <section className="gl-card-column">
            <div className="gl-reset-card">
              <div className="gl-card-avatar" aria-hidden="true">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect width="20" height="16" x="2" y="4" rx="2" />
                  <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                </svg>
              </div>

              {!token ? (
                <div className="gl-result-card">
                  <h2 className="gl-card-title">Sign In Required</h2>
                  <p className="gl-card-desc">
                    You must be logged into your GreenLeaf account to update your email address.
                  </p>
                  <a
                    href="/login"
                    className="gl-submit-btn"
                    style={{ textDecoration: "none", marginTop: "20px" }}
                  >
                    <span>Proceed to Login</span>
                  </a>
                </div>
              ) : isGoogleUser ? (
                <div className="gl-result-card">
                  <div
                    className="gl-result-icon-circle"
                    style={{
                      background: "#eef2ff",
                      color: "#4f46e5",
                      borderColor: "#c7d2fe",
                    }}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      style={{ width: "24px", height: "24px" }}
                      aria-hidden="true"
                    >
                      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                      <path d="m9 12 2 2 4-4" />
                    </svg>
                  </div>
                  <h2 className="gl-card-title">Google Managed Account</h2>
                  <p className="gl-card-desc">
                    Your account authenticates directly through Google. Email address updates are handled directly within your Google Account settings.
                  </p>
                  <a
                    href="/profile"
                    className="gl-submit-btn"
                    style={{ textDecoration: "none", marginTop: "20px" }}
                  >
                    <span>Return to Profile</span>
                  </a>
                </div>
              ) : isSuccess ? (
                <div className="gl-result-card">
                  <div className="gl-result-icon-circle gl-result-icon-success">
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  </div>
                  <h2 className="gl-card-title">Verification Link Sent!</h2>
                  <p className="gl-card-desc">{message}</p>
                  <a
                    href="/login"
                    className="gl-submit-btn"
                    style={{ textDecoration: "none", marginTop: "20px" }}
                  >
                    <span>Proceed to Login</span>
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
                  </a>
                </div>
              ) : (
                <>
                  <h2 className="gl-card-title">Change email address</h2>
                  <p className="gl-card-desc">
                    Enter your new email address and confirm with your current
                    password to receive a secure confirmation link.
                  </p>

                  <form onSubmit={handleSubmit} className="gl-form">
                    <div className="gl-form-group">
                      <div className="gl-field-header">
                        <label
                          htmlFor="change-email"
                          className="gl-field-label"
                        >
                          New Email Address
                        </label>
                        <span className="gl-field-hint">Required</span>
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
                          <rect width="20" height="16" x="2" y="4" rx="2" />
                          <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                        </svg>
                        <input
                          id="change-email"
                          type="email"
                          className="gl-input"
                          placeholder="newemail@example.com"
                          autoComplete="email"
                          value={newEmail}
                          onChange={(e) => setNewEmail(e.target.value)}
                          required
                        />
                      </div>
                    </div>

                    <div className="gl-form-group">
                      <div className="gl-field-header">
                        <label
                          htmlFor="change-password"
                          className="gl-field-label"
                        >
                          Current Password
                        </label>
                        <span className="gl-field-hint">For security</span>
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
                          <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
                          <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                        </svg>
                        <input
                          id="change-password"
                          type={showPassword ? "text" : "password"}
                          className="gl-input"
                          placeholder="Enter your current password"
                          autoComplete="current-password"
                          value={currentPassword}
                          onChange={(e) => setCurrentPassword(e.target.value)}
                          required
                        />
                        <button
                          type="button"
                          className="gl-password-toggle"
                          onClick={() => setShowPassword(!showPassword)}
                          aria-label={
                            showPassword ? "Hide password" : "Show password"
                          }
                        >
                          {showPassword ? (
                            <svg
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
                              <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
                              <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
                              <line x1="2" x2="22" y1="2" y2="22" />
                            </svg>
                          ) : (
                            <svg
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
                              <circle cx="12" cy="12" r="3" />
                            </svg>
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="gl-tip-box">
                      <svg
                        className="gl-tip-icon"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5" />
                        <path d="M9 18h6" />
                        <path d="M10 22h4" />
                      </svg>
                      <p className="gl-tip-text">
                        <strong>Security Note:</strong> Your current email remains
                        active until you click the confirmation link sent to your
                        new email address.
                      </p>
                    </div>

                    <button
                      type="submit"
                      className="gl-submit-btn"
                      disabled={loading}
                    >
                      <span>
                        {loading
                          ? "Sending verification link..."
                          : "Send Verification Link"}
                      </span>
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
                        role="alert"
                      >
                        {message}
                      </div>
                    )}
                  </form>
                </>
              )}

              <div className="gl-back-container">
                <a href="/login" className="gl-back-link">
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="m15 18-6-6 6-6" />
                  </svg>
                  <span>Back to Login</span>
                </a>
              </div>

            </div>
          </section>
        </div>
      </main>

    </div>
  );
}
