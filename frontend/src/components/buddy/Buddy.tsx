/**
 * Study Companion (Buddy) UI Component.
 * Integrates PlaceholderMascot, useBuddyEngine, approved line bank, quick actions, and settings.
 */

import React, { useEffect, useState } from "react";
import { Dialog } from "../ui";
import type { ChatNavigate } from "../../services/chatNavigation";
import { createPortal } from "react-dom";
import { MASCOT_NAME } from "../../brand";
import { getBuddyLine, PersonaPackName } from "../../buddy/lines";
import { ActiveReminder, reminderManager } from "../../buddy/reminderManager";
import { restTimer, RestTimerState } from "../../buddy/restTimer";
import { BreakChoice, BuddyState, QuizEvent } from "../../buddy/types";
import { useBuddyEngine } from "../../hooks/useBuddyEngine";
import { speechService } from "../../services/voice";
import { api } from "../../services/api";
import { RoadmapItem } from "../../types";
import { Tutor } from "../tutor/Tutor";
import { useStudySessionSync } from "../../hooks/useStudySessionSync";
import { CompanionChat } from "./CompanionChat";

import {
  Coffee,
  HelpCircle,
  Layers,
  MessageSquare,
  Minimize2,
  MoreHorizontal,
  Play,
  RotateCcw,
  Settings,
  Volume2,
  VolumeX,
  X,
  type LucideIcon,
} from "lucide-react";

export interface BuddyProps {
  courseId: number;
  currentLesson?: { item: RoadmapItem; taskId: string; lessonTitle?: string } | null;
  onNavigateToQuiz?: () => void;
  onNavigateToFlashcards?: () => void;
  onNavigate?: ChatNavigate;
  lastQuizEvent?: QuizEvent | null;
  /** Lets screens without the buddy card (a lesson) show its state and timer. */
  onStatus?: (state: BuddyState, timer: string) => void;
  className?: string;
  /** The camera button, shown in the row under her. */
  camera?: React.ReactNode;
  /** Given by a screen that keeps the buddy in its corner: shows only her figure. */
  collapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  /** The chat is wider than she is, so the screen can make room for it. */
  onChatOpenChange?: (open: boolean) => void;
}

export const Buddy: React.FC<BuddyProps> = ({
  courseId,
  currentLesson,
  onNavigateToQuiz,
  onNavigateToFlashcards,
  onNavigate,
  lastQuizEvent,
  className = "",
  collapsed = false,
  onCollapsedChange,
  onChatOpenChange,
  onStatus,
  camera,
}) => {
  const {
    snapshot,
    respondToSuggestion,
    requestBreak,
    endBreak,
    sendQuizEvent,
  } = useBuddyEngine();

  // Settings & Interactive Companion State
  const [addressTerm, setAddressTerm] = useState("boss");
  const [personaMode, setPersonaMode] = useState<"full" | "balanced" | "serious" | "english_only">("balanced");
  const linePack: PersonaPackName = personaMode === "english_only" ? "english" : "tanglish";
  const [showSettings, setShowSettings] = useState(false);
  const [settingsError, setSettingsError] = useState(false);
  const [showQuickMenu, setShowQuickMenu] = useState(false);
  const [dialogueLine, setDialogueLine] = useState<string>("");
  const [isTalking, setIsTalking] = useState(false);
  // One persisted study session per mounted course; aggregates synced, ended on unmount.
  const currentSessionId = useStudySessionSync(courseId, snapshot);
  const [activeReminder, setActiveReminder] = useState<ActiveReminder | null>(null);
  const [restState, setRestState] = useState<RestTimerState>(restTimer.getState());
  const [isMuted, setIsMuted] = useState(speechService.getMuted());
  const [isCompanionChatOpen, setIsCompanionChatOpen] = useState(() => window.location.search.includes("open_chat=true"));

  useEffect(() => onChatOpenChange?.(isCompanionChatOpen), [isCompanionChatOpen]);

  // Subscribe to proactive reminders and rest timer
  useEffect(() => {
    let reminded = false;
    const unsubReminder = reminderManager.subscribe((reminder) => {
      setActiveReminder(reminder);
      if (reminder || reminded) {
        setDialogueLine(reminder?.message ?? "");
        setIsTalking(!!reminder);
      }
      reminded = !!reminder;
    });
    const unsubRest = restTimer.subscribe((rs) => {
      setRestState(rs);
    });
    return () => {
      unsubReminder();
      unsubRest();
    };
  }, []);

  useEffect(() => reminderManager.setPersona(addressTerm, linePack), [addressTerm, linePack]);
  useEffect(() => {
    reminderManager.setOnBreak(snapshot.pomodoro_phase === "break");
    return () => reminderManager.setOnBreak(false);
  }, [snapshot.pomodoro_phase]);

  // Load user settings and start session on mount
  useEffect(() => {
    let mounted = true;
    if (typeof api?.getBuddySettings === "function") {
      api.getBuddySettings()
        .then((res) => {
          if (!mounted || !res) return;
          if (res.address_term) setAddressTerm(res.address_term);
          if (res.tone_mode) {
            setPersonaMode(res.tone_mode as any);
          }
        })
        .catch(() => {});
    }

    return () => {
      mounted = false;
      speechService.cancel();
    };
  }, [courseId]);

  // Handle Quiz events passed into Buddy
  useEffect(() => {
    if (lastQuizEvent) {
      sendQuizEvent(lastQuizEvent);
      if (lastQuizEvent.type === "miss") {
        setDialogueLine(getBuddyLine("struggling_topic", "patient", addressTerm, linePack));
        setIsTalking(true);
      } else if (lastQuizEvent.type === "streak") {
        setDialogueLine(getBuddyLine("quiz_streak", "hype", addressTerm, linePack));
        setIsTalking(true);
      }
    }
  }, [lastQuizEvent, addressTerm, linePack, sendQuizEvent]);

  // Handle mascot tap interaction
  const handleMascotTap = () => {
    setIsCompanionChatOpen(true);
    const tone = snapshot.pomodoro_phase === "break" ? "friendly_checkin" : "balanced";
    // No dedicated greeting line exists yet, so this uses the pack's reviewed fallback line.
    const line = getBuddyLine("welcome_ready", tone, addressTerm, linePack);
    setDialogueLine(line);
    setIsTalking(true);
    if (!isMuted) {
      speechService.speak(line);
    }
  };

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  };

  const handleSaveSettings = async () => {
    setSettingsError(false);
    try {
      await api.updateBuddySettings({ address_term: addressTerm, tone_mode: personaMode });
      setShowSettings(false);
    } catch {
      setSettingsError(true);
    }
  };

  const handleBreakAction = (action: BreakChoice["action"]) => {
    respondToSuggestion(action);
    if (action === "flashcards" && onNavigateToFlashcards) {
      onNavigateToFlashcards();
    }
    if (currentSessionId && typeof api?.recordBreakEvent === "function") {
      api.recordBreakEvent(currentSessionId, {
        break_type: "pomodoro_break",
        outcome: action === "accept" || action === "flashcards" ? "accepted" : "dismissed",
        cooldown_at_time_s: snapshot.current_cooldown_s,
      }).catch(() => {});
    }
  };

  const statusTimer = restState.isActive ? `Rest ${formatTime(restState.remainingS)}`
    : `${snapshot.pomodoro_phase === "break" ? "Break" : "Study"} ${formatTime(snapshot.pomodoro_time_remaining_s)}`;
  useEffect(() => onStatus?.(snapshot.state, statusTimer), [snapshot.state, statusTimer]);

  return (
    <div className={`relative flex flex-col items-center select-none ${className}`}>
      {collapsed ? (
        <Tutor state={snapshot.state} reminder={activeReminder?.type} onTap={() => onCollapsedChange?.(false)} title={statusTimer} ariaLabel={`Open ${MASCOT_NAME}`} className="h-20 w-20 sm:h-28 sm:w-28" />
      ) : (
        <>
          {/* Floating Minimize Button */}
          {onCollapsedChange && (
            <button
              type="button"
              onClick={() => onCollapsedChange(true)}
              className="btn absolute right-0 top-0 z-10 px-0 text-muted hover:text-heading"
              title="Minimize companion"
              aria-label="Minimize companion"
            >
              <Minimize2 size={16} aria-hidden />
            </button>
          )}

          {/* Speech / Dialogue Bubble (Dismissible & Clickable to chat) */}
          {(dialogueLine || isTalking || activeReminder) && (
            <div
              onClick={() => setIsCompanionChatOpen(true)}
              className="absolute bottom-full right-0 z-20 w-56 animate-in fade-in slide-in-from-bottom-2 duration-300 cursor-pointer group"
              title={`Chat with ${MASCOT_NAME}`}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") setIsCompanionChatOpen(true);
              }}
            >
              <div className="relative bg-surface border border-primary/40 hover:border-primary text-heading text-xs px-3.5 py-2.5 rounded-2xl shadow-dropdown flex items-start gap-2 transition">
                <div className="flex-1">
                  <p className="leading-relaxed font-medium">{dialogueLine || "Ready to study!"}</p>
                  <p className="text-xs text-primary font-semibold mt-1">Click to reply</p>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setDialogueLine("");
                    setIsTalking(false);
                    if (activeReminder) {
                      reminderManager.dismiss();
                    }
                  }}
                  className="btn -my-2 -mr-3 shrink-0 px-0 text-muted hover:text-heading"
                  title="Dismiss message"
                  aria-label="Dismiss message"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
                {/* Bubble arrow pointer */}
                <div className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 w-3 h-3 bg-surface border-b border-r border-primary/40 rotate-45" />
              </div>
            </div>
          )}

          {/* Main Interactive Mascot Visual */}
          <Tutor
            announce
            state={snapshot.state}
            isTalking={isTalking}
            reminder={activeReminder?.type}
            onTap={handleMascotTap}
            title={`Chat with ${MASCOT_NAME}`}
            ariaLabel={`Chat with ${MASCOT_NAME}`}
            className="h-28 w-28 sm:h-36 sm:w-36"
          />

          {/* One row: the time, then equal icons */}
          <div className="mt-1 flex w-full items-center border-t border-line pt-1">
            <span className="flex-1 whitespace-nowrap pl-2 text-sm font-bold tabular-nums text-heading">{statusTimer.replace(" ", ": ")}</span>
            <button
              type="button"
              onClick={() => {
                const nextMuted = !isMuted;
                setIsMuted(nextMuted);
                speechService.setMuted(nextMuted);
              }}
              className="btn px-0 text-muted hover:text-heading"
              title={isMuted ? "Unmute spoken reminders" : "Mute spoken reminders"}
            >
              {isMuted ? <VolumeX size={20} aria-hidden /> : <Volume2 size={20} aria-hidden />}
            </button>
            {camera}
            <button type="button" onClick={() => setShowQuickMenu(!showQuickMenu)} aria-expanded={showQuickMenu} className="btn px-0 text-muted hover:text-heading" title="Companion menu">
              <MoreHorizontal size={20} aria-hidden />
            </button>
          </div>
        </>
      )}

      {/* Quick-Action Popup Menu */}
      {showQuickMenu && !collapsed && (
        <div className="absolute bottom-14 right-0 z-30 w-52 rounded-lg border border-line bg-surface p-1 shadow-3">
          {([
            [MessageSquare, `Chat with ${MASCOT_NAME}`, () => setIsCompanionChatOpen(true)],
            [Volume2, "Chatter with me", handleMascotTap],
            [Coffee, "Take 5m break", () => requestBreak()],
            onNavigateToQuiz && [Play, "Quiz me now", onNavigateToQuiz],
            onNavigateToFlashcards && [Layers, "Review flashcards", onNavigateToFlashcards],
            [Settings, "Companion settings", () => setShowSettings(true)],
          ].filter(Boolean) as [LucideIcon, string, () => void][]).map(([Icon, label, act]) => (
            <button key={label} type="button" onClick={() => { setShowQuickMenu(false); act(); }}
              className="flex min-h-[44px] w-full items-center gap-3 rounded px-3 text-left text-sm text-heading hover:bg-subtle">
              <Icon size={16} aria-hidden className="text-muted" /> {label}
            </button>
          ))}
        </div>
      )}

      {/* Break Time Banner / Active Suggestion Modal.
          In a portal, so it still shows when the course page hides this panel on other tabs. */}
      {snapshot.active_suggestion && createPortal(
        <Dialog
          label={snapshot.active_suggestion.title || "Review with Flashcards?"}
          onClose={() => handleBreakAction("dismiss")}
          backdrop={false}
          focusSelf
          className="max-w-sm space-y-4"
        >
            <div className="flex items-start gap-3">
              <div className="p-2.5 bg-primary-light text-primary rounded-xl shrink-0">
                <Coffee className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h3 className="font-semibold text-heading text-sm">
                  {snapshot.active_suggestion.title || "Review with Flashcards?"}
                </h3>
                <p className="text-xs text-body leading-relaxed">
                  {snapshot.active_suggestion.message}
                </p>
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-line">
              {snapshot.active_suggestion.choices.map((choice: BreakChoice, idx: number) => (
                <button
                  key={idx}
                  onClick={() => handleBreakAction(choice.action)}
                  className={`w-full py-2.5 px-3 text-xs font-semibold rounded-btn transition-colors flex items-center justify-center gap-2 ${
                    choice.action === "accept" || choice.action === "flashcards"
                      ? "bg-primary hover:bg-primary-hover text-on-primary shadow-sm"
                      : "bg-subtle hover:bg-codeblock text-body border border-line"
                  }`}
                >
                  {(choice.action === "accept" || choice.action === "flashcards") && <Play className="w-3.5 h-3.5" />}
                  {choice.action === "dismiss" && <RotateCcw className="w-3.5 h-3.5" />}
                  <span>{choice.label}</span>
                </button>
              ))}
            </div>
        </Dialog>,
        document.body
      )}

      {/* In-Break Active View */}
      {snapshot.pomodoro_phase === "break" && !snapshot.active_suggestion && (
        <div className="mt-2 text-center">
          <button
            onClick={() => endBreak()}
            className="btn btn-quiet text-xs"
          >
            End break early
          </button>
        </div>
      )}

      {/* Settings Modal */}
      {showSettings && (
        <Dialog label="Companion Preferences" onClose={() => setShowSettings(false)} className="max-w-sm space-y-4">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <div className="flex items-center gap-2 text-heading font-semibold text-sm">
                <Settings className="w-4 h-4 text-primary" />
                <span>Companion Preferences</span>
              </div>
              <button
                onClick={() => setShowSettings(false)}
                aria-label="Close preferences"
                className="text-muted hover:text-heading"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3.5 text-xs text-body">
              <div>
                <label htmlFor="buddy-address" className="block text-xs font-semibold text-heading mb-1">
                  How should {MASCOT_NAME} address you?
                </label>
                <input
                  id="buddy-address"
                  type="text"
                  maxLength={50}
                  value={addressTerm}
                  onChange={(e) => setAddressTerm(e.target.value)}
                  className="w-full bg-subtle border border-control-border rounded-btn px-3 py-2 text-heading text-xs focus:outline-none focus:border-primary focus:bg-surface"
                  placeholder="e.g. boss, friend, champ"
                />
              </div>

              <div>
                <label htmlFor="buddy-persona" className="block text-xs font-semibold text-heading mb-1">
                  Persona Style & Tone
                </label>
                <select
                  id="buddy-persona"
                  value={personaMode}
                  onChange={(e) => setPersonaMode(e.target.value as any)}
                  className="w-full bg-subtle border border-control-border rounded-btn px-3 py-2 text-heading text-xs focus:outline-none focus:border-primary focus:bg-surface"
                >
                  <option value="balanced">Balanced (Friendly Tanglish)</option>
                  <option value="full">Full (Energetic Tanglish)</option>
                  <option value="serious">Serious (Direct & Focused)</option>
                  <option value="english_only">English Only</option>
                </select>
              </div>

              <div className="p-3 bg-subtle rounded-xl border border-line text-xs text-muted flex items-start gap-2">
                <HelpCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                <span>
                  Camera-based facial fatigue detection is disabled by default for privacy. All study timer rules run locally on browser activity.
                </span>
              </div>
            </div>

            {settingsError && (
              <p role="alert" className="text-xs text-error">
                Your preferences were not saved. Please try again.
              </p>
            )}
            <div className="pt-2 flex justify-end gap-2 border-t border-line">
              <button
                onClick={() => setShowSettings(false)}
                className="px-3 py-1.5 text-xs text-muted hover:text-heading font-medium"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveSettings}
                className="px-4 py-2 bg-primary hover:bg-primary-hover text-on-primary rounded-btn text-xs font-semibold shadow-sm transition-colors"
              >
                Save Preferences
              </button>
            </div>
        </Dialog>
      )}

      {/* Interactive Companion Conversation Panel */}
      {isCompanionChatOpen && (
        <div className="fixed inset-0 sm:inset-auto sm:bottom-6 sm:right-6 z-50 flex items-end sm:items-center justify-end p-0 bg-black/60 sm:bg-transparent sm: animate-in fade-in">
          <CompanionChat
            courseId={courseId}
            currentLesson={currentLesson}
            activeReminder={activeReminder}
            onClose={() => setIsCompanionChatOpen(false)}
            onMinimize={() => setIsCompanionChatOpen(false)}
            onRequestBreak={() => {
              requestBreak();
            }}
            onNavigateToQuiz={onNavigateToQuiz}
            onNavigateToFlashcards={onNavigateToFlashcards}
            onNavigate={onNavigate && ((tab, opts) => { setIsCompanionChatOpen(false); onNavigate(tab, opts); })}
          />
        </div>
      )}
    </div>
  );
};
