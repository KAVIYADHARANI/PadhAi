# Checkpoint review

Phase 3 is approved with the changes below. Do Part A first, retake the preview
screenshots, look at them yourself, then continue without stopping. Every rule in
`design/REDESIGN_PROMPT.md` and `CLAUDE.md` still applies.

## Part A: fix these in the preview first

1. **The tutor does not react.** `poseFor` in `frontend/src/preview/pose.ts` is still a
   `TODO(human)`, so a wrong answer shows the idle pose. Write it yourself, do not leave it
   for me. First match wins:
   1. `busy`: thinking
   2. `talking`: explaining
   3. state is `tired_check` or `break_time`: break
   4. `answer`: correct is celebrating, wrong is encouraging
   5. otherwise the `STATE_POSE` mapping

   Change `curious_check` to idle, as your audit suggests. Add unit tests for every rule and
   for the cases where two apply at once.
2. **Tutor too small on the lesson screen.** On desktop the top half of the panel is empty.
   Make the figure fill about 75-85% of the panel height, standing on its bottom edge.
3. **Rough cut-outs.** Jagged edges everywhere, and a pale halo around the hair in dark mode.
   Clean the edges and check all six poses on both stage colours.
4. **No end to the lesson.** On the last step "Next step" is only greyed out. Replace it with
   "Finish lesson", using the existing mark-complete call, then offer the next lesson.
5. **Answer feedback is below the fold.** After answering, bring the explanation into view and
   move focus or announce it.
6. **Handwriting is hard to read in long lessons.** Use Kalam for headings, key points and
   short notes. Use Nunito Sans for explanation paragraphs.
7. **The board looks like a plain document.** Give it a quiet whiteboard feel: a faint dot
   grid, "Remember" points in a drawn box, a marker underline on headings. Text must stay
   easy to read. No invented diagrams.
8. **Dashboard: bring back a focus chart.** The number table is harder to read than the old
   chart. Use a simple chart with focus only, gaps for missing days, drowsy minutes shown
   separately, and the table kept for screen readers.
9. **Dashboard: the main card is misleading.** It says "2 cards are due" but opens one course,
   and the API does not say which course they are in. Make the heading match what the button
   does. Do not repeat the due count in both the card and a tile.
10. **Do not lose controls.** The previews leave out camera status, theme, privacy, account,
    sign out and delete course. All must stay in the final screens.
11. **`design/design-system/tutor/MASTER.md` lists the wrong colours and fonts.** A note at the
    top is not enough, because later sessions will read it as truth. Rewrite it with the tokens
    really in use.
12. **The preview toolbar covers content.** Move it, and make sure no preview tools reach the
    real app.

## Part B: decisions

| Item | Decision |
|---|---|
| New flow map (section 6) | Approved. |
| Test changes (section 9) | Approved, only as the equally strict replacements you listed. |
| Token usage rules (section 10) | Approved. |
| P1 URLs for screens | Yes. Small hand-written hash router, no new package, in its own commit. Back, refresh and direct links must work, and signed-out users must still reach login. |
| P2 diagrams, maths, timed steps | Not now. Needs backend work. |
| P3 lesson hints | Not now. |
| P4 timed captions | Not now. |
| P5 due cards by course | Not now. |
| H1 buddy replies | Use existing bank lines. If one is missing, list it in the report for my review. Do not ship new lines. |
| H10 developer camera tools | Show only in development. |
| M2 `?preview=course` | Make it development-only. |
| H15 state stuck after a break | Do not fix it in this work. Keep it in the report as a separate bug. |

## Part C: build

- Create a new branch `redesign/tutor-ui` from the current branch.
- Follow the Phase 3 order, one commit per step, with tests, lint and build passing each time.
- Fix all Critical and High issues except H15. Fix Medium ones on screens you touch.
- Commit the design documents and reference images, but not `design/screenshots/`.
- Delete the preview files once the real screens replace them.
- Do not push, open a PR or merge. Do not change the backend.
- Then run Phase 4 and write `design/REPORT.md`, including anything not checked.

Stop and ask me only if you need a new dependency, a backend change, a login, or something
would remove an existing feature.
