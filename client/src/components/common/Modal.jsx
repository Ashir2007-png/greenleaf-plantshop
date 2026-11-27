import { useEffect } from "react";
import "./Modal.css";

export default function Modal({
  isOpen,
  onClose,
  title,
  subtitle,
  type = "info",
  confirmText,
  cancelText = "Cancel",
  onConfirm,
  isLoading = false,
  maxWidth = "480px",
  children,
}) {
  useEffect(() => {
    if (!isOpen) return;

    function handleKeyDown(event) {
      if (event.key === "Escape" && !isLoading) {
        onClose();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, isLoading, onClose]);

  if (!isOpen) return null;

  function renderIcon() {
    if (type === "danger") {
      return (
        <svg viewBox="0 0 24 24" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
          <line x1="12" y1="9" x2="12" y2="13" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
      );
    }
    if (type === "safe") {
      return (
        <svg viewBox="0 0 24 24" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          <polyline points="9 12 11 14 15 10" />
        </svg>
      );
    }
    if (type === "warning") {
      return (
        <svg viewBox="0 0 24 24" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="8" x2="12" y2="12" />
          <line x1="12" y1="16" x2="12.01" y2="16" />
        </svg>
      );
    }
    return (
      <svg viewBox="0 0 24 24" fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10" />
        <line x1="12" y1="16" x2="12" y2="12" />
        <line x1="12" y1="8" x2="12.01" y2="8" />
      </svg>
    );
  }

  return (
    <div
      className="gl-reusable-modal-backdrop"
      onClick={() => {
        if (!isLoading) onClose();
      }}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="gl-reusable-modal-card"
        style={{ maxWidth }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="gl-reusable-modal-header">
          <div className={`gl-reusable-modal-icon-bubble type-${type}`}>
            {renderIcon()}
          </div>
          <div className="gl-reusable-modal-header-text">
            {title && <h3 className="gl-reusable-modal-title">{title}</h3>}
            {subtitle && (
              <p className="gl-reusable-modal-subtitle">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            className="gl-reusable-modal-close-btn"
            onClick={onClose}
            disabled={isLoading}
            aria-label="Close dialog"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {children && (
          <div className="gl-reusable-modal-body">{children}</div>
        )}

        {(onConfirm || cancelText) && (
          <div className="gl-reusable-modal-footer">
            {cancelText && (
              <button
                type="button"
                className="gl-reusable-modal-btn-cancel"
                onClick={onClose}
                disabled={isLoading}
              >
                {cancelText}
              </button>
            )}
            {onConfirm && confirmText && (
              <button
                type="button"
                className={`gl-reusable-modal-btn-confirm type-${type}`}
                onClick={onConfirm}
                disabled={isLoading}
              >
                {isLoading && (
                  <span className="gl-reusable-modal-btn-spinner" />
                )}
                <span>{confirmText}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
