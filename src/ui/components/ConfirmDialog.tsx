import { useEffect, useRef } from 'react';

export interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  cancelLabel = 'Stay',
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const stayBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    stayBtnRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  return (
    <div
      className="incident-overlay"
      style={{ position: 'fixed', zIndex: 220 }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="nc-confirm-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="incident-card is-alert" style={{ maxWidth: 420 }}>
        <div className="incident-head">
          <div className="incident-eyebrow is-crit">
            <span className="dot" />
            <span>Confirm Exit</span>
          </div>
          <h2 id="nc-confirm-title" className="incident-title" style={{ fontSize: 16 }}>
            {title}
          </h2>
        </div>
        <div className="incident-body">
          <p style={{ margin: 0, fontSize: 12.5, color: 'var(--tx-2)', lineHeight: 1.55 }}>
            {message}
          </p>
        </div>
        <div className="incident-foot" style={{ justifyContent: 'flex-end', gap: 8 }}>
          <button
            ref={stayBtnRef}
            type="button"
            className="sys-btn active"
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className="sys-btn danger"
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
