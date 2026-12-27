/**
 * Camera button and its small panel: camera on or off, and Screen or Book/Notes.
 * The camera is opt-in and frames never leave the browser.
 */

import React, { useEffect, useState } from "react";
import { AlertTriangle, Camera, CameraOff, RotateCcw, X } from "lucide-react";
import { Dialog } from "../ui";
import { focusEvaluator, FocusState } from "../../buddy/focusEvaluator";
import { signalManager } from "../../buddy/signalManager";
import { CameraState } from "../../buddy/types";

interface CameraMonitorProps {
  className?: string;
  /** Only a small dot, and only while the camera is on. */
  dotOnly?: boolean;
}

const MODES = [
  { id: "screen", label: "Screen" },
  { id: "book_notes", label: "Book / Notes" },
] as const;

export const CameraMonitor: React.FC<CameraMonitorProps> = ({ className = "", dotOnly = false }) => {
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

  const [status, dot] = !cameraState.isEnabled ? ["Camera Off", ""]
    : focusState === "looking_away" ? ["Looking Away", "bg-warning"]
    : focusState === "drowsy" ? ["Drowsiness Alert", "bg-error"]
    : cameraState.isLowQuality || focusState === "uncertain" ? ["Low Light (Presence)", "bg-warning"]
    : ["Sensor Active", "bg-success"];

  if (dotOnly) {
    // The camera is never on without a sign of it.
    return cameraState.isEnabled ? (
      <span role="img" aria-label={`Camera on: ${status}`} title={`Camera on: ${status}`} className={`h-3 w-3 rounded-full ring-2 ring-surface ${dot} ${className}`} />
    ) : null;
  }

  return (
    <div className={`relative ${className}`}>
      <button type="button" onClick={() => setShowDrawer(true)} className="btn relative px-0 text-muted hover:text-heading" title={`Camera settings: ${status}`}>
        {cameraState.isEnabled ? <Camera size={20} aria-hidden /> : <CameraOff size={20} aria-hidden />}
        {dot && <span aria-hidden className={`absolute right-2 top-2 h-2 w-2 rounded-full ${dot}`} />}
        <span className="sr-only">{status}</span>
      </button>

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
