import { useState } from "react";
import "./GoogleSignInModal.css";
import { AUTH_API } from "../../config/api.js";

const presetGoogleAccounts = [
  {
    name: "Ashir Mp",
    email: "ashirmp2.0@gmail.com",
    color: "blue",
    initial: "A",
  },
  {
    name: "Akku",
    email: "akkugd8@gmail.com",
    color: "green",
    initial: "A",
  },
];

export default function GoogleSignInModal({
  isOpen,
  onClose,
  onSuccess,
  onError,
  mode = "signin",
}) {
  const [loadingAccount, setLoadingAccount] = useState(null);
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [customName, setCustomName] = useState("");
  const [customEmail, setCustomEmail] = useState("");
  const [customError, setCustomError] = useState("");

  if (!isOpen) return null;

  async function handleSelectAccount(account) {
    setLoadingAccount(account.email);
    setCustomError("");

    try {
      const response = await fetch(`${AUTH_API}/google`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          googleUser: {
            name: account.name,
            email: account.email,
            sub: `google-${account.email.replace(/[^a-zA-Z0-9]/g, "")}`,
            picture: "",
          },
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setLoadingAccount(null);
        setCustomError(data.message || "Google authentication failed.");
        onError?.(data.message || "Google authentication failed.");
        return;
      }

      onSuccess?.(data);
      onClose();
    } catch {
      setLoadingAccount(null);
      setCustomError("Unable to connect to the authentication server.");
      onError?.("Unable to connect to the authentication server.");
    }
  }

  function handleCustomSubmit(e) {
    e.preventDefault();
    const cleanEmail = customEmail.trim().toLowerCase();
    const cleanName = customName.trim();

    if (!cleanEmail || !cleanEmail.includes("@")) {
      setCustomError("Please enter a valid Google email address.");
      return;
    }

    if (cleanName && (!/^[a-zA-Z\s.-]{2,}$/.test(cleanName) || /\d/.test(cleanName) || cleanName.length < 2)) {
      setCustomError("Please enter a valid full name without numbers (letters only).");
      return;
    }

    handleSelectAccount({
      name: cleanName || "Botanical Member",
      email: cleanEmail,
    });
  }

  return (
    <div className="gsi-modal-overlay" onClick={onClose}>
      <div
        className="gsi-modal-card"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <button
          type="button"
          className="gsi-close-btn"
          onClick={onClose}
          aria-label="Close"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>

        {loadingAccount ? (
          <div className="gsi-loading-wrap">
            <div className="gsi-loading-spinner" />
            <h3 style={{ fontSize: "17px", fontWeight: 600, color: "#202124", margin: "0 0 6px 0" }}>
              Signing in to GreenLeaf...
            </h3>
            <p style={{ fontSize: "13px", color: "#5f6368", margin: 0 }}>
              Authenticating Google account ({loadingAccount})
            </p>
          </div>
        ) : (
          <>
            <div className="gsi-header">
              <svg className="gsi-google-logo" viewBox="0 0 24 24" aria-hidden="true">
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

              <h2 className="gsi-title">
                {mode === "signup" ? "Sign up with Google" : "Sign in with Google"}
              </h2>

              <p className="gsi-subtitle">
                <span>to continue to</span>
                <span className="gsi-app-pill">GreenLeaf Sanctuary</span>
              </p>
            </div>

            {customError && (
              <div
                style={{
                  backgroundColor: "#fce8e6",
                  color: "#c5221f",
                  padding: "10px 14px",
                  borderRadius: "8px",
                  fontSize: "12.5px",
                  marginBottom: "14px",
                  textAlign: "center",
                }}
              >
                {customError}
              </div>
            )}

            {!showCustomForm ? (
              <div className="gsi-account-list">
                {presetGoogleAccounts.map((account) => (
                  <button
                    key={account.email}
                    type="button"
                    className="gsi-account-item"
                    onClick={() => handleSelectAccount(account)}
                  >
                    <div className={`gsi-avatar-circle ${account.color}`}>
                      {account.initial}
                    </div>
                    <div className="gsi-account-details">
                      <p className="gsi-account-name">{account.name}</p>
                      <p className="gsi-account-email">{account.email}</p>
                    </div>
                    <svg
                      className="gsi-account-chevron"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <polyline points="9 18 15 12 9 6" />
                    </svg>
                  </button>
                ))}

                <button
                  type="button"
                  className="gsi-account-item"
                  onClick={() => setShowCustomForm(true)}
                >
                  <div className="gsi-avatar-circle custom">
                    <svg viewBox="0 0 24 24" fill="none" strokeWidth="2">
                      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                      <circle cx="12" cy="7" r="4" />
                    </svg>
                  </div>
                  <div className="gsi-account-details">
                    <p className="gsi-account-name">Use another Google account</p>
                    <p className="gsi-account-email">Enter your own Google email</p>
                  </div>
                  <svg
                    className="gsi-account-chevron"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <polyline points="9 18 15 12 9 6" />
                  </svg>
                </button>
              </div>
            ) : (
              <form onSubmit={handleCustomSubmit} className="gsi-custom-form">
                <div>
                  <label className="gsi-form-label">Full Name</label>
                  <input
                    type="text"
                    placeholder="e.g. Eleanor Vance"
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    className={`gsi-form-input ${
                      customName && /\d/.test(customName) ? "input-invalid" : ""
                    }`}
                    autoFocus
                  />
                  {customName && /\d/.test(customName) && (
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

                <div>
                  <label className="gsi-form-label">Google Email Address</label>
                  <input
                    type="email"
                    placeholder="name@gmail.com"
                    value={customEmail}
                    onChange={(e) => setCustomEmail(e.target.value)}
                    className="gsi-form-input"
                    required
                  />
                </div>

                <div className="gsi-custom-actions">
                  <button type="submit" className="gsi-btn-primary">
                    Continue with Google
                  </button>
                  <button
                    type="button"
                    className="gsi-btn-cancel"
                    onClick={() => {
                      setShowCustomForm(false);
                      setCustomError("");
                    }}
                  >
                    Back
                  </button>
                </div>
              </form>
            )}

            <p className="gsi-notice">
              To continue, Google will share your name, email address, and profile
              picture with GreenLeaf Sanctuary. See our{" "}
              <a href="#privacy">Privacy Policy</a> and{" "}
              <a href="#terms">Terms of Service</a>.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
