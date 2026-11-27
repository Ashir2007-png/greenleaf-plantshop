import { AUTH_API } from "../config/api.js";

export function triggerGoogleSignIn({ onStart, onSuccess, onError }) {
  const googleClientId =
    import.meta.env.VITE_GOOGLE_CLIENT_ID ||
    window.VITE_GOOGLE_CLIENT_ID ||
    "";

  if (googleClientId && window.google?.accounts?.oauth2) {
    try {
      const tokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: googleClientId,
        scope: "email profile openid",
        callback: async (tokenResponse) => {
          if (tokenResponse.error) {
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

      tokenClient.requestAccessToken({ prompt: "select_account" });
      return;
    } catch (err) {
      console.warn("Google OAuth2 Client error:", err);
    }
  }

  onStart?.();
  fetch(`${AUTH_API}/google`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ isDemo: true }),
  })
    .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
    .then(({ ok, data }) => {
      if (ok) {
        onSuccess?.(data);
      } else {
        onError?.(data.message || "Google authentication failed.");
      }
    })
    .catch(() => {
      onError?.("Could not connect to the sanctuary server.");
    });
}
