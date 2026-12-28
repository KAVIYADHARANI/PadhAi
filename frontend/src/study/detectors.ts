/**
 * Paper 2: replays saved numbers through the app's own detector code (V0) and the four other
 * versions from section 6 of the plan. Add no version after the first person is recorded.
 */

import { CalibrationBaseline, SessionCalibrator } from "../buddy/calibration";
import { DrowsinessDetector } from "../buddy/drowsiness";
import { FocusEvaluator, FocusState } from "../buddy/focusEvaluator";
import { FaceSignalsPayload } from "../buddy/types";
import { StudyFile, StudySample } from "./protocol";

export const VERSIONS = ["V0", "V1", "V2", "Simple 1", "Simple 2"] as const;
export type Version = (typeof VERSIONS)[number];

export const VERSION_TEXT: Record<Version, string> = {
  V0: "The app as it is today",
  V1: "V0, with angles measured from the person's own normal position",
  V2: "V1, and a face lost right after a turn still counts as away",
  "Simple 1": "Away only when no face is visible for 8 seconds",
  "Simple 2": "Head turn left or right only",
};

/** V2: the face counts as "lost right after a turn" if it was turned away at most this long before. */
export const LOST_AFTER_TURN_MS = 1000;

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
function replayApp(file: StudyFile, version: "V0" | "V1" | "V2"): FocusState[] {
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

      return evaluator.process(signal, {
        cameraEnabled: true,
        tabVisible: true,
        studyMode: sample.modelReady ? file.studyMode : "presence_only",
        drowsinessScore: score,
        eyeClosureThreshold: baseline.closedThreshold,
        nowMs,
      });
    }
  );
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
  return replayApp(file, version);
}
