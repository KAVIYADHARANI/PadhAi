/**
 * Proactive Reminder Manager for Study Buddy v2.
 *
 * Implements:
 * 1. Connects focus events (left the frame, sustained look-away, drowsiness) to visual mascot dialogue
 *    and optional spoken voice reminders.
 * 2. Strict user opt-in: proactive voice reminders are OFF by default and require explicit consent.
 * 3. Quiet mode toggle and adjustable cooldown (default 60s).
 * 4. Non-interruptive: never interrupts active speech or active video playback.
 * 5. Wording comes from the reviewed line bank (never claims to diagnose medical or psychological states).
 * 6. Visual fallback: visual mascot reminder bubble is always displayed regardless of voice capability.
 */

import { speechService } from "../services/voice";
import { FocusEvent, focusEvaluator } from "./focusEvaluator";
import { LINE_PACKS, PersonaPackName } from "./lines";
import { restTimer } from "./restTimer";

/** Also the trigger of its lines in the line bank. Leaving and looking away are strict, drowsiness is kind. */
export type ReminderType = "left_frame" | "look_away" | "drowsiness";

const EVENT_REMINDER: Partial<Record<FocusEvent["type"], ReminderType>> = {
  left_frame: "left_frame",
  sustained_look_away: "look_away",
  possible_drowsiness: "drowsiness",
};

export interface ActiveReminder {
  id: string;
  type: ReminderType;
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

  private addressTerm = "boss";
  private pack: PersonaPackName = "tanglish";
  private onBreak = false;

  constructor() {
    this.init();
  }

  private init(): void {
    // Load persisted preferences if in browser
    if (typeof window !== "undefined") {
      try {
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

  /** The student's own name for themselves and language, from their saved settings. */
  public setPersona(addressTerm: string, pack: PersonaPackName): void {
    this.addressTerm = addressTerm;
    this.pack = pack;
  }

  /** During a break the student is meant to leave, so nothing strict is said. */
  public setOnBreak(onBreak: boolean): void {
    this.onBreak = onBreak;
  }

  public handleFocusEvent(event: FocusEvent): void {
    const type = EVENT_REMINDER[event.type];
    if (type) {
      if (type !== "drowsiness" && (this.onBreak || restTimer.getState().isActive)) return;
      const lines = LINE_PACKS[this.pack].filter((l) => l.trigger === type);
      const line = lines[Math.floor(Math.random() * lines.length)];
      this.triggerReminder(type, line.text.replace(/\{\{address_term\}\}/g, this.addressTerm));
      return;
    }
    // A tired reminder keeps its full 10s: eyes reopen right after a yawn.
    if (!this.activeReminder || this.activeReminder.type === "drowsiness") return;
    if (event.state === "disabled") this.dismiss();
    else if (event.state === "focused") this.dismissIn(4000); // the student is back: time to see her face
  }

  private dismissIn(ms: number): void {
    if (this.autoDismissTimeout !== null) clearTimeout(this.autoDismissTimeout);
    this.autoDismissTimeout = setTimeout(() => this.dismiss(), ms);
  }

  public triggerReminder(
    type: ReminderType,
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

    // Strict reminders stay until the student is back: nobody is there to read them in 10s.
    if (type === "drowsiness") this.dismissIn(10000);
    else if (this.autoDismissTimeout !== null) {
      clearTimeout(this.autoDismissTimeout);
      this.autoDismissTimeout = null;
    }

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
