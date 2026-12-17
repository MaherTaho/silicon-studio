import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';

export function Dialog({
  open,
  title,
  subtitle,
  onClose,
  children,
  footer,
  size = 'md',
  labelledBy,
  variant = 'center'
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  labelledBy?: string;
  variant?: 'center' | 'side';
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    if (variant === 'center') document.body.style.overflow = 'hidden';
    const timer = window.setTimeout(() => panelRef.current?.focus(), 30);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      if (variant === 'center') document.body.style.overflow = previousOverflow;
      window.clearTimeout(timer);
    };
  }, [open, onClose, variant]);

  if (!open) return null;

  return createPortal(
    <div
      className={`dialog-scrim ${variant === 'side' ? 'dialog-scrim-side' : ''}`}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className={`dialog dialog-${size} ${variant === 'side' ? 'dialog-side' : ''}`}
        role="dialog"
        aria-modal={variant === 'center' ? 'true' : undefined}
        aria-labelledby={labelledBy ?? 'dialog-title'}
        tabIndex={-1}
      >
        <header className="dialog-head">
          <div>
            <h2 id={labelledBy ?? 'dialog-title'}>{title}</h2>
            {subtitle && <p className="dialog-subtitle">{subtitle}</p>}
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close dialog">
            <Icon name="close" />
          </button>
        </header>
        <div className="dialog-body">{children}</div>
        {footer && <footer className="dialog-foot">{footer}</footer>}
      </div>
    </div>,
    document.body
  );
}
