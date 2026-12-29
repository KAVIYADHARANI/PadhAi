import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { focusEvaluator } from "../buddy/focusEvaluator";
import { signalManager } from "../buddy/signalManager";
import { LookingAwayStudyPage } from "../pages/LookingAwayStudyPage";
import { speechService } from "../services/voice";
import { buildOrder, checkStudyFile, seededRandom, TRIAL_TYPES } from "../study/protocol";
import { RunnerInfo, RunnerView, StudyRunner } from "../study/runner";
import { TASK_PICTURES } from "../study/TaskPicture";
import { frame } from "./helpers/syntheticStudy";

const INFO: RunnerInfo = {
  purpose: "rehearsal", code: "R01", glasses: false, observers: 2, readingTextWords: 10, orderSeed: 1,
};

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  window.history.replaceState({}, "", "/");
  speechService.setMuted(false);
});

describe("trial order", () => {
  it("has the counts of the plan, in a random but repeatable order", () => {
    const a = buildOrder("A", seededRandom(1));
    const inGroup = (g: string) => a.filter((t) => t.group === g).length;
    expect([a.length, inGroup("clear"), inGroup("hard"), inGroup("glance"), inGroup("normal")]).toEqual([17, 6, 2, 3, 3]);
    const b = buildOrder("B", seededRandom(1)).map((t) => t.id).sort();
    expect(b).toEqual(["head_down", "head_left", "head_right", "head_up", "reading"]);
    expect(buildOrder("A", seededRandom(1))).toEqual(a);
    expect(buildOrder("A", seededRandom(2))).not.toEqual(a);
  });
});

describe("StudyRunner", () => {
  const speak = vi.fn();
  const beep = vi.fn();
  let views: RunnerView[];
  let runner: StudyRunner;

  beforeEach(() => {
    vi.useFakeTimers();
    speak.mockClear();
    beep.mockClear();
    views = [];
    runner = new StudyRunner(INFO, { speak, beep }, (v) => views.push(v));
  });

  const setUp = () => {
    for (let ms = 0; ms <= 15_000; ms += 125) runner.addSample(frame(Date.now() + ms));
  };
  const seconds = (s: number) => vi.advanceTimersByTime(s * 1000);

  it("waits for the face model, then for 15 seconds of set-up", () => {
    runner.addSample(frame(Date.now(), { modelReady: false }));
    expect(runner.getView().phase).toBe("waiting_for_model");
    runner.startPart("A");
    expect(runner.getView().phase).toBe("waiting_for_model");
    runner.addSample(frame(Date.now()));
    expect(runner.getView().phase).toBe("setup");
    setUp();
    expect(runner.getView().phase).toBe("ready_A");
  });

  it("runs all parts and saves every mark", () => {
    setUp();
    runner.startPart("A");
    seconds(6);
    expect(runner.getView()).toMatchObject({ phase: "trial", trialNumber: 1, trialCount: 17 });
    runner.toggleNotFollowed();
    expect(runner.getView().notFollowed).toBe(true);
    // Trials: 14 of 15 s and 3 of 4 s, each followed by 6 s.
    seconds(14 * 15 + 3 * 4 + 17 * 6);
    expect(runner.getView().phase).toBe("ready_friends");
    expect(speak).toHaveBeenCalledTimes(17);
    expect(beep).toHaveBeenCalledTimes(17);

    runner.startFriends();
    seconds(3);
    expect(runner.getView().phase).toBe("friends_look");
    seconds(4);
    expect(runner.getView().phase).toBe("friends");
    seconds(82.9);
    expect(runner.getView().phase).toBe("friends");
    seconds(0.1);
    expect(runner.getView().phase).toBe("break");
    expect(speak).toHaveBeenCalledTimes(17 + 9);
    expect(beep).toHaveBeenCalledTimes(17 + 9);

    runner.startPart("B");
    seconds(6 + 5 * (15 + 6));
    expect(runner.getView().phase).toBe("ready_C");

    runner.startReading();
    seconds(100);
    runner.awayKey(0, true);
    seconds(5);
    runner.setHidden(true);
    seconds(1);
    runner.setHidden(false);
    runner.awayKey(0, false);
    seconds(190);
    runner.awayKey(1, true); // still held at the end
    seconds(4);
    expect(runner.getView().phase).toBe("done");

    const file = checkStudyFile(JSON.parse(JSON.stringify(runner.getFile())), "file");
    expect(file.finished).toBe(true);
    expect(file.trials).toHaveLength(22);
    expect(file.friends!.endMs - file.friends!.startMs).toBe(90_000);
    expect(file.trials.map((t) => t.followed).filter((f) => !f)).toHaveLength(1);
    const { startMs, endMs, away } = file.reading!;
    expect(endMs - startMs).toBe(300_000);
    expect(away.map((list) => list.map(([a, b]) => [a - startMs, b - startMs]))).toEqual([
      [[100_000, 106_000]], [[296_000, 300_000]],
    ]);
    expect(file.hidden).toEqual([[startMs + 105_000, startMs + 106_000]]);
  });

  it("keeps an unfinished trial marked as unfinished when the person stops", () => {
    setUp();
    runner.startPart("A");
    seconds(9);
    runner.stop();
    seconds(100);
    expect(runner.getFile()).toMatchObject({ finished: false, reading: null });
    expect(runner.getFile().trials.map((t) => t.endMs)).toEqual([null]);
    expect(beep).not.toHaveBeenCalled();
  });

  it("does not count the friends part if the person stops in the middle", () => {
    setUp();
    runner.startPart("A");
    seconds(6 + 14 * 15 + 3 * 4 + 17 * 6);
    runner.startFriends();
    seconds(20);
    runner.stop();
    expect(runner.getFile().friends).toBeNull();
    expect(runner.getFile().trials).toHaveLength(17);
  });

  it("saves numbers and marks only", () => {
    setUp();
    for (const value of Object.values(runner.getFile().samples[0])) {
      expect(["number", "boolean", "string"]).toContain(typeof value);
    }
  });
});

describe("study page", () => {
  const start = () => screen.getByRole("button", { name: "Next: learn the tasks" });
  const startCamera = async () => {
    fireEvent.click(start());
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Turn on the camera" })));
  };
  const fillInRehearsal = () => {
    fireEvent.change(screen.getByLabelText(/Code, never a name/), { target: { value: "R01" } });
    fireEvent.click(screen.getByLabelText("No"));
    fireEvent.change(screen.getByLabelText(/Text for the 5 minutes/), { target: { value: "Some text to read." } });
    fireEvent.click(screen.getByLabelText(/easy to hear/));
    fireEvent.click(screen.getByLabelText(/one of the two authors/));
  };

  it("does not start while the app's voice is muted, because the instructions would be silent", () => {
    speechService.setMuted(true); // the app remembers this from an earlier day
    render(<LookingAwayStudyPage />);
    fillInRehearsal();
    expect(start()).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Turn the voice on" }));
    expect(start()).toBeEnabled();
    expect(speechService.getMuted()).toBe(false);
  });

  it("shows a picture of every task before the camera starts, and again during the task", async () => {
    // jsdom has no sound: a stand-in for the parts that beep() uses.
    const node = { frequency: { value: 0 }, gain: { value: 0 }, connect: () => node, start: vi.fn(), stop: vi.fn() };
    vi.stubGlobal("AudioContext", class {
      currentTime = 0;
      createOscillator = () => node;
      createGain = () => node;
    });
    const camera = vi.spyOn(signalManager, "start").mockResolvedValue(true);
    let send: (s: ReturnType<typeof frame>) => void = () => undefined;
    vi.spyOn(signalManager, "subscribeSignals").mockImplementation((listener) => {
      send = listener;
      return () => undefined;
    });
    vi.spyOn(signalManager, "getState").mockReturnValue({ ...signalManager.getState(), modelStatus: "ready" });
    render(<LookingAwayStudyPage />);
    fillInRehearsal();
    fireEvent.click(start());
    expect(TRIAL_TYPES).toHaveLength(13);
    for (const type of TRIAL_TYPES) {
      expect(screen.getByRole("img", { name: type.name })).not.toBeEmptyDOMElement();
      expect(TASK_PICTURES[type.id]).toBeDefined();
      expect(screen.getAllByText(type.show)).not.toHaveLength(0);
    }
    expect(camera).not.toHaveBeenCalled();

    vi.useFakeTimers();
    await act(async () => void fireEvent.click(screen.getByRole("button", { name: "Turn on the camera" })));
    act(() => {
      for (let ms = 0; ms <= 15_000; ms += 125) send(frame(Date.now() + ms));
    });
    fireEvent.click(screen.getByRole("button", { name: /Start Part A/ }));
    act(() => void vi.advanceTimersByTime(8_000));
    const shown = screen.getByRole("img").getAttribute("aria-label");
    const task = TRIAL_TYPES.find((t) => t.name === shown)!;
    expect(screen.getByText(task.show)).toBeInTheDocument();

    act(() => void vi.advanceTimersByTime(400_000)); // the rest of Part A
    expect(screen.getByText(/imagine that friends talk beside you/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    act(() => void vi.advanceTimersByTime(4_000));
    expect(screen.getByText("Look at your friend.")).toBeInTheDocument();
    expect(screen.getByText("Some text to read.")).toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(4_000));
    expect(screen.getByText("Read the text silently.")).toBeInTheDocument();
    expect(node.start).toHaveBeenCalledTimes(17 + 1); // the beeps of Part A and of the first look
    vi.unstubAllGlobals();
  });

  it("says why the set-up does not go on when the camera sees no face", async () => {
    vi.spyOn(signalManager, "start").mockResolvedValue(true);
    let send: (s: ReturnType<typeof frame>) => void = () => undefined;
    vi.spyOn(signalManager, "subscribeSignals").mockImplementation((listener) => {
      send = listener;
      return () => undefined;
    });
    vi.spyOn(signalManager, "getState").mockReturnValue({ ...signalManager.getState(), modelStatus: "ready" });
    render(<LookingAwayStudyPage />);
    fillInRehearsal();
    vi.useFakeTimers();
    await startCamera();
    const oneSecond = (pose: Parameters<typeof frame>[1]) =>
      act(() => {
        send(frame(Date.now(), pose));
        vi.advanceTimersByTime(1000);
      });
    oneSecond({ facePresent: false, qualityScore: 0 });
    expect(screen.getByRole("alert")).toHaveTextContent("The camera does not see your face");
    oneSecond({});
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("never speaks a reminder, not even when the face is lost", async () => {
    vi.spyOn(signalManager, "start").mockResolvedValue(true);
    render(<LookingAwayStudyPage />);
    fillInRehearsal();
    await startCamera();
    const speak = vi.spyOn(speechService, "speak");
    const events: string[] = [];
    const stop = focusEvaluator.subscribe((e) => events.push(e.type));
    for (let s = 0; s <= 12; s++) {
      focusEvaluator.process(frame(s * 1000, s > 1 ? { facePresent: false, qualityScore: 0 } : {}), {
        cameraEnabled: true, tabVisible: true, nowMs: s * 1000,
      });
    }
    stop();
    expect(events).toContain("left_frame");
    expect(speak).not.toHaveBeenCalled();
  });

  it("opens only at its own address", async () => {
    window.history.replaceState({}, "", "/?study=looking-away");
    render(<App />);
    expect(await screen.findByText("Looking away: study set-up")).toBeInTheDocument();
  });

  it("does not start a participant without the ethics answer and the consent", async () => {
    const camera = vi.spyOn(signalManager, "start").mockResolvedValue(true);
    render(<LookingAwayStudyPage />);
    fireEvent.change(screen.getByLabelText(/Who sits here/), { target: { value: "participant" } });
    fireEvent.change(screen.getByLabelText(/Code, never a name/), { target: { value: "p01" } });
    fireEvent.click(screen.getByLabelText("No"));
    fireEvent.change(screen.getByLabelText(/Text for the 5 minutes/), { target: { value: "Some text to read." } });
    fireEvent.click(screen.getByLabelText(/easy to hear/));
    expect(start()).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/written ethics answer/));
    expect(start()).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/signed the consent form/));
    expect(start()).toBeEnabled();
    fireEvent.change(screen.getByLabelText(/Code, never a name/), { target: { value: "Ravi" } });
    expect(start()).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Code, never a name/), { target: { value: "P01" } });
    await startCamera();
    expect(camera).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Loading the face model/)).toBeInTheDocument();
  });
});
