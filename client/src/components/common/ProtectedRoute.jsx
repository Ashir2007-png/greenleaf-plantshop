import { useEffect, useState } from "react";
import "./ProtectedRoute.css";

import { AUTH_API as authUrl } from "../../config/api.js";

export default function ProtectedRoute({ children, adminOnly = false }) {
  const [authStatus, setAuthStatus] = useState("checking");

  useEffect(() => {
    let isMounted = true;

    async function verifyAuth() {
      const token =
        localStorage.getItem("greenleafToken") ||
        sessionStorage.getItem("greenleafToken") ||
        localStorage.getItem("token") ||
        sessionStorage.getItem("token");

      if (!token) {
        if (isMounted) {
          setAuthStatus("unauthenticated");
          window.location.replace("/login");
        }
        return;
      }

      try {
        const response = await fetch(`${authUrl}/me`, {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        });

        if (!response.ok) {
          localStorage.removeItem("greenleafToken");
          sessionStorage.removeItem("greenleafToken");
          localStorage.removeItem("token");
          sessionStorage.removeItem("token");
          if (isMounted) {
            setAuthStatus("unauthenticated");
            window.location.replace("/login");
          }
          return;
        }

        const data = await response.json().catch(() => ({}));
        const user = data?.user;

        if (adminOnly && user?.role !== "admin") {
          if (isMounted) {
            setAuthStatus("unauthorized");
            window.location.replace("/");
          }
          return;
        }

        if (isMounted) {
          setAuthStatus("authorized");
        }
      } catch {
        const cachedUser = (() => {
          try {
            const raw =
              localStorage.getItem("greenleafUser") ||
              sessionStorage.getItem("greenleafUser");
            return raw ? JSON.parse(raw) : null;
          } catch {
            return null;
          }
        })();

        if (cachedUser) {
          if (adminOnly && cachedUser.role !== "admin") {
            if (isMounted) {
              setAuthStatus("unauthorized");
              window.location.replace("/");
            }
            return;
          }
          if (isMounted) {
            setAuthStatus("authorized");
          }
        } else {
          if (isMounted) {
            setAuthStatus("unauthenticated");
            window.location.replace("/login");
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
        <p>Verifying secure access...</p>
      </div>
    );
  }

  if (authStatus === "authorized") {
    return children;
  }

  return null;
}
