import { useEffect, useRef, useState } from "react";
import "./GoogleSignInModal.css";
import {
  exchangeGoogleCredential,
  renderGoogleSignInButton,
  triggerGoogleSignIn,
} from "../../utils/googleAuthHelper.js";

export default function GoogleSignInModal({
  isOpen,
  onClose,
  onSuccess,
  onError,
  mode = "signin",
  linkContext = null,
}) {
  if (!isOpen) return null;
  const dialogKey = `${mode}-${linkContext?.type || "default"}-${linkContext?.email || ""}`;
  return (
    <GoogleSignInDialog
      key={dialogKey}
      onClose={onClose}
      onSuccess={onSuccess}
      onError={onError}
      mode={mode}
      linkContext={linkContext}
    />
  );
}

function GoogleSignInDialog({
  onClose,
  onSuccess,
  onError,
  mode = "signin",
  linkContext = null,
}) {
  const [linkPassword, setLinkPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [modalError, setModalError] = useState(() =>
    linkContext?.type === "popupBlocked" ? linkContext.message || "" : ""
  );
  const [buttonReady, setButtonReady] = useState(false);
  const [internalLinkContext, setInternalLinkContext] = useState(null);
  const googleButtonWrapRef = useRef(null);

  const activeContext = internalLinkContext || linkContext;
  const isPasswordLinkMode = Boolean(
    activeContext &&
      (activeContext.type === "linkPassword" ||
        activeContext.accessToken ||
        activeContext.credential)
  );

  useEffect(() => {
    if (isPasswordLinkMode) return;

    let cancelled = false;
    async function mountFallbackButton() {
      const rendered = await renderGoogleSignInButton({
        container: googleButtonWrapRef.current,
        mode,
        onStart: () => {
          if (!cancelled) {
            setBusy(true);
            setModalError("");
          }
        },
        onSuccess: (data) => {
          if (!cancelled) {
            setBusy(false);
            onSuccess?.(data);
            onClose?.();
          }
        },
        onRequiresPasswordLink: (ctx) => {
          if (!cancelled) {
            setBusy(false);
            setInternalLinkContext({ type: "linkPassword", ...ctx });
            setModalError(ctx.message || "Enter your password to link Google Sign-In.");
          }
        },
        onError: (err) => {
          if (!cancelled) {
            setBusy(false);
            setModalError(err || "Google authentication failed.");
          }
        },
      });
      if (!cancelled) {
        setButtonReady(Boolean(rendered));
        if (!rendered) {
          setModalError(
            "Google Sign-In script could not load in this browser. Allow accounts.google.com scripts and popups, or continue with email and password."
          );
        }
      }
    }

    void mountFallbackButton();
    return () => {
      cancelled = true;
    };
  }, [isPasswordLinkMode, mode, onClose, onError, onSuccess]);

  useEffect(() => {
    function onKeyDown(e) {
      if (e.key === "Escape" && !busy) {
        onClose?.();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, onClose]);

  async function handleLinkSubmit(e) {
    e.preventDefault();
    if (!linkPassword || busy) {
      if (!linkPassword) setModalError("Please enter your existing GreenLeaf password.");
      return;
    }

    setBusy(true);
    setModalError("");
    const result = await exchangeGoogleCredential({
      accessToken: activeContext?.accessToken || "",
      credential: activeContext?.credential || "",
      linkPassword,
    });
    setBusy(false);

    if (result.ok) {
      setLinkPassword("");
      onSuccess?.(result.data);
      onClose?.();
      return;
    }

    setModalError(result.message || "Incorrect password. Could not link Google Sign-In.");
  }

  function handleRetryPopup() {
    if (busy) return;
    setModalError("");
    triggerGoogleSignIn({
      onStart: () => setBusy(true),
      onSuccess: (data) => {
        setBusy(false);
        onSuccess?.(data);
        onClose?.();
      },
      onRequiresPasswordLink: (ctx) => {
        setBusy(false);
        setInternalLinkContext({ type: "linkPassword", ...ctx });
        setModalError(ctx.message);
      },
      onPopupBlocked: (ctx) => {
        setBusy(false);
        setModalError(ctx?.message || "Popup was blocked by the browser.");
      },
      onError: (err) => {
        setBusy(false);
        setModalError(err || "Google Sign-In popup could not complete.");
      },
    });
  }

  return (
    <div
      className="gsi-modal-overlay"
      onClick={() => {
        if (!busy) onClose?.();
      }}
    >
      <div
        className="gsi-modal-card"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={isPasswordLinkMode ? "Link Google account" : "Google authentication"}
      >
        <button
          type="button"
          className="gsi-close-btn"
          onClick={() => !busy && onClose?.()}
          disabled={busy}
          aria-label="Close"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>

        {busy ? (
          <div className="gsi-loading-wrap">
            <div className="gsi-loading-spinner" />
            <h3 style={{ fontSize: "17px", fontWeight: 600, color: "#202124", margin: "0 0 6px 0" }}>
              {isPasswordLinkMode ? "Linking Google account..." : "Signing in to GreenLeaf..."}
            </h3>
            <p style={{ fontSize: "13px", color: "#5f6368", margin: 0 }}>
              Verifying your Google credentials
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
                {isPasswordLinkMode
                  ? "Link Google to your account"
                  : mode === "signup"
                    ? "Sign up with Google"
                    : "Sign in with Google"}
              </h2>

              <p className="gsi-subtitle">
                <span>to continue to</span>
                <span className="gsi-app-pill">GreenLeaf Sanctuary</span>
              </p>
            </div>

            {modalError && (
              <div
                role="alert"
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
                {modalError}
              </div>
            )}

            {isPasswordLinkMode ? (
              <form onSubmit={handleLinkSubmit} className="gsi-custom-form">
                <p style={{ margin: "0 0 8px", fontSize: "13px", color: "#475569", lineHeight: 1.5 }}>
                  An existing GreenLeaf account{activeContext?.email ? ` (${activeContext.email})` : ""} was created with a password. Confirm your password once to link Google Sign-In.
                </p>

                <div>
                  <label className="gsi-form-label" htmlFor="gsi-link-password">
                    GreenLeaf Account Password
                  </label>
                  <input
                    id="gsi-link-password"
                    type="password"
                    placeholder="Enter your existing password"
                    value={linkPassword}
                    onChange={(e) => setLinkPassword(e.target.value)}
                    className="gsi-form-input"
                    required
                    autoFocus
                  />
                </div>

                <div className="gsi-custom-actions">
                  <button type="submit" className="gsi-btn-primary">
                    Link Google &amp; Continue
                  </button>
                  <button
                    type="button"
                    className="gsi-btn-cancel"
                    onClick={() => onClose?.()}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "12px" }}>
                <p style={{ margin: 0, fontSize: "13px", color: "#5f6368", textAlign: "center", lineHeight: 1.45 }}>
                  Your browser blocked the Google popup. Use the official Google button below or allow popups for this site:
                </p>
                <div
                  ref={googleButtonWrapRef}
                  style={{ minHeight: "44px", display: "flex", justifyContent: "center" }}
                />
                {buttonReady && (
                  <button
                    type="button"
                    className="gsi-btn-cancel"
                    onClick={handleRetryPopup}
                  >
                    Retry Google Popup
                  </button>
                )}
              </div>
            )}

            <p className="gsi-notice">
              To continue, Google will share your name, email address, and profile
              picture with GreenLeaf Sanctuary.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
