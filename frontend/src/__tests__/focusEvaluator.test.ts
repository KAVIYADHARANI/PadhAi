import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  FocusEvaluator,
  FocusEvent,
} from "../buddy/focusEvaluator";
import { FaceSignalsPayload } from "../buddy/types";

function createSignal(overrides: Partial<FaceSignalsPayload> = {}): FaceSignalsPayload {
  return {
    timestamp: 1000,
    facePresent: true,
    qualityScore: 90,
    eyeBlinkLeft: 0.1,
    eyeBlinkRight: 0.1,
    eyeClosure: 0.1,
    earFallback: 0.3,
    jawOpen: 0.05,
    pitchDeg: 0,
    yawDeg: 0,
    rollDeg: 0,
    ...overrides,
  };
}

describe("FocusEvaluator State Machine", () => {
  let evaluator: FocusEvaluator;

  beforeEach(() => {
    evaluator = new FocusEvaluator({
      sustainedThresholdS: 10,
      cooldownS: 60,
      minQualityScore: 35,
    });
  });

  it("initializes in disabled state when camera is off", () => {
    const state = evaluator.process(createSignal(), {
      cameraEnabled: false,
      tabVisible: true,
    });
    expect(state).toBe("disabled");
  });

  it("transitions to focused when looking directly at screen", () => {
    const signal = createSignal({ yawDeg: 5, pitchDeg: -2 });
    const state = evaluator.process(signal, {
      cameraEnabled: true,
      tabVisible: true,
      nowMs: 1000,
    });
    expect(state).toBe("focused");
  });

  it("tells listeners about focused after disabled and after drowsy, so the badge is not stuck", () => {
    const states: string[] = [];
    evaluator.subscribe((e) => states.push(e.state));
    const on = { cameraEnabled: true, tabVisible: true };
    evaluator.process(createSignal(), { ...on, nowMs: 1000 });
    evaluator.process(createSignal(), { ...on, nowMs: 1100 });
    evaluator.process(createSignal(), { ...on, nowMs: 1200, drowsinessScore: 90 });
    evaluator.process(createSignal(), { ...on, nowMs: 1300 });
    expect(states).toEqual(["focused", "drowsy", "focused"]);
  });

  it("does not trigger an alert on brief glance / short look-away under 10 seconds", () => {
    const listener = vi.fn();
    evaluator.subscribe(listener);

    // Initial focused frame at t=0
    evaluator.process(createSignal({ yawDeg: 0 }), {
      cameraEnabled: true,
      tabVisible: true,
      nowMs: 1000,
    });

    // Turned head at t=2000 (2s)
    const state2 = evaluator.process(createSignal({ yawDeg: 45 }), {
      cameraEnabled: true,
      tabVisible: true,
      nowMs: 2000,
    });
    // Brief glance: still reported as focused/unconfirmed to avoid false alarms
    expect(state2).toBe("focused");

    // Look away at t=6000 (5s total duration)
    const state6 = evaluator.process(createSignal({ yawDeg: 45 }), {
      cameraEnabled: true,
      tabVisible: true,
      nowMs: 6000,
    });
    expect(state6).toBe("focused");

    // No sustained look away event triggered yet
    expect(listener).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: "sustained_look_away" })
    );
  });

  it("triggers exactly one sustained_look_away event when look-away reaches sustained threshold (10s)", () => {
    const events: FocusEvent[] = [];
    evaluator.subscribe((e) => events.push(e));

    // Look away starts at t=1000
    evaluator.process(createSignal({ yawDeg: 45 }), {
      cameraEnabled: true,
      tabVisible: true,
      nowMs: 1000,
    });

    // Intermediate frame at t=6000 (5s elapsed)
    evaluator.process(createSignal({ yawDeg: 45 }), {
      cameraEnabled: true,
      tabVisible: true,
      nowMs: 6000,
    });
    expect(events.filter((e) => e.type === "sustained_look_away")).toHaveLength(0);

    // Sustained threshold reached at t=11000 (10s elapsed)
    const state11 = evaluator.process(createSignal({ yawDeg: 45 }), {
      cameraEnabled: true,
      tabVisible: true,
      nowMs: 11000,
    });
    expect(state11).toBe("looking_away");
    expect(events.filter((e) => e.type === "sustained_look_away")).toHaveLength(1);

    // Continues looking away at t=15000: does NOT duplicate alert during same continuous event
    evaluator.process(createSignal({ yawDeg: 45 }), {
      cameraEnabled: true,
      tabVisible: true,
      nowMs: 15000,
    });
    expect(events.filter((e) => e.type === "sustained_look_away")).toHaveLength(1);
  });

  it("resets look-away timer immediately when returning to the screen", () => {
    const events: FocusEvent[] = [];
    evaluator.subscribe((e) => events.push(e));

    // Looking away for 12 seconds
    evaluator.process(createSignal({ yawDeg: 45 }), {
      cameraEnabled: true,
      tabVisible: true,
      nowMs: 1000,
    });
    evaluator.process(createSignal({ yawDeg: 45 }), {
      cameraEnabled: true,
      tabVisible: true,
      nowMs: 13000,
    });
    expect(evaluator.getState()).toBe("looking_away");

    // Returns to screen at t=14000
    const returnedState = evaluator.process(createSignal({ yawDeg: 5, pitchDeg: 0 }), {
      cameraEnabled: true,
      tabVisible: true,
      nowMs: 14000,
    });

    expect(returnedState).toBe("focused");
    expect(events.some((e) => e.type === "focus_restored")).toBe(true);
  });

  it("enforces cooldown (60s) before repeating alerts", () => {
    const events: FocusEvent[] = [];
    evaluator.subscribe((e) => events.push(e));

    // First sustained look-away: t=0 to t=10000
    evaluator.process(createSignal({ yawDeg: 45 }), {
      cameraEnabled: true,
      tabVisible: true,
      nowMs: 0,
    });
    evaluator.process(createSignal({ yawDeg: 45 }), {
      cameraEnabled: true,
      tabVisible: true,
      nowMs: 10000,
    });
    expect(events.filter((e) => e.type === "sustained_look_away")).toHaveLength(1);

    // Return briefly to screen at t=15000
    evaluator.process(createSignal({ yawDeg: 0 }), {
      cameraEnabled: true,
      tabVisible: true,
      nowMs: 15000,
    });

    // Look away again at t=20000 and reaches 10s at t=30000 (30s since first reminder < 60s cooldown)
    evaluator.process(createSignal({ yawDeg: 45 }), {
      cameraEnabled: true,
      tabVisible: true,
      nowMs: 20000,
    });
    evaluator.process(createSignal({ yawDeg: 45 }), {
      cameraEnabled: true,
      tabVisible: true,
      nowMs: 30000,
    });
    // Cooldown active: no second reminder fired yet
    expect(events.filter((e) => e.type === "sustained_look_away")).toHaveLength(1);

    // After 60s cooldown (t=75000), a new sustained look-away triggers a new reminder
    evaluator.process(createSignal({ yawDeg: 0 }), {
      cameraEnabled: true,
      tabVisible: true,
      nowMs: 62000,
    });
    evaluator.process(createSignal({ yawDeg: 45 }), {
      cameraEnabled: true,
      tabVisible: true,
      nowMs: 65000,
    });
    evaluator.process(createSignal({ yawDeg: 45 }), {
      cameraEnabled: true,
      tabVisible: true,
      nowMs: 76000,
    });
    expect(events.filter((e) => e.type === "sustained_look_away")).toHaveLength(2);
  });

  it("produces uncertain state on missing face or poor lighting, NOT a distraction diagnosis", () => {
    const events: FocusEvent[] = [];
    evaluator.subscribe((e) => events.push(e));

    // Missing face (facePresent: false)
    const stateNoFace = evaluator.process(createSignal({ facePresent: false }), {
      cameraEnabled: true,
      tabVisible: true,
      nowMs: 1000,
    });
    expect(stateNoFace).toBe("uncertain");
    expect(events.some((e) => e.type === "uncertain_state")).toBe(true);

    // Low quality lighting (qualityScore: 20 < 35)
    const stateLowQuality = evaluator.process(
      createSignal({ facePresent: true, qualityScore: 20 }),
      {
        cameraEnabled: true,
        tabVisible: true,
        nowMs: 2000,
      }
    );
    expect(stateLowQuality).toBe("uncertain");
  });

  describe("leaving the frame", () => {
    const on = { cameraEnabled: true, tabVisible: true };
    const gone = createSignal({ facePresent: false, qualityScore: 0 });
    const left = (e: FocusEvent[]) => e.filter((x) => x.type === "left_frame");
    let events: FocusEvent[];
    beforeEach(() => {
      events = [];
      evaluator.subscribe((e) => events.push(e));
    });

    it("is reported once, after the face was seen and then missing for the threshold", () => {
      evaluator.process(createSignal(), { ...on, nowMs: 0 });
      evaluator.process(gone, { ...on, nowMs: 1000 });
      evaluator.process(gone, { ...on, nowMs: 10_000 });
      expect(left(events)).toHaveLength(0);
      expect(evaluator.process(gone, { ...on, nowMs: 11_000 })).toBe("uncertain"); // still never "looking away"
      evaluator.process(gone, { ...on, nowMs: 90_000 });
      expect(left(events)).toHaveLength(1);
      evaluator.process(createSignal(), { ...on, nowMs: 91_000 });
      evaluator.process(gone, { ...on, nowMs: 92_000 });
      evaluator.process(gone, { ...on, nowMs: 102_000 });
      expect(left(events)).toHaveLength(2);
    });

    it("is not reported when no face was ever seen, or when the light went bad", () => {
      evaluator.process(gone, { ...on, nowMs: 0 });
      evaluator.process(gone, { ...on, nowMs: 60_000 });
      evaluator.process(createSignal(), { ...on, nowMs: 61_000 });
      evaluator.process(createSignal({ qualityScore: 20 }), { ...on, nowMs: 62_000 });
      evaluator.process(createSignal({ qualityScore: 20 }), { ...on, nowMs: 100_000 });
      expect(left(events)).toHaveLength(0);
    });

    it("waits out the pause after another reminder, and does not delay the next look-away", () => {
      evaluator.process(createSignal({ yawDeg: 45 }), { ...on, nowMs: 0 });
      evaluator.process(createSignal({ yawDeg: 45 }), { ...on, nowMs: 10_000 }); // look-away reminder
      evaluator.process(gone, { ...on, nowMs: 11_000 });
      evaluator.process(gone, { ...on, nowMs: 30_000 });
      expect(left(events)).toHaveLength(0);
      evaluator.process(gone, { ...on, nowMs: 70_000 });
      expect(left(events)).toHaveLength(1);
      evaluator.process(createSignal({ yawDeg: 45 }), { ...on, nowMs: 71_000 });
      evaluator.process(createSignal({ yawDeg: 45 }), { ...on, nowMs: 81_000 });
      expect(events.filter((e) => e.type === "sustained_look_away")).toHaveLength(2);
    });
  });

  it("pauses evaluation when the browser tab is hidden", () => {
    const events: FocusEvent[] = [];
    evaluator.subscribe((e) => events.push(e));

    const stateHidden = evaluator.process(createSignal(), {
      cameraEnabled: true,
      tabVisible: false,
      nowMs: 1000,
    });

    expect(stateHidden).toBe("paused");
    expect(events.some((e) => e.state === "paused")).toBe(true);
  });

  it("tolerates looking down in book_notes mode", () => {
    // Pitch = -35 (looking down at notes)
    const signalLookingDown = createSignal({ yawDeg: 5, pitchDeg: -35 });

    // In screen mode, looking down is considered look-away
    evaluator.process(signalLookingDown, {
      cameraEnabled: true,
      tabVisible: true,
      studyMode: "screen",
      nowMs: 1000,
    });
    evaluator.process(signalLookingDown, {
      cameraEnabled: true,
      tabVisible: true,
      studyMode: "screen",
      nowMs: 12000,
    });
    expect(evaluator.getState()).toBe("looking_away");

    // In book_notes mode, looking down is expected and accepted as focused
    evaluator.reset();
    const bookNotesState = evaluator.process(signalLookingDown, {
      cameraEnabled: true,
      tabVisible: true,
      studyMode: "book_notes",
      nowMs: 1000,
    });
    expect(bookNotesState).toBe("focused");
  });

  it("detects possible drowsiness when drowsiness score is high", () => {
    const events: FocusEvent[] = [];
    evaluator.subscribe((e) => events.push(e));

    const signal = createSignal({ eyeClosure: 0.85 });
    const state = evaluator.process(signal, {
      cameraEnabled: true,
      tabVisible: true,
      drowsinessScore: 75,
      nowMs: 1000,
    });

    expect(state).toBe("drowsy");
    expect(events.some((e) => e.type === "possible_drowsiness")).toBe(true);
  });

  it("detects immediate possible drowsiness when yawning for >= 800ms", () => {
    const events: FocusEvent[] = [];
    evaluator.subscribe((e) => events.push(e));

    // Yawn starts at t=1000 with jawOpen >= 0.38
    evaluator.process(createSignal({ jawOpen: 0.5 }), {
      cameraEnabled: true,
      tabVisible: true,
      nowMs: 1000,
    });
    expect(events.filter((e) => e.type === "possible_drowsiness")).toHaveLength(0);

    // Sustained yawn at t=1900 (900ms elapsed >= 800ms)
    const state = evaluator.process(createSignal({ jawOpen: 0.5 }), {
      cameraEnabled: true,
      tabVisible: true,
      nowMs: 1900,
    });

    expect(state).toBe("drowsy");
    expect(events.filter((e) => e.type === "possible_drowsiness")).toHaveLength(1);
  });

  it("detects immediate possible drowsiness when eye closure is sustained >= 1000ms", () => {
    const events: FocusEvent[] = [];
    evaluator.subscribe((e) => events.push(e));

    // Normal blink at t=1000
    evaluator.process(createSignal({ eyeClosure: 0.7 }), {
      cameraEnabled: true,
      tabVisible: true,
      nowMs: 1000,
    });
    // At t=1200 (200ms elapsed, standard blink duration): not drowsy yet
    const stateBlink = evaluator.process(createSignal({ eyeClosure: 0.7 }), {
      cameraEnabled: true,
      tabVisible: true,
      nowMs: 1200,
    });
    expect(stateBlink).toBe("focused");
    expect(events.filter((e) => e.type === "possible_drowsiness")).toHaveLength(0);

    // Prolonged closure reaches 1000ms at t=2100
    const stateProlonged = evaluator.process(createSignal({ eyeClosure: 0.7 }), {
      cameraEnabled: true,
      tabVisible: true,
      nowMs: 2100,
    });
    expect(stateProlonged).toBe("drowsy");
    expect(events.filter((e) => e.type === "possible_drowsiness")).toHaveLength(1);
  });

  it("does not trigger false drowsiness on normal talking, smiling, or squinting", () => {
    const events: FocusEvent[] = [];
    evaluator.subscribe((e) => events.push(e));

    // Talking/smiling (jawOpen = 0.35) and mild squinting (eyeClosure = 0.50) for 3 seconds
    evaluator.process(createSignal({ jawOpen: 0.35, eyeClosure: 0.5 }), {
      cameraEnabled: true,
      tabVisible: true,
      nowMs: 1000,
    });
    const state = evaluator.process(createSignal({ jawOpen: 0.35, eyeClosure: 0.5 }), {
      cameraEnabled: true,
      tabVisible: true,
      nowMs: 4000,
    });

    expect(state).toBe("focused");
    expect(events.filter((e) => e.type === "possible_drowsiness")).toHaveLength(0);
  });

  it("detects repeated slow heavy blinks (>= 3 blinks >= 280ms within 12s) but ignores normal quick blinks", () => {
    const events: FocusEvent[] = [];
    evaluator.subscribe((e) => events.push(e));

    // 3 normal quick awake blinks (150ms each) -> should NOT trigger drowsiness
    for (let i = 0; i < 3; i++) {
      const start = 1000 + i * 1000;
      evaluator.process(createSignal({ eyeClosure: 0.7 }), {
        cameraEnabled: true,
        tabVisible: true,
        nowMs: start,
      });
      evaluator.process(createSignal({ eyeClosure: 0.1 }), {
        cameraEnabled: true,
        tabVisible: true,
        nowMs: start + 150,
      });
    }
    expect(events.filter((e) => e.type === "possible_drowsiness")).toHaveLength(0);

    // 3 slow heavy blinks (350ms each) within 12s -> SHOULD trigger drowsiness
    for (let i = 0; i < 3; i++) {
      const start = 5000 + i * 1500;
      evaluator.process(createSignal({ eyeClosure: 0.7 }), {
        cameraEnabled: true,
        tabVisible: true,
        nowMs: start,
      });
      evaluator.process(createSignal({ eyeClosure: 0.1 }), {
        cameraEnabled: true,
        tabVisible: true,
        nowMs: start + 350,
      });
    }
    expect(events.filter((e) => e.type === "possible_drowsiness")).toHaveLength(1);
  });
});
