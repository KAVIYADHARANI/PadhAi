import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, WifiOff } from "lucide-react";

const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';

/** Modal dialog: traps Tab, closes on Escape or backdrop click, returns focus to the opener. */
export const Dialog: React.FC<{ label: string; onClose: () => void; children: React.ReactNode; className?: string;
  drawer?: boolean; focusSelf?: boolean; backdrop?: boolean }> = ({
  label, onClose, children, className = "max-w-md", drawer, focusSelf, backdrop = true,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  // Read before the children mount, so an autoFocus field is not mistaken for the opener.
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => {
    if (!ref.current?.contains(document.activeElement)) ((focusSelf ? null : ref.current?.querySelector<HTMLElement>(FOCUSABLE)) ?? ref.current)?.focus();
    return () => opener?.focus();
  }, [opener, focusSelf]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      // A panel under the dialog also closes on Escape; one press closes only the dialog.
      e.stopPropagation();
      return onClose();
    }
    if (e.key !== "Tab") return;
    const all = Array.from(ref.current!.querySelectorAll<HTMLElement>(FOCUSABLE));
    if (!all.length) return e.preventDefault();
    const edge = e.shiftKey ? all[0] : all[all.length - 1];
    if (document.activeElement === edge) {
      e.preventDefault();
      (e.shiftKey ? all[all.length - 1] : all[0]).focus();
    }
  };

  // In a portal, so a dialog opened from a corner or a sized panel still covers the whole screen.
  return createPortal(
    <div className={`fixed inset-0 z-50 flex bg-black/60 ${drawer ? "justify-end sm:pl-10" : "items-center justify-center p-4"}`}
      onMouseDown={(e) => backdrop && e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} onKeyDown={onKeyDown}
        className={`w-full bg-surface text-body shadow-3 ${drawer ? "flex h-full flex-col border-l border-line" : "max-h-full overflow-y-auto rounded-lg border border-line p-5"} ${className}`}>
        {children}
      </div>
    </div>,
    document.body,
  );
};

/** A real error, with a way to retry. */
export const ErrorNote: React.FC<{ message: string; onRetry?: () => void; retryLabel?: string }> = ({ message, onRetry, retryLabel = "Try again" }) => (
  <div role="alert" className="flex flex-wrap items-center gap-3 rounded border border-error/40 bg-error-tint p-3 text-error">
    <AlertCircle size={20} aria-hidden className="shrink-0" />
    <span className="min-w-0 flex-1 font-bold">{message}</span>
    {onRetry && <button type="button" className="btn-quiet" onClick={onRetry}>{retryLabel}</button>}
  </div>
);

export const OfflineBanner: React.FC = () => {
  const [offline, setOffline] = useState(() => !navigator.onLine);
  useEffect(() => {
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  if (!offline) return null;
  return (
    <div role="status" className="flex items-center justify-center gap-2 bg-warning-tint px-4 py-2 font-bold text-warning">
      <WifiOff size={18} aria-hidden /> You are offline. Changes will not be saved until you reconnect.
    </div>
  );
};
