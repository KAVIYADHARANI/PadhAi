/**
 * Paper 2: replays saved numbers through the app's own detector code (V0) and the six other
 * versions from section 6 of the plan. Add no version after the first person is recorded.
 */

import { CalibrationBaseline, SessionCalibrator } from "../buddy/calibration";
import { DrowsinessDetector } from "../buddy/drowsiness";
import { FocusEvaluator, FocusState } from "../buddy/focusEvaluator";
import { FaceSignalsPayload } from "../buddy/types";
import { StudyFile, StudySample } from "./protocol";

export const VERSIONS = ["V0", "V1", "V2", "V3", "V4", "Simple 1", "Simple 2"] as const;
export type Version = (typeof VERSIONS)[number];

export const VERSION_TEXT: Record<Version, string> = {
  V0: "The app as it is today",
  V1: "V0, with angles measured from the person's own normal position",
  V2: "V1, and a face lost right after a turn still counts as away",
  V3: "V2, but looking away is checked before tiredness",
  V4: "V3, and many short looks to the side also count as looking away",
  "Simple 1": "Away only when no face is visible for 8 seconds",
  "Simple 2": "Head turn left or right only",
};

/** V2: the face counts as "lost right after a turn" if it was turned away at most this long before. */
export const LOST_AFTER_TURN_MS = 1000;

/**
 * V4: many short looks to the side. Chosen before any participant was recorded, as a rule of thumb: two quick looks a
 * minute are normal, a fifth of the time is not. Only left and right count, because looking down can be studying.
 */
export const OFTEN = { windowMs: 60_000, minLooks: 3, minTotalMs: 12_000 };

/** The same set-up time as the live camera path in signalManager.ts. */
const CALIBRATION_MS = 15_000;

const LIMITS = new FocusEvaluator().getConfig();
const HOLD_MS = LIMITS.sustainedThresholdS * 1000;

const isLost = (s: FaceSignalsPayload) => !s.facePresent || s.qualityScore < LIMITS.minQualityScore;

const isTurned = (s: FaceSignalsPayload) =>
  Math.abs(s.yawDeg) > LIMITS.yawThresholdDeg ||
  s.pitchDeg < -LIMITS.pitchToleranceDownDeg ||
  s.pitchDeg > LIMITS.pitchToleranceUpDeg;

/** Calls onHidden once for each hidden time that starts before the next frame. */
function eachFrame(file: StudyFile, onHidden: (atMs: number) => void, onFrame: (s: StudySample) => FocusState) {
  let next = 0;
  return file.samples.map((sample) => {
    while (next < file.hidden.length && file.hidden[next][0] <= sample.timestamp) {
      onHidden(file.hidden[next][0]);
      next++;
    }
    return onFrame(sample);
  });
}

function centred(s: FaceSignalsPayload, base: CalibrationBaseline): FaceSignalsPayload {
  return { ...s, yawDeg: s.yawDeg - base.baselineYaw, pitchDeg: s.pitchDeg - base.baselinePitch };
}

/** V0 to V2: the app's classes, connected as in signalManager.ts (a test compares the two). */
function replayApp(file: StudyFile, version: "V0" | "V1" | "V2", ignoreTired = false): FocusState[] {
  const evaluator = new FocusEvaluator();
  const drowsiness = new DrowsinessDetector();
  const calibrator = new SessionCalibrator(CALIBRATION_MS);
  let lastSeen: FaceSignalsPayload | null = null;
  let holding = false;

  return eachFrame(
    file,
    (nowMs) => {
      evaluator.process(null, { cameraEnabled: true, tabVisible: false, studyMode: "screen", nowMs });
      lastSeen = null;
      holding = false;
    },
    (sample) => {
      const nowMs = sample.timestamp;
      let score = 0;
      let baseline = calibrator.getBaseline();
      if (sample.modelReady) {
        baseline = calibrator.addSample(sample, nowMs);
        score = drowsiness.processSignal(sample, baseline, "screen", "balanced").score;
      }

      let signal: FaceSignalsPayload = version === "V0" ? sample : centred(sample, baseline);
      if (version === "V2" && sample.modelReady) {
        if (!isLost(sample)) {
          lastSeen = signal;
          holding = false;
        } else if (lastSeen) {
          holding ||= isTurned(lastSeen) && nowMs - lastSeen.timestamp <= LOST_AFTER_TURN_MS;
          if (holding) {
            // Keep the last angle. Eyes and mouth are unknown now, so they must not say "tired".
            signal = { ...lastSeen, timestamp: nowMs, eyeClosure: 0, jawOpen: 0 };
            score = 0;
          }
        }
      }

      if (ignoreTired) signal = { ...signal, eyeClosure: 0, jawOpen: 0 };
      return evaluator.process(signal, {
        cameraEnabled: true,
        tabVisible: true,
        studyMode: sample.modelReady ? file.studyMode : "presence_only",
        drowsinessScore: ignoreTired ? 0 : score,
        eyeClosureThreshold: baseline.closedThreshold,
        nowMs,
      });
    }
  );
}

/** V3: a turned head wins over "tired". */
function replayAwayFirst(file: StudyFile): FocusState[] {
  const tired = replayApp(file, "V2");
  return replayApp(file, "V2", true).map((state, i) => (state === "looking_away" ? state : tired[i]));
}

/**
 * V4. The new rule works only while reading and in the "friends are talking" part, each from its own start. In Parts A
 * and B the instructions themselves make the person turn all the time, so it would always say "away" there.
 */
function replayOften(file: StudyFile): FocusState[] {
  const states = replayAwayFirst(file);
  const calibrator = new SessionCalibrator(CALIBRATION_MS);
  const turned = file.samples.map((s) => {
    const baseline = s.modelReady ? calibrator.addSample(s, s.timestamp) : calibrator.getBaseline();
    return s.modelReady && !isLost(s) && Math.abs(s.yawDeg - baseline.baselineYaw) > LIMITS.yawThresholdDeg;
  });
  for (const part of [file.friends, file.reading]) {
    if (!part) continue;
    const looks: [startMs: number, endMs: number][] = [];
    file.samples.forEach((s, i) => {
      if (s.timestamp < part.startMs || s.timestamp >= part.endMs) return;
      if (turned[i]) {
        const last = looks[looks.length - 1];
        // A gap of less than half a second is the same look: one missed frame must not count as two.
        if (last && s.timestamp - last[1] < 500) last[1] = s.timestamp;
        else looks.push([s.timestamp, s.timestamp]);
      }
      const from = s.timestamp - OFTEN.windowMs;
      const recent = looks.filter(([, end]) => end > from);
      const total = recent.reduce((sum, [start, end]) => sum + end - Math.max(start, from), 0);
      if (recent.length >= OFTEN.minLooks && total >= OFTEN.minTotalMs) states[i] = "looking_away";
    });
  }
  return states;
}

/** The two simple rules: "looking away" once the condition has held for 8 seconds in a row. */
function replaySimple(file: StudyFile, isAway: (s: StudySample) => boolean): FocusState[] {
  let since: number | null = null;
  return eachFrame(
    file,
    () => (since = null),
    (sample) => {
      if (!sample.modelReady || !isAway(sample)) {
        since = null;
        return "focused";
      }
      since ??= sample.timestamp;
      return sample.timestamp - since >= HOLD_MS ? "looking_away" : "focused";
    }
  );
}

/** One state for each saved frame. */
export function replay(file: StudyFile, version: Version): FocusState[] {
  if (version === "Simple 1") return replaySimple(file, (s) => !s.facePresent);
  if (version === "Simple 2") {
    return replaySimple(file, (s) => !isLost(s) && Math.abs(s.yawDeg) > LIMITS.yawThresholdDeg);
  }
  if (version === "V3") return replayAwayFirst(file);
  if (version === "V4") return replayOften(file);
  return replayApp(file, version);
}
