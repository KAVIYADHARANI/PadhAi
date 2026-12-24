import { describe, expect, it } from "vitest";
import { focusEvaluator } from "../buddy/focusEvaluator";
import { signalManager } from "../buddy/signalManager";
import { replay, Version, VERSIONS } from "../study/detectors";
import { checkStudyFile, StudyFile } from "../study/protocol";
import { buildReport, kappaOverTime, PersonResult, ratio, scorePerson } from "../study/score";
import { NO_FACE, obedient, syntheticFile } from "./helpers/syntheticStudy";

/** Scoring a file takes a moment, so each test file is scored once. */
const scored = new WeakMap<StudyFile, PersonResult>();

const noticed = (file: StudyFile, version: Version, type: string, part = "A") => {
  if (!scored.has(file)) scored.set(file, scorePerson(file));
  const used = scored.get(file)!.trials.filter((t) => t.type === type && t.part === part && t.leftOut === null);
  return `${used.filter((t) => t.delay[version] !== null).length}/${used.length}`;
};

describe("replay", () => {
  it("V0 decides the same as the running app on every frame", () => {
    const tired = (type: string, t: number) =>
      type === "reading" && t > 3 && t < 6 ? { eyeClosure: 0.9 } : type === "lean_closer" ? { qualityScore: 20 } : obedient(type, t);
    const file = syntheticFile({ act: tired, restYaw: 6, readingTurns: [[5, 30]] });
    file.samples.slice(0, 10).forEach((s) => (s.modelReady = false));

    // The app's real frame handler, without a camera or a worker.
    const live = signalManager as unknown as {
      state: { isEnabled: boolean; isStreaming: boolean; modelStatus: string };
      notifySignals: (s: unknown) => void;
    };
    Object.assign(live.state, { isEnabled: true, isStreaming: true });
    const states = file.samples.map((sample) => {
      live.state.modelStatus = sample.modelReady ? "ready" : "loading";
      live.notifySignals(sample);
      return focusEvaluator.getState();
    });
    signalManager.stop();

    expect(replay(file, "V0")).toEqual(states);
    expect(new Set(states)).toEqual(new Set(["focused", "looking_away", "uncertain", "drowsy"]));
  });

  it("starts the 8 seconds again after the tab was hidden", () => {
    const file = syntheticFile({ readingTurns: [[0, 14]] });
    const start = file.reading!.startMs;
    const awayFrames = () => replay(file, "V0").filter((s, i) => s === "looking_away" && file.samples[i].timestamp >= start).length;
    expect(awayFrames()).toBeGreaterThan(0);
    file.hidden = [[start + 7000, start + 7010]];
    expect(awayFrames()).toBe(0);
  });
});

describe("scores with a known right answer", () => {
  const file = syntheticFile();

  it("V0 notices clear turns, 9 s after the instruction", () => {
    for (const type of ["head_left", "head_right", "head_up", "head_down"]) {
      expect(noticed(file, "V0", type)).toBe("3/3");
      expect(noticed(file, "V0", type, "B")).toBe("2/2");
    }
    const turn = scorePerson(file).trials.find((t) => t.type === "head_left")!;
    expect(turn.delay.V0).toBe(9);
  });

  it("no version gives a false alarm for glances and normal behaviour", () => {
    const quiet = scorePerson(file).trials.filter((t) => t.group === "glance" || t.group === "normal");
    expect(quiet).toHaveLength(14);
    for (const t of quiet) for (const v of VERSIONS) expect(t.delay[v]).toBeNull();
  });

  it("a face lost after a turn is missed by V0 and V1, and noticed by V2 and Simple 1", () => {
    expect(VERSIONS.map((v) => noticed(file, v, "far_shoulder"))).toEqual(["0/2", "0/2", "2/2", "2/2", "0/2"]);
    const trial = scorePerson(file).trials.find((t) => t.type === "far_shoulder")!;
    expect(trial.couldNotSee).toBe(true);
  });

  it("a face lost without a turn is not away in V2", () => {
    const vanish = syntheticFile({ act: (type, t) => (type === "reading" && t >= 1 ? NO_FACE : {}) });
    expect(noticed(vanish, "V2", "reading")).toBe("0/2");
    expect(noticed(vanish, "Simple 1", "reading")).toBe("2/2");
  });

  it("eyes only is missed by every version", () => {
    for (const v of VERSIONS) expect(noticed(file, v, "eyes_side")).toBe("0/2");
  });

  it("only Simple 2 ignores up and down", () => {
    expect(VERSIONS.map((v) => noticed(file, v, "head_down"))).toEqual(["3/3", "3/3", "3/3", "0/3", "0/3"]);
  });

  it("V1 corrects a camera placed to one side", () => {
    const side = syntheticFile({ restYaw: 20, act: (type, t) => (type === "head_left" && t >= 1 ? { yawDeg: -40 } : {}) });
    expect(noticed(side, "V0", "head_left")).toBe("0/3"); // -40 + 20 is inside the limit of 28
    expect(noticed(side, "V1", "head_left")).toBe("3/3");
  });

  it("leaves out trials that were not followed, stopped or hidden, and says why", () => {
    const changed = syntheticFile();
    changed.trials[0].followed = false;
    changed.trials[1].endMs = null;
    changed.hidden = [[changed.trials[2].startMs + 100, changed.trials[2].startMs + 200]];
    expect(scorePerson(changed).trials.slice(0, 4).map((t) => t.leftOut)).toEqual([
      "not followed", "stopped early", "technical fault", null,
    ]);
  });

  it("counts reading alarms only while the observer's key is up", () => {
    const reading = syntheticFile({ readingTurns: [[5, 20], [40, 55]], keys: [[[5.5, 20]], [[6, 20]]] });
    const person = scorePerson(reading);
    expect(person.readingFalseAlarms.V0).toBe(1);
    expect(person.readingHours).toBeCloseTo(60 / 3600);
    expect(person.observerKappa).toBeGreaterThan(0.9);
  });
});

describe("statistics", () => {
  it("kappa is 1 for equal marks, 0 for chance level, and undefined without any mark", () => {
    expect(kappaOverTime([0, 100], [[0, 50]], [[0, 50]])).toBe(1);
    expect(kappaOverTime([0, 100], [[0, 50]], [[25, 75]])).toBe(0);
    expect(kappaOverTime([0, 100], [], [])).toBeNull();
  });

  it("resamples people, not trials", () => {
    // Two people, one always right and one always wrong: the range must be 0% to 100%.
    expect(ratio([[50, 50], [0, 50]])).toEqual({ hits: 50, total: 100, value: 0.5, range: [0, 1] });
    expect(ratio([[1, 2]]).range).toBeNull();
    expect(ratio([[0, 0], [0, 0]]).value).toBeNull();
  });
});

describe("report", () => {
  it("shows the known numbers and says that made-up numbers are not a result", () => {
    const { markdown, trialsCsv } = buildReport([syntheticFile({ code: "S02" }), syntheticFile()], "test");
    expect(markdown).toContain("NOT A RESULT");
    expect(markdown).toContain("| normal | V0 | 100.0% (24/24; 100.0% to 100.0%) |");
    expect(markdown).toContain("| both | V0 | 100.0% (40/40;");
    expect(markdown).toContain("| V0 | 0.00 (0 in 0.03 h; could be up to 89.9) |");
    expect(trialsCsv.trim().split("\n")).toHaveLength(1 + 2 * 40);
  });

  it("warns if the replay and the running app disagree", () => {
    const file = syntheticFile();
    expect(buildReport([file], "test").markdown).toContain("**Check first:**"); // liveState is always "focused" here
    replay(file, "V0").forEach((s, i) => (file.samples[i].liveState = s));
    expect(buildReport([file], "test").markdown).not.toContain("**Check first:**");
  });

  it("refuses mixed purposes, double codes and broken files", () => {
    const person: StudyFile = { ...syntheticFile(), purpose: "participant", code: "P01" };
    expect(() => buildReport([syntheticFile(), person], "test")).toThrow("Do not mix");
    expect(() => buildReport([syntheticFile(), syntheticFile()], "test")).toThrow("Two files");
    expect(() => checkStudyFile({ ...person, purpose: "rehearsal" }, "x.json")).toThrow("does not fit");
    expect(() => checkStudyFile({ ...person, samples: [] }, "x.json")).toThrow("no camera numbers");
    expect(() => checkStudyFile({}, "x.json")).toThrow("not a looking-away study file");
    expect(checkStudyFile(JSON.parse(JSON.stringify(person)), "x.json").code).toBe("P01");
  });
});
