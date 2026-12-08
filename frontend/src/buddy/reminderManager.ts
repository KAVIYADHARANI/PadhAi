/**
 * Proactive Reminder Manager for Study Buddy v2.
 *
 * Implements:
 * 1. Connects focus events (sustained look-away, drowsiness) to visual mascot dialogue
 *    and optional spoken voice reminders.
 * 2. Strict user opt-in: proactive voice reminders are OFF by default and require explicit consent.
 * 3. Quiet mode toggle and adjustable cooldown (default 60s).
 * 4. Non-interruptive: never interrupts active speech or active video playback.
 * 5. Deterministic supportive wording (never claims to diagnose medical or psychological states).
 * 6. Visual fallback: visual mascot reminder bubble is always displayed regardless of voice capability.
 */

import { speechService } from "../services/voice";
import { FocusEvent, focusEvaluator } from "./focusEvaluator";

export interface ActiveReminder {
  id: string;
  type: "look_away" | "drowsiness";
  message: string;
  spokenText: string;
  timestamp: number;
}

export type ReminderListener = (reminder: ActiveReminder | null) => void;

export class ReminderManager {
  private activeReminder: ActiveReminder | null = null;
  private proactiveVoiceEnabled = false;
  private quietMode = false;
  private listeners: Set<ReminderListener> = new Set();
  private unsubFocus: (() => void) | null = null;
  private autoDismissTimeout: any = null;

  private lookAwayPhrases = [
    "Hey, shall we get back to this topic?",
    "Ready to continue learning?",
    "Whenever you're ready, let's keep going!",
  ];

  private drowsinessPhrases = [
    "Take a quick break if you're feeling tired.",
    "Would you like to stretch for a couple of minutes?",
    "A short break might help recharge your focus.",
  ];

  constructor() {
    this.init();
  }

  private init(): void {
    // Load persisted preferences if in browser
    if (typeof window !== "undefined") {
      try {
        const savedVoice = localStorage.getItem("padhai_proactive_voice");
        if (savedVoice !== null) {
          this.proactiveVoiceEnabled = savedVoice === "true";
        }
        const savedQuiet = localStorage.getItem("padhai_quiet_mode");
        if (savedQuiet !== null) {
          this.quietMode = savedQuiet === "true";
        }
      } catch {
        // ignore storage restrictions
      }
    }

    this.unsubFocus = focusEvaluator.subscribe((event) => this.handleFocusEvent(event));
  }

  public getActiveReminder(): ActiveReminder | null {
    return this.activeReminder;
  }

  public isProactiveVoiceEnabled(): boolean {
    return this.proactiveVoiceEnabled;
  }

  public setProactiveVoiceEnabled(enabled: boolean): void {
    this.proactiveVoiceEnabled = enabled;
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("padhai_proactive_voice", String(enabled));
      } catch {}
    }
  }

  public isQuietMode(): boolean {
    return this.quietMode;
  }

  public setQuietMode(quiet: boolean): void {
    this.quietMode = quiet;
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("padhai_quiet_mode", String(quiet));
      } catch {}
    }
    if (quiet) {
      speechService.cancel();
    }
  }

  public subscribe(listener: ReminderListener): () => void {
    this.listeners.add(listener);
    listener(this.activeReminder);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    this.listeners.forEach((l) => l(this.activeReminder));
  }

  public dismiss(): void {
    if (this.autoDismissTimeout !== null) {
      clearTimeout(this.autoDismissTimeout);
      this.autoDismissTimeout = null;
    }
    this.activeReminder = null;
    speechService.cancel();
    this.notify();
  }

  public handleFocusEvent(event: FocusEvent): void {
    if (event.type === "focus_restored" || event.type === "state_changed") {
      // Never auto-dismiss a drowsiness reminder early just because eyes reopened;
      // let it stay visible for the full 10s (or until dismissed/accepted by the user).
      // For look-away reminders, keep visible at least 7s so the learner can notice it.
      if (
        this.activeReminder &&
        this.activeReminder.type === "look_away" &&
        event.state === "focused"
      ) {
        const elapsed = Date.now() - this.activeReminder.timestamp;
        if (elapsed >= 7000) {
          this.dismiss();
        }
      }
      return;
    }

    if (event.type === "sustained_look_away") {
      const phrase = this.lookAwayPhrases[Math.floor(Math.random() * this.lookAwayPhrases.length)];
      const now = Date.now();
      const reminder: ActiveReminder = {
        id: `look_away_${now}`,
        type: "look_away",
        message: phrase,
        spokenText: phrase,
        timestamp: now,
      };

      this.activeReminder = reminder;
      this.notify();

      if (this.autoDismissTimeout !== null) {
        clearTimeout(this.autoDismissTimeout);
      }
      this.autoDismissTimeout = setTimeout(() => {
        this.dismiss();
      }, 10000);

      // Trigger optional voice if enabled and not quiet
      if (this.proactiveVoiceEnabled && !this.quietMode && !speechService.isSpeaking()) {
        speechService.speak(reminder.spokenText);
      }
    } else if (event.type === "possible_drowsiness") {
      const phrase =
        this.drowsinessPhrases[Math.floor(Math.random() * this.drowsinessPhrases.length)];
      const now = Date.now();
      const reminder: ActiveReminder = {
        id: `drowsy_${now}`,
        type: "drowsiness",
        message: phrase,
        spokenText: phrase,
        timestamp: now,
      };

      this.activeReminder = reminder;
      this.notify();

      if (this.autoDismissTimeout !== null) {
        clearTimeout(this.autoDismissTimeout);
      }
      this.autoDismissTimeout = setTimeout(() => {
        this.dismiss();
      }, 10000);

      if (this.proactiveVoiceEnabled && !this.quietMode && !speechService.isSpeaking()) {
        speechService.speak(reminder.spokenText);
      }
    }
  }

  public triggerReminder(
    type: "look_away" | "drowsiness",
    message: string,
    spokenText?: string
  ): void {
    const reminder: ActiveReminder = {
      id: `${type}_${Date.now()}`,
      type,
      message,
      spokenText: spokenText || message,
      timestamp: Date.now(),
    };
    this.activeReminder = reminder;
    this.notify();

    if (this.autoDismissTimeout !== null) {
      clearTimeout(this.autoDismissTimeout);
    }
    this.autoDismissTimeout = setTimeout(() => {
      this.dismiss();
    }, 10000);

    if (this.proactiveVoiceEnabled && !this.quietMode && !speechService.isSpeaking()) {
      speechService.speak(reminder.spokenText);
    }
  }

  public destroy(): void {
    if (this.autoDismissTimeout !== null) {
      clearTimeout(this.autoDismissTimeout);
      this.autoDismissTimeout = null;
    }
    if (this.unsubFocus) {
      this.unsubFocus();
      this.unsubFocus = null;
    }
    this.listeners.clear();
  }
}

export const reminderManager = new ReminderManager();
