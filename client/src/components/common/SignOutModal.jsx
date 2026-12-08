import Modal from "./Modal.jsx";

export default function SignOutModal({
  isOpen,
  onClose,
  onConfirm,
  isLoading = false,
  error = "",
  userRole = "customer",
  userName = "",
}) {
  const isAdmin = userRole === "admin";
  const displayName = typeof userName === "string" ? userName.trim() : "";

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!isLoading) onClose?.();
      }}
      title="Confirm sign out"
      subtitle={
        isAdmin
          ? "Are you sure you want to sign out of your GreenLeaf Admin session?"
          : "Are you sure you want to sign out of your GreenLeaf account?"
      }
      type="warning"
      confirmText={isLoading ? "Signing out..." : "Sign out"}
      cancelText="Cancel"
      onConfirm={onConfirm}
      isLoading={isLoading}
      maxWidth="440px"
    >
      <div>
        <p style={{ margin: 0, fontSize: "13.5px", color: "#475569", lineHeight: 1.55 }}>
          {displayName
            ? `You are currently signed in as ${displayName}. You will need to sign in again to access protected pages.`
            : "Your current session on this browser will be ended safely."}
        </p>
        {error && (
          <div
            role="alert"
            style={{
              marginTop: "12px",
              padding: "10px 12px",
              borderRadius: "8px",
              background: "#fef2f2",
              border: "1px solid #fecaca",
              color: "#b91c1c",
              fontSize: "13px",
              fontWeight: 600,
            }}
          >
            {error}
          </div>
        )}
      </div>
    </Modal>
  );
}
