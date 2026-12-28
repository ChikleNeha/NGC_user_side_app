# Phase 1: Foundations and design system

**Backend spec to read** (`docs/Constellation_Civic_Backend_Spec_v1_1.md`): lines 213-221 (API hardening), 772-781 (conventions).
**Skills:** impeccable (design context setup).

Read `progress.md`.

## Build
1. Vite + React + TypeScript project with ESLint (jsx-a11y), Prettier, Vitest, Playwright, CI.
2. The design skills are already installed globally. Do not install them again.
3. Folders: `src/app`, `src/features/{auth,talk,complaints,history,settings}`, `src/components/{ui,shared,voice-sphere}`, `src/lib/{api,speech,i18n,device}`, `src/styles`, `api/`, `tests/`.
4. Tokens, fonts (load Devanagari only when needed), type scale.
5. Base components: button, input, chip, card, status chip, dialog/sheet, toast, skeleton, empty state, error state.
6. i18n for en, mr, hi with `Intl` dates and relative time in Asia/Kolkata.
7. Routes: `/`, `/signin`, `/complaints`, `/c/:ref`, `/history`, `/settings`, and a 404. Error boundary per route. Placeholder pages.
8. API client: types generated from `/v1/openapi.json` if available, otherwise written from the backend spec and marked as temporary. `credentials: "include"`, `X-CSRF-Token` on unsafe methods, `Idempotency-Key` on state changing POSTs (same key on retry), `Accept-Language`, 10 s timeout (30 s for assistant), at most 2 retries for reads, RFC 9457 errors mapped by `code` to localized messages, "Copy support code" with `trace_id`.
9. MSW mock backend for development only. It must not ship in production.
10. Env: `VITE_API_BASE_URL`, `VITE_TTS_PROVIDER` (dev or prod), `VITE_USE_MOCKS`. `.env.example`, build fails on invalid values.

## What it looks like
App shell.
- Mobile: top bar with the wordmark on the left and a language switch (मराठी, हिन्दी, EN) on the right. Bottom bar with three items: Talk, My complaints, Settings (icon and label).
- Desktop: one top bar: wordmark, language switch, then My complaints and Settings on the right. No bottom bar.
- Page background is plain paper with a hairline under the top bar.
- First visit only: a simple screen with three large language buttons, pre-highlighted from the browser language. Store the choice.

There is no district selector, notification bell or help icon.

## Acceptance
- [ ] Runs in three languages with correct fonts
- [ ] Shell works at 320, 360, 768, 1440 px
- [ ] API client tests cover CSRF, idempotency, errors, timeout
- [ ] CI passes, including a bundle size check
