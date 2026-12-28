/**
 * Paper 2 study page. Development server only: /?study=looking-away
 *
 * It uses the app's normal camera path, saves numbers only, and sends nothing to a server.
 * Reminders and the camera badge are off here, so nobody reacts to them.
 */

import React, { useEffect, useRef, useState } from "react";
import { focusEvaluator } from "../buddy/focusEvaluator";
import { reminderManager } from "../buddy/reminderManager";
import { signalManager } from "../buddy/signalManager";
import { speechService, useMuted } from "../services/voice";
import { codeIsValid, FRIENDS_SECONDS, Purpose, READING_SECONDS, TRIAL_TYPES } from "../study/protocol";
import { RunnerView, StudyRunner } from "../study/runner";
import { TaskPicture } from "../study/TaskPicture";

const TEXT_KEY = "study_reading_text";
const NO_FRAMES_MS = 3000;
const READING_MINUTES = READING_SECONDS / 60;
const PART_A_TASKS = TRIAL_TYPES.reduce((sum, type) => sum + type.times.A, 0);
const button = "btn-primary";
const plainButton = "btn-quiet";

const TICKS: Record<"participant" | "rehearsal", string[]> = {
  participant: [
    "The written ethics answer from our guide is here, and it allows this.",
    "This person is 18 or older and has signed the consent form.",
  ],
  rehearsal: ["This person is one of the two authors. This file is never a result."],
};

let audio: AudioContext | null = null;

function beep(): void {
  audio ??= new AudioContext();
  const tone = audio.createOscillator();
  const volume = audio.createGain();
  tone.frequency.value = 880;
  volume.gain.value = 0.3;
  tone.connect(volume).connect(audio.destination);
  tone.start();
  tone.stop(audio.currentTime + 0.4);
}

const speak = (text: string) => void speechService.speak(text);
const countWords = (text: string) => text.split(/\s+/).filter(Boolean).length;

function download(runner: StudyRunner): void {
  const file = runner.getFile();
  const url = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `paper2_${file.code}_${file.startedAt.replace(/[:.]/g, "-")}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const LookingAwayStudyPage: React.FC = () => {
  const [purpose, setPurpose] = useState<"participant" | "rehearsal">("rehearsal");
  const [code, setCode] = useState("");
  const [glasses, setGlasses] = useState<boolean | null>(null);
  const [observers, setObservers] = useState<1 | 2>(1);
  const [text, setText] = useState(() => localStorage.getItem(TEXT_KEY) ?? "");
  const [ticks, setTicks] = useState<boolean[]>([]);
  const [soundOk, setSoundOk] = useState(false);
  const [learning, setLearning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<RunnerView | null>(null);
  const [now, setNow] = useState(Date.now());
  const [ending, setEnding] = useState<"saved" | "deleted" | null>(null);
  const muted = useMuted();
  const runner = useRef<StudyRunner | null>(null);
  const unsubscribe = useRef<(() => void) | null>(null);

  const running = view !== null && view.phase !== "done";

  useEffect(() => {
    if (!running) return;
    const active = runner.current!;
    const clock = setInterval(() => setNow(Date.now()), 500);
    const observerOf = (key: string) => (key === "z" ? 0 : key === "m" ? 1 : null);
    const onDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const key = e.key.toLowerCase();
      const observer = observerOf(key);
      if (key === "n") active.toggleNotFollowed();
      else if (observer !== null) active.awayKey(observer, true);
    };
    const onUp = (e: KeyboardEvent) => {
      const observer = observerOf(e.key.toLowerCase());
      if (observer !== null) active.awayKey(observer, false);
    };
    // Without this, a key stays "held" if the window loses focus before it is released.
    const onBlur = () => {
      active.awayKey(0, false);
      active.awayKey(1, false);
    };
    const onVisibility = () => active.setHidden(document.visibilityState !== "visible");
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(clock);
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [running]);

  const phase = view?.phase;
  useEffect(() => {
    if (phase !== "done") return;
    speechService.cancel();
    signalManager.stop();
    unsubscribe.current?.();
  }, [phase]);

  const start = async () => {
    setError(null);
    localStorage.setItem(TEXT_KEY, text);
    // For this page load only: no reminder can appear or speak. The user's own settings stay.
    reminderManager.destroy();
    const active = new StudyRunner(
      {
        purpose, code, glasses: glasses!, observers,
        readingTextWords: countWords(text),
        orderSeed: crypto.getRandomValues(new Uint32Array(1))[0],
      },
      { speak, beep },
      setView
    );
    runner.current = active;
    signalManager.setMode("screen");
    // The signal manager runs the detector first, so getState() is the decision for this frame.
    unsubscribe.current = signalManager.subscribeSignals((signals) =>
      active.addSample({
        ...signals,
        liveState: focusEvaluator.getState(),
        modelReady: signalManager.getState().modelStatus === "ready",
      })
    );
    setView(active.getView());
    if (!(await signalManager.start())) {
      setError(`The camera did not start: ${signalManager.getState().error}`);
      active.stop();
    }
  };

  if (view === null && learning) {
    return (
      <main className="mx-auto min-h-screen max-w-6xl space-y-5 bg-app p-8 text-body">
        <h1 className="text-2xl font-bold text-heading">Learn the tasks</h1>
        <p className="text-lg">
          The camera is still off. Try every task once now, and ask if something is not clear. During the test a
          voice tells you what to do. <strong>When you hear the beep, look at the screen again.</strong>
        </p>
        <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {TRIAL_TYPES.map((type) => (
            <li key={type.id} className="card-panel space-y-2 p-3">
              <TaskPicture type={type.id} label={type.name} className="w-full" />
              <h2 className="font-bold text-heading">{type.name}</h2>
              <p>{type.show}</p>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap items-center gap-3">
          <button className={plainButton} onClick={() => setLearning(false)}>Back</button>
          <button className={button} onClick={start}>Turn on the camera</button>
          <span>Press this only when you sit normally and look at the screen.</span>
        </div>
      </main>
    );
  }

  if (view === null) {
    const ready =
      codeIsValid(purpose, code) && glasses !== null && countWords(text) > 0 && soundOk && !muted &&
      TICKS[purpose].every((_, i) => ticks[i]);
    return (
      <main className="mx-auto min-h-screen max-w-2xl space-y-5 bg-app p-8 text-body">
        <h1 className="text-2xl font-bold text-heading">Looking away: study set-up</h1>
        <p>For the observer. No video, photo or sound is saved. Reload this page before each new person.</p>

        <label className="block">
          Who sits here?{" "}
          <select
            className="border border-line bg-surface p-2"
            value={purpose}
            onChange={(e) => {
              setPurpose(e.target.value as Exclude<Purpose, "synthetic">);
              setTicks([]);
            }}
          >
            <option value="rehearsal">An author, rehearsal (R01, R02)</option>
            <option value="participant">A participant (P01 to P12)</option>
          </select>
        </label>
        <label className="block">
          Code, never a name:{" "}
          <input
            className="w-24 border border-line bg-surface p-2"
            value={code}
            onChange={(e) => setCode(e.target.value.trim().toUpperCase())}
          />
        </label>
        <fieldset>
          <legend>Glasses on during the test?</legend>
          <label className="mr-4"><input type="radio" name="glasses" onChange={() => setGlasses(true)} /> Yes</label>
          <label><input type="radio" name="glasses" onChange={() => setGlasses(false)} /> No</label>
        </fieldset>
        <label className="block">
          Observers:{" "}
          <select
            className="border border-line bg-surface p-2"
            value={observers}
            onChange={(e) => setObservers(Number(e.target.value) as 1 | 2)}
          >
            <option value={1}>One</option>
            <option value={2}>Two</option>
          </select>
        </label>
        <label className="block">
          Text for the {READING_MINUTES} minutes of reading ({countWords(text)} words). Use the same text for everybody.
          <textarea
            className="mt-1 h-40 w-full border border-line bg-surface p-2"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        {muted && (
          <div role="alert" className="space-x-3 text-error">
            <span>The app's voice is muted, so nobody would hear the instructions.</span>
            <button className={plainButton} onClick={() => speechService.setMuted(false)}>Turn the voice on</button>
          </div>
        )}
        <div className="space-x-3">
          <button
            className={plainButton}
            onClick={() => {
              speak("This is the voice. A beep follows.");
              setTimeout(beep, 3000);
            }}
          >
            Test the sound
          </button>
          <label><input type="checkbox" checked={soundOk} onChange={(e) => setSoundOk(e.target.checked)} /> Voice and beep are easy to hear</label>
        </div>
        <div>
          {TICKS[purpose].map((label, i) => (
            <label key={label} className="block">
              <input
                type="checkbox"
                checked={ticks[i] ?? false}
                onChange={(e) => setTicks(TICKS[purpose].map((_, j) => (j === i ? e.target.checked : ticks[j] ?? false)))}
              />{" "}
              {label}
            </label>
          ))}
        </div>
        <p className="text-sm text-muted">
          Keys: N marks a trial as "not followed" (press again to undo), for example when only the eyes move but the
          whole head should. In the reading part, hold Z (observer 1)
          or M (observer 2) while the person looks away.
        </p>
        <button className={button} disabled={!ready} onClick={() => { setLearning(true); document.documentElement.scrollTop = 0; }}>
          Next: learn the tasks
        </button>
        <p className="text-sm text-muted">Now give the place to the person. The camera stays off on the next page.</p>
      </main>
    );
  }

  const active = runner.current!;
  const secondsLeft = view.untilMs === null ? 0 : Math.max(0, Math.ceil((view.untilMs - now) / 1000));
  const clock = `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")}`;
  const lastSample = active.lastSampleAt();
  // Loading the model blocks the worker for some seconds, so no numbers are normal then.
  const noFrames =
    running && view.phase !== "waiting_for_model" && lastSample !== null && now - lastSample > NO_FRAMES_MS;
  const modelFailed = running && signalManager.getState().modelStatus === "fallback";
  const showText = ["reading", "friends", "friends_look"].includes(view.phase) || view.trial?.group === "normal";

  return (
    <main className="flex min-h-screen flex-col bg-app p-8 text-body">
      <div className="mx-auto w-full max-w-3xl flex-1 space-y-6 text-center text-2xl">
        {error && <p role="alert" className="text-lg text-error">{error}</p>}
        {modelFailed && (
          <p role="alert" className="text-lg text-error">
            The face model did not load, so nothing can be measured. Stop, delete, and reload the page.
          </p>
        )}
        {noFrames && (
          <p role="alert" className="text-lg text-error">No numbers are coming from the camera. Observer: please check.</p>
        )}

        {view.phase === "waiting_for_model" && !modelFailed && <p>Loading the face model. Please wait.</p>}
        {view.phase === "setup" && <p>The face model is ready. Sit normally and look at the screen for 15 seconds.</p>}
        {view.phase === "setup" && !noFrames && !active.seesFace() && (
          <p role="alert" className="text-lg text-error">
            The camera does not see your face, so the set-up waits. Open the camera cover, sit in front of the camera
            and switch on a light.
          </p>
        )}
        {view.phase === "ready_A" && (
          <>
            <p>Set-up is done. Part A has {PART_A_TASKS} short tasks. A voice tells you what to do. Come back at the beep.</p>
            <button className={button} onClick={() => active.startPart("A")}>Start Part A (normal light)</button>
          </>
        )}
        {view.phase === "rest" && <p>Look at the screen.</p>}
        {view.phase === "trial" && (
          <>
            <p>{view.trial!.show}</p>
            <TaskPicture
              type={view.trial!.id}
              label={view.trial!.name}
              className={`mx-auto ${showText ? "w-48" : "w-full max-w-xl"}`}
            />
          </>
        )}
        {view.phase === "ready_friends" && (
          <>
            <p>
              Now imagine that friends talk beside you. Read the text silently for {FRIENDS_SECONDS} seconds. When the
              voice says "Look at your friend", turn your head to one side, always the same side. Go on reading at the
              beep.
            </p>
            <TaskPicture type="glance_left" label="Look at your friend" className="mx-auto w-full max-w-md" />
            <button className={button} onClick={() => active.startFriends()}>Start</button>
          </>
        )}
        {view.phase === "friends" && <p>Read the text silently.</p>}
        {view.phase === "friends_look" && <p>Look at your friend.</p>}
        {view.phase === "break" && (
          <>
            <p>Break: {clock}</p>
            <p>Observer: make the light dim now.</p>
            <button className={button} disabled={secondsLeft > 0} onClick={() => active.startPart("B")}>
              Start Part B (dim light)
            </button>
          </>
        )}
        {view.phase === "ready_C" && (
          <>
            <p>Observer: put the normal light back on. Next, read a text silently for {READING_MINUTES} minutes, as you normally
              do. You do not have to finish it. Please do not talk.</p>
            <button className={button} onClick={() => active.startReading()}>Start reading</button>
          </>
        )}
        {showText && <p className="whitespace-pre-wrap text-left text-lg leading-relaxed">{text}</p>}
        {view.phase === "done" && (
          <>
            <p>{ending === "deleted" ? "The numbers are deleted." : "Finished. Thank you! The camera is off."}</p>
            {ending !== "deleted" && (
              <div className="space-x-3">
                <button className={button} disabled={lastSample === null} onClick={() => { download(active); setEnding("saved"); }}>
                  {ending === "saved" ? "Save the file again" : "Save the file"}
                </button>
                {ending === null && (
                  <button
                    className={plainButton}
                    onClick={() => {
                      if (!window.confirm("Delete all numbers of this person? This cannot be undone.")) return;
                      runner.current = new StudyRunner(
                        { purpose, code, glasses: glasses!, observers, readingTextWords: 0, orderSeed: 0 },
                        { speak, beep },
                        () => undefined
                      );
                      setEnding("deleted");
                    }}
                  >
                    Delete the numbers
                  </button>
                )}
              </div>
            )}
            {ending === "saved" && <p className="text-base">Keep the file off GitHub. Check that it is in your Downloads folder.</p>}
            <p className="text-base">Reload the page for the next person.</p>
          </>
        )}
      </div>

      {running && (
        <footer className="flex items-center justify-between text-sm text-muted">
          <span>
            {code}
            {view.trialNumber > 0 && view.phase !== "reading" && ` · ${view.trialNumber}/${view.trialCount}`}
            {view.notFollowed && " · marked: not followed"}
          </span>
          <button className={plainButton} onClick={() => active.stop()}>Stop</button>
        </footer>
      )}
    </main>
  );
};

export default LookingAwayStudyPage;
