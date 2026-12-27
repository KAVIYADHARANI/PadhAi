# Design system: AI study tutor

The source of truth for look and feel. The values live in `frontend/src/index.css` (colour variables) and
`frontend/tailwind.config.js` (scales). If this file and the code disagree, the code wins; fix this file.

**Feel:** a warm, sharp tutor at a clean desk. Friendly, focused, not childish. Low visual variance, moderate
motion, medium density. Bolder ideas only on the sign-in screen.

## Colour

| Variable | Light | Dark | Use |
|---|---|---|---|
| app | #F5F7FB | #141829 | page background |
| surface | #FFFFFF | #1D2238 | cards, header, whiteboard |
| subtle | #E9EDF5 | #272D47 | hover, tracks |
| codeblock | #E4E9F3 | #171C30 | code |
| heading | #1E2338 | #EEF1F8 | headings |
| body | #333A52 | #D5DAEA | text |
| muted | #565E78 | #A9B2CA | secondary text |
| line | #D5DBE8 | #343B5A | dividers |
| control-border | #7C86A0 | #6F7A99 | inputs and buttons |
| primary / primary-hover | #AC4C18 / #964114 | #F08A4B / #F6A16C | the one main action, active state |
| primary-tint | #FBEBDF | #3A2A27 | active background |
| on-primary | #FFFFFF | #141829 | text on primary |
| secondary | #2F3B66 | #A9B2CA | secondary emphasis, chart line |
| tutor-stage | #D5E3F3 | #222B4A | behind the tutor |
| success / tint | #1F7A5C / #E3F3EC | #5FC79F / #173630 | right, done |
| error / tint | #B3363E / #FBE9EA | #F2858B / #3D2433 | wrong, failed |
| warning / tint | #735600 / #FFF4C2 | #E8D25C / #36321F | caution (olive-gold, never confused with primary) |
| ink-blue / ink-purple | #2C62B8 / #7A4FA3 | #8AB4F5 / #C6A2EA | whiteboard ink, links |

Usage rules for the light theme: use `primary-hover` for primary-coloured text on `subtle` or `primary-tint`;
use `success` text only on `surface` or `success-tint`; controls on `tutor-stage` have a surface fill and a label.
One main (orange) action per view. Right and wrong always carry an icon and words.

## Type

- UI and lesson paragraphs: **Nunito Sans**, body 16 px, nothing under 14 px.
- Whiteboard headings, key points and short notes: **Kalam**. Never for paragraphs.
- Fallbacks: Noto Sans Tamil, Noto Sans Math. All self-hosted in `frontend/src/assets/fonts/` (OFL).

## Shape, space, motion

- 4 px spacing. Radius 8 / 12 / 16 / full. Three shadows. Targets at least 44 px.
- UI transitions 200 ms, pose crossfade 300 ms, none with reduced motion.
- Icons: lucide. No emoji as icons, gradients, glow, glass or blurred blobs.

## Whiteboard

Quiet dot grid; marker underline on headings; "Remember" points in a drawn box. No invented diagrams.

## Tutor

One character, six poses (`frontend/src/components/tutor/`). `poseFor` picks: app busy, then speaking, then a
break, then a quiz answer, then the student's buddy state. Not shown in settings, forms or privacy screens.
