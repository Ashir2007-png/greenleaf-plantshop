import { useEffect, useRef, useState } from "react";
import verifyPlantImg from "../../assets/verify-plant.jpg";
import "./VerifyEmail.css";
import GreenLeafLogo from "../../components/common/GreenLeafLogo.jsx";
import { AUTH_API } from "../../config/api.js";

export default function VerifyEmail() {
  const params = new URLSearchParams(window.location.search);
  const userId = params.get("userId") || "";
  const token = params.get("token") || "";

  const [loading, setLoading] = useState(Boolean(userId && token));
  const [success, setSuccess] = useState(false);
  const [verifiedEmail, setVerifiedEmail] = useState("");
  const [message, setMessage] = useState(() => {
    if (!userId || !token) {
      return "To verify your email address, please use the secure link sent to your inbox. If you need a new link, you can request one below.";
    }
    return "Authenticating your email verification token with the GreenLeaf registry...";
  });

  const tokenInStorage =
    typeof window !== "undefined"
      ? localStorage.getItem("greenleafToken") ||
        sessionStorage.getItem("greenleafToken") ||
        localStorage.getItem("token") ||
        sessionStorage.getItem("token")
      : null;

  const started = useRef(false);

  useEffect(() => {
    if (!userId || !token) {
      setLoading(false);
      return;
    }

    if (started.current) return;
    started.current = true;

    async function verify() {
      try {
        const response = await fetch(
          `${AUTH_API}/verify-email-change`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ userId, token }),
          }
        );

        const data = await response.json().catch(() => ({}));

        if (response.ok) {
          setSuccess(true);
          window.history.replaceState({}, "", "/verify-email");
          const newEmail = data.email || "";
          setVerifiedEmail(newEmail);
          setMessage(
            data.message ||
              "Your email address has been successfully updated. You can now use your new credentials across the sanctuary."
          );

          try {
            const rawUser =
              localStorage.getItem("greenleafUser") ||
              sessionStorage.getItem("greenleafUser");
            if (rawUser && newEmail) {
              const parsed = JSON.parse(rawUser);
              parsed.email = newEmail;
              const serialized = JSON.stringify(parsed);
              if (localStorage.getItem("greenleafUser")) {
                localStorage.setItem("greenleafUser", serialized);
              }
              if (sessionStorage.getItem("greenleafUser")) {
                sessionStorage.setItem("greenleafUser", serialized);
              }
            }
          } catch {
          }
        } else {
          setSuccess(false);
          setMessage(
            data.message ||
              "This verification link is invalid, expired, or has already been used. Please request a new one."
          );
        }
      } catch {
        setSuccess(false);
        setMessage(
          "Unable to connect to the sanctuary server. Please check your internet connection and try again."
        );
      } finally {
        setLoading(false);
      }
    }

    verify();
  }, [userId, token]);

  return (
    <div className="gl-verify-page">
      <div className="gl-verify-topbar">
        <div className="gl-verify-topbar-inner">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10z" />
            <path d="M7 21h10" />
          </svg>
          <span>
            GreenLeaf Botanical Sanctuary • Mindful Plant Care & Curated Living
          </span>
        </div>
      </div>

      <header className="gl-verify-navbar">
        <div className="gl-verify-navbar-inner">
          <a href="/" title="Back to GreenLeaf Home">
            <GreenLeafLogo className="gl-verify-brand-logo" />
          </a>

          <nav className="gl-verify-nav-links">
            <a href="/" className="gl-verify-nav-link">
              Home
            </a>
            <a href="/profile" className="gl-verify-nav-link">
              My Profile
            </a>
            <a href="/addresses" className="gl-verify-nav-link">
              Addresses
            </a>
          </nav>

          <a
            href={tokenInStorage ? "/profile" : "/login"}
            className="gl-verify-secondary-link"
            style={{ fontWeight: 700, color: "#16533c" }}
          >
            {tokenInStorage ? "My Profile →" : "Sign In →"}
          </a>
        </div>
      </header>

      <main className="gl-verify-hero">
        <div className="gl-verify-container">
          <div className="gl-verify-grid">
            <section className="gl-verify-hero-content">
              <div className="gl-verify-badge">
                <svg
                  className="gl-badge-icon"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
                  <polyline points="22 4 12 14.01 9 11.01" />
                </svg>
                <span>EMAIL VERIFICATION</span>
              </div>

              <h1 className="gl-verify-title">
                {loading
                  ? "Authenticating link..."
                  : success
                  ? "Email verified & updated."
                  : "Verify your email address."}
              </h1>

              <p className="gl-verify-desc">
                {loading
                  ? "Please hold on while we verify your secure cryptographic link with the registry."
                  : success
                  ? "Your primary sanctuary email address has been authenticated and updated in your account registry."
                  : "Confirming your email coordinates keeps your botanical orders, delivery updates, and account secure."}
              </p>

              <div className="gl-verify-plant-card">
                <img
                  src={verifyPlantImg}
                  alt="Vibrant emerald botanical sanctuary specimen"
                  className="gl-verify-plant-img"
                />
                <div className="gl-verify-plant-overlay" />
                <div className="gl-verify-plant-badge">
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                  >
                    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  </svg>
                  <span>End-to-End Cryptographic Handshake</span>
                </div>
              </div>
            </section>

            <section className="gl-verify-box-wrap">
              <div className="gl-verify-main-box">
                {loading && (
                  <div>
                    <div className="gl-verify-spinner" />
                    <h2 className="gl-verify-box-title">
                      Verifying Your Email...
                    </h2>
                    <p className="gl-verify-box-text">
                      Please hold on while we authenticate your secure verification
                      token with the botanical registry.
                    </p>
                  </div>
                )}

                {!loading && success && (
                  <div>
                    <div className="gl-verify-icon-circle gl-verify-icon-success">
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    </div>

                    <h2 className="gl-verify-box-title">Email Verified!</h2>

                    <div className="gl-verified-email-box">
                      <div className="gl-verified-email-box-head">
                        <span className="gl-verified-badge-label">
                          <svg
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.4"
                          >
                            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                            <polyline points="9 12 11 14 15 10" />
                          </svg>
                          CONFIRMED EMAIL
                        </span>
                        <span className="gl-verified-status-pill">
                          ● Active
                        </span>
                      </div>

                      <div className="gl-verified-email-row">
                        <svg
                          className="gl-verified-mail-icon"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                        >
                          <rect width="20" height="16" x="2" y="4" rx="2" />
                          <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                        </svg>
                        <span className="gl-verified-email-address">
                          {verifiedEmail || "Email Updated"}
                        </span>
                      </div>

                      <p className="gl-verified-email-note">
                        Connected to your GreenLeaf customer portal and plant shipments.
                      </p>
                    </div>

                    <p className="gl-verify-box-text">{message}</p>

                    <div className="gl-verify-actions">
                      <a
                        href={tokenInStorage ? "/profile" : "/login"}
                        className="gl-verify-primary-btn"
                      >
                        <span>
                          {tokenInStorage
                            ? "Go to My Profile"
                            : "Proceed to Sign In"}
                        </span>
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M5 12h14" />
                          <path d="m12 5 7 7-7 7" />
                        </svg>
                      </a>

                      <a href="/" className="gl-verify-secondary-link">
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                        >
                          <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                        </svg>
                        <span>Back to Sanctuary Home</span>
                      </a>
                    </div>
                  </div>
                )}

                {!loading && !success && (
                  <div>
                    <div className="gl-verify-icon-circle gl-verify-icon-warning">
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <circle cx="12" cy="12" r="10" />
                        <line x1="12" y1="8" x2="12" y2="12" />
                        <line x1="12" y1="16" x2="12.01" y2="16" />
                      </svg>
                    </div>

                    <h2 className="gl-verify-box-title">
                      {userId && token
                        ? "Link Inactive or Used"
                        : "Verification Link Required"}
                    </h2>

                    <p className="gl-verify-box-text">{message}</p>

                    <div className="gl-verify-notice-box">
                      <svg
                        className="gl-verify-notice-icon"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                      >
                        <circle cx="12" cy="12" r="10" />
                        <polyline points="12 6 12 12 16 14" />
                      </svg>
                      <p className="gl-verify-notice-text">
                        <strong>Security Reminder:</strong> GreenLeaf email
                        verification links are valid for 15 minutes and can only
                        be used once to safeguard your account.
                      </p>
                    </div>

                    <div className="gl-verify-actions">
                      <a
                        href="/change-email"
                        className="gl-verify-primary-btn"
                      >
                        <span>Request a New Verification Link</span>
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M5 12h14" />
                          <path d="m12 5 7 7-7 7" />
                        </svg>
                      </a>

                      <a
                        href={tokenInStorage ? "/profile" : "/login"}
                        className="gl-verify-secondary-link"
                      >
                        <svg
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                        >
                          <path d="m15 18-6-6 6-6" />
                        </svg>
                        <span>
                          {tokenInStorage
                            ? "Return to Profile"
                            : "Back to Login"}
                        </span>
                      </a>
                    </div>
                  </div>
                )}
              </div>
            </section>
          </div>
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
