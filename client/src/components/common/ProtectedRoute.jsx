import { useEffect, useState } from "react";
import "./ProtectedRoute.css";

import { AUTH_API } from "../../config/api.js";
import { cachedFetch } from "../../utils/cachedFetch.js";
import { navigateTo } from "../../utils/navigation.js";
import {
  clearAuthStorage,
  getAuthToken,
  getStoredUser,
  isTokenUsable,
} from "../../utils/auth.js";

export default function ProtectedRoute({ children, adminOnly = false }) {
  const [authStatus, setAuthStatus] = useState("checking");

  useEffect(() => {
    let isMounted = true;

    async function verifyAuth() {
      const token = getAuthToken();

      if (!token || !isTokenUsable(token)) {
        if (token) {
          clearAuthStorage();
        }
        if (isMounted) {
          setAuthStatus("unauthenticated");
          navigateTo("/login", { replace: true });
        }
        return;
      }

      try {
        const response = await cachedFetch(
          `${AUTH_API}/me`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
          },
          15000
        );

        if (response.status === 401 || response.status === 403) {
          clearAuthStorage();
          if (isMounted) {
            setAuthStatus("unauthenticated");
            navigateTo("/login", { replace: true });
          }
          return;
        }

        if (!response.ok) {
          throw new Error(`Temporary server error (${response.status})`);
        }

        const data = await response.json().catch(() => ({}));
        const user = data?.user;

        if (adminOnly && user?.role !== "admin") {
          if (isMounted) {
            setAuthStatus("unauthorized");
            navigateTo("/", { replace: true });
          }
          return;
        }

        if (isMounted) {
          setAuthStatus("authorized");
        }
      } catch {
        const cachedUser = isTokenUsable(token) ? getStoredUser() : null;

        if (cachedUser) {
          if (adminOnly && cachedUser.role !== "admin") {
            if (isMounted) {
              setAuthStatus("unauthorized");
              navigateTo("/", { replace: true });
            }
            return;
          }
          if (isMounted) {
            setAuthStatus("authorized");
          }
        } else {
          clearAuthStorage();
          if (isMounted) {
            setAuthStatus("unauthenticated");
            navigateTo("/login", { replace: true });
          }
        }
      }
    }

    verifyAuth();

    return () => {
      isMounted = false;
    };
  }, [adminOnly]);

  if (authStatus === "checking") {
    return (
      <div className="gl-auth-guard-loader" role="status" aria-live="polite">
        <div className="gl-auth-guard-spinner" />
        <p>Checking your account...</p>
      </div>
    );
  }

  if (authStatus === "authorized") {
    return children;
  }

  return null;
}
