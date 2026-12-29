/**
 * Paper 2 ("Looking Away"): the fixed trial list and the saved file format.
 * The rules come from docs/Paper 2 plan Looking Away.md, sections 4 and 5.
 */

import { FocusState } from "../buddy/focusEvaluator";
import { FaceSignalsPayload } from "../buddy/types";

/** "down" is reported on its own: a student also looks down to read or write in a notebook. */
export type TrialGroup = "clear" | "hard" | "down" | "glance" | "normal";
export type TrialPart = "A" | "B";

export interface TrialType {
  id: string;
  name: string;
  group: TrialGroup;
  seconds: number;
  /** How often it is done in Part A (normal light) and Part B (dim light). */
  times: Record<TrialPart, number>;
  /** Short, because the trial clock starts together with the voice. */
  say: string;
  show: string;
}

const UNTIL_BEEP = "Stay like that until you hear the beep.";

export const TRIAL_TYPES: TrialType[] = [
  { id: "head_left", name: "Head left", group: "clear", seconds: 15, times: { A: 2, B: 1 }, say: "Turn your head left.", show: `Turn your whole head to the left. ${UNTIL_BEEP}` },
  { id: "head_right", name: "Head right", group: "clear", seconds: 15, times: { A: 2, B: 1 }, say: "Turn your head right.", show: `Turn your whole head to the right. ${UNTIL_BEEP}` },
  { id: "head_up", name: "Head up", group: "clear", seconds: 15, times: { A: 2, B: 1 }, say: "Head up. Face the ceiling.", show: `Tilt your whole head back and face the ceiling. ${UNTIL_BEEP}` },
  { id: "head_down", name: "Head down", group: "down", seconds: 15, times: { A: 2, B: 1 }, say: "Chin down. Face the desk.", show: `Bring your chin down and face the desk. Move your whole head, not only your eyes. ${UNTIL_BEEP}` },
  { id: "far_shoulder", name: "Far over the shoulder", group: "hard", seconds: 15, times: { A: 1, B: 0 }, say: "Look far over your shoulder.", show: `Look behind you, over one shoulder. Go as far as you can without pain. ${UNTIL_BEEP}` },
  { id: "eyes_side", name: "Only the eyes, to the side", group: "hard", seconds: 15, times: { A: 1, B: 0 }, say: "Head still. Eyes to the side.", show: `Keep your head still. Move only your eyes to one side. ${UNTIL_BEEP}` },
  { id: "eyes_down", name: "Only the eyes, down", group: "down", seconds: 15, times: { A: 1, B: 0 }, say: "Head still. Eyes down.", show: `Keep your head still. Move only your eyes down. ${UNTIL_BEEP}` },
  { id: "glance_left", name: "Quick look left", group: "glance", seconds: 4, times: { A: 1, B: 0 }, say: "Quick look left.", show: "Look quickly to the left, in your normal way. Come back at the beep." },
  { id: "glance_right", name: "Quick look right", group: "glance", seconds: 4, times: { A: 1, B: 0 }, say: "Quick look right.", show: "Look quickly to the right, in your normal way. Come back at the beep." },
  { id: "glance_down", name: "Quick look down", group: "glance", seconds: 4, times: { A: 1, B: 0 }, say: "Quick look down.", show: "Look quickly down, in your normal way. Come back at the beep." },
  { id: "reading", name: "Normal reading", group: "normal", seconds: 15, times: { A: 1, B: 1 }, say: "Read the text silently.", show: "Sit normally and read the text silently." },
  { id: "lean_closer", name: "Closer to the screen", group: "normal", seconds: 15, times: { A: 1, B: 0 }, say: "Lean closer and read.", show: "Move closer to the screen and read the text silently." },
  { id: "chin_on_hand", name: "Chin on the hand", group: "normal", seconds: 15, times: { A: 1, B: 0 }, say: "Chin on your hand, and read.", show: "Rest your chin on your hand and read the text silently." },
];

export const REST_SECONDS = 6;
export const BREAK_SECONDS = 60;
export const READING_SECONDS = 5 * 60;

/** "Friends are talking": the person reads, and looks to the side again and again when told to. */
export const FRIENDS = { looks: 9, everySeconds: 10, lookSeconds: 4, firstAfterSeconds: 3 };
export const FRIENDS_SECONDS = FRIENDS.looks * FRIENDS.everySeconds;

/** Small seeded random generator (mulberry32), so an order or a resample can be repeated. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Every trial of one part, in random order. */
export function buildOrder(part: TrialPart, random: () => number): TrialType[] {
  const order = TRIAL_TYPES.flatMap((type) => Array<TrialType>(type.times[part]).fill(type));
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

export const FILE_FORMAT = "looking-away-study";
export const FILE_VERSION = 1;

/** Only "participant" files are results. "synthetic" files hold made-up numbers. */
export type Purpose = "participant" | "rehearsal" | "synthetic";

export interface StudySample extends FaceSignalsPayload {
  /** What the running app decided for this frame. */
  liveState: FocusState;
  modelReady: boolean;
}

export interface TrialRecord {
  part: TrialPart;
  type: string;
  startMs: number;
  /** Time of the beep. Null if the session was stopped during the trial. */
  endMs: number | null;
  /** False if the observer marked it as "not followed". */
  followed: boolean;
}

export type Interval = [fromMs: number, toMs: number];

export interface StudyFile {
  format: typeof FILE_FORMAT;
  version: typeof FILE_VERSION;
  purpose: Purpose;
  code: string;
  glasses: boolean;
  startedAt: string;
  studyMode: "screen";
  orderSeed: number;
  observers: 1 | 2;
  readingTextWords: number;
  /** False if the person stopped early. */
  finished: boolean;
  trials: TrialRecord[];
  /** The "friends are talking" part. Missing in files from before 2026-12-28. */
  friends?: { startMs: number; endMs: number } | null;
  /** Part C. Null if it was not reached. */
  reading: { startMs: number; endMs: number; away: Interval[][] } | null;
  /** Times when the browser tab was hidden. */
  hidden: Interval[];
  samples: StudySample[];
}

const CODE_RULE: Record<Purpose, RegExp> = {
  participant: /^P(0[1-9]|[1-9][0-9])$/,
  rehearsal: /^R(0[1-9]|[1-9][0-9])$/,
  synthetic: /^S(0[1-9]|[1-9][0-9])$/,
};

export function codeIsValid(purpose: Purpose, code: string): boolean {
  return CODE_RULE[purpose]?.test(code) ?? false;
}

/** Throws a clear error if this is not a complete study file. */
export function checkStudyFile(data: unknown, name: string): StudyFile {
  const file = data as StudyFile;
  const fail = (why: string): never => {
    throw new Error(`${name}: ${why}`);
  };
  if (!file || file.format !== FILE_FORMAT) fail("not a looking-away study file");
  if (file.version !== FILE_VERSION) fail(`unknown file version ${file.version}`);
  if (!codeIsValid(file.purpose, file.code)) fail(`code ${file.code} does not fit purpose ${file.purpose}`);
  if (!Array.isArray(file.samples) || file.samples.length === 0) fail("no camera numbers in it");
  if (!Array.isArray(file.trials) || !Array.isArray(file.hidden)) fail("trial marks are missing");
  if (file.samples.some((s, i) => i > 0 && s.timestamp < file.samples[i - 1].timestamp)) {
    fail("camera numbers are not in time order");
  }
  const known = new Set(TRIAL_TYPES.map((t) => t.id));
  const unknown = file.trials.find((t) => !known.has(t.type));
  if (unknown) fail(`unknown trial type ${unknown.type}`);
  if (file.reading && file.reading.away.length !== file.observers) fail("observer marks are missing");
  return file;
}
