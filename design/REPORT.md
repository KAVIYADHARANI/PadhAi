# Redesign report

Branch `redesign/tutor-ui`, started from `fix/gateway-and-audit` at 21d7eb5. Nothing pushed, no PR, no backend changes, no new dependencies.

## What changed

- New tokens, self-hosted fonts and a tutor character with six poses (`frontend/src/components/tutor/`).
- Lesson screen rebuilt as tutor and whiteboard, one step at a time, ending in "Finish lesson".
- Hash URLs (`frontend/src/router.ts`); the `?preview=course` login bypass is gone.
- Course sections are now Today, Notes, Practise, Progress.
- Dashboard rebuilt, with focus and drowsy minutes on separate charts.
- Shared dialog, error note and offline banner (`frontend/src/components/ui.tsx`).
- Camera test buttons and the signal recorder show only in development builds.

Audit items C1, C2, H1 to H14 and the Medium items are addressed, with the exceptions under "Still open". H15 was fixed after round 2.

## Changes after your first look

These replace anything above that says otherwise.

- Full-width top bar. Sign out and "Privacy & delete account" are in the account menu.
- The dashboard banner at the top shows what to study next and can open today's unfinished lesson. This is chosen by code, with no AI call.
- The tutor waits in the bottom corner (on phones and tablets as a small figure). On the dashboard you can type a question there; code picks the course by matching course and topic names, then that course's chat answers. If nothing matches it asks the next course and says so.
- Quiz and Flashcards can be opened from inside a lesson. The quiz start button is inside the chosen topic's box.
- Lesson ask box and Back/Next sit under the board. Suggested questions show as buttons.
- In lessons you drag the line between the tutor and the board to resize them, and there is a "Full screen study" mode.
- The tutor hops, sways and jumps with what is happening, and correct answers get confetti. All of it stops with reduced motion.
- The camera panel has only on/off and Screen or Book / Notes. **Removed:** the privacy text (one line remains, "Video stays on this device."), Presence Only and Camera Off modes, spoken focus reminder switches, test alerts, live signals and the recorder. A saved "spoken reminders on" setting is now ignored.
- The camera now stops when you leave a course.
- Tamil-English slang is read with an Indian English voice, Tamil script with a Tamil one, if the browser has them. Not heard by ear.
- Tests changed with these: the camera panel tests, the top bar test and one title in `BuddyMascot.test.tsx`. The voice reminder toggle test was replaced by a study mode test.
- The Ask tab was removed: questions go to the tutor (home box, tap on a course page) or the lesson box. Old `/chat` links open Today. Gone from the UI with it: tone picker, Integrity Mode switch (the tutor chat always keeps it on) and Auto-Read.
- The home, lesson and tutor chat question boxes have the microphone on the left and send on the right, inside the box. Not tried with a real microphone.
- Fixed: the tutor's speech bubble ran off the right edge of course pages.

Asked for and **not built**, because it needs a backend change: one teacher that knows every subject and understands any request typed or spoken (for example "Mam, inniku naan enna padikanum?") and then plans and navigates.

## Round 2 (`design/REVIEW_ROUND_2.md`)

One commit per item.

1. **Sources and clear conversation** are back, in the tutor chat. A page marker or source opens its excerpt as plain text. "Clear conversation" asks first and shows a failure. `ChatView.tsx` is deleted.
2. **The tutor no longer covers content.** From 1280 px wide the page keeps equal room on both sides, so it stays centred beside her. Below that she starts as a small figure, and the page can scroll clear of her when she is open. The student's choice is remembered, separately for wide and small screens. On wide screens the page moves left while her chat is open. On phones and tablets an open chat is a panel over the page until it is closed.
3. **Phone lesson:** one scrolling row of tabs and one row for the tutor. Text starts at 240 px, 28% of an 844 px screen.
4. **Quiz answers** say "Correct answer" (green) and "Your answer". The chunk number is hidden.
5. **Voice input** listens in Indian English by default, with Tamil as a remembered choice for every question box. The comment in `voice.ts` is corrected, the privacy page has a microphone section, and a short note shows before first use.
6. **Study plan page** shows one progress line. The badge, capital-letter labels and four stat boxes are gone. The dashboard says "3 days", and the tutor's corner icons are centred.

Limits in the data, which need a backend change to lift:

- Lesson chat replies carry no excerpts (`backend/app/api/lessons.py` leaves them out), so lesson sources cannot be opened.
- Saved chat history keeps only the page, not the excerpt. After a reload, opening a source says so and suggests asking again.
- Quiz results carry chunk ids but no page. A page shows only when the explanation text itself cites one.

## Study buddy fixes after round 2

All are in `frontend/src/buddy/engine.ts`, each with tests that failed first.

- **After a break (H15):** the buddy shows `welcome_back` for 5 seconds, then goes back to `studying`, whether the break finished or was ended early. Focus samples start again. Prompts wait until those 5 seconds are over.
- **Long-study prompt:** it now counts unbroken study, not the whole session. Break time is not counted, and a break of 3 minutes or more starts the 50 minutes again. Shorter breaks do not add up. A break on another tab counts; choosing "Keep studying" does not. `session_elapsed_s` means what it did before.
- **"Keep studying":** this answer now ends the break and starts a new 25 minute countdown, so focus samples continue. The finished study block still counts. The next break offer comes 25 minutes after the answer; before, it came after 30. At 50 minutes the answer also covers the long-study prompt, so the two do not appear one after the other.

## Checks run

| Check | Result |
|---|---|
| `npm test` | 232 of 232 pass (179 before the work) |
| `npm run lint`, `npm run build` | pass; the large-chunk warning from before is still there (main JS 946 kB) |
| Brand lint | pass |
| Backend tests and ruff (backend code unchanged) | 447 pass, plus the brand lint; ruff passes |
| Round 2: dashboard, study plan, lesson, quiz and tutor chat at 390, 820 and 1440, light and dark (66 screens) | no horizontal scroll |
| Round 2: tutor open and closed on dashboard, study plan and quiz, and the chat open on the study plan | nothing covered at 1440; at 390 and 820 the end of the page scrolls clear of her |
| Text contrast and size, automated | no text under 4.5:1 (3:1 large) and none under 14 px on those 66 screens |
| Targets under 44 px | the task checkbox, whose label is 44 px, and the page marker inside answer text (26 px high, with a larger tap area around it) |
| Keyboard, 40 Tab presses on dashboard, lesson, quiz, sign-in | a visible ring on every stop (before round 2, not repeated) |
| Six poses from real UI actions | idle, explaining, thinking, celebrating, encouraging, break all seen (before round 2, not repeated) |
| Reload, Back, signed-out direct link | work; the direct link shows sign-in (before round 2, not repeated) |

The running-app checks used the real frontend with **stubbed sign-in and made-up API data** in Edge. Speech was stubbed to hold the "explaining" pose. Screenshots are in `design/screenshots/round2/` (not committed).

## Not checked

- Real backend, Google sign-in, real uploads and real AI answers.
- Voice input and output with a real microphone and speakers, in English or Tamil; camera and focus tracking.
- Screen reader, real phone, on-screen keyboard, iOS or Firefox.
- Tamil and maths glyphs by eye.
- Contrast of control borders and icons (3:1) in the running app.
- Submitting a new course, uploading a file, deleting a course or account and rating a flashcard were not clicked through in the browser.

## Test changes

No test was skipped. Approved replacements: three in `BuddyMascot.test.tsx`; the two `MascotPlaceholder` tests, now `DashboardPage.test.tsx`; lesson navigation in `LessonView.test.tsx`.

Round 2 deleted `ChatActions.test.tsx`, `ChatVoice.test.tsx` and the `ChatView` tests in `RoadmapAndChat.test.tsx` (now `RoadmapView.test.tsx`). The excerpt, clear, voice and chat error checks moved to `CompanionChat.test.tsx`. The Auto-Read and Integrity switch checks went with those features.

Beyond your approved list, please check these:

- `QuizAndProgress.test.tsx`: two course-page tests rewritten for the new tab names and URLs; they now also cover the lesson route.
- `CompanionChat.test.tsx`: three quick-reply tests now expect line-bank text; the citation test expects the marker twice (inline and under Sources).
- `QuizAndProgress.test.tsx`: the check for the chunk text now checks that no chunk number shows; new checks cover the two answer labels.
- `DashboardPage.test.tsx`: the streak check expects "3 days".

New tests: dialog and error parts, router, pose priority and voice input, plus additions for the lesson, dashboard and upload.

## Lines for you to review

No new buddy lines were written.

- All 12 lines in the bank have `reviewed_by: "pending"` (`backend/app/persona/*/lines.json`).
- The English pack has no `break_prompt`, so the break and sleepy quick replies show no buddy line in English.
- Neither pack has a "break started" or a "feeling tired" line.

## Still open

- **An unanswered "Pomodoro Complete!" box stays open after the break ends** (from reading the code), still offering a break. While it is open, no other break prompt can appear.
- **The inactivity nudges never start in the app** (from reading the code): `useBuddyEngine.ts` only ever sends `input_active: true`, and the nudges need `false`.
- The "Let's take a break" quick reply starts a break on course pages. On the dashboard it starts none, because no study timer runs there.
- There are two chat interfaces, the tutor chat and the lesson chat. Merging them was not done.
- The tutor art is placeholder quality and looks soft when large. Replace the files in `frontend/src/assets/tutor/`.
