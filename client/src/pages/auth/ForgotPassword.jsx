import { useEffect, useRef, useState } from "react";
import plantImg from "../../assets/recovery-leaves.jpg";
import "./ForgotPassword.css";
import "./Register.css";
import GreenLeafLogo from "../../components/common/GreenLeafLogo.jsx";

import { AUTH_API as authUrl } from "../../config/api.js";

export default function ForgotPassword() {
  const [step, setStep] = useState("email");

  const [email, setEmail] = useState("");
  const [otpDigits, setOtpDigits] = useState(["", "", "", "", "", ""]);
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [passwordTouched, setPasswordTouched] = useState({
    newPassword: false,
    confirmPassword: false,
  });
  const [passwordSubmitted, setPasswordSubmitted] = useState(false);

  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [isSuccess, setIsSuccess] = useState(false);

  function getNewPasswordError(val, isTouched) {
    if (!isTouched && !passwordSubmitted) return "";
    if (!val) return "Password is required";
    if (val.length < 8) return "Password must be at least 8 characters long";
    if (!/[A-Z]/.test(val)) return "Password must contain at least one uppercase letter";
    if (!/[a-z]/.test(val)) return "Password must contain at least one lowercase letter";
    if (!/[0-9]/.test(val)) return "Password must contain at least one number";
    if (!/[!@#$%^&*(),.?":{}|<>_\-+=[\]\\]/.test(val)) return "Password must contain at least one special character";
    return "";
  }

  function getConfirmPasswordError(val, passVal, isTouched) {
    if (!isTouched && !passwordSubmitted) return "";
    if (!val) return "Please confirm your password";
    if (val !== passVal) return "Passwords do not match";
    return "";
  }

  const newPasswordError = getNewPasswordError(
    newPassword,
    passwordTouched.newPassword
  );
  const confirmPasswordError = getConfirmPasswordError(
    confirmPassword,
    newPassword,
    passwordTouched.confirmPassword
  );

  const [expiresAt, setExpiresAt] = useState(null);
  const [now, setNow] = useState(Date.now);
  const [resendCooldown, setResendCooldown] = useState(0);

  const inputRefs = useRef([]);

  useEffect(() => {
    if (step !== "otp" || !expiresAt) return;

    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);

    return () => window.clearInterval(timer);
  }, [step, expiresAt]);

  useEffect(() => {
    if (resendCooldown <= 0) return;

    const timer = window.setInterval(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);

    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const secondsLeft = expiresAt
    ? Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now) / 1000))
    : 0;
  const isOtpExpired = expiresAt && secondsLeft <= 0;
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

  async function handleRequestOtp(event) {
    event.preventDefault();
    setMessage("");

    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setIsSuccess(false);
      setMessage("Please enter your email address.");
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setIsSuccess(false);
      setMessage("Please enter a valid email address (e.g. name@example.com).");
      return;
    }

    if (cleanEmail.length > 254) {
      setIsSuccess(false);
      setMessage("Email address cannot exceed 254 characters.");
      return;
    }

    setLoading(true);

    try {
      const response = await fetch(`${authUrl}/forgot-password-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: cleanEmail }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setIsSuccess(false);
        setMessage(data.message || "Failed to send reset code. Please try again.");
        return;
      }

      const expiry = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      setExpiresAt(expiry);
      setNow(Date.now());
      setResendCooldown(60);
      setOtpDigits(["", "", "", "", "", ""]);
      setStep("otp");
      setIsSuccess(true);
      setMessage(
        data.message || `A 6-digit recovery code has been sent to ${cleanEmail}.`
      );
    } catch {
      setIsSuccess(false);
      setMessage("Unable to connect to the server. Please try again later.");
    } finally {
      setLoading(false);
    }
  }

  async function handleResendOtp() {
    if (resendCooldown > 0 || loading) return;
    setMessage("");
    setLoading(true);

    try {
      const response = await fetch(`${authUrl}/forgot-password-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setIsSuccess(false);
        setMessage(data.message || "Could not resend reset code. Please try again.");
        return;
      }

      const expiry = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      setExpiresAt(expiry);
      setNow(Date.now());
      setResendCooldown(60);
      setOtpDigits(["", "", "", "", "", ""]);
      setIsSuccess(true);
      setMessage("A fresh recovery code has been sent to your email.");
    } catch {
      setIsSuccess(false);
      setMessage("Could not connect to the server to resend code.");
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyOtp(event) {
    event.preventDefault();
    setMessage("");

    if (fullOtp.length !== 6) {
      setIsSuccess(false);
      setMessage("Please enter all 6 digits of the recovery code.");
      return;
    }

    if (isOtpExpired) {
      setIsSuccess(false);
      setMessage("This recovery code has expired. Please request a new one.");
      return;
    }

    setLoading(true);

    try {
      const response = await fetch(`${authUrl}/verify-password-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          otp: fullOtp,
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok || !data.resetToken) {
        setIsSuccess(false);
        setMessage(data.message || "Invalid or expired recovery code.");
        return;
      }

      setResetToken(data.resetToken);
      setStep("password");
      setIsSuccess(true);
      setMessage("Code verified! Please choose your new password.");
    } catch {
      setIsSuccess(false);
      setMessage("Unable to connect to the server. Please try again later.");
    } finally {
      setLoading(false);
    }
  }

  async function handleResetPassword(event) {
    event.preventDefault();
    setMessage("");
    setPasswordSubmitted(true);
    setPasswordTouched({ newPassword: true, confirmPassword: true });

    const pErr = getNewPasswordError(newPassword, true);
    const cErr = getConfirmPasswordError(confirmPassword, newPassword, true);

    if (pErr || cErr) {
      setIsSuccess(false);
      setMessage(pErr || cErr);
      return;
    }

    if (!resetToken) {
      setIsSuccess(false);
      setMessage("Security session expired. Please start the recovery process again.");
      setStep("email");
      return;
    }

    setLoading(true);

    try {
      const response = await fetch(`${authUrl}/reset-password-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          resetToken,
          newPassword,
        }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setIsSuccess(false);
        setMessage(data.message || "Could not reset password. Please try again.");
        return;
      }

      setNewPassword("");
      setConfirmPassword("");
      setResetToken("");
      setOtpDigits(["", "", "", "", "", ""]);
      setEmail("");
      setStep("success");
      setIsSuccess(true);
      setMessage("");
    } catch {
      setIsSuccess(false);
      setMessage("Unable to connect to the server. Please try again later.");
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
                <path d="M21.5 2v6h-6" />
                <path d="M21.34 15.57a10 10 0 1 1-.57-8.38l6.73-5.19" />
              </svg>
              <span>
                {step === "email" && "STEP 1 OF 3 • ACCOUNT IDENTIFICATION"}
                {step === "otp" && "STEP 2 OF 3 • CODE VERIFICATION"}
                {step === "password" && "STEP 3 OF 3 • CREDENTIAL UPDATE"}
                {step === "success" && "RECOVERY COMPLETE"}
              </span>
            </div>

            <h1 className="gl-hero-title">
              {step === "email" && "Recover your account access."}
              {step === "otp" && "Verify your identity with OTP."}
              {step === "password" && "Set a new secure password."}
              {step === "success" && "Access restored to sanctuary."}
            </h1>

            <p className="gl-hero-desc">
              {step === "email" &&
                "Enter your registered email address to receive a secure 6-digit recovery code and regain access to your account."}
              {step === "otp" &&
                "Check your email inbox for the 6-digit code. Entering it ensures only you can update your account password."}
              {step === "password" &&
                "Choose a strong, mindful password to protect your plant orders, delivery addresses, and personal profile."}
              {step === "success" &&
                "Your password has been successfully updated. You can now log into your GreenLeaf customer portal."}
            </p>

            <div className="gl-plant-card">
              <img
                src={plantImg}
                alt="Curated green fittonia botanical specimen"
                className="gl-plant-img"
              />
              <div className="gl-plant-overlay" />
              <div className="gl-plant-badge">
                <svg
                  className="gl-shield-icon"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                </svg>
                <span>End-to-End Encrypted Verification</span>
              </div>
            </div>

            <div className="gl-benefits-row">
              <div className="gl-benefit-item">
                <svg viewBox="0 0 24 24" fill="none" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
                <span>6-Digit Secure OTP</span>
              </div>
              <div className="gl-benefit-item">
                <svg viewBox="0 0 24 24" fill="none" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
                <span>Instant Access Recovery</span>
              </div>
            </div>
          </section>

          <section className="gl-card-column">
            <div className="gl-reset-card">
              {step === "email" && (
                <>
                  <div className="gl-card-avatar" aria-hidden="true">
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                      <path d="M3 3v5h5" />
                      <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
                      <path d="M16 16h5v5" />
                      <circle cx="12" cy="12" r="2.5" fill="currentColor" />
                    </svg>
                  </div>

                  <h2 className="gl-card-title">Reset your password</h2>
                  <p className="gl-card-desc">
                    Enter the email associated with your GreenLeaf account, and we'll send you a 6-digit verification code.
                  </p>

                  <form onSubmit={handleRequestOtp} className="gl-form">
                    <div className="gl-field-header">
                      <label htmlFor="recovery-email" className="gl-field-label">
                        Email Address
                      </label>
                      <span className="gl-field-hint">Primary contact</span>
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
                        id="recovery-email"
                        type="email"
                        className="gl-input"
                        placeholder="name@example.com"
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        required
                      />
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
                        <strong>Tip:</strong> We will send a secure 6-digit OTP code to verify your account ownership.
                      </p>
                    </div>

                    <button
                      type="submit"
                      className="gl-submit-btn"
                      disabled={loading}
                    >
                      <span>{loading ? "Sending Code..." : "Send Recovery Code"}</span>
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
                </>
              )}

              {step === "otp" && (
                <>
                  <div className="gl-card-avatar" aria-hidden="true">
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <rect width="18" height="18" x="3" y="3" rx="2" />
                      <path d="m9 12 2 2 4-4" />
                    </svg>
                  </div>

                  <h2 className="gl-card-title">Enter Verification Code</h2>
                  <p className="gl-card-desc">
                    We sent a 6-digit password reset code to your email.
                  </p>

                  <div className="gl-otp-email-chip">
                    <svg
                      className="gl-otp-chip-mail"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <rect width="20" height="16" x="2" y="4" rx="2" />
                      <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                    </svg>
                    <span className="gl-otp-chip-email">{email}</span>
                    <button
                      type="button"
                      className="gl-otp-edit-btn"
                      onClick={() => {
                        setStep("email");
                        setMessage("");
                      }}
                      title="Change email"
                    >
                      Change
                    </button>
                  </div>

                  <div className="gl-otp-timer-container">
                    <div
                      className={`gl-otp-timer-badge ${
                        isOtpExpired ? "is-expired" : ""
                      }`}
                    >
                      <span className="gl-timer-dot" />
                      <svg viewBox="0 0 24 24" fill="none" strokeWidth="2.2">
                        <circle cx="12" cy="12" r="10" />
                        <polyline points="12 6 12 12 16 14" />
                      </svg>
                      <span>
                        {isOtpExpired
                          ? "Code expired"
                          : `Code expires in ${minutes}:${seconds}`}
                      </span>
                    </div>
                  </div>

                  <form onSubmit={handleVerifyOtp} className="gl-form">
                    <div className="gl-otp-boxes-grid">
                      {otpDigits.map((digit, idx) => (
                        <input
                          key={idx}
                          ref={(el) => (inputRefs.current[idx] = el)}
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          maxLength={1}
                          className={`gl-otp-digit-box ${
                            digit ? "is-filled" : ""
                          }`}
                          value={digit}
                          onChange={(e) => handleDigitChange(idx, e.target.value)}
                          onKeyDown={(e) => handleKeyDown(idx, e)}
                          onPaste={idx === 0 ? handlePaste : undefined}
                          autoFocus={idx === 0}
                          aria-label={`Digit ${idx + 1}`}
                        />
                      ))}
                    </div>

                    <button
                      type="submit"
                      className="gl-submit-btn"
                      disabled={loading || fullOtp.length !== 6 || isOtpExpired}
                    >
                      <span>{loading ? "Verifying Code..." : "Verify Code"}</span>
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

                    <div className="gl-otp-footer-row">
                      <span>Didn't receive the code?</span>
                      <button
                        type="button"
                        className="gl-resend-btn"
                        onClick={handleResendOtp}
                        disabled={resendCooldown > 0 || loading}
                      >
                        {resendCooldown > 0
                          ? `Resend in ${resendCooldown}s`
                          : "Resend Code"}
                      </button>
                    </div>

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
                </>
              )}

              {step === "password" && (
                <>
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

                  <h2 className="gl-card-title">Create New Password</h2>
                  <p className="gl-card-desc">
                    Code verified! Choose a strong password of at least 8 characters.
                  </p>

                  <form onSubmit={handleResetPassword} className="gl-form">
                    <div className="gl-form-group">
                      <div className="gl-field-header">
                        <label htmlFor="new-password" className="gl-field-label">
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
                          <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
                          <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                        </svg>
                        <input
                          id="new-password"
                          type={showPassword ? "text" : "password"}
                          className={`gl-input ${
                            newPasswordError ? "gl-input-error" : ""
                          }`}
                          placeholder="Enter new secure password"
                          value={newPassword}
                          onChange={(e) => {
                            setNewPassword(e.target.value);
                            if (!passwordTouched.newPassword) {
                              setPasswordTouched((prev) => ({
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
                          onClick={() => setShowPassword(!showPassword)}
                          aria-label={showPassword ? "Hide password" : "Show password"}
                        >
                          {showPassword ? (
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
                              <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
                              <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
                              <line x1="2" x2="22" y1="2" y2="22" />
                            </svg>
                          ) : (
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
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
                        <label htmlFor="confirm-password" className="gl-field-label">
                          Confirm New Password
                        </label>
                        <span className="gl-field-hint">Must match</span>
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
                          <path d="M20 6 9 17l-5-5" />
                        </svg>
                        <input
                          id="confirm-password"
                          type={showConfirmPassword ? "text" : "password"}
                          className={`gl-input ${
                            confirmPasswordError ? "gl-input-error" : ""
                          }`}
                          placeholder="Confirm your new password"
                          value={confirmPassword}
                          onChange={(e) => {
                            setConfirmPassword(e.target.value);
                            if (!passwordTouched.confirmPassword) {
                              setPasswordTouched((prev) => ({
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
                              ? "Hide password"
                              : "Show password"
                          }
                        >
                          {showConfirmPassword ? (
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
                              <path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68" />
                              <path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61" />
                              <line x1="2" x2="22" y1="2" y2="22" />
                            </svg>
                          ) : (
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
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
                      className="gl-submit-btn"
                      disabled={loading}
                    >
                      <span>
                        {loading ? "Updating Password..." : "Update Password"}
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
                        role="status"
                      >
                        {message}
                      </div>
                    )}
                  </form>
                </>
              )}

              {step === "success" && (
                <div className="gl-result-card">
                  <div className="gl-result-icon-circle gl-result-icon-success">
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M20 6 9 17l-5-5" />
                    </svg>
                  </div>

                  <h2 className="gl-result-title">Password Reset Complete!</h2>

                  <p className="gl-result-desc">
                    Your account password has been updated securely. You can now sign in with your new credentials to access your GreenLeaf sanctuary.
                  </p>

                  <a
                    href="/login"
                    className="gl-action-btn"
                    onClick={(e) => {
                      e.preventDefault();
                      window.location.replace("/login");
                    }}
                  >
                    <span>Sign In to GreenLeaf</span>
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
                </div>
              )}

              {step !== "success" && (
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
              )}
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
    </div>
  );
}
