/**
 * Paper 2: leads one person through the study and collects the numbers.
 * It never shows or says what the app decided.
 */

import { SessionCalibrator } from "../buddy/calibration";
import {
  BREAK_SECONDS, buildOrder, FILE_FORMAT, FILE_VERSION, FRIENDS, Interval, Purpose, READING_SECONDS,
  REST_SECONDS, seededRandom, StudyFile, StudySample, TrialPart, TrialRecord, TrialType,
} from "./protocol";

export type Phase =
  | "waiting_for_model" | "setup" | "ready_A" | "trial" | "rest" | "ready_friends" | "friends" | "friends_look"
  | "break" | "ready_C" | "reading" | "done";

export interface RunnerInfo {
  purpose: Purpose;
  code: string;
  glasses: boolean;
  observers: 1 | 2;
  readingTextWords: number;
  orderSeed: number;
}

export interface RunnerView {
  phase: Phase;
  trial: TrialType | null;
  trialNumber: number;
  trialCount: number;
  /** End of the break or of the reading part. */
  untilMs: number | null;
  /** The last trial is marked "not followed". */
  notFollowed: boolean;
}

export interface RunnerOutput {
  speak: (text: string) => void;
  beep: () => void;
}

export class StudyRunner {
  private view: RunnerView = {
    phase: "waiting_for_model", trial: null, trialNumber: 0, trialCount: 0, untilMs: null, notFollowed: false,
  };
  private readonly random: () => number;
  private readonly calibrator = new SessionCalibrator(15_000);
  private readonly startedAt = new Date().toISOString();
  private readonly samples: StudySample[] = [];
  private readonly trials: TrialRecord[] = [];
  private readonly hidden: Interval[] = [];
  private friends: StudyFile["friends"] = null;
  private reading: StudyFile["reading"] = null;
  private hiddenSince: number | null = null;
  private keyDownAt: (number | null)[] = [null, null];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private finished = false;

  constructor(
    private readonly info: RunnerInfo,
    private readonly output: RunnerOutput,
    private readonly onChange: (view: RunnerView) => void
  ) {
    this.random = seededRandom(info.orderSeed);
  }

  public getView(): RunnerView {
    return this.view;
  }

  public lastSampleAt(): number | null {
    return this.samples.length ? this.samples[this.samples.length - 1].timestamp : null;
  }

  /** The set-up only goes on while this is true (the same limit as in calibration.ts). */
  public seesFace(): boolean {
    const last = this.samples[this.samples.length - 1];
    return Boolean(last?.facePresent && last.qualityScore >= 40);
  }

  private show(changes: Partial<RunnerView>): void {
    this.view = { ...this.view, ...changes };
    this.onChange(this.view);
  }

  private after(seconds: number, next: () => void): void {
    this.timer = setTimeout(next, seconds * 1000);
  }

  /** Every camera frame, from the start of the camera to the end of the session. */
  public addSample(sample: StudySample): void {
    if (this.view.phase === "done") return;
    this.samples.push(sample);
    if (!sample.modelReady) return;
    if (this.view.phase === "waiting_for_model") this.show({ phase: "setup" });
    if (this.view.phase === "setup") {
      // The same rule as the app's own calibration, so both end on the same frame.
      this.calibrator.addSample(sample, sample.timestamp);
      if (this.calibrator.isComplete()) this.show({ phase: "ready_A" });
    }
  }

  public startPart(part: TrialPart): void {
    if (this.view.phase !== (part === "A" ? "ready_A" : "break")) return;
    const order = buildOrder(part, this.random);
    this.show({ phase: "rest", trial: null, trialNumber: 0, trialCount: order.length, untilMs: null, notFollowed: false });
    this.after(REST_SECONDS, () => this.runTrial(part, order, 0));
  }

  private runTrial(part: TrialPart, order: TrialType[], index: number): void {
    const type = order[index];
    const record: TrialRecord = { part, type: type.id, startMs: Date.now(), endMs: null, followed: true };
    this.trials.push(record);
    this.show({ phase: "trial", trial: type, trialNumber: index + 1, notFollowed: false });
    this.output.speak(type.say);
    this.after(type.seconds, () => {
      record.endMs = Date.now();
      this.output.beep();
      this.show({ phase: "rest", trial: null });
      this.after(REST_SECONDS, () => {
        if (index + 1 < order.length) this.runTrial(part, order, index + 1);
        else if (part === "A") this.show({ phase: "ready_friends" });
        else this.show({ phase: "ready_C" });
      });
    });
  }

  /** Reading, with many short looks to the side. No single look is long enough for the 8-second rule. */
  public startFriends(): void {
    if (this.view.phase !== "ready_friends") return;
    this.friends = { startMs: Date.now(), endMs: Date.now() };
    this.show({ phase: "friends", trialNumber: 0, notFollowed: false });
    const look = (done: number) => {
      this.show({ phase: "friends_look" });
      this.output.speak("Look at your friend.");
      this.after(FRIENDS.lookSeconds, () => {
        this.output.beep();
        this.show({ phase: "friends" });
        const last = done + 1 === FRIENDS.looks;
        const pause = FRIENDS.everySeconds - FRIENDS.lookSeconds;
        this.after(last ? pause - FRIENDS.firstAfterSeconds : pause, () => {
          if (!last) return look(done + 1);
          this.friends!.endMs = Date.now();
          this.show({ phase: "break", untilMs: Date.now() + BREAK_SECONDS * 1000 });
        });
      });
    };
    this.after(FRIENDS.firstAfterSeconds, () => look(0));
  }

  /** Marks or unmarks the trial that is running or has just ended. */
  public toggleNotFollowed(): void {
    const last = this.trials[this.trials.length - 1];
    if (!last || this.view.trialNumber === 0 || this.view.phase === "reading" || this.view.phase === "done") return;
    last.followed = !last.followed;
    this.show({ notFollowed: !last.followed });
  }

  public startReading(): void {
    if (this.view.phase !== "ready_C") return;
    const startMs = Date.now();
    this.reading = { startMs, endMs: startMs, away: Array.from({ length: this.info.observers }, () => []) };
    this.show({ phase: "reading", untilMs: startMs + READING_SECONDS * 1000 });
    this.after(READING_SECONDS, () => {
      this.output.beep();
      this.finished = true;
      this.stop();
    });
  }

  /** An observer holds a key while the person looks away. */
  public awayKey(observer: 0 | 1, down: boolean): void {
    if (this.view.phase !== "reading" || observer >= this.info.observers) return;
    const since = this.keyDownAt[observer];
    if (down) {
      this.keyDownAt[observer] = since ?? Date.now();
    } else if (since !== null) {
      this.reading!.away[observer].push([since, Date.now()]);
      this.keyDownAt[observer] = null;
    }
  }

  public setHidden(hidden: boolean): void {
    if (this.view.phase === "done") return;
    if (hidden) {
      this.hiddenSince ??= Date.now();
    } else if (this.hiddenSince !== null) {
      this.hidden.push([this.hiddenSince, Date.now()]);
      this.hiddenSince = null;
    }
  }

  public stop(): void {
    if (this.view.phase === "done") return;
    if (this.timer !== null) clearTimeout(this.timer);
    this.awayKey(0, false);
    this.awayKey(1, false);
    // Stopped in the middle: the part does not count.
    if (this.view.phase === "friends" || this.view.phase === "friends_look") this.friends = null;
    if (this.reading) this.reading.endMs = Date.now();
    this.setHidden(false);
    this.show({ phase: "done", trial: null, untilMs: null });
  }

  public getFile(): StudyFile {
    const { purpose, code, glasses, orderSeed, observers, readingTextWords } = this.info;
    return {
      format: FILE_FORMAT, version: FILE_VERSION, purpose, code, glasses, startedAt: this.startedAt,
      studyMode: "screen", orderSeed, observers, readingTextWords, finished: this.finished,
      trials: this.trials, friends: this.friends, reading: this.reading, hidden: this.hidden, samples: this.samples,
    };
  }
}
