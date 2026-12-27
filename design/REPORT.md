# Redesign report

Branch `redesign/tutor-ui`, started from `fix/gateway-and-audit` at 21d7eb5. Nothing pushed, no PR, no backend changes, no new dependencies.

## What changed

- New tokens, self-hosted fonts and a tutor character with six poses (`frontend/src/components/tutor/`).
- Lesson screen rebuilt as tutor and whiteboard, one step at a time, ending in "Finish lesson".
- Hash URLs (`frontend/src/router.ts`); the `?preview=course` login bypass is gone.
- Course sections are now Today, Notes, Ask, Practise, Progress.
- Dashboard rebuilt, with focus and drowsy minutes on separate charts.
- Shared dialog, error note and offline banner (`frontend/src/components/ui.tsx`).
- Camera test buttons and the signal recorder show only in development builds.

Audit items C1, C2, H1 to H14 and the Medium items are addressed, with the exceptions under "Still open". H15 was left alone, as decided.

## Changes after your first look

These replace anything above that says otherwise.

- Full-width top bar. Sign out and "Privacy & delete account" are in the account menu.
- The dashboard banner at the top shows what to study next and can open today's unfinished lesson. This is chosen by code, with no AI call.
- The tutor waits in the bottom corner. On the dashboard you can type a question there; code picks the course by matching course and topic names, then that course's chat answers. If nothing matches it asks the next course and says so.
- Quiz and Flashcards can be opened from inside a lesson. The quiz start button is inside the chosen topic's box.
- Lesson ask box and Back/Next sit under the board. Suggested questions show as buttons.
- In lessons you drag the line between the tutor and the board to resize them, and there is a "Full screen study" mode.
- The tutor hops, sways and jumps with what is happening, and correct answers get confetti. All of it stops with reduced motion.
- The camera panel has only on/off and Screen or Book / Notes. **Removed:** the privacy text (one line remains, "Video stays on this device."), Presence Only and Camera Off modes, spoken focus reminder switches, test alerts, live signals and the recorder. A saved "spoken reminders on" setting is now ignored.
- The camera now stops when you leave a course.
- Tamil-English slang is read with an Indian English voice, Tamil script with a Tamil one, if the browser has them. Not heard by ear.
- Tests changed with these: the camera panel tests, the top bar test and one title in `BuddyMascot.test.tsx`. The voice reminder toggle test was replaced by a study mode test.
- The Ask tab was removed: questions go to the tutor (home box, tap on a course page) or the lesson box. Old `/chat` links open Today. Gone from the UI with it: tone picker, Integrity Mode switch (the tutor chat always keeps it on), Auto-Read, clear conversation, and opening a source excerpt. `ChatView.tsx` and its tests are still in the code, unused.
- The home and lesson question boxes have a microphone button. Not tried with a real microphone.
- Fixed: the tutor's speech bubble ran off the right edge of course pages.
- Now 214 tests pass; lint and build pass.

Asked for and **not built**, because it needs a backend change: one teacher that knows every subject and understands any request typed or spoken (for example "Mam, inniku naan enna padikanum?") and then plans and navigates.

## Checks run

| Check | Result |
|---|---|
| `npm test` | 203 of 203 pass (179 before the work) |
| `npm run lint`, `npm run build` | pass; the large-chunk warning from before is still there (main JS 970 kB) |
| Brand lint | pass |
| Screens at 390, 820, 1180 and 1440, light and dark | no horizontal scroll |
| Text contrast and size, automated | no text under 4.5:1 (3:1 large) and none under 14 px on the screens captured |
| Targets under 44 px | only the task checkbox glyph; its label is 44 px |
| Keyboard, 40 Tab presses on dashboard, lesson, quiz, sign-in | a visible ring on every stop |
| Six poses from real UI actions | idle, explaining, thinking, celebrating, encouraging, break all seen |
| Reload, Back, signed-out direct link | work; the direct link shows sign-in |

The running-app checks used the real frontend with **stubbed sign-in and made-up API data** in Edge. Speech was stubbed to hold the "explaining" pose. Screenshots are in `design/screenshots/after/` (not committed).

## Not checked

- Real backend, Google sign-in, real uploads and real AI answers.
- Voice input and output, camera and focus tracking.
- Screen reader, real phone, on-screen keyboard, iOS or Firefox.
- Tamil and maths glyphs by eye.
- Contrast of control borders and icons (3:1) in the running app.
- Submitting a new course, uploading a file, deleting a course or account and rating a flashcard were not clicked through in the browser.

## Test changes

No test was skipped or removed without a replacement. Approved replacements: three in `BuddyMascot.test.tsx`; the two `MascotPlaceholder` tests, now `DashboardPage.test.tsx`; lesson navigation in `LessonView.test.tsx`.

Beyond your approved list, please check these:

- `QuizAndProgress.test.tsx`: two course-page tests rewritten for the new tab names and URLs; they now also cover the lesson route.
- `CompanionChat.test.tsx`: three quick-reply tests now expect line-bank text; the citation test expects the marker twice (inline and under Sources).

New tests: dialog and error parts, router, pose priority, and additions for the lesson, dashboard and upload.

## Lines for you to review

No new buddy lines were written.

- All 12 lines in the bank have `reviewed_by: "pending"` (`backend/app/persona/*/lines.json`).
- The English pack has no `break_prompt`, so the break and sleepy quick replies show no buddy line in English.
- Neither pack has a "break started" or a "feeling tired" line.

## Still open

- **H15 (separate bug, from reading the code, not run):** after a break the buddy state stays `welcome_back`, so focus samples stop until another event.
- The "Let's take a break" quick reply in the floating chat starts no timer: `CoursePage.tsx` passes an empty `onRequestBreak`. The old false "Break timer started" message is gone.
- Quiz feedback still shows `chunk #12`, because a test asserts that text. Changing it needs your approval.
- Ask still shows an agent label such as "Tutor" or "quiz_gen" (part of M5); a test asserts it.
- There are still three chat interfaces. Merging them was not done.
- On a 390 px phone the course tabs and lesson tabs wrap onto extra rows, and the floating chat button can cover content.
- The tutor art is placeholder quality and looks soft when large. Replace the files in `frontend/src/assets/tutor/`.
