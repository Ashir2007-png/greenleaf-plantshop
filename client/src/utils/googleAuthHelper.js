import { AUTH_API } from "../config/api.js";

export function triggerGoogleSignIn({ loginHint, onStart, onSuccess, onError }) {
  const googleClientId =
    import.meta.env.VITE_GOOGLE_CLIENT_ID ||
    window.VITE_GOOGLE_CLIENT_ID ||
    "";

  if (!googleClientId) {
    onError?.("Google Client ID is not configured on the application.");
    return;
  }

  if (window.google?.accounts?.oauth2) {
    try {
      const currentOrigin = window.location?.origin || "";
      const tokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: googleClientId,
        scope: "email profile openid",
        error_callback: (err) => {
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
            onError?.(
              tokenResponse.error_description ||
                "Google authorization was cancelled."
            );
            return;
          }

          if (tokenResponse.access_token) {
            onStart?.();
            try {
              const res = await fetch(`${AUTH_API}/google`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  accessToken: tokenResponse.access_token,
                }),
              });
              const data = await res.json();
              if (res.ok) {
                onSuccess?.(data);
              } else {
                onError?.(data.message || "Google authentication failed.");
              }
            } catch {
              onError?.("Unable to connect to the authentication server.");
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
      onError?.(err?.message || "Google OAuth client error.");
      return;
    }
  }

  if (window.google?.accounts?.id) {
    try {
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: async (response) => {
          if (response?.credential) {
            onStart?.();
            try {
              const res = await fetch(`${AUTH_API}/google`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  credential: response.credential,
                }),
              });
              const data = await res.json();
              if (res.ok) {
                onSuccess?.(data);
              } else {
                onError?.(data.message || "Google authentication failed.");
              }
            } catch {
              onError?.("Unable to connect to the authentication server.");
            }
          }
        },
      });
      window.google.accounts.id.prompt();
      return;
    } catch (err) {
      onError?.(err?.message || "Google identity prompt failed.");
      return;
    }
  }

  onError?.(
    "Google Sign-In is unavailable or blocked by your browser extensions. Please try again or use your password."
  );
}
