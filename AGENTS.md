# Constellation Civic Citizen App: Project Rules

opencode loads this file automatically in every session.

## How we work

- Build one phase at a time, only what that phase prompt asks. Do not start the next one.
- Read `progress.md` first. It records what exists. Do not rebuild or rename finished work without saying why.
- If you cannot see code that `progress.md` says exists, ask for it. Never rewrite it from memory.
- Order of precedence: backend spec (and its OpenAPI), then these rules, then the phase prompt, then `schema.sql`, then any mock.
- Do not change the backend. Do not invent endpoints, fields, statuses or data. If something is missing or unclear, ask.
- At the end of every phase, update `progress.md` (see "End of phase").

## Product

A voice first, mobile first web app where a citizen of a district in Maharashtra reports a problem by speaking or typing, confirms it, and tracks it. Languages: English, Marathi, Hindi. Users include people with low end phones, slow networks, limited reading ability or motor difficulties.

The staff/admin app is a separate project. Do not build it.

## Stack

React + TypeScript (strict) + Vite, Tailwind CSS (tokens as CSS variables), shadcn/ui restyled, `lucide-react` icons, Framer Motion (package `motion`, import `motion/react`), React Router, TanStack Query, Zustand, react-hook-form + Zod, react-i18next, Vitest, Testing Library, MSW, Playwright. Use current stable versions and pin them.

## Design skills

Use `impeccable`, `design-taste-frontend` (taste-skill) and `emil-design-eng`. If a skill conflicts with these rules, these rules win. If a skill is not available, say so and continue.

## Look

Calm civic paper: warm white page, deep ink serif type, one living element (the voice sphere). Pastel coral, lilac and sky come from the sphere and appear sparingly elsewhere. Light theme only. Name "Constellation Civic" as a simple text wordmark. No State Emblem of India.

| Token                   | Value                     | Use                    |
| ----------------------- | ------------------------- | ---------------------- |
| --paper                 | #FAF9F7                   | Page                   |
| --surface               | #FFFFFF                   | Cards, inputs          |
| --ink                   | #23283D                   | Text, primary buttons  |
| --muted                 | #5C6173                   | Secondary text         |
| --line                  | #E5E3DF                   | Borders, dividers      |
| --link                  | #34479A                   | Links, focus ring      |
| --coral, --lilac, --sky | #F4A094, #C3B1E6, #A9D4F5 | Sphere, accents        |
| --success / bg          | #1E6B52 / #E3F2EA         | Closed, promise kept   |
| --warn / bg             | #854707 / #FDEBD3         | In progress, needs you |
| --info / bg             | #2B4C9B / #E4EAFB         | Received, in review    |
| --danger / bg           | #A32C2C / #FCE9E9         | Errors, promise broken |

- Primary button: ink with white text. At most one hero action per screen may use the coral, lilac, sky gradient with ink text. Never white text on pastel.
- Radius: inputs 8 px, cards 14 px, chips and mic fully round. One soft shadow, only for floating elements.
- Avoid: gradient wash on every card, glassmorphism, backdrop blur, all caps labels, one highlighted word in a headline, decorative emoji, fade-and-slide on everything, filler copy.

## Typography (serif everywhere)

- `'Newsreader', 'Noto Serif Devanagari', Georgia, serif`, self hosted with `@fontsource`, weights 400 and 600, italic 400 for the live transcript.
- Mobile/desktop: display 36/56, h1 28/40, h2 22/26, transcript and replies 20/26, body 18, small 15 (px, written as rem, fluid with clamp). Nothing under 15.
- Devanagari: extra line height, no letter spacing, no synthetic bold or italic, never clip matras.
- Animate text by word, never by character (it breaks Devanagari).

## Motion

- Motion explains a change. Only `transform` and `opacity`. UI 150 to 250 ms, screens up to 400 ms, exits faster than entrances.
- `LazyMotion` with `domAnimation` and `m` components. Respect `prefers-reduced-motion`.
- No ambient motion except the sphere.

## Always

- Design at 360 px first; work from 320 to 1920 px with no horizontal scroll. Touch targets 48 px. Safe areas and `dvh`.
- WCAG 2.2 AA, keyboard use, visible focus, correct `lang`, status never by colour alone.
- Every data view has loading, empty, error and success states.
- All strings in `en`, `mr`, `hi` files. Mark Marathi and Hindi as needing native review.
- No `dangerouslySetInnerHTML`. No complaint text, transcripts, replies or phone numbers in `localStorage` or IndexedDB. No analytics.
- Never show `GRV-...` numbers. Only exception: a collapsed "Show reference number" on the complaint detail page.
- Low end targets: LCP under 2.5 s, INP under 200 ms, CLS under 0.1, initial JS under 180 KB gzip.

## Token discipline

- Read only `progress.md`, the current phase file, the spec line ranges it lists, and the code you need.
- Never read a whole file in `docs/` when a range or search will do. Do not open other phase files.
- Search before opening files. Do not print file contents or diffs back in chat.
- Load a skill only when the phase file says so.

## End of phase

1. Run lint, type check, tests and build. Report real results briefly. Say what you could not run.
2. Check the phase acceptance list item by item.
3. Edit `progress.md` in place: status, file map, key interfaces, decisions, unverified assumptions, known issues, next phase. Keep it under 150 lines. Do not print it in chat.
4. Give a short summary and stop.
