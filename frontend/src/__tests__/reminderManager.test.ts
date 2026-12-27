import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FocusEvent } from "../buddy/focusEvaluator";
import { LINE_PACKS } from "../buddy/lines";
import { ReminderManager } from "../buddy/reminderManager";
import { restTimer } from "../buddy/restTimer";
import { speechService } from "../services/voice";

const event = (type: FocusEvent["type"], state: FocusEvent["state"]): FocusEvent => ({ type, state, lookAwayDurationS: 0, timestamp: 0 });
const LEFT = event("left_frame", "uncertain");
const AWAY = event("sustained_look_away", "looking_away");
const TIRED = event("possible_drowsiness", "drowsy");
const BACK = event("state_changed", "focused");

describe("reminders: strict when the student leaves or looks away, kind when tired", () => {
  let manager: ReminderManager;
  beforeEach(() => {
    vi.useFakeTimers();
    manager = new ReminderManager();
  });
  afterEach(() => {
    restTimer.endRest();
    manager.destroy();
    vi.useRealTimers();
  });

  it.each([
    [LEFT, "left_frame"],
    [AWAY, "look_away"],
    [TIRED, "drowsiness"],
  ] as const)("speaks only lines from the reviewed bank, in the student's pack and name (%#)", (e, trigger) => {
    for (const pack of ["tanglish", "english"] as const) {
      manager.setPersona("champ", pack);
      manager.handleFocusEvent(e);
      const lines = LINE_PACKS[pack].filter((l) => l.trigger === trigger).map((l) => l.text.replace("{{address_term}}", "champ"));
      expect(lines.length).toBeGreaterThan(1);
      expect(lines).toContain(manager.getActiveReminder()?.message);
      expect(manager.getActiveReminder()?.type).toBe(trigger);
    }
  });

  it("speaks aloud only when the student left the frame, and never over other speech", () => {
    const speak = vi.spyOn(speechService, "speak").mockReturnValue(null);
    const speaking = vi.spyOn(speechService, "isSpeaking").mockReturnValue(false);
    localStorage.setItem("padhai_quiet_mode", "true"); // left by a switch that no longer exists
    const fresh = new ReminderManager();
    fresh.handleFocusEvent(AWAY);
    fresh.handleFocusEvent(TIRED);
    expect(speak).not.toHaveBeenCalled();
    fresh.handleFocusEvent(LEFT);
    expect(speak).toHaveBeenCalledTimes(1);
    expect(speak).toHaveBeenCalledWith(fresh.getActiveReminder()?.message);
    speaking.mockReturnValue(true);
    fresh.handleFocusEvent(LEFT);
    expect(speak).toHaveBeenCalledTimes(1);
    fresh.destroy();
    localStorage.removeItem("padhai_quiet_mode");
    speak.mockRestore();
    speaking.mockRestore();
  });

  it("stays strict until the student is back, then calms down", () => {
    manager.handleFocusEvent(LEFT);
    vi.advanceTimersByTime(60_000);
    expect(manager.getActiveReminder()?.type).toBe("left_frame");
    manager.handleFocusEvent(BACK);
    vi.advanceTimersByTime(1000);
    expect(manager.getActiveReminder()).not.toBeNull(); // long enough to see her face
    vi.advanceTimersByTime(4000);
    expect(manager.getActiveReminder()).toBeNull();
  });

  it("stops being strict when the camera is turned off", () => {
    manager.handleFocusEvent(LEFT);
    manager.handleFocusEvent(event("state_changed", "disabled"));
    expect(manager.getActiveReminder()).toBeNull();
  });

  it("is not strict during a rest or a study-timer break: leaving is the point of it", () => {
    restTimer.startRest(300, "manual");
    manager.handleFocusEvent(LEFT);
    expect(manager.getActiveReminder()).toBeNull();
    restTimer.endRest();

    manager.setOnBreak(true);
    manager.handleFocusEvent(AWAY);
    expect(manager.getActiveReminder()).toBeNull();
    manager.setOnBreak(false);
    manager.handleFocusEvent(AWAY);
    expect(manager.getActiveReminder()).not.toBeNull();
  });

  it("never tells the student that they are sleepy", () => {
    const tired = Object.values(LINE_PACKS).flat().filter((l) => l.trigger === "drowsiness");
    expect(tired.length).toBeGreaterThan(0);
    for (const line of tired) expect(line.text).not.toMatch(/sleepy|thoong|you are tired|you're tired/i);
  });
});
