# Full frontend redesign: audit, new design language, tutor mascot

You are the lead product designer and frontend engineer on this study app. Audit the
current UI, replace its design language, and rebuild every screen and flow around our
tutor character. Keep existing features working.

Read `CLAUDE.md` and `docs/PROJECT_CONTEXT.md` first. Their rules win over everything here.

## Skills
- `ui-ux-pro-max`: design-system generation, UX and accessibility checks, React/Tailwind guidance.
- `design-taste-frontend`: visual quality, plus its workflow for redesigning an existing
  app. Treat this project as a `dashboard` (a working tool), not a landing page.

Read each SKILL.md before starting. If one is missing, tell me and stop.
When they conflict: CLAUDE.md > this prompt > accessibility > ui-ux-pro-max > taste skill.
The taste skill's scripts need Node 22+. If mine is older, tell me and use its written
guidance only. Bolder visual ideas belong on the login page only. Study screens stay
calm: low variance, moderate motion, medium density.

## References (open both images before designing)
- `design/reference/mascot-sheet.png`: the ONLY source of truth for the character.
- `design/reference/tutor-screen.png`: source of truth for the lesson LAYOUT only. Its
  jacket differs from the sheet. Ignore that and use the sheet's outfit.

## Project rules that are easy to break here
- Import brand names from `frontend/src/brand.ts`. Never type the product or mascot name
  in components, or in any file you create under `design/`.
  `backend/tests/test_brand_lint.py` enforces this.
- Buddy lines come from the reviewed line bank. Do not write new ones in components, and
  never word anything as a diagnosis.
- Camera frames never leave the browser. Keep the camera consent, status and privacy UI
  at least as clear as it is now.
- `[doc p.N]` citations stay visible and usable. Uploaded text and model output stay
  untrusted: no raw HTML, external images or links.
- Keep showing real errors and "could not verify" replies. Do not hide them to look tidy.
- Do not weaken, skip or delete tests. If a test checks old mascot markup (for example
  that it is an SVG), list it at the checkpoint and propose an equally strict new one.
- Do not spend my AI quota on testing. If a login blocks you, ask me to sign in.

## Phase 1: Audit (no app code changes)
1. Map the pages (`LoginPage`, `DashboardPage`, `CoursePage`, `PrivacyPage`), every view
   inside the course page (chat, lesson, quiz, flashcards, roadmap, progress, upload),
   and everything in `components/buddy/`.
2. Run the app. Screenshot every screen at 390, 820 and 1440 px, in light and dark.
3. Map every flow: entry, steps, exit, dead ends, unnecessary steps. Cover sign-in, create
   course, upload PDF, ask a question, lesson, quiz, flashcards, study plan, weekly recap,
   Pomodoro/break, and camera consent.
4. Describe the current design language. List hardcoded colours, duplicated components and
   overlapping mascot files (`MascotPlaceholder.tsx`, `PlaceholderMascot.tsx`) with paths.
5. Check loading, empty, error, disabled, focus and offline states, plus contrast,
   keyboard use, touch targets and reduced motion.
6. Write `design/AUDIT.md`: issues ranked Critical / High / Medium / Low, each with screen,
   file, problem and fix. Finish with keep / change / remove.

## Phase 2: Design system
Run the ui-ux-pro-max design-system generator for an AI study tutor, using its persist
option, with the output inside `design/`. Then override its colours with this palette,
which comes from the mascot.

Feel: a warm, sharp tutor at a clean desk. Friendly, focused, not childish.

Reuse the existing CSS variables in `frontend/src/index.css` and the names in
`tailwind.config.js`. They store colours as space-separated RGB, so convert these.

| Existing variable | Light | Dark | Use |
|---|---|---|---|
| --color-app | #F5F7FB | #141829 | App background |
| --color-surface | #FFFFFF | #1D2238 | Cards, whiteboard |
| --color-subtle | #E9EDF5 | #272D47 | Inset areas |
| --color-heading | #1E2338 | #EEF1F8 | Headings |
| --color-muted | #565E78 | #A9B2CA | Secondary text |
| --color-primary (coat) | #B4501A | #F08A4B | Main action, active state |
| --color-error | #B3363E | #F2858B | Wrong, destructive |

| New variable | Light | Dark | Use |
|---|---|---|---|
| --color-on-primary | #FFFFFF | #141829 | Text on primary |
| --color-secondary (scarf) | #2F3B66 | #A9B2CA | Secondary actions, nav |
| --color-tutor-stage | #D5E3F3 | #222B4A | Panel behind the tutor |
| --color-control-border | #7C86A0 | #6F7A99 | Input and control borders |
| --color-success | #1F7A5C | #5FC79F | Correct |
| --color-ink-blue | #2C62B8 | #8AB4F5 | Whiteboard ink |
| --color-ink-purple | #7A4FA3 | #C6A2EA | Whiteboard ink |

- Derive the body, border, code, hover, tint and warning values, and check their contrast.
- White text on the dark-mode primary fails contrast. Replace `text-white` on primary with
  the on-primary token.
- `accent` is teal today. Audit each use and move it to success or secondary.
- Remove the hardcoded indigo `brand` scale once nothing uses it.
- Orange is for the main action and active state only. One main action per view. Warning
  must look clearly different from primary.
- Never show right/wrong by colour alone. Add an icon and text.
- No purple-blue AI gradients, glassmorphism, neon glow or emoji used as icons.

Also define:
- Type: one friendly, highly readable sans for UI, plus one legible handwriting font for
  whiteboard notes only. Body at least 16px. Self-host the fonts. Check maths symbols and
  Tamil script support, with a fallback where a font lacks them.
- A 4px spacing scale, one radius scale, at most three shadow levels. Keep lucide icons.
- Motion: 150-250ms for UI, 300-500ms for tutor pose changes.

## The tutor character
The same character is the tutor AND the study-buddy mascot everywhere. It replaces the
current SVG mascot.

Keep consistent: chin-length curly dark brown hair, round thin-framed glasses, warm
friendly face, burnt-orange corduroy blazer with rolled cuffs, navy patterned scarf, cream
top, dark jeans, dark wristwatch. Semi-realistic illustrated style with clean outlines and
soft shading. Never swap in a different or generic avatar.

There are six poses. Do NOT create a second state machine. The buddy engine already has
`BuddyState` in `frontend/src/buddy/types.ts`, so add one typed mapping from it to poses:

| Pose | Sheet label | Buddy states | Tutor moments |
|---|---|---|---|
| idle | idle | idle, ready, studying, deep_focus, away | Waiting, student working |
| explaining | explaining | | Reply being written or read aloud |
| thinking | thinking | curious_check | AI generating or checking |
| celebrating | celebrating | celebrate | Correct answer, milestone |
| encouraging | encouraging | gentle_nudge, welcome_back | Wrong answer, hint, retry |
| break | suggesting a break | tired_check, break_time, sleepy, rest | Break suggestion |

- Confirm this mapping against `engine.ts` and tell me if any state fits badly.
- Keep the current mascot props (state, talking, tap, labels) so callers keep working.
- Crossfade poses with no layout shift. Subtle breathing in idle, no movement at all in
  deep_focus. With reduced motion, swap poses instantly.
- Speech uses the browser's voice, which gives no lip-sync data. Use a simple speaking
  indicator, not fake lip-sync.
- Announce meaningful changes as text for screen readers.
- Sizes: full (lesson), medium (login, empty states), small round headshot (chat, nav).
- Wrong answers get the encouraging pose. Never show disappointment.

Assets: the sheet is only 1024x572 with a grey background and printed labels, so crops are
placeholders. Crop each pose without its label, remove the background, save to
`frontend/src/assets/tutor/{pose}.webp`, and load them through one manifest so I can drop in
high-resolution art later. Do NOT redraw the character in SVG or CSS. List the final assets
I need, with sizes, in `design/TUTOR_ASSETS.md`.

## Lesson screen (most important screen)
Follow tutor-screen.png:
- Tablet landscape and desktop: tutor on the left (about 40%) on tutor-stage, whiteboard on
  the right (about 60%). Let students collapse the tutor.
- Phone and portrait: compact tutor strip on top, whiteboard below, input fixed at the
  bottom and never covered by the keyboard.
- The whiteboard shows the lesson content the backend already returns, revealed step by
  step, as real text with citations. First check what `LessonView` receives. If diagrams,
  maths or timed steps need new backend data, describe that as a separate proposal. Do not
  fake them.
- Offer controls such as ask, hint, repeat, pause and captions only where the app can
  really do them. List the rest as proposals.
- Show progress through the lesson. The tutor must never cover content.

## Other screens
Apply the system to every screen in the audit. Use the tutor where it helps: login, empty
states, loading, errors, quiz results, streaks, break reminders. Leave it out of settings,
forms and the privacy page. Shorten flows the audit marked as too long, and give every
screen one obvious next step.

## CHECKPOINT: stop here
Show me the audit summary, final tokens, new flow map, any tests that would need to change,
and a working preview of the lesson screen plus the dashboard, separate from the live
screens. Wait for my approval before touching the rest.

## Phase 3: Build (after approval)
Work on a new branch from the current one, with one commit per step:
1. Tokens and theme
2. Shared components with all their states
3. Tutor component and pose mapping
4. Lesson screen
5. Remaining screens, one flow at a time
6. Remove old styles and components, only once nothing uses them

Do not change APIs, database, auth, scoring or buddy logic. Keep React, Vite and Tailwind.
Ask before adding a dependency. Do not push. Don't invent features or stats.

## Phase 4: Verify
- From `frontend/`: `npm test`, `npm run lint`, `npm run build`. From `backend/`: the brand
  lint test. Report anything that already failed before you started.
- Re-screenshot every screen at the same sizes in both themes, compare with Phase 1, and
  fix what looks wrong.
- Click through every flow, including error and empty states.
- Contrast: 4.5:1 for text, 3:1 for controls. Touch targets at least 44px. Full keyboard
  use with visible focus. No horizontal scroll at 390px.
- Trigger all six poses from real app states.
- Search for leftover raw hex values and old styles.

Finish with `design/REPORT.md`: what changed, before/after screenshots, each audit issue
marked fixed or not fixed with the reason, and what still needs my input. Don't call
anything done that you haven't checked in the running app.

Start with Phase 1 now.
