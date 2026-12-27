# Review, round 2

Reviewed at commit 53400a8 from the code and the `after3` screenshots. The base is good: keep
the palette, the tutor and whiteboard layout, the resizable panel and the question boxes. Work
on `redesign/tutor-ui`, one commit per item, with tests, lint, build and brand lint passing.
Do not push and do not change the backend. Do not leave TODO(human) tasks.

## 1. Bring back two lost features, then delete the old chat

Citing pages is the core of this app, but `ChatView.tsx` was the only place where a student
could open a source and read its excerpt.

- In the tutor chat (`CompanionChat.tsx`), clicking a `[doc p.N]` marker or a source opens its
  excerpt in the shared dialog. Show excerpts as plain text; they are untrusted.
- Do the same in the lesson chat if its replies include excerpts. If not, say so in the report.
- Add "Clear conversation" with a confirmation, using the existing API call. Show failures.
- Move the tests that still matter (excerpt, clear, voice, chat errors) to the tutor chat.
- Only then delete `ChatView.tsx` and the tests that cover nothing else.

## 2. The tutor must not cover content

- Dashboard at 1440: her card hides the end of the focus chart. On a phone it covers the
  course cards.
- Course pages: her controls overlap the study plan card at 1440.
- On phones, start her as a small button that opens on tap. On wider screens, keep free space
  for her or start collapsed when there is no room. Remember the student's choice.
- Leave enough bottom padding so the last content can always scroll clear of her.

## 3. Phone lesson screen

At 390 px the header, tabs and tutor strip fill almost half the screen before the lesson
starts, and the tabs take three rows.

- Put the tabs in one scrollable row, or keep "Lesson" and move the rest under "More".
- Make the tutor strip one row.
- Aim for lesson text to start within the top 30% of an 844 px screen.

## 4. Quiz answers

- The correct option is navy with only an icon. Use the success colour, an icon and the text
  "Correct answer". Mark the wrong pick "Your answer".
- Replace "GROUNDED IN: chunk #4" with the page citation when it is available. You may update
  the test that expects the chunk text, with an equally strict check. If the page is not in the
  data, hide the chunk number and note it in the report.

## 5. Voice input

- It listens as `en-US`. Use `en-IN` as the default, and offer Tamil (`ta-IN`) as a simple
  choice that is remembered. Put it in one shared place for all the question boxes.
- The comment at the top of `voice.ts` says audio is processed on the device and never sent to
  a server. That is not always true: some browsers send speech to their own online service, as
  `docs/PROJECT_CONTEXT.md` already says. Correct the comment.
- `PrivacyPage.tsx` does not mention the microphone. Add a short, plain, accurate section and
  a short note the first time the microphone is used.

## 6. Tidy the study plan page

- It still has the old look: capital-letter labels, a "Personalized study plan" badge and four
  stat boxes that repeat the progress bar. Simplify it to match the dashboard.
- "Days in a row: 3-Day Streak" says the same thing twice. Use "3 days".
- On course pages the icons in the tutor's corner controls are off-centre with empty space
  beside them. Align them.

## 7. Check and report

- Screenshot dashboard, study plan, lesson, quiz and tutor chat at 390, 820 and 1440, light and
  dark. The dark screenshots are older than the latest changes, so retake them.
- Check nothing is covered with the tutor open and closed.
- Update `design/REPORT.md`. Correct lines that later changes made untrue.

Leave the "state stuck after a break" bug (H15) out. It needs its own fix with a test.
