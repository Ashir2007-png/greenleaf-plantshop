import { AUTH_API } from "../config/api.js";

const GSI_SCRIPT_SRC = "https://accounts.google.com/gsi/client";

export function getGoogleClientId() {
  const fromEnv =
    typeof import.meta !== "undefined" ? import.meta.env?.VITE_GOOGLE_CLIENT_ID : "";
  const fromWindow =
    typeof window !== "undefined" ? window.VITE_GOOGLE_CLIENT_ID : "";
  return String(fromEnv || fromWindow || "").trim();
}

export function loadGoogleGsiScript() {
  if (typeof document === "undefined" || !document.head) return;
  const existing = Array.from(document.querySelectorAll("script")).some((script) =>
    String(script.src || "").includes("accounts.google.com/gsi/client")
  );
  if (!existing) {
    const script = document.createElement("script");
    script.src = GSI_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    document.head.appendChild(script);
  }
}

export async function ensureGoogleGsiLoaded({ timeoutMs = 5000 } = {}) {
  if (typeof window === "undefined") return false;
  if (window.google?.accounts?.oauth2 || window.google?.accounts?.id) {
    return true;
  }

  loadGoogleGsiScript();

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (window.google?.accounts?.oauth2 || window.google?.accounts?.id) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 75));
  }
  return Boolean(window.google?.accounts?.oauth2 || window.google?.accounts?.id);
}

export async function exchangeGoogleCredential({
  accessToken = "",
  credential = "",
  linkPassword = "",
} = {}) {
  const payload = {};
  if (accessToken) payload.accessToken = accessToken;
  if (credential) payload.credential = credential;
  if (linkPassword) payload.linkPassword = linkPassword;

  try {
    const res = await fetch(`${AUTH_API}/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      return { ok: true, data };
    }
    if (res.status === 409 && data.requiresPasswordLink) {
      return {
        ok: false,
        requiresPasswordLink: true,
        email: data.email || "",
        message:
          data.message ||
          "An account with this email already exists. Enter your GreenLeaf password to link Google Sign-In.",
        accessToken,
        credential,
      };
    }
    return {
      ok: false,
      message: data.message || "Google authentication failed.",
    };
  } catch {
    return {
      ok: false,
      message: "Unable to connect to the authentication server.",
    };
  }
}

export async function renderGoogleSignInButton({
  container,
  mode = "signin",
  onStart,
  onSuccess,
  onRequiresPasswordLink,
  onError,
} = {}) {
  if (!container) return false;
  const googleClientId = getGoogleClientId();
  if (!googleClientId) {
    onError?.("Google Client ID is not configured on the application.");
    return false;
  }

  const loaded = await ensureGoogleGsiLoaded();
  if (!loaded || !window.google?.accounts?.id) {
    return false;
  }

  window.google.accounts.id.initialize({
    client_id: googleClientId,
    callback: async (response) => {
      if (!response?.credential) {
        onError?.("Google sign-in did not return an identity credential.");
        return;
      }
      onStart?.();
      const result = await exchangeGoogleCredential({
        credential: response.credential,
      });
      if (result.ok) {
        onSuccess?.(result.data);
      } else if (result.requiresPasswordLink && onRequiresPasswordLink) {
        onRequiresPasswordLink(result);
      } else {
        onError?.(result.message);
      }
    },
  });

  container.innerHTML = "";
  window.google.accounts.id.renderButton(container, {
    theme: "outline",
    size: "large",
    shape: "pill",
    width: 320,
    text: mode === "signup" ? "signup_with" : "continue_with",
  });
  return true;
}

function handleIdTokenFallback({
  googleClientId,
  onStart,
  onSuccess,
  onRequiresPasswordLink,
  onError,
  onPopupBlocked,
}) {
  try {
    window.google.accounts.id.initialize({
      client_id: googleClientId,
      callback: async (response) => {
        if (!response?.credential) {
          onError?.("Google authorization did not complete.");
          return;
        }
        onStart?.();
        const result = await exchangeGoogleCredential({
          credential: response.credential,
        });
        if (result.ok) {
          onSuccess?.(result.data);
        } else if (result.requiresPasswordLink && onRequiresPasswordLink) {
          onRequiresPasswordLink(result);
        } else {
          onError?.(result.message);
        }
      },
    });
    window.google.accounts.id.prompt((notification) => {
      if (notification?.isNotDisplayed?.() || notification?.isSkippedMoment?.()) {
        if (onPopupBlocked) {
          onPopupBlocked();
        } else {
          onError?.("Google sign-in prompt could not display in this browser. Please allow popups or use your email and password.");
        }
      }
    });
    return true;
  } catch (err) {
    onError?.(err?.message || "Google identity prompt failed.");
    return false;
  }
}

export async function triggerGoogleSignIn({
  loginHint,
  onStart,
  onSuccess,
  onRequiresPasswordLink,
  onPopupBlocked,
  onError,
} = {}) {
  const googleClientId = getGoogleClientId();

  if (!googleClientId) {
    onError?.("Google Client ID is not configured on the application.");
    return;
  }

  const gsiLoaded = await ensureGoogleGsiLoaded();
  if (!gsiLoaded) {
    onError?.(
      "Google Sign-In could not load (blocked by your browser extension, firewall, or slow network). Please try again or use your email and password."
    );
    return;
  }

  const currentOrigin = typeof window !== "undefined" ? window.location?.origin || "" : "";

  if (window.google?.accounts?.oauth2) {
    try {
      const tokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: googleClientId,
        scope: "email profile openid",
        error_callback: (err) => {
          if (err?.type === "popup_failed_to_open") {
            if (window.google?.accounts?.id) {
              if (onPopupBlocked) {
                onPopupBlocked();
                return;
              }
              handleIdTokenFallback({
                googleClientId,
                onStart,
                onSuccess,
                onRequiresPasswordLink,
                onError,
                onPopupBlocked,
              });
              return;
            }
            onError?.(
              "Google Sign-In popup was blocked by your browser. Please allow popups for this site and try again."
            );
            return;
          }
          if (err?.type === "popup_closed") {
            onError?.("Google sign-in popup was closed before completing.");
            return;
          }
          onError?.(
            err?.message ||
              `Google Sign-In popup could not complete. Ensure popups are allowed and ${currentOrigin || "this domain"} is added under Authorized JavaScript origins in Google Cloud Console.`
          );
        },
        callback: async (tokenResponse) => {
          if (tokenResponse.error) {
            if (tokenResponse.error === "origin_mismatch") {
              onError?.(
                `Google Sign-In origin mismatch: add ${currentOrigin || "your site origin"} to Authorized JavaScript origins in Google Cloud Console.`
              );
              return;
            }
            if (tokenResponse.error === "access_denied") {
              onError?.(
                "Google authorization was denied or this app's Google OAuth test-user settings restricted this email."
              );
              return;
            }
            onError?.(
              tokenResponse.error_description ||
                "Google authorization was cancelled."
            );
            return;
          }

          if (tokenResponse.access_token) {
            onStart?.();
            const result = await exchangeGoogleCredential({
              accessToken: tokenResponse.access_token,
            });
            if (result.ok) {
              onSuccess?.(result.data);
            } else if (result.requiresPasswordLink && onRequiresPasswordLink) {
              onRequiresPasswordLink(result);
            } else {
              onError?.(result.message);
            }
          }
        },
      });

      tokenClient.requestAccessToken({
        prompt: "select_account",
        ...(loginHint ? { hint: loginHint } : {}),
      });
      return;
    } catch (err) {
      if (window.google?.accounts?.id) {
        handleIdTokenFallback({
          googleClientId,
          onStart,
          onSuccess,
          onRequiresPasswordLink,
          onError,
          onPopupBlocked,
        });
        return;
      }
      onError?.(err?.message || "Google OAuth client error.");
      return;
    }
  }

  if (window.google?.accounts?.id) {
    handleIdTokenFallback({
      googleClientId,
      onStart,
      onSuccess,
      onRequiresPasswordLink,
      onError,
      onPopupBlocked,
    });
    return;
  }

  onError?.(
    "Google Sign-In is unavailable or blocked by your browser extensions. Please try again or use your email and password."
  );
}
