import { useEffect, useId, useRef } from "react";
import "./Modal.css";

const openModalStack = [];

function getFocusableElements(container) {
  if (!container || typeof container.querySelectorAll !== "function") return [];
  return Array.from(
    container.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )
  ).filter((el) => !el.hasAttribute("disabled") && el.getAttribute("aria-hidden") !== "true");
}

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
  confirmDisabled = false,
  maxWidth = "480px",
  children,
}) {
  const titleId = useId();
  const cardRef = useRef(null);
  const cancelBtnRef = useRef(null);
  const previousFocusRef = useRef(null);
  const onCloseRef = useRef(onClose);
  const isLoadingRef = useRef(isLoading);

  useEffect(() => {
    onCloseRef.current = onClose;
    isLoadingRef.current = isLoading;
  }, [onClose, isLoading]);

  useEffect(() => {
    if (!isOpen) return;

    openModalStack.push(titleId);
    previousFocusRef.current =
      typeof document !== "undefined" ? document.activeElement : null;

    const focusTimer = setTimeout(() => {
      if (cancelBtnRef.current) {
        cancelBtnRef.current.focus();
      } else if (cardRef.current) {
        cardRef.current.focus();
      }
    }, 0);

    function handleKeyDown(event) {
      if (openModalStack[openModalStack.length - 1] !== titleId) {
        return;
      }
      if (event.key === "Escape") {
        if (!isLoadingRef.current) {
          event.stopPropagation?.();
          onCloseRef.current?.();
        }
        return;
      }
      if (event.key === "Tab" && cardRef.current && typeof document !== "undefined") {
        const focusables = getFocusableElements(cardRef.current);
        if (focusables.length === 0) {
          event.preventDefault?.();
          cardRef.current.focus?.();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        if (event.shiftKey) {
          if (active === first || !cardRef.current.contains?.(active)) {
            event.preventDefault?.();
            last.focus?.();
          }
        } else if (active === last || !cardRef.current.contains?.(active)) {
          event.preventDefault?.();
          first.focus?.();
        }
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      const idx = openModalStack.lastIndexOf(titleId);
      if (idx !== -1) openModalStack.splice(idx, 1);
      clearTimeout(focusTimer);
      document.removeEventListener("keydown", handleKeyDown);
      if (
        previousFocusRef.current &&
        typeof previousFocusRef.current.focus === "function" &&
        typeof document !== "undefined" &&
        document.contains(previousFocusRef.current)
      ) {
        previousFocusRef.current.focus();
      }
    };
  }, [isOpen, titleId]);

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
      aria-labelledby={title ? titleId : undefined}
    >
      <div
        ref={cardRef}
        tabIndex={-1}
        className="gl-reusable-modal-card"
        style={{ maxWidth }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="gl-reusable-modal-header">
          <div className={`gl-reusable-modal-icon-bubble type-${type}`}>
            {renderIcon()}
          </div>
          <div className="gl-reusable-modal-header-text">
            {title && (
              <h3 id={titleId} className="gl-reusable-modal-title">
                {title}
              </h3>
            )}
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
                ref={cancelBtnRef}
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
                disabled={isLoading || confirmDisabled}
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
