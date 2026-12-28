# Paper 2 test plan: does the app notice when a student looks away?

**Status:** final version for approval, 2026-12-28. No participant has been recorded. One author did two rehearsals on themselves; they are not results. After the approval nothing in sections 3 to 6 changes. If something must change, ask for approval again.
**Nobody is recorded, not even for a trial with a classmate, until section 8 (ethics) is settled.** The two authors may test the tool on themselves.

Words used here:

- **Trial:** one short instructed action, such as "turn left until you hear the beep".
- **Head turn (yaw):** left or right, in degrees. **Head tilt (pitch):** up or down, in degrees.
- **False alarm:** the app says "looking away" when it should not.

**Decided on 2026-12-28 by Nandavelan, as reported by Kaviya:** the 20-minute session; the target is for normal light; looking down can also be studying, so it is reported on its own; version V3; many short looks to the side should also count (version V4 and the "friends" part); the trial clock starts with the voice; 18 people; head down does not count as looking away.

## 1. Question and claim

**Main question.** When a student turns away from the screen for longer than the app's 8-second limit, how often does the app notice, and how often does it say so when it should not?

| | Smaller question |
|---|---|
| Q1 | How often does it notice each kind of clear head turn: left, right, up? How late? What does it say when the person looks down? |
| Q2 | How often is it wrong during quick glances, normal reading and small movements? |
| Q3 | Where does it fail: eyes only, very large turns, glasses, dim light? |
| Q4 | Do simple changes (section 6) make it better? |
| Q5 | Does it notice many short looks to the side, for example at friends who talk? |

**What the paper may claim:** how well the app detects *looking away*.
**What it may not claim:** that it detects distraction, attention or learning. A student can look away and think, or look at the screen and daydream.

## 2. How the app decides today

From `frontend/src/workers/face-signals.worker.ts`, `frontend/src/buddy/signalManager.ts` and `frontend/src/buddy/focusEvaluator.ts`. These settings stay fixed for the main result.

1. About 8 frames a second go to MediaPipe FaceLandmarker in the browser. Each frame is closed right after use.
2. In "screen" mode the student counts as away when the head is turned more than 28° sideways, or tilted more than 25° up or down.
3. After 8 seconds in a row the state becomes `looking_away`. Looking back resets the timer, even for one frame.
4. A reminder appears, at most once every 60 seconds.
5. No face, or a quality score under 35, gives the state `uncertain`. It is never counted as looking away, and it resets the timer. Since 2026-12-27 a face that was seen and is then missing for 8 seconds also brings a "come back" reminder. It does not change the state, the timer or the 60-second pause of the look-away reminder.

**What we expect to go wrong, written down before any test:**

| Expected problem | Reason in the code |
|---|---|
| Moving only the eyes is missed | Only the head angle is used |
| A very large turn is missed | The face can be lost, which gives `uncertain` and resets the timer |
| A laptop or camera placed to one side gives wrong results | The head angle is not corrected with the student's own normal position |
| A look-away is hidden by a tiredness signal | Tiredness is checked first, and both share the 60-second pause |
| Nothing is detected at all | If the MediaPipe model does not load, the app only checks that someone is there |

## 3. People

- **18 adults, each 18 years or older.** The two authors do not count.
- At least 4 who wear glasses during the test.
- Nobody whose neck hurts when they turn their head.
- One laptop, one camera, one room for everybody.

**Why 18.** Each person does 6 clear head-turn trials in normal light, so 108 in total. If the app noticed 90% of them, the uncertainty would be about 83% to 94% if all trials were independent. Trials of one person are alike, so the real range is wider. This is enough to see large problems, not to compare small differences. If fewer than 18 people come, report the number and do not claim more.

**Shortened on 2026-12-28.** The first rehearsal showed that the longer version (40 trials and 10 minutes of reading) was too long to stay focused.

## 4. What each person does (about 20 minutes)

| Part | Minutes | What happens |
|---|---|---|
| Welcome | 3 | Explain, answer questions, sign the consent form |
| Learn the tasks | 2 | The camera is off. The page shows a picture of every task, and the person tries each one |
| Set-up | 0.5 | Sit normally, look at the screen for 15 seconds (the app's own calibration). The page must show that the MediaPipe model is ready |
| Part A: instructed trials, normal light | 5.5 | 17 trials in random order |
| Friends are talking, normal light | 1.5 | Read the text. Nine times the voice says "Look at your friend"; the person turns to the side for 4 seconds and reads on at the beep |
| Break | 1 | |
| Part B: dim light | 2 | 5 trials: head left, right, up, down and normal reading, once each |
| Part C: normal reading | 5 | Read a text on the screen as usual, silently. No instructions |

**Part A.** The page shows a picture and speaks the instruction. A beep tells the person to come back, because they cannot see the screen. There are 6 seconds of looking at the screen after each trial.

| Group | Trials | Length | Times each | Total | App should say "looking away"? |
|---|---|---|---|---|---|
| Clear turn | head left, head right, head up | 15 s | 2 | 6 | Yes |
| Hard case | far over the shoulder; eyes only to the side | 15 s | 1 | 2 | Yes in truth, but we expect it to fail |
| Looking down | head down to the desk (twice); eyes only down (once) | 15 s | | 3 | Does not count as looking away: a student also looks down to read or write. Reported on its own |
| Quick glance | left, right, down | 4 s | 1 | 3 | No |
| Normal behaviour | reading; leaning closer; chin on hand | 15 s | 1 | 3 | No |

**During all parts:**

- Reminders, sounds and the app's status badge are hidden, so nobody reacts to them.
- An observer sits beside the person and cannot see what the app decided. In Parts A and B the observer marks a trial as "not followed" if the person did something else. Those trials are left out and counted in the paper.
- In Part C the observer holds a key while the person looks away. If both authors can observe, both do it separately, so their agreement can be reported.

## 5. What is measured

**Main result (Parts A and B).** A trial counts as noticed if the state becomes `looking_away` before the beep. We score the state, not the reminder, because the 60-second pause would hide most reminders.

| Measure | Meaning |
|---|---|
| Noticed (%) | Noticed clear turns ÷ all clear turns that were followed. Also per direction |
| False alarms (%) | Quick-glance and normal-behaviour trials with `looking_away` ÷ all of them |
| Delay (s) | Time from the instruction to `looking_away`. At least 8 s by design, plus the time the person needs to turn |
| Looking down (%) | Trials with the head or only the eyes down where the app said `looking_away`. Not part of the target |
| Many short looks (%) | People for whom the app said `looking_away` in the "friends" part, and after how many seconds |
| Could not see (%) | Trials where the state was `uncertain` for more than half the time |
| False alarms per hour | Part C: times the app said `looking_away` while the observer's key was up |

Part C gives only 1.5 hours in total. Even with zero false alarms, the true rate could be up to about 2 an hour.

**Statistics.** Report every percentage with its count and a 95% range made by resampling **people**, not trials. Show each person's result as well. Compare versions of the detector on the same trials. Results for glasses are described only: the groups are too small for a test.

**Target, for normal light:** at least 90% of clear turns noticed, and at most 5% false alarms. Dim light is reported next to it. The result is published whether or not the target is met.

## 6. Versions to compare

All versions run later on the **same saved numbers**, so nobody has to come twice.

| Version | What it does |
|---|---|
| V0 | The app as it is today. This is the main result |
| V1 | V0, but angles are measured from the person's own normal position in the 15-second set-up |
| V2 | V1, and a face lost right after a turn still counts as away |
| V3 | V2, but looking away is checked before tiredness. In the rehearsals the "tired" state hid clear head turns |
| V4 | V3, and many short looks to the side also count: at least 3 looks and 12 seconds in total within the last 60 seconds. Only left and right count, because looking down can be studying |
| Simple 1 | Away only when no face is visible for 8 seconds |
| Simple 2 | Head turn left or right only, no up or down |

**The numbers in V4 are a rule of thumb, chosen before any participant was recorded:** two quick looks a minute are normal, a fifth of the time is not. The rule is tested only in the "friends" part and while reading. In Parts A and B the instructions make the person turn all the time, so it would always say "away" there.

No other version is added after the first person is recorded. If a limit such as 28° is tuned, it is tuned on 17 people and tested on the eighteenth, once for each person.

## 7. What must be built first

| Task | Who |
|---|---|
| Try the camera in the app: look away for 10 seconds, see if the reminder comes | Author |
| Study page: shows the instructions in random order, hides the buddy, saves the trial marks with the numbers in one file | Claude |
| Scoring script: replays a saved file through the app's own detector code and makes the tables | Claude |
| Test of the script with made-up numbers whose right answer is known. These are never results | Claude |
| Full rehearsal by the two authors on themselves. Never part of the results | Authors |

The app can already save the needed numbers without any picture (`frontend/src/buddy/recorder.ts`, a button in the camera panel). It does not yet save the instructions, the study mode, or whether the model was ready.

## 8. Ethics and privacy (first step)

**Ask your guide:** "We want to test our app with 18 adult classmates. A webcam measures head angles, and no video is saved. Do we need approval from an ethics committee, and who gives us the written answer?" Keep the answer. The ICMR guidelines describe exempted, expedited and full review, and leave the choice to the ethics committee [1]. The authors do not decide this themselves.

**Rules for this study:**

- Adults only. Taking part is voluntary, and has nothing to do with marks. Nobody is asked by someone who grades them.
- **No video, photo or sound is saved.** Saved: head angles, eye and mouth values, face visible or not, quality score, times, trial marks.
- Files are named P01 to P18. The list that links names to codes is on paper and kept apart. It is destroyed after the analysis.
- **The files stay off GitHub.** Both project repositories are public. Sharing them needs the separate tick in the consent form and the ethics answer.
- Anyone can stop at any time, and can have their file deleted until the list is destroyed.
- Numbers about a person's face are still personal data. Ask the guide what India's data protection law (DPDP Act 2023 and Rules 2025) requires here. This plan is not legal advice.

**Draft consent text (the guide must check it):**

> We are testing whether our study app notices when a student looks away from the screen. You will sit at a laptop for about 20 minutes, follow short instructions such as "turn your head left", and read a text. The webcam is on. The laptop turns each picture into numbers, such as the angle of your head, and then throws the picture away. No video, photo or sound is saved. An observer sits beside you and makes notes.
>
> Your file has a code, not your name. You can stop at any time without giving a reason, and you can ask us to delete your file until [date]. Taking part has no effect on your marks.
>
> ☐ I am 18 or older. ☐ I have read this and my questions were answered. ☐ I agree to take part.
> ☐ *Optional:* the numbers in my file may be shared publicly without my name.
>
> Name, signature, date. Contact: [name, email], guide: [name]

## 9. Related work to read first

Found with a quick web search. **Only search summaries were read, not the papers. Read each one before citing it.**

- Head turns and eye-only movements are different cases, called "owl" and "lizard" in an Affectiva paper on off-screen looking [2]. Our Q3 is close to this, so it must be compared with.
- "Mindless Attractor" used head angle alone to decide that a viewer looked off the screen in a lecture video [3]. It is the closest to the app's own rule.
- Becerra et al. detected phone use from webcam head pose during online courses [4].
- MediaPipe against motion capture: one study reports a mean error of about 11° [5]. Another found left/right turns better than up/down [6]. Our 25° and 28° limits are not far above such errors, so "head down" may be weak.

**Possible gap, not yet shown:** how often a fixed head-angle rule with an 8-second limit is right for students at a laptop, with each kind of failure counted. A proper literature search must confirm it. Do not write "first".

## 10. Limits to state in the paper

- Instructed head turns are clearer than real ones. Part C covers real behaviour, but only for 5 minutes each.
- One laptop, one camera, one room, 18 people from one college.
- The authors built the app and also observe. Hiding the app's decision reduces this problem but does not remove it.
- Looking away is not the same as being distracted. This is also true for V4: it counts looks to the side and does not know the reason.
- In the "friends" part nobody really talks. The looks are instructed and regular, and there is only one such part for each person.

## 11. Tables the paper needs

All are empty until the study is done: **[RESULT NEEDED]**

1. People: number, glasses, trials left out and why.
2. V0: noticed and false alarms per trial type, normal and dim light.
3. V0 to V2 and the two simple rules on the same trials.
4. Reading part: false alarms per hour, and agreement between observers.
5. Figure: delay until the app notices, one dot per trial.

## 12. Order of work

1. Ask the guide about ethics. Try the camera.
2. Agree on the target in section 5, and freeze this plan with a date.
3. Build and test the study page and the scoring script.
4. Rehearse with the two authors.
5. After the written ethics answer: record 18 people.
6. Run the script once, fill the tables, write the paper.

## Sources

1. ICMR National Ethical Guidelines for Biomedical and Health Research Involving Human Participants, 2017: <https://ethics.ncdirindia.org/asset/pdf/ICMR_National_Ethical_Guidelines.pdf>
2. Monitoring Viewer Attention During Online Ads (Affectiva): <https://arxiv.org/abs/2504.06237>
3. Mindless Attractor: <https://arxiv.org/abs/2101.08621>
4. Biometrics and Behavior Analysis for Detecting Distractions in e-Learning: <https://arxiv.org/abs/2405.15434>
5. Evaluation of Various State of the Art Head Pose Estimation Algorithms for Clinical Scenarios: <https://pmc.ncbi.nlm.nih.gov/articles/PMC9502716/>
6. Evaluation of Head Pose Estimation Algorithms for Sign Language Analysis: <https://jyx.jyu.fi/jyx/Record/jyx_123456789_100521>
