/**
 * Paper 2: turns saved study files into the tables of section 11 of the plan.
 * It measures looking away. It says nothing about attention, distraction or learning.
 */

import { FocusState } from "../buddy/focusEvaluator";
import { replay, Version, VERSIONS, VERSION_TEXT } from "./detectors";
import {
  Interval, Purpose, seededRandom, StudyFile, TRIAL_TYPES, TrialGroup, TrialPart, TrialType,
} from "./protocol";

const PLANNED_PEOPLE = 18;
const RESAMPLES = 10_000;
const RESAMPLE_SEED = 2;
const TYPE_BY_ID = new Map<string, TrialType>(TRIAL_TYPES.map((t) => [t.id, t]));

export interface TrialResult {
  code: string;
  part: TrialPart;
  type: string;
  group: TrialGroup;
  /** Why the trial is left out, or null if it counts. */
  leftOut: "not followed" | "technical fault" | "stopped early" | null;
  /** Seconds from the instruction to "looking away", or null if the app did not say so. */
  delay: Record<Version, number | null>;
  /** V0 was "uncertain" for more than half the time. */
  couldNotSee: boolean;
}

export interface Ratio {
  hits: number;
  total: number;
  value: number | null;
  /** 95% range from resampling people. Null with fewer than two people. */
  range: [number, number] | null;
}

export interface PersonResult {
  code: string;
  glasses: boolean;
  finished: boolean;
  frames: number;
  framesPerSecond: number;
  largestGapS: number;
  /** Frames where the replay of V0 and the running app disagree. Should be 0. */
  replayMismatches: number;
  trials: TrialResult[];
  /** Seconds until "looking away" in the "friends are talking" part, or null. Undefined if it was not done. */
  friendsDelay?: Record<Version, number | null>;
  readingHours: number;
  readingFalseAlarms: Record<Version, number>;
  /** Cohen's kappa over time. Null with one observer, or if it is not defined. */
  observerKappa: number | null;
}

/** Times when the state changes to "looking away". */
function onsets(file: StudyFile, states: FocusState[]): number[] {
  return file.samples
    .filter((_, i) => states[i] === "looking_away" && states[i - 1] !== "looking_away")
    .map((s) => s.timestamp);
}

const overlaps = (a: Interval, b: Interval) => a[0] < b[1] && b[0] < a[1];

/** Share of the time from startMs to endMs in one state. A state lasts until the next frame. */
function shareInState(file: StudyFile, states: FocusState[], state: FocusState, [startMs, endMs]: Interval): number {
  let sum = 0;
  file.samples.forEach((s, i) => {
    if (states[i] !== state) return;
    const until = file.samples[i + 1]?.timestamp ?? endMs;
    sum += Math.max(0, Math.min(until, endMs) - Math.max(s.timestamp, startMs));
  });
  return sum / (endMs - startMs);
}

/** Agreement of two observers over time, corrected for chance. */
export function kappaOverTime([startMs, endMs]: Interval, first: Interval[], second: Interval[]): number | null {
  const total = endMs - startMs;
  const length = (list: Interval[]) => list.reduce((sum, [a, b]) => sum + (b - a), 0) / total;
  const both =
    first.reduce(
      (sum, a) => sum + second.reduce((s, b) => s + Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0])), 0),
      0
    ) / total;
  const p1 = length(first);
  const p2 = length(second);
  const agree = both + (1 - p1 - p2 + both);
  const chance = p1 * p2 + (1 - p1) * (1 - p2);
  return chance >= 1 ? null : (agree - chance) / (1 - chance);
}

export function scorePerson(file: StudyFile): PersonResult {
  const states = Object.fromEntries(VERSIONS.map((v) => [v, replay(file, v)])) as Record<Version, FocusState[]>;
  const starts = Object.fromEntries(VERSIONS.map((v) => [v, onsets(file, states[v])])) as Record<Version, number[]>;
  const perVersion = <T,>(make: (v: Version) => T) =>
    Object.fromEntries(VERSIONS.map((v) => [v, make(v)])) as Record<Version, T>;

  const trials = file.trials.map((trial): TrialResult => {
    const { startMs, endMs } = trial;
    const time: Interval = [startMs, endMs ?? startMs];
    const seen = file.samples.some((s) => s.timestamp >= time[0] && s.timestamp < time[1]);
    const broken = !seen || file.hidden.some((h) => overlaps(h, time));
    const leftOut =
      endMs === null ? "stopped early" : !trial.followed ? "not followed" : broken ? "technical fault" : null;
    return {
      code: file.code,
      part: trial.part,
      type: trial.type,
      group: TYPE_BY_ID.get(trial.type)!.group,
      leftOut,
      delay: perVersion((v) => {
        const at = starts[v].find((t) => t >= time[0] && t < time[1]);
        return at === undefined ? null : (at - startMs) / 1000;
      }),
      couldNotSee: leftOut === null && shareInState(file, states.V0, "uncertain", time) > 0.5,
    };
  });

  const { friends, reading, samples } = file;
  // Observer 1 decides. A second observer is used for the agreement only.
  const keyUpAt = (t: number) => !reading!.away[0].some(([from, to]) => t >= from && t < to);
  const seconds = (samples[samples.length - 1].timestamp - samples[0].timestamp) / 1000;

  return {
    code: file.code,
    glasses: file.glasses,
    finished: file.finished,
    frames: samples.length,
    framesPerSecond: seconds > 0 ? (samples.length - 1) / seconds : 0,
    largestGapS: samples.reduce((max, s, i) => (i ? Math.max(max, s.timestamp - samples[i - 1].timestamp) : 0), 0) / 1000,
    replayMismatches: samples.filter((s, i) => s.liveState !== states.V0[i]).length,
    trials,
    friendsDelay: friends
      ? perVersion((v) => {
          const at = starts[v].find((t) => t >= friends.startMs && t < friends.endMs);
          return at === undefined ? null : (at - friends.startMs) / 1000;
        })
      : undefined,
    readingHours: reading ? (reading.endMs - reading.startMs) / 3_600_000 : 0,
    readingFalseAlarms: perVersion((v) =>
      reading ? starts[v].filter((t) => t >= reading.startMs && t < reading.endMs && keyUpAt(t)).length : 0
    ),
    observerKappa:
      reading && file.observers === 2
        ? kappaOverTime([reading.startMs, reading.endMs], reading.away[0], reading.away[1])
        : null,
  };
}

/** 95% range of a number that is worked out again for each resample of the people. */
function resample(people: number, compute: (picked: number[]) => number | null): [number, number] | null {
  if (people < 2) return null;
  const random = seededRandom(RESAMPLE_SEED);
  const values: number[] = [];
  for (let i = 0; i < RESAMPLES; i++) {
    const value = compute(Array.from({ length: people }, () => Math.floor(random() * people)));
    if (value !== null) values.push(value);
  }
  if (values.length === 0) return null;
  values.sort((a, b) => a - b);
  const at = (q: number) => values[Math.min(values.length - 1, Math.floor(q * values.length))];
  return [at(0.025), at(0.975)];
}

type Count = [hits: number, total: number];
const divide = (counts: Count[]): number | null => {
  const total = counts.reduce((s, c) => s + c[1], 0);
  return total > 0 ? counts.reduce((s, c) => s + c[0], 0) / total : null;
};

export function ratio(counts: Count[]): Ratio {
  return {
    hits: counts.reduce((s, c) => s + c[0], 0),
    total: counts.reduce((s, c) => s + c[1], 0),
    value: divide(counts),
    range: resample(counts.length, (picked) => divide(picked.map((i) => counts[i]))),
  };
}

type Pick = (t: TrialResult) => boolean;
const isFalseAlarmTrial: Pick = (t) => t.group === "glance" || t.group === "normal";

function count(person: PersonResult, pick: Pick, hit: Pick): Count {
  const used = person.trials.filter((t) => t.leftOut === null && pick(t));
  return [used.filter(hit).length, used.length];
}

const SHOULD_SAY_AWAY: Record<TrialGroup, string> = {
  clear: "yes", hard: "yes (hard)", down: "no: can be studying", glance: "no", normal: "no",
};

const saidAway = (version: Version): Pick => (t) => t.delay[version] !== null;

const percent = (value: number) => `${(value * 100).toFixed(1)}%`;

function showRatio(r: Ratio): string {
  if (r.value === null) return "[RESULT NEEDED]";
  const range = r.range ? `${percent(r.range[0])} to ${percent(r.range[1])}` : "no range: fewer than 2 people";
  return `${percent(r.value)} (${r.hits}/${r.total}; ${range})`;
}

function showPerHour(r: Ratio): string {
  if (r.value === null) return "[RESULT NEEDED]";
  let range = "no range: fewer than 2 people";
  // With no events, resampling gives 0 to 0. The 95% upper limit is then -ln(0.05) / hours.
  if (r.hits === 0) range = `could be up to ${(-Math.log(0.05) / r.total).toFixed(1)}`;
  else if (r.range) range = `${r.range[0].toFixed(2)} to ${r.range[1].toFixed(2)}`;
  return `${r.value.toFixed(2)} (${r.hits} in ${r.total.toFixed(2)} h; ${range})`;
}

function table(head: string[], rows: string[][]): string {
  const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
  return [line(head), line(head.map(() => "---")), ...rows.map(line)].join("\n");
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function spread(values: number[]): string {
  return values.length
    ? `${median(values).toFixed(1)} (${Math.min(...values).toFixed(1)} to ${Math.max(...values).toFixed(1)})`
    : "none";
}

export interface Report {
  markdown: string;
  trialsCsv: string;
  people: PersonResult[];
}

export function buildReport(files: StudyFile[], commit: string): Report {
  if (files.length === 0) throw new Error("No study files given.");
  const purposes = [...new Set<Purpose>(files.map((f) => f.purpose))];
  if (purposes.length > 1) throw new Error(`Do not mix files: ${purposes.join(", ")}.`);
  const codes = files.map((f) => f.code);
  const twice = codes.find((c, i) => codes.indexOf(c) !== i);
  if (twice) throw new Error(`Two files have the code ${twice}.`);

  const people = [...files].sort((a, b) => a.code.localeCompare(b.code)).map(scorePerson);
  const trials = people.flatMap((p) => p.trials);
  const over = (pick: Pick, hit: Pick) => ratio(people.map((p) => count(p, pick, hit)));
  const inPart = (part: TrialPart, pick: Pick): Pick => (t) => t.part === part && pick(t);
  const clear: Pick = (t) => t.group === "clear";

  const difference = (version: Version, pick: Pick): string => {
    if (version === "V0") return "";
    const now = people.map((p) => count(p, pick, saidAway(version)));
    const v0 = people.map((p) => count(p, pick, saidAway("V0")));
    const minus = (picked: number[]) => {
      const a = divide(picked.map((i) => now[i]));
      const b = divide(picked.map((i) => v0[i]));
      return a === null || b === null ? null : a - b;
    };
    const value = minus(people.map((_, i) => i));
    const range = resample(people.length, minus);
    if (value === null) return "[RESULT NEEDED]";
    return `${percent(value)}${range ? ` (${percent(range[0])} to ${percent(range[1])})` : ""}`;
  };

  const delays = (pick: Pick): string => {
    const values = trials.filter((t) => t.leftOut === null && pick(t)).map((t) => t.delay.V0).filter((d): d is number => d !== null);
    return spread(values);
  };

  const parts: [TrialPart, string][] = [["A", "normal"], ["B", "dim"]];
  const early = trials.filter((t) => t.leftOut === null && t.delay.V0 !== null && t.delay.V0 < 8).length;
  const mismatches = people.filter((p) => p.replayMismatches > 0);
  const hourly = (v: Version) => ratio(people.map((p): Count => [p.readingFalseAlarms[v], p.readingHours]));

  const warnings = [
    purposes[0] === "synthetic" && "**NOT A RESULT.** These are made-up numbers, used only to test this script.",
    purposes[0] === "rehearsal" && "**NOT A RESULT.** The authors tested the tool on themselves.",
    purposes[0] === "participant" && people.length < PLANNED_PEOPLE && `Only ${people.length} of the ${PLANNED_PEOPLE} planned people.`,
    mismatches.length > 0 &&
      `**Check first:** the replay and the running app disagree for ${mismatches.map((p) => `${p.code} (${p.replayMismatches} of ${p.frames} frames)`).join(", ")}.`,
    early > 0 && `${early} trial(s) were noticed in under 8 s, so the person was already away when the trial began.`,
  ].filter((w): w is string => Boolean(w));

  const markdown = [
    "# Looking away: scored study files",
    `Purpose: ${purposes[0]}. People: ${people.length}. Code: ${commit}.`,
    ...warnings,
    "The target of 90% noticed and 5% false alarms is for normal light. Clear turns are left, right and up. Looking down is shown on its own, because it can also be studying.",
    `Brackets hold the count and a 95% range from resampling people (${RESAMPLES} times). If every person has the same result, the range has no width. That does not mean the result is certain.`,
    "## 1. People",
    table(
      ["Code", "Glasses", "Finished", "Trials used", "Not followed", "Technical fault", "Stopped early", "Frames per second", "Largest gap (s)"],
      people.map((p) => {
        const out = (why: TrialResult["leftOut"]) => String(p.trials.filter((t) => t.leftOut === why).length);
        return [
          p.code, p.glasses ? "yes" : "no", p.finished ? "yes" : "no", out(null), out("not followed"),
          out("technical fault"), out("stopped early"), p.framesPerSecond.toFixed(1), p.largestGapS.toFixed(1),
        ];
      })
    ),
    "## 2. V0, the app as it is today",
    table(
      ["Light", "Trial", "Should say away?", "Said \"looking away\"", "Could not see", "Delay in s: median (range)"],
      parts.flatMap(([part, light]) =>
        TRIAL_TYPES.filter((type) => type.times[part] > 0).map((type) => {
          const pick = inPart(part, (t) => t.type === type.id);
          return [
            light, type.id, SHOULD_SAY_AWAY[type.group],
            showRatio(over(pick, saidAway("V0"))), showRatio(over(pick, (t) => t.couldNotSee)), delays(pick),
          ];
        })
      )
    ),
    "## 3. All versions on the same trials",
    ...VERSIONS.map((v) => `- **${v}:** ${VERSION_TEXT[v]}`),
    table(
      ["Light", "Version", "Clear turns noticed", "Change from V0", "False alarms", "Change from V0"],
      [...parts, [null, "both"] as const].flatMap(([part, light]) => {
        const pick = (p: Pick) => (part ? inPart(part, p) : p);
        return VERSIONS.map((v) => [
          light, v,
          showRatio(over(pick(clear), saidAway(v))), difference(v, pick(clear)),
          showRatio(over(pick(isFalseAlarmTrial), saidAway(v))), difference(v, pick(isFalseAlarmTrial)),
        ]);
      })
    ),
    "## 4. Friends are talking: many short looks to the side",
    "No single look is as long as 8 seconds, so only V4 is made to notice this.",
    table(
      ["Version", "People for whom it said \"looking away\"", "Seconds until then: median (range)"],
      VERSIONS.map((v) => {
        const done = people.filter((p) => p.friendsDelay);
        const values = done.map((p) => p.friendsDelay![v]).filter((d): d is number => d !== null);
        return [v, showRatio(ratio(done.map((p): Count => [p.friendsDelay![v] === null ? 0 : 1, 1]))), spread(values)];
      })
    ),
    "## 5. Normal reading (Part C)",
    table(
      ["Version", "False alarms per hour"],
      VERSIONS.map((v) => [v, showPerHour(hourly(v))])
    ),
    `Agreement of the two observers (Cohen's kappa over time): ${
      people.filter((p) => p.observerKappa !== null).map((p) => `${p.code} ${p.observerKappa!.toFixed(2)}`).join(", ") || "[RESULT NEEDED]"
    }`,
    "## 6. Each person, V0",
    table(
      ["Code", "Clear turns noticed", "False alarms", "False alarms while reading"],
      people.map((p) => [
        p.code, count(p, clear, saidAway("V0")).join("/"), count(p, isFalseAlarmTrial, saidAway("V0")).join("/"),
        p.readingHours > 0 ? String(p.readingFalseAlarms.V0) : "not done",
      ])
    ),
  ].join("\n\n").replace(/\n\n- /g, "\n- ");

  const trialsCsv = [
    ["code", "part", "type", "group", "left_out", "could_not_see", ...VERSIONS.map((v) => `delay_s_${v.replace(" ", "")}`)].join(","),
    ...trials.map((t) =>
      [t.code, t.part, t.type, t.group, t.leftOut ?? "", t.couldNotSee, ...VERSIONS.map((v) => t.delay[v] ?? "")].join(",")
    ),
  ].join("\n");

  return { markdown: `${markdown}\n`, trialsCsv: `${trialsCsv}\n`, people };
}
