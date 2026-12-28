# Constellation Civic Citizen App

Voice-first, mobile-first web app where a citizen of a district in Maharashtra reports a problem by speaking or typing, confirms it, and tracks it.

**Languages:** English, Marathi, Hindi.

**Users:** People with low-end phones, slow networks, limited reading ability or motor difficulties.

## Stack

- React + TypeScript (strict) + Vite
- Tailwind CSS (tokens as CSS variables)
- shadcn/ui restyled
- `lucide-react` icons
- Framer Motion (package `motion`, import `motion/react`)
- TanStack Query
- Zustand
- react-hook-form + Zod
- react-i18next
- Vitest, Testing Library, MSW, Playwright

## Design

Calm civic paper: warm white page, deep ink serif type, one living element (the voice sphere). Pastel coral, lilac and sky come from the sphere and appear sparingly elsewhere. Pastel-only hero actions; never white text on pastel.

- **Radius:** inputs 8px, cards 14px, chips and mic fully round
- **One soft shadow** only for floating elements
- **Typography:** `'Newsreader', 'Noto Serif Devanagari', Georgia, serif`, weights 400 and 600
- **Motion:** transform/opacity only; 150-250ms UI; respect `prefers-reduced-motion`
- **WCAG 2.2 AA**, keyboard use, visible focus, correct `lang`

**Tokens** (CSS variables):

| Token       | Value       | Use               |
| ----------- | ----------- | ----------------- |
| `--paper`   | `#FAF9F7`   | Page              |
| `--surface` | `#FFFFFF`   | Cards, inputs     |
| `--ink`     | `#23283D`   | Text, primary btn |
| `--muted`   | `#5C6173`   | Secondary text    |
| `--line`    | `#E5E3DF`   | Borders, dividers |
| `--link`    | `#34479A`   | Links, focus ring |
| `--coral`   | `#F4A094`   | Sphere accent     |
| `--lilac`   | `#C3B1E6`   | Sphere accent     |
| `--sky`     | `#A9D4F5`   | Sphere accent     |

## Setup

```bash
# Install dependencies
npm install

# Copy .env.example and adjust
cp .env.example .env
# Edit .env with your values (see below)

# Start development server
npm run dev

# Build for production
npm run build
```

### Environment variables

Create `.env` (based on `.env.example`):

| Variable                | Required | Description                           | Example                      |
| ----------------------- | -------- | ------------------------------------- | ---------------------------- |
| `VITE_API_BASE_URL`     | yes      | Backend API origin                    | `http://localhost:8000`      |
| `VITE_TTS_PROVIDER`     | yes      | `dev` or `prod`                       | `dev`                        |
| `VITE_USE_MOCKS`        | yes      | `true` (dev only) / `false` (prod)    | `false`                      |
| `SARVAM_API_KEY`        | server-only | SARVAM TTS API key (never `VITE_*` ) | —                            |
| `SARVAM_TTS_MODEL`      | server-only | e.g. `bulbul:v3`                      | —                            |
| `SARVAM_TTS_SPEAKER`    | server-only | e.g. `priya`                          | —                            |
| `TTS_DAILY_CHAR_CAP`    | server-only | daily character limit                 | —                            |
| `APP_ORIGIN`            | server-origin | Parent domain origin for cookies     | —                            |
| `CORS_ORIGINS`          | server-origin | Comma-separated list of allowed CORS origins | —                        |
| `COOKIE_DOMAIN`         | server-origin | Cookie domain for shared parent domain | —                            |

**Important:** `scripts/env.mjs` rejects `VITE_*` secrets at build time. All Sarvam / server-only variables must be accessed server-side only.

### Development

- `npm run dev`: Vite at `:5173`, MSW mocks on, dev TTS via `POST /api/tts`
- `npm run build`: Produces dist, runs `scripts/check-dist.mjs` (180 KB gzip gate, no MSW, secret scan)
- `npm run test`: Vitest (283 tests)
- `npm run test:e2e`: Playwright (23 E2E tests)
- `npm run lint`: ESLint
- `npm run format:check`: Prettier check

### Production

The app is deployed on a parent domain shared with the backend. See the backend spec for:

- `CORS_ORIGINS`: List of allowed origins for the frontend
- `COOKIE_DOMAIN`: Domain for HttpOnly session cookies
- Backend handles: OTP verification, TTS proxy (`/api/tts`), complaint API

The frontend must not include any server-only secrets. The `check-dist.mjs` script gates the build on:
- Initial JS under 180 KB gzip
- No mock backend code in dist
- No server-only secrets (SARVAM_) leaked into client bundle

## Known limits

- **Initial JS:** 166.4 KB gzip (budget: 180 KB) — monitored by `scripts/check-dist.mjs`
- **Lighthouse CI budgets:** LCP < 2.5 s, INP < 200 ms, CLS < 0.1 on throttled (4x CPU, Slow 4G) mid-to-low Android profile
- **Security headers:** CSP, HSTS, nosniff, Referrer-Policy, frame-ancestors set on the production web server (not embedded in the build)
- **Mock backend:** Development-only MSW; stripped from dist via `stripMockWorkerFromBuild` plugin
- **Supported browsers:** Desktop Chrome, Edge, Safari, Firefox; iPhone Safari; low-end Android (Chromium 4x CPU throttling)
- **Three languages:** English (en), Marathi (mr), Hindi (hi) — Marathi/Hindi copy needs native review
- **Feature flags:** `VITE_FEATURE_UPLOADS`, `VITE_FEATURE_HISTORY`, `VITE_FEATURE_FEEDBACK` all off by default
- **No GRV numbers:** Complaint reference number never shown as `GRV-...` except in collapsed "Show reference number" on the detail page

## Acceptance criteria (Phase 7)

- [ ] No critical accessibility or security finding
- [ ] Performance results recorded in progress.md
- [ ] All unverified API assumptions resolved or listed for the owner