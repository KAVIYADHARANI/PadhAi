/**
 * Immediate On-Screen Distraction, Drowsiness & Rest Timer Notification Banner.
 *
 * Pinned at high z-index (z-[99999]) across the application.
 * Delivers immediate visual notifications when yawning, prolonged eye closure,
 * or distraction is detected, along with an interactive rest countdown timer.
 */

import React, { useEffect, useState } from "react";
import { Coffee, Eye, Play, X, PlusCircle } from "lucide-react";
import { MASCOT_NAME } from "../../brand";
import { ActiveReminder, reminderManager } from "../../buddy/reminderManager";
import { restTimer, RestTimerState } from "../../buddy/restTimer";

export const ScreenNotificationBanner: React.FC = () => {
  const [activeReminder, setActiveReminder] = useState<ActiveReminder | null>(
    reminderManager.getActiveReminder()
  );
  const [restState, setRestState] = useState<RestTimerState>(restTimer.getState());

  useEffect(() => {
    const unsubReminder = reminderManager.subscribe((reminder) => {
      setActiveReminder(reminder);
    });
    const unsubTimer = restTimer.subscribe((state) => {
      setRestState(state);
    });

    return () => {
      unsubReminder();
      unsubTimer();
    };
  }, []);

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  };

  const handleStartRest = (durationS = 300) => {
    const reason = activeReminder?.type === "drowsiness" ? "drowsiness" : "manual";
    reminderManager.dismiss();
    restTimer.startRest(durationS, reason);
  };

  // If in an active rest timer, display prominent Rest Countdown Widget
  if (restState.isActive) {
    const progressPercent = Math.min(
      100,
      Math.max(0, ((restState.totalDurationS - restState.remainingS) / restState.totalDurationS) * 100)
    );

    return (
      <div className="fixed top-5 left-1/2 -translate-x-1/2 z-[99999] max-w-md w-full px-4 sm:px-0 animate-in slide-in-from-top-3 duration-300 pointer-events-auto">
        <div className="bg-surface border-2 border-warning/60 rounded-2xl shadow-2xl p-4 space-y-3 backdrop-blur-md">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-warning-light text-warning flex items-center justify-center shrink-0">
                <Coffee className="w-4 h-4 animate-bounce" />
              </div>
              <div className="min-w-0">
                <h4 className="text-xs font-bold text-heading truncate">
                  {MASCOT_NAME} • Rest Break
                </h4>
                <p className="text-[11px] text-muted truncate">
                  Take a breather. You've earned it!
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => restTimer.endRest()}
              className="p-1 rounded-lg text-muted hover:text-heading hover:bg-subtle transition"
              title="End break early"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-baseline justify-between pt-1">
            <span className="text-2xl font-extrabold text-warning font-mono tracking-tight">
              {formatTime(restState.remainingS)}
            </span>
            <span className="text-[11px] font-medium text-muted">
              Rest time remaining
            </span>
          </div>

          {/* Progress track */}
          <div className="w-full bg-subtle rounded-full h-2 overflow-hidden border border-line">
            <div
              className="bg-warning h-full transition-all duration-1000 ease-linear rounded-full"
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => restTimer.extendRest(60)}
              className="flex-1 py-1.5 px-2.5 rounded-xl bg-subtle hover:bg-codeblock border border-line text-body text-[11px] font-semibold flex items-center justify-center gap-1.5 transition"
            >
              <PlusCircle className="w-3.5 h-3.5 text-primary" />
              <span>+1 Min Rest</span>
            </button>
            <button
              type="button"
              onClick={() => restTimer.endRest()}
              className="flex-1 py-1.5 px-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-[11px] font-bold flex items-center justify-center gap-1.5 shadow-sm transition"
            >
              <Play className="w-3 h-3" />
              <span>Resume Study</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // If no reminder is active, do not render anything
  if (!activeReminder) {
    return null;
  }

  const isDrowsy = activeReminder.type === "drowsiness";

  return (
    <div
      role="alert"
      className="fixed top-5 left-1/2 -translate-x-1/2 z-[99999] max-w-md w-full px-4 sm:px-0 animate-in slide-in-from-top-4 fade-in duration-300 pointer-events-auto"
    >
      <div
        className={`rounded-2xl shadow-2xl p-4 border-2 backdrop-blur-md space-y-3 ${
          isDrowsy
            ? "bg-surface border-error/50 shadow-error/10"
            : "bg-surface border-warning/50 shadow-warning/10"
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                isDrowsy
                  ? "bg-error-light text-error border-error/25"
                  : "bg-warning-light text-warning border-warning/25"
              }`}
            >
              {isDrowsy ? (
                <Coffee className="w-5 h-5 animate-pulse" />
              ) : (
                <Eye className="w-5 h-5 animate-pulse" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-heading">
                  {MASCOT_NAME}
                </span>
                <span
                  className={`text-[10px] font-extrabold uppercase px-1.5 py-0.5 rounded-md ${
                    isDrowsy
                      ? "bg-error-light text-error"
                      : "bg-warning-light text-warning"
                  }`}
                >
                  {isDrowsy ? "Take Some Rest" : "Focus Check"}
                </span>
              </div>
              <p className="text-xs text-body font-medium leading-snug mt-1 break-words">
                {activeReminder.message}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => reminderManager.dismiss()}
            className="p-1 rounded-lg text-muted hover:text-heading hover:bg-subtle transition shrink-0"
            title="Dismiss reminder"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center gap-2 pt-1 border-t border-line">
          {isDrowsy ? (
            <>
              <button
                type="button"
                onClick={() => handleStartRest(300)}
                className="flex-1 py-2 px-3 rounded-xl bg-error hover:opacity-95 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm transition"
              >
                <Coffee className="w-3.5 h-3.5" />
                <span>Take 5m Rest</span>
              </button>
              <button
                type="button"
                onClick={() => handleStartRest(180)}
                className="py-2 px-3 rounded-xl bg-subtle hover:bg-codeblock border border-line text-body text-xs font-semibold flex items-center justify-center gap-1 transition"
              >
                <span>3m Stretch</span>
              </button>
              <button
                type="button"
                onClick={() => reminderManager.dismiss()}
                className="py-2 px-2.5 rounded-xl text-muted hover:text-heading text-xs font-medium transition"
              >
                I'm fine
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => reminderManager.dismiss()}
                className="flex-1 py-2 px-3 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-sm transition"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Refocus & Study</span>
              </button>
              <button
                type="button"
                onClick={() => handleStartRest(300)}
                className="py-2 px-3 rounded-xl bg-subtle hover:bg-codeblock border border-line text-body text-xs font-semibold flex items-center justify-center gap-1.5 transition"
              >
                <Coffee className="w-3.5 h-3.5 text-warning" />
                <span>5m Break</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
