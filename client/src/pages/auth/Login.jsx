import { useEffect, useState } from "react";
import "./ForgotPassword.css";
import "./Login.css";
import GreenLeafLogo from "../../components/common/GreenLeafLogo.jsx";
import GoogleSignInModal from "../../components/auth/GoogleSignInModal.jsx";
import { triggerGoogleSignIn } from "../../utils/googleAuthHelper.js";
import { AUTH_API } from "../../config/api.js";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);

  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [isSuccess, setIsSuccess] = useState(false);
  const [isGoogleModalOpen, setIsGoogleModalOpen] = useState(false);
  const [emailTouched, setEmailTouched] = useState(false);
  const [formSubmitted, setFormSubmitted] = useState(false);

  function getEmailError(val, isTouched) {
    if (!isTouched && !formSubmitted) return "";
    const clean = (val || "").trim().toLowerCase();
    if (!clean) return "Email address is required";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean)) return "Please enter a valid email address (e.g. name@example.com)";
    if (clean.length > 254) return "Email address cannot exceed 254 characters";
    return "";
  }

  function getSafeRedirectUrl() {
    if (typeof window === "undefined") return "/";
    const params = new URLSearchParams(window.location.search);
    const redirect = params.get("redirect");
    if (redirect && redirect.startsWith("/") && !redirect.startsWith("//")) {
      return redirect;
    }
    return "/";
  }

  const redirectParam = typeof window !== "undefined"
    ? new URLSearchParams(window.location.search).get("redirect")
    : null;
  const registerUrl = redirectParam && redirectParam.startsWith("/") && !redirectParam.startsWith("//")
    ? `/register?redirect=${encodeURIComponent(redirectParam)}`
    : "/register";

  const emailError = getEmailError(email, emailTouched);

  const [checkingAuth] = useState(() => {
    const existingToken =
      localStorage.getItem("greenleafToken") ||
      sessionStorage.getItem("greenleafToken") ||
      localStorage.getItem("token") ||
      sessionStorage.getItem("token");
    return Boolean(existingToken);
  });

  useEffect(() => {
    const existingToken =
      localStorage.getItem("greenleafToken") ||
      sessionStorage.getItem("greenleafToken") ||
      localStorage.getItem("token") ||
      sessionStorage.getItem("token");

    if (existingToken) {
      let target = getSafeRedirectUrl();
      try {
        const raw =
          localStorage.getItem("greenleafUser") ||
          sessionStorage.getItem("greenleafUser");
        if (raw && JSON.parse(raw).role === "admin") {
          target = "/admin";
        }
      } catch {}
      window.location.replace(target);
    }
  }, []);

  useEffect(() => {
    function handlePageShow() {
      const existingToken =
        localStorage.getItem("greenleafToken") ||
        sessionStorage.getItem("greenleafToken") ||
        localStorage.getItem("token") ||
        sessionStorage.getItem("token");

      if (existingToken) {
        setEmail("");
        setPassword("");
        let target = getSafeRedirectUrl();
        try {
          const raw =
            localStorage.getItem("greenleafUser") ||
            sessionStorage.getItem("greenleafUser");
          if (raw && JSON.parse(raw).role === "admin") {
            target = "/admin";
          }
        } catch {}
        window.location.replace(target);
      }
    }

    window.addEventListener("pageshow", handlePageShow);
    return () => window.removeEventListener("pageshow", handlePageShow);
  }, []);

  function completeAuth(data) {
    const storage = rememberMe ? localStorage : sessionStorage;
    localStorage.removeItem("greenleafToken");
    sessionStorage.removeItem("greenleafToken");
    localStorage.removeItem("token");
    sessionStorage.removeItem("token");
    localStorage.removeItem("greenleafUser");
    sessionStorage.removeItem("greenleafUser");

    storage.setItem("greenleafToken", data.token);
    storage.setItem("token", data.token);
    if (data.user) {
      storage.setItem("greenleafUser", JSON.stringify(data.user));
    }

    let role = data.user?.role;
    if (!role && data.token) {
      try {
        const payload = JSON.parse(atob(data.token.split(".")[1]));
        role = payload.role;
      } catch {
      }
    }

    setEmail("");
    setPassword("");
    try {
      document.querySelector(".login-form")?.reset();
    } catch {}

    setIsSuccess(true);
    sessionStorage.setItem("greenleafJustLoggedIn", "true");
    if (data.user?.name) {
      sessionStorage.setItem("greenleafWelcomeUser", data.user.name);
    }

    if (role === "admin") {
      setMessage("Administrator verified. Entering Sanctuary Console...");
      setTimeout(() => {
        window.location.replace("/admin");
      }, 400);
      return;
    }

    const targetUrl = getSafeRedirectUrl();
    setMessage(`Welcome back, ${data.user?.name || "Member"}! Entering Sanctuary...`);
    setTimeout(() => {
      window.location.replace(targetUrl);
    }, 500);
  }

  function handleGoogleLogin() {
    setMessage("");
    const clientId =
      import.meta.env.VITE_GOOGLE_CLIENT_ID || window.VITE_GOOGLE_CLIENT_ID;

    if (clientId && (window.google?.accounts?.oauth2 || window.google?.accounts?.id)) {
      triggerGoogleSignIn({
        onStart: () => setLoading(true),
        onSuccess: (data) => {
          setLoading(false);
          completeAuth(data);
        },
        onError: (err) => {
          setLoading(false);
          setIsSuccess(false);
          setMessage(err || "Google sign in failed.");
        },
      });
    } else {
      setIsGoogleModalOpen(true);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setMessage("");
    setFormSubmitted(true);
    setEmailTouched(true);

    const cleanEmail = email.trim().toLowerCase();
    const emailErr = getEmailError(cleanEmail, true);
    if (emailErr) {
      setIsSuccess(false);
      setMessage(emailErr);
      return;
    }

    if (!password) {
      setIsSuccess(false);
      setMessage("Please enter your password.");
      return;
    }

    setLoading(true);

    try {
      const response = await fetch(`${AUTH_API}/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: cleanEmail, password }),
      });

      const data = await response.json();

      if (!response.ok) {
        setIsSuccess(false);
        setMessage(data.message || "Sign in failed. Please check your credentials.");
        return;
      }

      setEmail("");
      setPassword("");
      try {
        event.target.reset();
      } catch {}
      completeAuth(data);
    } catch {
      setIsSuccess(false);
      setMessage("Unable to connect to the server. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  if (checkingAuth) {
    return (
      <div
        className="login-page-wrapper"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          minHeight: "100vh",
          backgroundColor: "#f4f7f4",
        }}
      >
        <div style={{ textAlign: "center", color: "#2d6a4f" }}>
          <GreenLeafLogo
            variant="dark"
            style={{ height: "48px", width: "auto", margin: "0 auto 16px" }}
          />
          <p
            style={{
              fontSize: "1rem",
              fontWeight: 500,
              color: "#2d6a4f",
              margin: 0,
            }}
          >
            Redirecting to your sanctuary...
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="login-page-wrapper">
      <div className="login-top-bar" />

      <main className="login-main-section">
        <div className="login-card-container">
          <section className="login-left-panel">
            <a href="/" className="login-brand-logo-wrap" title="Back to GreenLeaf Home">
              <GreenLeafLogo variant="dark" className="login-brand-logo-img" />
            </a>

            <div className="login-quote-card">
              <h2 className="login-quote-text">
                “To plant a garden is to believe in tomorrow.”
              </h2>
              <p className="login-quote-author">Audrey Hepburn</p>
            </div>

            <div className="login-left-badge">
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
              <span>Curated Botanical Sanctuary</span>
            </div>
          </section>

          <section className="login-right-panel">
            <div className="login-pill-badge">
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
                <path d="M2 21c0-3 1.85-5.36 5.08-6" />
              </svg>
              <span>Member Sign In</span>
            </div>

            <h1 className="login-title">Sign in to your account</h1>
            <p className="login-subtitle">
              Sign in to manage your collection and track your botanical orders.
            </p>

            <form onSubmit={handleSubmit} className="login-form">
              <div className="login-field-group">
                <div className="login-label-row">
                  <label htmlFor="login-email" className="login-label">
                    Email Address
                  </label>
                  <span className="login-required-text">Required</span>
                </div>

                <div className="login-input-wrapper">
                  <svg
                    className="login-input-icon"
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
                    id="login-email"
                    type="email"
                    className={`login-input ${emailError ? "input-invalid" : ""}`}
                    placeholder="name@example.com"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (!emailTouched) setEmailTouched(true);
                    }}
                    onBlur={() => setEmailTouched(true)}
                    required
                  />
                </div>
                {emailError && (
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
                    <span>{emailError}</span>
                  </div>
                )}
              </div>

              <div className="login-field-group">
                <div className="login-label-row">
                  <label htmlFor="login-password" className="login-label">
                    Password
                  </label>
                  <span className="login-required-text">Required</span>
                </div>

                <div className="login-input-wrapper">
                  <svg
                    className="login-input-icon"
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
                    id="login-password"
                    type={showPassword ? "text" : "password"}
                    className="login-input"
                    placeholder="Enter your password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                  <button
                    type="button"
                    className="login-eye-btn"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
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

              <div className="login-options-row">
                <label className="login-checkbox-label">
                  <input
                    type="checkbox"
                    className="login-checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                  />
                  <span>Remember me</span>
                </label>

                <a href="/forgot-password" className="login-forgot-link">
                  Forgot Password?
                </a>
              </div>

              <button
                type="submit"
                className="login-submit-btn"
                disabled={loading}
              >
                <span>{loading ? "Signing In..." : "Sign In"}</span>
                <svg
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
                  className={`login-status-message ${
                    isSuccess ? "login-status-success" : "login-status-error"
                  }`}
                  role="status"
                >
                  {message}
                </div>
              )}
            </form>

            <div className="login-divider-row">
              <span className="login-divider-line" />
              <span className="login-divider-text">Or continue with</span>
              <span className="login-divider-line" />
            </div>

            <button
              type="button"
              className="login-google-btn"
              title="Continue with Google"
              onClick={handleGoogleLogin}
              disabled={loading}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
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
              <span>Continue with Google</span>
            </button>

            <div className="login-register-box">
              <span className="login-register-text">
                Don't have an account?
                <a href={registerUrl} className="login-register-link">
                  Create an account
                </a>
              </span>
            </div>
          </section>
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
              <h4 className="gl-contact-heading">Direct Contact</h4>
              <ul className="gl-contact-list">
                <li>
                  <svg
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
                    aria-hidden="true"
                  >
                    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                  </svg>
                  <span>+1 (800) 456–7890</span>
                </li>

                <li>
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
                    <polyline points="12 6 12 12 16 14" />
                  </svg>
                  <span>Mon-Fri 9am–6pm EST</span>
                </li>
              </ul>

              <div className="gl-social-section">
                <span className="gl-social-title">Cultivate Socially</span>
                <div className="gl-social-links">
                  <a
                    href="/"
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="GreenLeaf Botanical Website"
                    className="gl-social-btn"
                    title="GreenLeaf Botanical Website"
                  >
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
                      <line x1="2" x2="22" y1="12" y2="12" />
                      <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10z" />
                    </svg>
                  </a>

                  <a
                    href="https://www.instagram.com/houseplantclub/"
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Plants Community on Instagram"
                    className="gl-social-btn"
                    title="Plants Community on Instagram"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
                      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                      <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
                    </svg>
                  </a>

                  <a
                    id="botanical-community"
                    href="https://www.reddit.com/r/houseplants/"
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="Botanical Plant Community"
                    className="gl-social-btn"
                    title="Botanical Plant Community"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
                      <path d="M2 21c0-3 1.85-5.36 5.08-6" />
                    </svg>
                  </a>
                </div>
              </div>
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

      <GoogleSignInModal
        isOpen={isGoogleModalOpen}
        onClose={() => setIsGoogleModalOpen(false)}
        mode="signin"
        onSuccess={(data) => {
          completeAuth(data);
        }}
        onError={(err) => {
          setIsSuccess(false);
          setMessage(err);
        }}
      />
    </div>
  );
}