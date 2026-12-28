# Frontend audit (Phase 1)

Date: 2026-12-27. Branch: `fix/gateway-and-audit`.

**How it was checked.** The real frontend ran in a screenshot harness with sign-in stubbed and `/api` answered with made-up sample data, so no real account, database or AI call was used. Screens are in `design/screenshots/before/` (390, 820 and 1440 px, light and dark). Paths below are under `frontend/src/`. "Code" means found by reading the code and not exercised in a browser.

**Not checked:** a real backend, real Google sign-in, voice, a live camera, a real phone, a screen reader.

**Baseline:** 179 of 179 frontend tests pass, `npm run lint` and `npm run build` pass (with a large-chunk warning), brand lint passes.

## 1. Map

- **Pages:** `LoginPage`, `DashboardPage`, `CoursePage`, `PrivacyPage`. There are no URLs for them: `App.tsx` switches on React state.
- **Course tabs:** materials (`DocumentUpload` + `Buddy`), roadmap (`RoadmapView`, then `LessonView`), chat (`ChatView`), quiz (`QuizView`), flashcards (`FlashcardsView`), progress (`ProgressView` + `WeeklyRecapCard`).
- **Lesson sub-tabs (8):** notes, worked examples, web docs, videos, exercises, knowledge check, tutor, reflection.
- **Buddy:** `Buddy`, `CompanionChat`, `CameraMonitor` (in the navbar), `ScreenNotificationBanner`, `PlaceholderMascot`, `MascotPlaceholder`.

## 2. Flows

| Flow | Steps today | Dead ends and extra steps |
|---|---|---|
| Sign in | form or Google → dashboard | No password reset. |
| Create course | New course → modal (4 fields) → card appears | You stay on the dashboard; you must then open the course. |
| Upload PDF | open course → drop or click → poll until ready | No next step once ready. Upload is mouse only. |
| Ask a question | chat tab, floating button, buddy panel, or lesson tab | Four entry points, three different chat UIs. |
| Lesson | roadmap tab → find day → Start learning → 8 tabs → Mark complete | Course header and tabs stay above the lesson; on a phone the lesson starts below the fold. |
| Quiz | quiz tab → pick topic → Start → answer → Next → score | Leaving the tab loses the quiz. |
| Flashcards | tab → Reveal → rate on six buttons | Six grades with two-line labels is heavy on a phone. |
| Study plan | roadmap tab → Generate → tick tasks / Re-plan | Failed ticks are silent. |
| Weekly recap | progress tab, at the top | Only reachable inside a course. |
| Pomodoro / break | timer runs inside `Buddy` | Timer and mascot are visible only on the materials tab. |
| Camera consent | navbar badge → drawer → Enable sensor | Clear. The drawer also holds developer test tools. |

## 3. Issues

### Critical

| # | Screen | File | Problem | Fix |
|---|---|---|---|---|
| C1 | Dashboard | `components/CourseCard.tsx` | The card is a `div` with `onClick`: a course cannot be opened by keyboard. (Code) | Make the card a button or link; keep Delete separate. |
| C2 | Materials | `components/DocumentUpload.tsx` | The drop zone is a `div` and the file input is hidden: no keyboard upload. (Code) | Use a real button or a focusable label. |

### High

| # | Screen | File | Problem | Fix |
|---|---|---|---|---|
| H1 | Companion chat | `components/buddy/CompanionChat.tsx` (`handleQuickReply`) | Replies are written in the component, not taken from the line bank, including "You might be getting tired, boss." They ignore the chosen address term and tone. Breaks a CLAUDE.md rule. (Code) | Use `getBuddyLine`; if a line is missing, add it to the bank for review. |
| H2 | Lesson chat | `components/LessonView.tsx` (`handleSendTutorChat`) | Any error becomes "I could not connect right now…", shown as a tutor reply. The real error is lost. (Code) | Show the `ApiError` message as an error. |
| H3 | Materials, chat, plan | `DocumentUpload.tsx`, `RoadmapView.tsx`, `ChatView.tsx` | Failed document load, task tick, day tick and history clear only `console.error`. A failed load reads as "No documents uploaded yet". (Code) | Show the error with Retry. |
| H4 | Dashboard | `pages/DashboardPage.tsx` | If courses fail to load, "No courses yet" shows under the error (`dashboard-error-1440-light.jpg`). If only the summary fails, charts claim no data was recorded. (Second part: code) | Separate error from empty. |
| H5 | Whole app | `App.tsx` | No URLs or history: Back leaves the app, refresh loses the course and lesson. | Proposal P1 below. |
| H6 | Lesson | `components/LessonView.tsx` | Eight tabs, a large hero and the course header: hard to know what is next; long scroll. | One step at a time with one main button. |
| H7 | Lesson check | `components/LessonView.tsx` | A wrong choice is marked by colour only (no icon or text on that option). (Code) | Icon plus "Your answer". |
| H8 | All modals | `CreateCourseModal.tsx`, `Buddy.tsx`, `ChatView.tsx`, `LessonView.tsx` | No focus trap, no Escape, no dialog role (only the camera drawer has Escape). (Code) | One dialog component on `<dialog>`. |
| H9 | Forms | `LoginPage.tsx`, `CreateCourseModal.tsx`, `Buddy.tsx`, `LessonView.tsx` | Labels are not tied to inputs (one `htmlFor` in the whole app). (Code) | Add `htmlFor`/`id`. |
| H10 | Camera drawer | `components/buddy/CameraMonitor.tsx` | Students see "Instant Alert Verification (Test Mode)" and a JSON signal recorder. | Show them only in development. |
| H11 | Dashboard | `components/buddy/MascotPlaceholder.tsx` | Shipped text says "Companion character slot reserved…". | Replace with the tutor and a next step. |
| H12 | All | `index.css` | Contrast: warning on its tint 3.07, success/accent on tint 3.59, error on tint 4.28, muted on code grey 4.34, dark white-on-primary 4.47, dark primary on tint 3.58. Control borders 1.2 (need 3). | New tokens. |
| H13 | All but login | most components | Text under 12 px is common (up to 41 nodes on one screen) and body text is 12 px. | Body 16 px, minimum 14 px. |
| H14 | All | most components | Many targets under 44 px (for example 25 of 30 on the roadmap at 1440). The count includes inline links. | 44 px minimum in shared buttons. |
| H15 | Study buddy | `buddy/engine.ts` | **Likely bug, from reading the code, not run:** after a break the state stays `welcome_back`, which is not counted as studying, so no focus samples or deep focus until another event changes the state. Not part of the redesign (buddy logic is frozen). | Fix separately, with a test. |

### Medium

| # | Screen | File | Problem | Fix |
|---|---|---|---|---|
| M1 | Companion chat | `CompanionChat.tsx` | Page markers are cut from the answer, leaving "queue ." and losing which sentence they supported. | Keep them inline. |
| M2 | App | `App.tsx` | `?preview=course` skips the login screen in production code. The backend still checks tokens, so no data is exposed. (Code) | Remove or make development-only. |
| M3 | Dashboard | `DashboardPage.tsx` | Focus % and drowsy minutes share one axis. | Separate them. |
| M4 | Dashboard | `DashboardPage.tsx` | Says "SM-2 & Quiz Graded"; mastery comes from quizzes only. | Correct the label. |
| M5 | Chat | `ChatView.tsx` | Internal labels ("Grounded RAG", "via rules", agent names); an emoji used as an icon. | Plain words, lucide icon. |
| M6 | Chat on phone | `ChatView.tsx` | Tone and auto-read controls are hidden under 640 px; fixed 700 px height. | Keep them in a menu; fill the viewport. |
| M7 | Video player | `LessonView.tsx` | Modal has no accessible name or Escape. | Shared dialog. |
| M8 | Mascot | `PlaceholderMascot.tsx` | Always `role="button"`, even decorative, and nested inside the floating launcher button. Each copy tracks the mouse. | Decorative by default. |
| M9 | Offline | app-wide | No offline notice. | Banner from `online`/`offline` events. |
| M10 | Progress | `ProgressView.tsx` | Error state has no Retry. | Add it. |
| M11 | Privacy | `PrivacyPage.tsx` | Two headers and two theme buttons. | Drop the page's own header. |

### Low

- "Core" badge next to the brand; two course stat tiles repeat what the card shows.
- Endless ping and pulse animations on status dots (the global reduced-motion rule does stop them).
- Developer wording in student text (".env", "API key", "BGE-M3") in `LessonView.tsx`, `ChatView.tsx`, `CoursePage.tsx`.

## 4. Current design language

Indigo primary and teal accent on slate neutrals; Inter requested but not shipped, so most machines use a fallback; many cards with `rounded-2xl`/`3xl`, gradients, blurred glow blobs, backdrop blur, pill badges and uppercase micro-labels.

- **Hard-coded colours:** `DashboardPage.tsx` (28 hex values), `PlaceholderMascot.tsx` (28), `ProgressView.tsx` (12), `LoginPage.tsx` (4), `FlashcardsView.tsx`, `LessonView.tsx`, `Navbar.tsx`, `RoadmapView.tsx` (2 each). Raw Tailwind palette classes in 13 components. An unused-looking indigo `brand` scale sits in `tailwind.config.js`.
- **Duplicates:** three chat UIs (`ChatView.tsx`, `CompanionChat.tsx`, lesson tutor tab); buttons, cards, spinners, error banners and modals written by hand in each file; the progress-total code repeated twice in `RoadmapView.tsx`.
- **Mascot files:** `components/buddy/PlaceholderMascot.tsx` draws the SVG; `components/buddy/MascotPlaceholder.tsx` is a dashboard card that wraps it. Similar names, different jobs.

## 5. Keep / change / remove

- **Keep:** CSS-variable tokens with light and dark; lucide icons; camera opt-in, status badge and privacy text; `[doc p.N]` citations and source excerpts; real error messages on the dashboard, quiz and recap; global reduced-motion and focus-ring rules; the buddy engine and line bank.
- **Change:** palette, type scale, lesson layout, navigation between course sections, one chat component, one dialog, loading/empty/error states.
- **Remove:** the SVG mascot, the placeholder card, glow blobs and gradients, the `brand` scale, developer tools from the student drawer.

## 6. New flow map (proposed)

```
Sign in ─► Dashboard  (one main button: "Open <course>")
              └─► Course: Today │ Notes │ Ask │ Practise │ Progress
                    Today    = next lesson from the plan (or "Upload notes" / "Make a plan")
                    Practise = Quiz │ Flashcards
                    Lesson (full screen, no course header)
                      intro ► section 1..n ► example ► summary + check ► Done ► next lesson
                      side menu: resources, videos, exercises, reflection
```

- One tutor chat everywhere (the floating panel), with the lesson as context.
- Create course goes straight to "Upload notes".
- The Pomodoro timer shows on every course screen, not only Notes.

## 7. Proposals that need your decision (not built)

- **P1. URLs for screens.** A small hash router written by hand, or a router package (new dependency).
- **P2. Diagrams, maths and timed steps** on the whiteboard need new lesson fields from the backend. Today `LessonView` receives text only: introduction, prerequisites, sections (text, optional code snippet, citation strings), key terms, worked examples, misconceptions, summary, takeaways, exercises, self-check questions.
- **P3. Hints during a lesson.** Only exercises have hints.
- **P4. Captions** timed with speech. The browser voice gives no reliable word timing for this design.
- **P5. "Review due cards" from the dashboard** needs the course for each due card; `/api/dashboard` returns only a total.

## 8. Pose mapping checked against `buddy/engine.ts`

| State | Pose | Fit |
|---|---|---|
| ready, studying, deep_focus, away, idle | idle | Good. Breathing is off in deep_focus. |
| curious_check | thinking | **Weak.** It means "no input for about 45 s", but a thinking pose reads as "the AI is working". Idle may be better. |
| celebrate | celebrating | Good (4 s). |
| gentle_nudge | encouraging | Fine for misses and inactivity. The engine also uses it when it offers a drowsiness break, where the break pose fits better. |
| welcome_back | encouraging | Fine, but see H15: the state can persist. |
| tired_check, break_time | break | Good. |
| sleepy, rest | break | The engine never sets these two. |

"Explaining" and "thinking while the AI generates" are not buddy states. They come from the `talking` and `busy` flags in `preview/pose.ts`.

## 9. Tests that would need to change

| Test | Why | Equally strict replacement |
|---|---|---|
| `BuddyMascot.test.tsx` "celebrating state" (expects an `svg`) | Art becomes images | The celebrating image is the only visible one and the status text says so. |
| `BuddyMascot.test.tsx` "own gradients" (6 unique ids) | No SVG gradients | Two tutors on one page each show their own correct pose. |
| `BuddyMascot.test.tsx` "ready state with SVG elements" | Name only; the checks (button, tap) stay | Same checks, renamed. |
| `components.test.tsx` two `MascotPlaceholder` tests | Placeholder card is removed (H11) | Dashboard tutor card shows the right pose, heading and one main button. |
| `LessonView.test.tsx` ("Practice Exercises", "Mark Complete") | Lesson navigation changes (H6) | Same actions through the new controls, same API calls asserted. |

`DashboardPage.test.tsx` can stay if the `due-cards` and `focus-avg` test ids are kept.

## 10. Design tokens (final)

Your palette is unchanged. Derived values are in `frontend/src/preview/preview.css`. All 42 checked pairs pass in dark. Four light pairs miss, so these are usage rules:

| Light pair | Ratio | Rule |
|---|---|---|
| primary text on subtle / on primary tint | 4.36 / 4.40 | Use primary-hover for text there. |
| success text on subtle | 4.48 | Success text only on surface or its tint. |
| control border on tutor stage | 2.79 | Controls on the stage have a surface fill and a text label. |

- **Warning** is olive-gold (light `#735600`, dark `#E8D25C`) so it cannot be mistaken for the orange main action.
- **Type:** Nunito Sans (UI), Kalam (whiteboard only), Noto Sans Tamil and Noto Sans Math as fallbacks; all self-hosted, OFL. Body 16 px. Kalam has no Tamil, so Tamil on the whiteboard shows in Noto Sans Tamil. Tamil and maths rendering have not been checked by eye.
- **Scale:** 4 px spacing; radius 8 / 12 / 16 / full; three shadows.
- **Motion:** 200 ms UI, 300 ms pose crossfade, instant with reduced motion.
