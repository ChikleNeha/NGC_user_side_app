# Product

<!-- impeccable:product-schema 1 -->

> Captured from the explicit brief in `AGENTS.md` and `docs/phases/PHASE_1_foundations.md` (approved by the project owner). Facts marked **(assumed)** are inferences not yet confirmed by the owner.

## Platform

web

## Stack

React + TypeScript (strict) + Vite, Tailwind CSS, restyled shadcn/ui, `lucide-react`, `motion`, React Router, TanStack Query, Zustand, react-hook-form + Zod, react-i18next, Vitest, Testing Library, MSW, Playwright. Chosen by the project brief.

## Users

Citizens of a district in Maharashtra who need to report a civic problem. They use low-end phones, slow networks, may have limited reading ability or motor difficulties, and read English, Marathi or Hindi. Staff and administrators are a separate app and are not users of this app.

## Product Purpose

A voice-first, mobile-first web app where a citizen reports a problem by speaking or typing, confirms what was understood, and then tracks the complaint. Success means a citizen on a low-end phone can file and follow up in their own language with as little reading and typing as possible.

## Positioning

The filing path is a spoken or typed conversation with a confirmation step before anything is filed, in three languages, on devices and networks that heavier civic portals leave behind.

## Operating Context

Used on mid-range and low-end phones on slow or intermittent networks, sometimes in noisy or outdoor places; also used on desktop browsers. The citizen app is separate from the staff/admin app and must not build staff features. A backend serves `/v1`; one parent domain hosts frontend and backend in deployment.

## Capabilities and Constraints

- Languages: English (`en`), Marathi (`mr`), Hindi (`hi`); Marathi and Hindi copy needs native review.
- Complaint reference numbers (`GRV-...`) are never shown, except inside a collapsed "Show reference number" on the complaint detail page.
- No complaint text, transcripts, replies or phone numbers in `localStorage` or IndexedDB. No analytics. No `dangerouslySetInnerHTML`.
- Do not change or invent backend endpoints, fields, statuses or data. Errors follow RFC 9457 problem details with `code` and `trace_id`; state-changing POSTs carry `Idempotency-Key`; cookie auth uses `X-CSRF-Token` on unsafe methods.
- Performance targets: LCP under 2.5 s, INP under 200 ms, CLS under 0.1, initial JS under 180 KB gzip.
- (assumed) First-visit language choice may be kept in `localStorage`; it is not restricted data.
- (assumed) No district selector, notification bell or help icon appears in the shell.
- Language preference for signed-in users lives in `/v1/me/preferences`; its fields are not yet verified.
- Open: hosting and domain names, district display name, native copy reviewer, Sarvam voice choice.

## Brand Commitments

- Name: "Constellation Civic", shown as a simple text wordmark. No State Emblem of India.
- Visual world: calm civic paper. Warm white page, deep ink serif type, one living element (the voice sphere). Pastel coral, lilac and sky come from the sphere and appear sparingly elsewhere. Light theme only.
- Typography: `'Newsreader', 'Noto Serif Devanagari', Georgia, serif` everywhere, self-hosted with `@fontsource`; Devanagari loads only when needed, with no synthetic bold or italic and no clipped matras.
- Motion explains a change; only transform and opacity; no ambient motion except the sphere.
- Tone: plain, calm, honest; no filler copy, no hype, no decorative emoji.

## Evidence on Hand

- `docs/Constellation_Civic_Backend_Spec_v1_1.md` (production backend spec), `docs/schema.sql`, `docs/mock.html`.
- No `/v1/openapi.json` or running backend is in the repo, so API types are hand-written from the spec and marked temporary. No real complaint data, testimonials or production credentials exist; do not fabricate them.

## Product Principles

1. Voice and low literacy first: every screen must be usable with little reading or typing.
2. Calm and honest: show only what is known, say plainly when something fails, never invent data.
3. One civic paper world: restrained surfaces, with colour saved for meaning and the voice sphere.
4. Respect low-end devices: light pages, little JavaScript, 320 px first, works on slow networks.
5. Accessible by default: WCAG 2.2 AA, 48 px targets, keyboard use, status never by colour alone.

## Accessibility & Inclusion

WCAG 2.2 AA. Touch targets at least 48 px. Visible focus and keyboard use. Correct `lang`. Status is never conveyed by colour alone. Respects `prefers-reduced-motion`. Minimum text size 15 px. No horizontal scroll from 320 px to 1920 px. Devanagari gets extra line height and never clips matras. Text animates by word, never by character.
