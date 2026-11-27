import { useState } from "react";
import plantImg from "../../assets/change-password-plant.jpg";
import "../auth/ForgotPassword.css";
import GreenLeafLogo from "../../components/common/GreenLeafLogo.jsx";
import { AUTH_API } from "../../config/api.js";

export default function ChangePassword() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [touched, setTouched] = useState({
    currentPassword: false,
    newPassword: false,
    confirmPassword: false,
  });
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [isSuccess, setIsSuccess] = useState(false);

  function getNewPasswordError(val, isTouched) {
    if (!isTouched && !submitted) return "";
    if (!val) return "New password is required";
    if (val.length < 8) return "New password must be at least 8 characters long";
    if (!/[A-Z]/.test(val)) return "New password must contain at least one uppercase letter";
    if (!/[a-z]/.test(val)) return "New password must contain at least one lowercase letter";
    if (!/[0-9]/.test(val)) return "New password must contain at least one number";
    if (!/[!@#$%^&*(),.?":{}|<>_\-+=[\]\\]/.test(val)) return "New password must contain at least one special character";
    return "";
  }

  function getConfirmPasswordError(val, passVal, isTouched) {
    if (!isTouched && !submitted) return "";
    if (!val) return "Please confirm your new password";
    if (val !== passVal) return "New passwords do not match";
    return "";
  }

  const newPasswordError = getNewPasswordError(newPassword, touched.newPassword);
  const confirmPasswordError = getConfirmPasswordError(confirmPassword, newPassword, touched.confirmPassword);

  const token =
    localStorage.getItem("greenleafToken") ||
    sessionStorage.getItem("greenleafToken") ||
    localStorage.getItem("token") ||
    sessionStorage.getItem("token");

  const storedUser = (() => {
    try {
      const s =
        localStorage.getItem("greenleafUser") ||
        sessionStorage.getItem("greenleafUser");
      return s ? JSON.parse(s) : null;
    } catch {
      return null;
    }
  })();
  const isGoogleUser = Boolean(
    storedUser?.isGoogleAuth || storedUser?.googleId
  );

  async function handleSubmit(event) {
    event.preventDefault();
    setMessage("");
    setSubmitted(true);
    setTouched({
      currentPassword: true,
      newPassword: true,
      confirmPassword: true,
    });

    if (!token) {
      window.location.replace("/login");
      return;
    }

    if (!currentPassword) {
      setIsSuccess(false);
      setMessage("Current password is required.");
      return;
    }

    const pErr = getNewPasswordError(newPassword, true);
    const cErr = getConfirmPasswordError(confirmPassword, newPassword, true);

    if (pErr || cErr) {
      setIsSuccess(false);
      setMessage(pErr || cErr);
      return;
    }

    if (currentPassword === newPassword) {
      setIsSuccess(false);
      setMessage("New password must be different from your current password.");
      return;
    }

    setLoading(true);

    try {
      const response = await fetch(
        `${AUTH_API}/change-password`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ currentPassword, newPassword }),
        }
      );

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
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
        localStorage.removeItem("greenleafToken");
        sessionStorage.removeItem("greenleafToken");
        localStorage.removeItem("token");
        sessionStorage.removeItem("token");
        setMessage(
          data.message || "Password changed successfully! Redirecting to sign in..."
        );
        setTimeout(() => {
          window.location.replace("/login");
        }, 1500);
      } else {
        setIsSuccess(false);
        setMessage(
          data.message || "Failed to change password. Please check your current password."
        );
      }
    } catch {
      setIsSuccess(false);
      setMessage("Could not connect to the server. Please try again.");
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
              <span>ACCOUNT CREDENTIALS</span>
            </div>

            <h1 className="gl-hero-title">Update your password.</h1>

            <p className="gl-hero-desc">
              Keep your botanical sanctuary account secure by choosing a strong, unique master password.
            </p>

            <div className="gl-plant-card">
              <img
                src={plantImg}
                alt="Curated botanical monstera specimen"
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
                  <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
              </div>

              {!token ? (
                <div className="gl-result-card">
                  <h2 className="gl-card-title">Sign In Required</h2>
                  <p className="gl-card-desc">
                    You must be logged into your GreenLeaf account to update your master password.
                  </p>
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
                    Your account authenticates directly through Google. Password modifications are not required on GreenLeaf; your security is safely managed by Google.
                  </p>
                  <a
                    href="/profile"
                    className="gl-submit-btn"
                    style={{ textDecoration: "none", marginTop: "20px" }}
                  >
                    <span>Return to Sanctuary Profile</span>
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
                  <h2 className="gl-card-title">Password Updated!</h2>
                  <p className="gl-card-desc">
                    Your password has been changed successfully. You can return to your profile or sign in again whenever needed.
                  </p>

                  <a
                    href="/profile"
                    className="gl-submit-btn"
                    style={{ textDecoration: "none", marginTop: "20px" }}
                  >
                    <span>Return to Profile</span>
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

                  <div className="gl-links-row" style={{ marginTop: "16px" }}>
                    <a href="/login" className="gl-return-link">
                      Sign in with new password
                    </a>
                  </div>
                </div>
              ) : (
                <>
                  <h2 className="gl-card-title">Change Password</h2>
                  <p className="gl-card-desc">
                    Enter your existing password and choose a secure new password for your account.
                  </p>

                  <form onSubmit={handleSubmit} className="gl-form">
                    <div className="gl-form-group">
                      <div className="gl-field-header">
                        <label
                          htmlFor="current-password"
                          className="gl-field-label"
                        >
                          Current Password
                        </label>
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
                        <input
                          id="current-password"
                          type={showCurrentPassword ? "text" : "password"}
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
                          onClick={() =>
                            setShowCurrentPassword(!showCurrentPassword)
                          }
                          aria-label={
                            showCurrentPassword
                              ? "Hide current password"
                              : "Show current password"
                          }
                        >
                          {showCurrentPassword ? (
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

                    <div className="gl-form-group">
                      <div className="gl-field-header">
                        <label
                          htmlFor="new-password"
                          className="gl-field-label"
                        >
                          New Password
                        </label>
                        <span className="gl-field-hint">Min. 8 characters</span>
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
                        <input
                          id="new-password"
                          type={showNewPassword ? "text" : "password"}
                          className={`gl-input ${
                            newPasswordError ? "gl-input-error" : ""
                          }`}
                          placeholder="Enter new strong password"
                          autoComplete="new-password"
                          value={newPassword}
                          onChange={(e) => {
                            setNewPassword(e.target.value);
                            if (!touched.newPassword) {
                              setTouched((prev) => ({
                                ...prev,
                                newPassword: true,
                              }));
                            }
                          }}
                          required
                        />
                        <button
                          type="button"
                          className="gl-password-toggle"
                          onClick={() => setShowNewPassword(!showNewPassword)}
                          aria-label={
                            showNewPassword
                              ? "Hide new password"
                              : "Show new password"
                          }
                        >
                          {showNewPassword ? (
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
                      {newPasswordError && (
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
                          <span>{newPasswordError}</span>
                        </div>
                      )}
                      {newPassword && (
                        <div className="gl-password-hints">
                          <div
                            className={`gl-password-hint-item ${
                              newPassword.length >= 8 ? "is-valid" : ""
                            }`}
                          >
                            <svg
                              className="gl-password-hint-icon"
                              viewBox="0 0 24 24"
                              fill="none"
                              strokeWidth="2.5"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              {newPassword.length >= 8 ? (
                                <polyline points="20 6 9 17 4 12" />
                              ) : (
                                <circle cx="12" cy="12" r="9" />
                              )}
                            </svg>
                            <span>At least 8 characters</span>
                          </div>
                          <div
                            className={`gl-password-hint-item ${
                              /[A-Z]/.test(newPassword) && /[a-z]/.test(newPassword)
                                ? "is-valid"
                                : ""
                            }`}
                          >
                            <svg
                              className="gl-password-hint-icon"
                              viewBox="0 0 24 24"
                              fill="none"
                              strokeWidth="2.5"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              {/[A-Z]/.test(newPassword) && /[a-z]/.test(newPassword) ? (
                                <polyline points="20 6 9 17 4 12" />
                              ) : (
                                <circle cx="12" cy="12" r="9" />
                              )}
                            </svg>
                            <span>Uppercase and lowercase letters</span>
                          </div>
                          <div
                            className={`gl-password-hint-item ${
                              /[0-9]/.test(newPassword) ? "is-valid" : ""
                            }`}
                          >
                            <svg
                              className="gl-password-hint-icon"
                              viewBox="0 0 24 24"
                              fill="none"
                              strokeWidth="2.5"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              {/[0-9]/.test(newPassword) ? (
                                <polyline points="20 6 9 17 4 12" />
                              ) : (
                                <circle cx="12" cy="12" r="9" />
                              )}
                            </svg>
                            <span>At least one number (0-9)</span>
                          </div>
                          <div
                            className={`gl-password-hint-item ${
                              /[!@#$%^&*(),.?":{}|<>_\-+=[\]\\]/.test(newPassword)
                                ? "is-valid"
                                : ""
                            }`}
                          >
                            <svg
                              className="gl-password-hint-icon"
                              viewBox="0 0 24 24"
                              fill="none"
                              strokeWidth="2.5"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              {/[!@#$%^&*(),.?":{}|<>_\-+=[\]\\]/.test(
                                newPassword
                              ) ? (
                                <polyline points="20 6 9 17 4 12" />
                              ) : (
                                <circle cx="12" cy="12" r="9" />
                              )}
                            </svg>
                            <span>At least one special character (!@#$...)</span>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="gl-form-group">
                      <div className="gl-field-header">
                        <label
                          htmlFor="confirm-password"
                          className="gl-field-label"
                        >
                          Confirm New Password
                        </label>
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
                        <input
                          id="confirm-password"
                          type={showConfirmPassword ? "text" : "password"}
                          className={`gl-input ${
                            confirmPasswordError ? "gl-input-error" : ""
                          }`}
                          placeholder="Re-type new password"
                          autoComplete="new-password"
                          value={confirmPassword}
                          onChange={(e) => {
                            setConfirmPassword(e.target.value);
                            if (!touched.confirmPassword) {
                              setTouched((prev) => ({
                                ...prev,
                                confirmPassword: true,
                              }));
                            }
                          }}
                          required
                        />
                        <button
                          type="button"
                          className="gl-password-toggle"
                          onClick={() =>
                            setShowConfirmPassword(!showConfirmPassword)
                          }
                          aria-label={
                            showConfirmPassword
                              ? "Hide confirm password"
                              : "Show confirm password"
                          }
                        >
                          {showConfirmPassword ? (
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
                      {confirmPasswordError && (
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
                          <span>{confirmPasswordError}</span>
                        </div>
                      )}
                    </div>

                    {message && (
                      <div
                        className={
                          isSuccess ? "gl-success-alert" : "gl-error-alert"
                        }
                        role="alert"
                      >
                        <svg
                          className="gl-alert-icon"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                        >
                          {isSuccess ? (
                            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                          ) : (
                            <>
                              <circle cx="12" cy="12" r="10" />
                              <line x1="12" y1="8" x2="12" y2="12" />
                              <line x1="12" y1="16" x2="12.01" y2="16" />
                            </>
                          )}
                          {isSuccess && <polyline points="22 4 12 14.01 9 11.01" />}
                        </svg>
                        <span>{message}</span>
                      </div>
                    )}

                    <button
                      type="submit"
                      className="gl-submit-btn"
                      disabled={loading}
                    >
                      {loading ? (
                        <>
                          <span className="gl-spinner" aria-hidden="true" />
                          <span>Updating Password...</span>
                        </>
                      ) : (
                        <>
                          <span>Update Password</span>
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
                        </>
                      )}
                    </button>
                  </form>
                </>
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
