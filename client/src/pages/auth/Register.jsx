import { useEffect, useRef, useState } from "react";
import "./Login.css";
import "./Register.css";
import GreenLeafLogo from "../../components/common/GreenLeafLogo.jsx";
import GoogleSignInModal from "../../components/auth/GoogleSignInModal.jsx";
import { triggerGoogleSignIn } from "../../utils/googleAuthHelper.js";

import { AUTH_API as authUrl } from "../../config/api.js";

export default function Register() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [checkingAuth] = useState(() => {
    const existingToken =
      localStorage.getItem("greenleafToken") ||
      sessionStorage.getItem("greenleafToken") ||
      localStorage.getItem("token") ||
      sessionStorage.getItem("token");
    return Boolean(existingToken);
  });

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
  const loginUrl = redirectParam && redirectParam.startsWith("/") && !redirectParam.startsWith("//")
    ? `/login?redirect=${encodeURIComponent(redirectParam)}`
    : "/login";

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
        if (raw && JSON.parse(raw).role === "admin") target = "/admin";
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
        let target = getSafeRedirectUrl();
        try {
          const raw =
            localStorage.getItem("greenleafUser") ||
            sessionStorage.getItem("greenleafUser");
          if (raw && JSON.parse(raw).role === "admin") target = "/admin";
        } catch {}
        window.location.replace(target);
      }
    }

    window.addEventListener("pageshow", handlePageShow);
    return () => window.removeEventListener("pageshow", handlePageShow);
  }, []);

  const [otpDigits, setOtpDigits] = useState(["", "", "", "", "", ""]);
  const inputRefs = useRef([]);

  const [registration, setRegistration] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("step") === "verify") {
      return {
        registrationId: "preview-id",
        email: params.get("email") || "botanist@greenleaf.com",
        expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
        isPreview: true,
      };
    }
    return null;
  });

  const [accountCreated, setAccountCreated] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [isSuccess, setIsSuccess] = useState(false);
  const [isGoogleModalOpen, setIsGoogleModalOpen] = useState(false);
  const [touched, setTouched] = useState({
    name: false,
    email: false,
    password: false,
    confirmPassword: false,
  });
  const [submitted, setSubmitted] = useState(false);

  function getNameError(val, isTouched) {
    if (!isTouched && !submitted) return "";
    const clean = val.trim();
    if (!clean) return "Full name is required";
    if (/\d/.test(val)) return "Numbers are not allowed in name";
    if (clean.length < 2) return "Full name must be at least 2 characters";
    if (!/^[a-zA-Z\s.-]+$/.test(clean)) return "Only letters, spaces, hyphens, and dots allowed";
    if (clean.length > 70) return "Full name cannot exceed 70 characters";
    return "";
  }

  function getEmailError(val, isTouched) {
    if (!isTouched && !submitted) return "";
    const clean = val.trim().toLowerCase();
    if (!clean) return "Email address is required";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean)) return "Please enter a valid email address";
    if (clean.length > 254) return "Email address cannot exceed 254 characters";
    return "";
  }

  function getPasswordError(val, isTouched) {
    if (!isTouched && !submitted) return "";
    if (!val) return "Password is required";
    if (val.length < 8) return "Password must be at least 8 characters long";
    if (!/[A-Z]/.test(val)) return "Password must contain at least one uppercase letter";
    if (!/[a-z]/.test(val)) return "Password must contain at least one lowercase letter";
    if (!/[0-9]/.test(val)) return "Password must contain at least one number";
    if (!/[!@#$%^&*(),.?":{}|<>_\-+=[\]\\]/.test(val)) return "Password must contain at least one special character";
    return "";
  }

  function getConfirmPasswordError(val, passVal, isTouched) {
    if (!isTouched && !submitted) return "";
    if (!val) return "Please confirm your password";
    if (val !== passVal) return "Passwords do not match";
    return "";
  }

  const nameError = getNameError(name, touched.name);
  const emailError = getEmailError(email, touched.email);
  const passwordError = getPasswordError(password, touched.password);
  const confirmPasswordError = getConfirmPasswordError(confirmPassword, password, touched.confirmPassword);

  useEffect(() => {
    if (!registration) return;

    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);

    return () => window.clearInterval(timer);
  }, [registration]);

  const secondsLeft = registration
    ? Math.max(
        0,
        Math.ceil(
          (new Date(registration.expiresAt).getTime() - now) / 1000
        )
      )
    : 0;

  const minutes = Math.floor(secondsLeft / 60);
  const seconds = String(secondsLeft % 60).padStart(2, "0");
  const fullOtp = otpDigits.join("");

  function handleDigitChange(index, value) {
    const digit = value.replace(/\D/g, "").slice(-1);
    const updated = [...otpDigits];
    updated[index] = digit;
    setOtpDigits(updated);

    if (digit && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  }

  function handleKeyDown(index, event) {
    if (event.key === "Backspace" && !otpDigits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  }

  function handlePaste(event) {
    event.preventDefault();
    const pasted = event.clipboardData
      .getData("text")
      .replace(/\D/g, "")
      .slice(0, 6);

    if (!pasted) return;

    const updated = [...otpDigits];
    for (let i = 0; i < 6; i++) {
      updated[i] = pasted[i] || "";
    }
    setOtpDigits(updated);

    const nextIndex = Math.min(pasted.length, 5);
    inputRefs.current[nextIndex]?.focus();
  }

  async function handleRegister(event) {
    event.preventDefault();
    setMessage("");
    setSubmitted(true);
    setTouched({
      name: true,
      email: true,
      password: true,
      confirmPassword: true,
    });

    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();

    const nErr = getNameError(name, true);
    const eErr = getEmailError(email, true);
    const pErr = getPasswordError(password, true);
    const cErr = getConfirmPasswordError(confirmPassword, password, true);

    if (nErr || eErr || pErr || cErr) {
      setIsSuccess(false);
      setMessage(nErr || eErr || pErr || cErr);
      return;
    }

    setBusy(true);

    try {
      const response = await fetch(`${authUrl}/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: cleanName,
          email: cleanEmail,
          password: password,
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setIsSuccess(false);
        setMessage(data.message || "Failed to start registration.");
        return;
      }

      setNow(Date.now());
      setRegistration({
        registrationId: data.registrationId,
        expiresAt: data.expiresAt,
        email: cleanEmail,
        isPreview: false,
      });
      setOtpDigits(["", "", "", "", "", ""]);
      setIsSuccess(true);
      setMessage(data.message || `Verification code sent to ${cleanEmail}.`);
    } catch {
      setIsSuccess(false);
      setMessage("Could not connect to the server. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyOtp(event) {
    event.preventDefault();
    setMessage("");

    if (fullOtp.length !== 6) {
      setIsSuccess(false);
      setMessage("Please enter all 6 digits of your verification code.");
      return;
    }

    if (registration.isPreview) {
      setRegistration(null);
      setAccountCreated(true);
      setIsSuccess(true);
      return;
    }

    setBusy(true);

    try {
      const response = await fetch(`${authUrl}/verify-registration`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          registrationId: registration.registrationId,
          otp: fullOtp,
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setIsSuccess(false);
        setMessage(data.message || "Verification failed. Please try again.");
        return;
      }

      setRegistration(null);
      setAccountCreated(true);
      setIsSuccess(true);
      setMessage("");
    } catch {
      setIsSuccess(false);
      setMessage("Could not connect to the server. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleResendCode() {
    if (!registration) return;

    if (registration.isPreview) {
      setNow(Date.now());
      setRegistration({
        ...registration,
        expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      });
      setOtpDigits(["", "", "", "", "", ""]);
      setIsSuccess(true);
      setMessage("A fresh preview verification code has been dispatched.");
      return;
    }

    setBusy(true);
    setMessage("");

    try {
      const response = await fetch(`${authUrl}/resend-registration`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          registrationId: registration.registrationId,
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setIsSuccess(false);
        setMessage(data.message || "Could not resend verification code.");
        return;
      }

      setNow(Date.now());
      setRegistration({
        ...registration,
        expiresAt: data.expiresAt || new Date(Date.now() + 5 * 60 * 1000).toISOString(),
      });
      setOtpDigits(["", "", "", "", "", ""]);
      setIsSuccess(true);
      setMessage("A fresh verification code has been dispatched to your email.");
    } catch {
      setIsSuccess(false);
      setMessage("Could not connect to the server. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  function handleGoogleSignUp() {
    setMessage("");
    const clientId =
      import.meta.env.VITE_GOOGLE_CLIENT_ID || window.VITE_GOOGLE_CLIENT_ID;

    if (clientId && (window.google?.accounts?.oauth2 || window.google?.accounts?.id)) {
      triggerGoogleSignIn({
        onStart: () => setBusy(true),
        onSuccess: (data) => {
          setBusy(false);
          localStorage.setItem("greenleafToken", data.token);
          localStorage.setItem("token", data.token);
          if (data.user) {
            localStorage.setItem("greenleafUser", JSON.stringify(data.user));
          }
          sessionStorage.setItem("greenleafJustLoggedIn", "true");
          if (data.user?.name) {
            sessionStorage.setItem("greenleafWelcomeUser", data.user.name);
          }
          setIsSuccess(true);
          setMessage("Account authenticated with Google! Entering sanctuary...");
          setTimeout(() => {
            window.location.replace(data.user?.role === "admin" ? "/admin" : getSafeRedirectUrl());
          }, 500);
        },
        onError: (err) => {
          setBusy(false);
          setIsSuccess(false);
          setMessage(err || "Google authentication failed.");
        },
      });
    } else {
      setIsGoogleModalOpen(true);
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
          <section className="login-left-panel register-left-panel">
            <a href="/" className="login-brand-logo-wrap" title="Back to GreenLeaf Home">
              <GreenLeafLogo variant="dark" className="login-brand-logo-img" />
            </a>

            <div className="login-quote-card">
              <h2 className="login-quote-text">
                “The creation of a thousand forests is in one acorn.”
              </h2>
              <p className="login-quote-author">Ralph Waldo Emerson</p>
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
                <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
                <path d="M7 21h10" />
              </svg>
              <span>Curated Botanical Sanctuary</span>
            </div>
          </section>

          <section className="login-right-panel">
            {accountCreated ? (
              <div className="gl-success-box">
                <div className="gl-success-check-circle" aria-hidden="true">
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                </div>
                <h1 className="login-title">Account Created!</h1>
                <p className="login-subtitle">
                  Your email has been verified. Welcome to our curated botanical sanctuary.
                </p>
                <a
                  href={loginUrl}
                  className="login-submit-btn"
                  style={{ textDecoration: "none", marginTop: "20px" }}
                >
                  <span>Proceed to Login</span>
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
                </a>
              </div>
            ) : registration ? (
              <>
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
                    <rect width="20" height="16" x="2" y="4" rx="2" />
                    <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                  </svg>
                  <span>Email Verification Dispatched</span>
                </div>

                <h1 className="login-title">Verify your email</h1>

                <div className="gl-otp-email-chip">
                  <svg
                    className="gl-otp-chip-mail"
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
                  <span className="gl-otp-chip-email">
                    {registration.email}
                  </span>
                  <button
                    type="button"
                    className="gl-otp-edit-btn"
                    onClick={() => {
                      setRegistration(null);
                      setMessage("");
                      setOtpDigits(["", "", "", "", "", ""]);
                    }}
                    title="Change email"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M12 20h9" />
                      <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
                    </svg>
                    <span>Edit</span>
                  </button>
                </div>

                <p className="login-subtitle" style={{ marginBottom: "12px" }}>
                  Enter the 6-digit verification code sent to your inbox to activate your profile.
                </p>

                <div className="gl-otp-timer-container">
                  <div
                    className={`gl-otp-timer-badge ${
                      secondsLeft === 0 ? "is-expired" : ""
                    }`}
                  >
                    <span className="gl-timer-dot" />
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
                      <polyline points="12 6 12 12 16 14" />
                    </svg>
                    <span>
                      {secondsLeft > 0
                        ? `Code active · ${minutes}:${seconds} remaining`
                        : "Code expired"}
                    </span>
                  </div>
                </div>

                {message && (
                  <div
                    className={`login-status-message ${
                      isSuccess ? "login-status-success" : "login-status-error"
                    }`}
                    role="alert"
                    style={{ marginBottom: "16px" }}
                  >
                    {message}
                  </div>
                )}

                {secondsLeft > 0 ? (
                  <form onSubmit={handleVerifyOtp} className="login-form">
                    <div className="gl-otp-boxes-grid" onPaste={handlePaste}>
                      {otpDigits.map((digit, index) => (
                        <input
                          key={index}
                          ref={(el) => (inputRefs.current[index] = el)}
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]"
                          maxLength={1}
                          autoComplete="one-time-code"
                          className={`gl-otp-digit-box ${
                            digit ? "is-filled" : ""
                          }`}
                          value={digit}
                          onChange={(e) =>
                            handleDigitChange(index, e.target.value)
                          }
                          onKeyDown={(e) => handleKeyDown(index, e)}
                          required
                          disabled={busy}
                          aria-label={`Digit ${index + 1}`}
                        />
                      ))}
                    </div>

                    <button
                      type="submit"
                      className="login-submit-btn"
                      disabled={busy || fullOtp.length !== 6}
                    >
                      {busy ? (
                        <span>Verifying Code...</span>
                      ) : (
                        <>
                          <span>Verify & Complete Registration</span>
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
                        </>
                      )}
                    </button>

                    <div className="gl-otp-footer-row">
                      <span>Didn&apos;t receive the code?</span>
                      <button
                        type="button"
                        className="gl-resend-btn"
                        disabled={busy}
                        onClick={handleResendCode}
                      >
                        Resend Code
                      </button>
                    </div>
                  </form>
                ) : (
                  <div style={{ marginTop: "12px", textAlign: "center" }}>
                    <p
                      style={{
                        color: "#991b1b",
                        fontSize: "13.5px",
                        marginBottom: "14px",
                      }}
                    >
                      Your verification code has expired.
                    </p>
                    <button
                      type="button"
                      className="login-submit-btn"
                      disabled={busy}
                      onClick={handleResendCode}
                    >
                      {busy ? "Sending new code..." : "Request New Code"}
                    </button>
                    <div className="gl-otp-footer-row" style={{ marginTop: "14px" }}>
                      <button
                        type="button"
                        className="gl-resend-btn"
                        disabled={busy}
                        onClick={() => {
                          setRegistration(null);
                          setMessage("");
                          setOtpDigits(["", "", "", "", "", ""]);
                        }}
                      >
                        Start Over
                      </button>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <>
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
                  </svg>
                  <span>Sanctuary Membership</span>
                </div>

                <h1 className="login-title">Create an account</h1>
                <p className="login-subtitle">
                  Cultivate your living sanctuary and access member-exclusive specimens.
                </p>

                {message && (
                  <div
                    className={`login-status-message ${
                      isSuccess ? "login-status-success" : "login-status-error"
                    }`}
                    role="alert"
                    style={{ marginBottom: "16px" }}
                  >
                    {message}
                  </div>
                )}

                <form onSubmit={handleRegister} className="login-form" noValidate>
                  <div className="login-field-group">
                    <div className="login-label-row">
                      <label
                        htmlFor="register-name"
                        className="login-label"
                      >
                        Full Name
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
                        <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
                        <circle cx="12" cy="7" r="4" />
                      </svg>
                      <input
                        id="register-name"
                        type="text"
                        className={`login-input ${
                          nameError ? "input-invalid" : ""
                        }`}
                        placeholder="e.g. Eleanor Vance"
                        autoComplete="name"
                        value={name}
                        onChange={(e) => {
                          setName(e.target.value);
                          if (!touched.name) {
                            setTouched((prev) => ({ ...prev, name: true }));
                          }
                        }}
                        onBlur={() =>
                          setTouched((prev) => ({ ...prev, name: true }))
                        }
                        disabled={busy}
                      />
                    </div>
                    {nameError && (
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
                        <span>{nameError}</span>
                      </div>
                    )}
                  </div>

                  <div className="login-field-group">
                    <div className="login-label-row">
                      <label
                        htmlFor="register-email"
                        className="login-label"
                      >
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
                        id="register-email"
                        type="email"
                        className={`login-input ${
                          emailError ? "input-invalid" : ""
                        }`}
                        placeholder="name@example.com"
                        autoComplete="email"
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          if (!touched.email) {
                            setTouched((prev) => ({ ...prev, email: true }));
                          }
                        }}
                        onBlur={() =>
                          setTouched((prev) => ({ ...prev, email: true }))
                        }
                        disabled={busy}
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
                      <label
                        htmlFor="register-password"
                        className="login-label"
                      >
                        Password
                      </label>
                      <span className="login-required-text">Min. 8 characters</span>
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
                        id="register-password"
                        type={showPassword ? "text" : "password"}
                        className={`login-input ${
                          passwordError ? "input-invalid" : ""
                        }`}
                        placeholder="Choose a strong password"
                        autoComplete="new-password"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (!touched.password) {
                            setTouched((prev) => ({ ...prev, password: true }));
                          }
                        }}
                        onBlur={() =>
                          setTouched((prev) => ({ ...prev, password: true }))
                        }
                        disabled={busy}
                      />
                      <button
                        type="button"
                        className="login-eye-btn"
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
                    {passwordError && (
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
                        <span>{passwordError}</span>
                      </div>
                    )}
                    {password && (
                      <div className="gl-password-hints">
                        <div
                          className={`gl-password-hint-item ${
                            password.length >= 8 ? "is-valid" : ""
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
                            {password.length >= 8 ? (
                              <polyline points="20 6 9 17 4 12" />
                            ) : (
                              <circle cx="12" cy="12" r="9" />
                            )}
                          </svg>
                          <span>At least 8 characters</span>
                        </div>
                        <div
                          className={`gl-password-hint-item ${
                            /[A-Z]/.test(password) && /[a-z]/.test(password)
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
                            {/[A-Z]/.test(password) && /[a-z]/.test(password) ? (
                              <polyline points="20 6 9 17 4 12" />
                            ) : (
                              <circle cx="12" cy="12" r="9" />
                            )}
                          </svg>
                          <span>Uppercase and lowercase letters</span>
                        </div>
                        <div
                          className={`gl-password-hint-item ${
                            /[0-9]/.test(password) ? "is-valid" : ""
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
                            {/[0-9]/.test(password) ? (
                              <polyline points="20 6 9 17 4 12" />
                            ) : (
                              <circle cx="12" cy="12" r="9" />
                            )}
                          </svg>
                          <span>At least one number (0-9)</span>
                        </div>
                        <div
                          className={`gl-password-hint-item ${
                            /[!@#$%^&*(),.?":{}|<>_\-+=[\]\\]/.test(password)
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
                              password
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

                  <div className="login-field-group">
                    <div className="login-label-row">
                      <label
                        htmlFor="register-confirm-password"
                        className="login-label"
                      >
                        Confirm Password
                      </label>
                      <span className="login-required-text">Match password</span>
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
                        id="register-confirm-password"
                        type={showConfirmPassword ? "text" : "password"}
                        className={`login-input ${
                          confirmPasswordError ? "input-invalid" : ""
                        }`}
                        placeholder="Re-type your password"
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
                        onBlur={() =>
                          setTouched((prev) => ({
                            ...prev,
                            confirmPassword: true,
                          }))
                        }
                        disabled={busy}
                      />
                      <button
                        type="button"
                        className="login-eye-btn"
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

                  <button
                    type="submit"
                    className="login-submit-btn"
                    disabled={busy}
                  >
                    {busy ? (
                      <span>Sending verification code...</span>
                    ) : (
                      <>
                        <span>Create Account</span>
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
                      </>
                    )}
                  </button>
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
                  onClick={handleGoogleSignUp}
                  disabled={busy}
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
                  <span>Sign up with Google</span>
                </button>

                <div className="login-register-box">
                  <span className="login-register-text">
                    Already have a sanctuary account?
                    <a href={loginUrl} className="login-register-link">
                      Sign in
                    </a>
                  </span>
                </div>
              </>
            )}
          </section>
        </div>
      </main>

      <GoogleSignInModal
        isOpen={isGoogleModalOpen}
        onClose={() => setIsGoogleModalOpen(false)}
        mode="signup"
        onSuccess={(data) => {
          localStorage.setItem("greenleafToken", data.token);
          localStorage.setItem("token", data.token);
          if (data.user) {
            localStorage.setItem("greenleafUser", JSON.stringify(data.user));
          }
          sessionStorage.setItem("greenleafJustLoggedIn", "true");
          if (data.user?.name) {
            sessionStorage.setItem("greenleafWelcomeUser", data.user.name);
          }
          setIsSuccess(true);
          setMessage("Account authenticated with Google! Entering sanctuary...");
          setTimeout(() => {
            window.location.replace(data.user?.role === "admin" ? "/admin" : getSafeRedirectUrl());
          }, 500);
        }}
        onError={(err) => {
          setIsSuccess(false);
          setMessage(err);
        }}
      />
    </div>
  );
}
