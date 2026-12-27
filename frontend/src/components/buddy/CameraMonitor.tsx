/**
 * Camera status badge and its small panel: camera on or off, and Screen or Book/Notes.
 * The camera is opt-in and frames never leave the browser.
 */

import React, { useEffect, useState } from "react";
import { AlertTriangle, CameraOff, RotateCcw, X } from "lucide-react";
import { Dialog } from "../ui";
import { focusEvaluator, FocusState } from "../../buddy/focusEvaluator";
import { signalManager } from "../../buddy/signalManager";
import { CameraState } from "../../buddy/types";

interface CameraMonitorProps {
  className?: string;
  /** Show the badge only while the camera is on. */
  onlyWhenOn?: boolean;
}

const MODES = [
  { id: "screen", label: "Screen" },
  { id: "book_notes", label: "Book / Notes" },
] as const;

export const CameraMonitor: React.FC<CameraMonitorProps> = ({ className = "", onlyWhenOn = false }) => {
  const [cameraState, setCameraState] = useState<CameraState>(signalManager.getState());
  const [focusState, setFocusState] = useState<FocusState>(focusEvaluator.getState());
  const [showDrawer, setShowDrawer] = useState(false);

  useEffect(() => {
    const unsubState = signalManager.subscribeState((st) => setCameraState(st));
    const unsubFocus = focusEvaluator.subscribe((event) => setFocusState(event.state));
    return () => {
      unsubState();
      unsubFocus();
    };
  }, []);

  // Keyboard accessibility: Escape closes the panel
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && showDrawer) setShowDrawer(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showDrawer]);

  const handleToggleCamera = async () => {
    if (cameraState.isEnabled) signalManager.stop();
    else await signalManager.start();
  };

  if (onlyWhenOn && !cameraState.isEnabled) return null;

  return (
    <div className={`relative ${className}`}>
      {/* Always-visible camera status */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setShowDrawer(true)}
          className={`group flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-medium transition cursor-pointer select-none ${
            !cameraState.isEnabled
              ? "bg-surface text-muted border-line hover:bg-subtle hover:text-heading"
              : focusState === "looking_away"
              ? "bg-warning-light text-warning border-warning/30 hover:opacity-90"
              : focusState === "drowsy"
              ? "bg-error-light text-error border-error/30 hover:opacity-90"
              : cameraState.isLowQuality || focusState === "uncertain"
              ? "bg-warning-light text-warning border-warning/30 hover:opacity-90"
              : "bg-subtle text-secondary border-line hover:opacity-90"
          }`}
          title="Camera settings"
        >
          {!cameraState.isEnabled ? (
            <>
              <CameraOff className="w-3.5 h-3.5 text-muted" />
              <span className="max-md:sr-only">Camera Off</span>
            </>
          ) : focusState === "looking_away" ? (
            <>
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-warning opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-warning"></span>
              </span>
              <span className="max-md:sr-only">Looking Away</span>
            </>
          ) : focusState === "drowsy" ? (
            <>
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-error opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-error"></span>
              </span>
              <span className="max-md:sr-only">Drowsiness Alert</span>
            </>
          ) : cameraState.isLowQuality || focusState === "uncertain" ? (
            <>
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-warning opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-warning"></span>
              </span>
              <span className="truncate max-w-[120px] max-md:sr-only">Low Light (Presence)</span>
            </>
          ) : (
            <>
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-success opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-success"></span>
              </span>
              <span className="max-md:sr-only">Sensor Active</span>
            </>
          )}
        </button>

        {/* Quick turn-off button when active */}
        {cameraState.isEnabled && (
          <button
            type="button"
            onClick={handleToggleCamera}
            className="p-1.5 rounded-xl bg-surface text-muted hover:text-error hover:bg-error-light border border-line transition"
            title="Turn camera sensor off instantly"
          >
            <CameraOff className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Responsive Right-Side Drawer with Backdrop */}
      {showDrawer && (
        <Dialog label="Camera" onClose={() => setShowDrawer(false)} className="max-w-xs space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-lg">Camera</h3>
            <button type="button" className="btn text-muted" onClick={() => setShowDrawer(false)} aria-label="Close camera settings">
              <X size={16} aria-hidden />
            </button>
          </div>

          <button type="button" className={`w-full ${cameraState.isEnabled ? "btn-quiet" : "btn-primary"}`} onClick={handleToggleCamera}>
            {cameraState.isEnabled ? "Turn camera off" : "Enable camera"}
          </button>
          {!cameraState.isEnabled && <p className="text-center text-sm text-muted">Video stays on this device.</p>}

          {cameraState.error && (
            <div role="alert" className="space-y-2 rounded border border-error/40 bg-error-tint p-3 text-sm text-error">
              <p className="flex items-start gap-2"><AlertTriangle size={16} aria-hidden className="mt-1 shrink-0" /> <span>{cameraState.error}</span></p>
              <button type="button" className="btn-quiet" onClick={() => signalManager.start()}>
                <RotateCcw size={16} aria-hidden /> Retry Permission
              </button>
            </div>
          )}

          <div role="group" aria-label="What are you studying from?" className="grid grid-cols-2 gap-2">
            {MODES.map((m) => (
              <button key={m.id} type="button" aria-pressed={cameraState.mode === m.id} onClick={() => signalManager.setMode(m.id)}
                className={`btn border px-2 text-sm ${cameraState.mode === m.id ? "border-primary bg-primary-light text-primary" : "border-control-border"}`}>
                {m.label}
              </button>
            ))}
          </div>
        </Dialog>
      )}
    </div>
  );
};
