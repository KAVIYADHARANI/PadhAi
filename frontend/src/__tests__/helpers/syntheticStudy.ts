/** Made-up study files whose right answer is known. They only test the script; they are never results. */

import {
  buildOrder, FILE_FORMAT, FILE_VERSION, FRIENDS_SECONDS, Interval, REST_SECONDS, seededRandom, StudyFile, StudySample, TrialRecord,
} from "../../study/protocol";

export type Pose = Partial<StudySample>;

export const NO_FACE: Pose = { facePresent: false, qualityScore: 0 };

export const frame = (timestamp: number, pose: Pose = {}): StudySample => ({
  timestamp, facePresent: true, qualityScore: 90, eyeBlinkLeft: 0.05, eyeBlinkRight: 0.05, eyeClosure: 0.05,
  earFallback: 0.3, jawOpen: 0.02, pitchDeg: 0, yawDeg: 0, rollDeg: 0,
  liveState: "focused", modelReady: true, ...pose,
});

/** What a model person does in each trial, by seconds since the instruction. They move after 1 s. */
export function obedient(type: string, t: number): Pose {
  if (t < 1) return {};
  switch (type) {
    case "head_left": case "glance_left": return { yawDeg: -45 };
    case "head_right": case "glance_right": return { yawDeg: 45 };
    case "head_up": return { pitchDeg: 35 };
    case "head_down": case "glance_down": return { pitchDeg: -35 };
    case "far_shoulder": return t < 1.5 ? { yawDeg: 50 } : NO_FACE;
    default: return {}; // eyes only, reading, leaning and chin on hand do not turn the head
  }
}

export interface SyntheticOptions {
  code?: string;
  act?: (type: string, t: number) => Pose;
  /** Looks to the side in the "friends are talking" part, in seconds from its start. */
  friendLooks?: Interval[];
  /** Turned away in Part C, in seconds from its start. */
  readingTurns?: Interval[];
  /** Times when the observers hold their key, in seconds from the start of Part C. */
  keys?: Interval[][];
  readingSeconds?: number;
  /** The person's normal head position. */
  restYaw?: number;
}

export function syntheticFile(options: SyntheticOptions = {}): StudyFile {
  const { code = "S01", act = obedient, friendLooks = [], readingTurns = [], keys = [[]], readingSeconds = 60, restYaw = 0 } = options;
  const begin = 1_700_000_000_000;
  const samples: StudySample[] = [];
  const trials: TrialRecord[] = [];
  const random = seededRandom(7);
  let now = begin;
  const run = (seconds: number, pose: (t: number) => Pose) => {
    for (let ms = 0; ms < seconds * 1000; ms += 125) {
      const p = pose(ms / 1000);
      samples.push(frame(now + ms, p.facePresent === false ? p : { ...p, yawDeg: (p.yawDeg ?? 0) + restYaw }));
    }
    now += seconds * 1000;
  };

  run(20, () => ({}));
  for (const part of ["A", "B"] as const) {
    for (const type of buildOrder(part, random)) {
      trials.push({ part, type: type.id, startMs: now, endMs: now + type.seconds * 1000, followed: true });
      run(type.seconds, (t) => act(type.id, t));
      run(REST_SECONDS, () => ({}));
    }
  }
  const friendsStart = now;
  run(FRIENDS_SECONDS, (t) => (friendLooks.some(([a, b]) => t >= a && t < b) ? { yawDeg: 40 } : {}));
  const friends = { startMs: friendsStart, endMs: now };
  const startMs = now;
  run(readingSeconds, (t) => (readingTurns.some(([a, b]) => t >= a && t < b) ? { yawDeg: 45 } : {}));

  return {
    format: FILE_FORMAT, version: FILE_VERSION, purpose: "synthetic", code, glasses: false,
    startedAt: new Date(begin).toISOString(), studyMode: "screen", orderSeed: 7,
    observers: keys.length as 1 | 2, readingTextWords: 100, finished: true, trials, friends,
    reading: {
      startMs, endMs: now,
      away: keys.map((list) => list.map(([a, b]): Interval => [startMs + a * 1000, startMs + b * 1000])),
    },
    hidden: [], samples,
  };
}
