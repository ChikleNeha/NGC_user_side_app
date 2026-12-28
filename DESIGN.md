# Constellation Civic: Design System

Calm civic paper: a warm white page, deep ink serif type, and one living element
(the voice sphere, built in Phase 5). Light theme only. Tokens live in
`src/styles/index.css` as CSS variables; Tailwind utilities map to them through
`@theme inline`. Components use those utilities and `cn()` (`src/lib/utils.ts`),
which registers the custom text, radius and shadow tokens with `tailwind-merge`.

## Colour

| Token                   | Value   | Use                        |
| ----------------------- | ------- | -------------------------- |
| `--paper`               | #FAF9F7 | Page                       |
| `--surface`             | #FFFFFF | Cards, inputs              |
| `--ink`                 | #23283D | Text, primary buttons      |
| `--muted`               | #5C6173 | Secondary text             |
| `--line`                | #E5E3DF | Borders, dividers          |
| `--link`                | #34479A | Links, focus ring          |
| `--coral/--lilac/--sky` | pastel  | Sphere and one hero accent |
| `--success` / `-bg`     | green   | Closed, promise kept       |
| `--warn` / `-bg`        | amber   | In progress, needs you     |
| `--info` / `-bg`        | blue    | Received, in review        |
| `--danger` / `-bg`      | red     | Errors, promise broken     |

Primary buttons are ink with white text. At most one action per screen may use
`.hero-surface` (coral to lilac to sky gradient, ink text). Never white text on
pastel. Status is never shown by colour alone: `StatusChip` pairs an icon with
a text label.

## Type

Serif everywhere: `'Newsreader', 'Noto Serif Devanagari', Georgia, serif`.
Newsreader 400/600 and 400 italic are eager; Noto Serif Devanagari 400/600 is
imported on demand by `ensureDevanagariFont()` when the UI language is mr or hi.

| Utility        | Mobile / desktop | Weight |
| -------------- | ---------------- | ------ |
| `text-display` | 36 / 56 px       | 600    |
| `text-h1`      | 28 / 40 px       | 600    |
| `text-h2`      | 22 / 26 px       | 600    |
| `text-lead`    | 20 / 26 px       | 400    |
| `text-body`    | 18 px            | 400    |
| `text-small`   | 15 px            | 400    |

Nothing under 15 px. Devanagari gets line-height 1.7, zero letter-spacing, no
synthetic bold or italic, and heading line-height 1.4 so matras are never
clipped. Animate text by word, never by character.

## Shape and depth

- Radius: inputs `rounded-input` (8 px), cards `rounded-card` (14 px), chips and
  the mic `rounded-chip` (pill).
- Shadow: one soft floating shadow, `shadow-float`, for overlays and toasts only.
- No gradient washes, glassmorphism, backdrop blur or all-caps labels.

## Motion

- `motion` (`motion/react`) through `LazyMotion` + `m`; feature bundle is loaded
  asynchronously from `src/lib/motion-features.ts` to keep initial JS small.
- Only `transform` and `opacity`. UI 150-250 ms, screens up to 400 ms; exits
  faster than entrances. No ambient motion except the sphere. Reduced motion is
  respected both in JS (`useReducedMotion`) and CSS.
- Screen transition: `AppShell` fades and lifts the page 4 px over 200 ms.

## Layout and accessibility

- Design at 360 px first; works from 320 to 1920 px with no horizontal scroll.
  `dvh` for screen heights, safe-area padding on the top bar and bottom bar.
- Touch targets are at least 48 px. `BottomNav` is mobile only (hidden from
  `md`); the top bar carries desktop navigation.
- WCAG 2.2 AA: skip link first, visible `--link` focus ring, `lang` on `<html>`
  and on mixed-language spans, live regions for copy results, labelled
  language switch (`aria-pressed`).
- Never show `GRV-...` reference numbers, except a collapsed "Show reference
  number" on the complaint detail page (later phase).

## Components (`src/components/ui`)

- `Button`: variants `primary`, `secondary`, `ghost`, `hero`, `danger`; sizes
  `sm`, `md`, `lg`, `icon`; `asChild` renders a router `Link`.
- `Input` + `Field`: label, hint and error ids wired through `aria-describedby`.
- `Chip`, `ChipButton` (`aria-pressed`), `StatusChip` (icon + text, tones
  success/warn/info/danger/neutral).
- `Card` with `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`,
  `CardFooter`.
- `Dialog` (centred modal) and `Sheet` (bottom sheet on mobile, side panel on
  desktop), both with labelled close buttons.
- `Toaster` / `toast` (sonner, styled with tokens).
- `Skeleton`, `EmptyState`, `ErrorState` (RFC 9457 `code` to localized copy,
  `trace_id` support code with copy button and inline live status).
