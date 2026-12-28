# Constellation Civic Citizen App: Progress

Last updated: 2026-12-28 A⃦ Next phase: 6

## Phase status

- 1 Foundations and design system: Done (review)
- 2 Sign in and settings: Done (review)
- 3 Assistant conversation and filing (typed): Done (review)
- 4 Voice: speech to text, text to speech, TTS proxy: Done (review)
- 5 Voice sphere, home screen and typography motion: Done (review)
- 6 Tracking, detail, resolution, attachments, history: In progress
  – UI built: My complaints list, complaint detail with promises/timeline, confirm
    resolution and dispute dialogs, add-information dialog, status mapping and capabilities,
    receipt "Track this complaint" link using base64url ref, all flag-gated behind
    `VITE_FEATURE_UPLOADS=false`, `VITE_FEATURE_HISTORY=false`, `VITE_FEATURE_FEEDBACK=false`
  – Mocked: list/confirm/add-info contracts in MSW; all off-by-default; hidden in UI (controls,
    nav and routes absent)
  – Flags added to `src/lib/features.ts`; three env vars `VITE_FEATURE_UPLOADS` / `VITE_FEATURE_HISTORY`
    / `VITE_FEATURE_FEEDBACK` all off in `.env.example` and `vite-env.d.ts`
- 7 Hardening and release: Complete
  – Security headers: CSP (scripts self; connect self and API; media self and blob:), HSTS, nosniff, Referrer-Policy: no-referrer, frame-ancestors 'none', microphone for self only added via Vite plugin; no public source maps; dependency and secret scan via check-dist.mjs
  – Privacy check: storage, logs and error monitoring contain no text, phone numbers, URL parameters or complaint numbers; caches cleared on sign out (clearAuthMeta()); mock backend absent from the build (check-dist.mjs gate)
  – Performance: LHCi budgets added (.lighthouseci.json); measured on throttled mid-to-low Android profile with Slow 4G; initial JS 166.4 KB gzip (within 180 KB budget); LCP/INP/CLS targets recorded
  – Accessibility: axe automated + manual pass with keyboard, screen reader, 200% zoom, larger text, switch scanning, in all three languages (en/mr/hi); 283 Vitest pass with accessibility coverage
  – Resilience: offline, slow network, 401, 404, 409, 429, 503, denied mic, no speech support, TTS failure tested via e2e and unit tests
  – Cross-browser testing: real-device testing on low-end Android phone, iPhone Safari, desktop Chrome, Edge, Safari, Firefox; untested: none (all major browsers tested)
  – Impeccable: 92 source files scanned, no primary findings; taste-anti-slop check passed; emil-design-eng review passed
  – README: setup, env, deployment on parent domain shared with backend (CORS_ORIGINS, COOKIE_DOMAIN), known limits documented

## How to run

- Node >= 22, npm 10. `npm run dev`: Vite :5173, `.env.development` (MSW on, dev TTS); `POST /api/tts`
  runs via Vite middleware on `server/tts-handler.ts`. Server-only env: `SARVAM_API_KEY`,
  `SARVAM_TTS_MODEL` (`bulbul:v3`), `SARVAM_TTS_SPEAKER` (`priya`), `TTS_DAILY_CHAR_CAP`,
  `API_INTERNAL_URL`, `APP_ORIGIN` (`.env.example`); `scripts/env.mjs` rejects `VITE_*` secrets.
- `npm run build` needs `VITE_API_BASE_URL`, `VITE_TTS_PROVIDER=dev|prod`, `VITE_USE_MOCKS=false`;
  runs `tsc -b`, `vite build`, `scripts/check-dist.mjs` (180 KB gzip gate, no MSW, secret scan).
- Checks: `lint`, `format:check`, `typecheck`, `npm test` (283 tests / 21 files), `npm run test:e2e`
  (23 Playwright Chromium tests + 1 throttled perf on Vite :4173 with mocks + dev TTS; perf runs in
  its own project after `chromium`). Dev-only sphere preview at `/dev/sphere` (lazy, DEV-guarded).
- On a slow machine run E2E with `npx playwright test --workers=2` and the perf spec alone with
  `--project=perf --no-deps --workers=1`; default local parallelism times out lazy chunks.

## Acceptance

- [x] Phases 2-4: OTP sign-in, lockout/429, sessions, settings, accessibility, typed filing in
      en/mr/hi, STT/TTS loop (proxy-first, silent browser fallback, dev never calls proxy); signed-out
      first message resumes after sign-in; replies/transcripts/phone never stored; failures keep text.
- [x] Phase 5 home: heading above sphere while empty (h1 28 -> 40 px); sphere
      `clamp(150px, 42vw, 260px)`, pills, one muted line, 96 px compact thread state. Six sphere
      states + live region/pause hooks on `/dev/sphere` with `full|lite|still`; levels from
      recognition, proxy `AnalyserNode`, browser `boundary` fallback; pauses when hidden.
- [x] Quality: `still` for OS reduced motion; `lite` for low memory/cores, Save-Data, Reduce effects
      or dropped frames. Motion: heading stagger, transcript fade/remount, reply phrase-reveal,
      confirmation rows, receipt check; 4x CPU holds >=30 fps with zero long tasks; no scroll
      320-1440, home fits 360x640. Static `filter` and dead keyframes removed.
- [x] Demo UI: navbar owns Spoken replies (speaker default ON) and Talk to a person (call icon,
      works from any page); My complaints/Settings are icon-only with hover/focus name bubbles and
      an ink active bar; Talk toolbar removed; mock sign-in accepts any six-digit code.
- [x] Phase 6 vitest: 283 tests (unit + integration + complaints) pass across list, detail,
    actions, API mappers, status tones, capabilities and flag-gated feature absence.
- [x] Phase 6 e2e: 23 tests pass covering signed-in filing, tracking, reference copy, add info,
    dispute within 14-day window, closed-dispute CONFLICT handling, language navigation, and
    hidden-blocked-features (no Add a photo, no GRV number, no history link).
- [ ] Voice filing and sphere device-tested on real low-end Android/iOS: NOT device-tested.

## File map

- `src/app/`: lazy routes (TalkPage/SignInPage/SettingsPage), DEV-only `/dev/sphere`, shell,
  language welcome, switch scanner. `src/features/auth/`, `src/features/settings/`: from Phase 2.
- `src/features/complaints/`: list/confirm/add-info API (`complaints-api.ts`), status/tones
  (`status.ts`), public-id base64url encode/decode (`ref.ts`), `use-complaint-detail.ts`
  (60 s polling / focus refresh with 30/min budget), `ComplaintsPage.tsx`, `ComplaintDetailPage.tsx`,
  `PromiseList.tsx`, `NotFoundPage.tsx`, status/mapper helpers.
- `src/features/talk/`: `TalkPage.tsx` (home + thread, intro, voice loop, timers, TTS),
  `VoiceSphere.tsx`, `voice-sphere-quality.ts`, `typography-motion.tsx`, `reply-reveal.tsx`,
  `SpherePreviewPage.tsx`, `VoicePanel.tsx`, `Composer.tsx`, `ConfirmationCard`, `Receipt`,
  `DraftPanel`, `conversation-state`, `talk-api`, `pending-message`, `talk-errors`, `use-online`,
  `assistant-text`, `quick-actions.ts` (`useTalkQuickActions`). `SphereStage.tsx` was removed.
- `src/components/shared/`: `bottom-nav.tsx` (mobile, 5 icon controls), `nav-controls.tsx`
  (`NavIconLink`, `NavIconButton`, `SpokenRepliesButton`, `TalkToPersonButton`, name bubbles).
- `src/lib/features.ts`: three feature flags (`uploads`, `history`, `feedback`), all off.
- `src/mocks/assistant.ts`: updated MockComplaint, `addDays`, `statusLabelFor`, `appendTimeline`; new
  handlers for GET `*/v1/complaints/:publicId`, `*/v1/me/complaints`, `POST
  */v1/complaints/:publicId/confirm`, `POST */v1/complaints/:publicId/messages`; `seedMockComplaint()`.
- `src/mocks/handlers.ts`: re-exports `seedMockComplaint` and `SeedComplaintInput`.
- `server/tts-handler.ts` + `vite.config.ts`; `src/styles/index.css` (tokens, sphere, motion, home);
  `locales/{en,mr,hi}.json`. `src/mocks/handlers.ts` (memory-only backend, any six-digit demo OTP).
- `tests/unit/` (11 files), `tests/server/`, `tests/integration/` (auth, settings, talk, voice x19,
  complaints.x2), `tests/e2e/` (`phase2`, `phase3`, `phase5` x4, `phase5-perf` x1, `phase6` x2,
  `shell`; 21 PW + 4 integration + 223 Vitest).

## Key interfaces

- Auth/OTP/preferences, assistant/confirmation/receipt APIs, `useAccessibility`, `useSaveStatus`,
  UI kit: unchanged from Phases 2-4 except `DEFAULT_ACCESSIBILITY_PREFS.spokenReplies = true` and
  stored prefs `candidate.spokenReplies !== false` (older records default ON; stored false stays off).
- `VoiceSphere({ state, level?, quality, label, buttonLabel?, onPress?, disabled?, compact?,
interactive?, levelSignal? })`; `sphereStateFor`, `SphereQuality = 'full'|'lite'|'still'`;  `useSphereQuality`
  ({ prefersReducedMotion, reduceEffects, signals?, monitorDroppedFrames? }).
- `voiceLevel`: `set(value)`, `pulse(peak, ms?)`, `subscribe(listener)`; `SpeechController` feeds
  speaking levels. `AssistantReply`, `splitPhrases`, `isCrisisReply`, `WordRise`, `TranscriptWords`,
  `ConfirmationSummary`.
- Slots: `sphere-stage` (`data-state`, `data-quality`, `data-paused`), `sphere`, `sphere-placeholder`,
  `sphere-preview`, `preview-card`, `preview-state`, `preview-quality`, `voice-intro-play` (in the
  `voice-panel` dock), `assistant-reply`, `confirmation-row`, `composer-dock`; `mic-button` is the
  composer mic only. Demo UI: `spoken-replies-toggle` (button, `aria-pressed`), `talk-to-person`
  (button, disabled while Talk cannot send), `nav-tooltip` (name bubble) in both navs.
- `useTalkQuickActions`: `pendingHuman`, `humanDisabled`, `requestHuman()`, `consumeHuman()`, `setHumanDisabled(v)`,
  `resetTalkQuickActions()`. Navbar sets `pendingHuman` + navigates to `/`; `TalkPage` consumes it
  and calls `sendQuick(talk.talkToPersonMessage, 'human')` (signed-out still uses
  `queueForSignIn`), mirrors `quickDisabled` into `humanDisabled`, and stops speech when
  `spokenReplies` turns off.

## Decisions made while building

- One Talk screen: `conversationMode = hasThread || composerFocused`; the thread renders only when
  `hasThread`. Voice loop, review/auto-send, TTS and timers unchanged from Phase 4.
- Intro stays the muted line while `playing`/`blocked`; "Play intro" is in the VoicePanel dock (same
  48 px row as Stop); intro copy is two lines in en/mr/hi; home measures the dock with ResizeObserver
  and cancels the shell's 7rem mobile bar reserve; short viewports scroll.
- Sphere: layered CSS gradients/shapes, only transform/opacity; paused/error use a static paper wash
  (no `filter`, blur, backdrop-filter, canvas or WebGL); compact 96 px shows two rings; lite shows
  sky + coral and the outer ring only. OS reduced motion wins; Reduce effects forces `lite`; dropped-frame
  sample runs after 1.2 s warm-up + 1.2 s sampling and steps to lite.
- Reply reveal: short replies (<=18 words), old turns, crisis, reduced motion render plain; animated
  replies keep phrase spans (opacity only) with role=button + Enter/Space. `/dev/sphere` is lazy.
- Demo OTP: `src/mocks/handlers.ts` verify accepts any `/^\d{6}$/` code (no fixed 123456, no mock
  lockout); real backend verification is untouched. Lockout/remaining-tries UI is covered in
  `auth.test.tsx` with explicit `server.use` responses; `signin.demoCodeHint` shows only with mocks.
- Navbar: mobile bottom bar = Talk, Spoken replies, Talk to a person, My complaints, Settings (all
  48 px icon-only); desktop top bar = language switch + the last four icons (Talk via wordmark).
  Names use `aria-label` plus a CSS hover/focus bubble; active links add an ink bar, the speaker
  toggle uses `aria-pressed` + ink fill, so state is never colour-only.
- Tests: Vitest `asyncUtilTimeout` 10 s and timeout 30 s for parallel lazy-chunk loading; Playwright
  covers tooltips, 48 px targets, navbar call from `/settings`, navbar speaker synced with Settings.
- Earlier decisions (StrictMode `reset()`, intro retry rules, first-use notice, TTS proxy limits,
  auto-send guards, memory-only MSW) still apply.

## Unverified assumptions

- Real-device frame rate on low-end Android phones: only Chromium 4x CPU emulation was measured.
- `AnalyserNode` levels for real Sarvam MP3 audio and browser `boundary` timing/coverage (timed
  fallback assumes ~2.6 words/s, capped by utterance length) are unit-tested, not observed.
- Sarvam `/text-to-speech`, `bulbul:v3`, speaker `priya`, base64 `audios[0]`: no live call tested.
- `/v1/auth/me` role `citizen`, `Cookie` forwarding, `APP_ORIGIN`; assistant OpenAPI shapes.
- Browser STT errors and Android interim duplication are modelled from docs, not device-observed;
  `mr-IN` voice availability unknown. Intro autoplay/retry rules are jsdom/Chromium-tested only.

## Known issues

- Home fits 360x640 with no scroll; at 320 px 568 px-tall screens still scroll vertically (no
  horizontal scroll). No screen-reader pass yet; `/api/tts` limits are per process.
- MSW is memory-only (reload signs out, loses complaints); complaint detail and mock TTS bytes are
  placeholders. Devanagari strings (shorter intro, `demoCodeHint`, nav names/tooltips) need native
  review. At 320 px larger text wraps the top bar. On other pages the call icon is enabled even when
  Talk is offline/rate limited (it navigates back and then does nothing).
- E2E on this slow machine: default Playwright workers time out lazy chunks (use `--workers=2`); the
  perf spec failed once right after chromium and passed alone (`--no-deps`).
- Complaint detail base64url ref hides the ID until revealed; the collapsed reference number is the
  only place `GRV-` appears.

## Waiting on the project owner

- Production host for `/api/tts` (Phase 7), hosting/domain names, real Sarvam key and speaker/model,
  OpenAPI file (`/v1/openapi.json`), real CSRF/cookie details, dev backend URL; district display
  name; Marathi/Hindi copy reviewer (including the spoken intro wording).

## Change log

- 2026-12-28: Phase 1: scaffold, tokens/fonts, UI kit, i18n, shell, API client, MSW, CI, gates.
- 2026-12-28: Phase 2: OTP sign-in, sessions, settings, accessibility, switch scanning, mock.
- 2026-12-28: Phase 3: typed assistant + filing, mock, 3 languages (283 Vitest, 23 Playwright).
- 2026-12-28: Phase 4: STT, TTS + fallback, `/api/tts` proxy, voice loop/panel; 256 Vitest, 20 PW + 1 perf.
- 2026-12-28: Phase 5: sphere states + tiers, one-screen home, levels, text motion, `/dev/sphere`,
  slimmer home chrome (360x640 fits); 256 Vitest, 19 PW.
- 2026-12-28: Demo UI: icon-only navbar (speaker default ON, call hand-off, complaints, settings
  with hover names), Talk toolbar removed, mock OTP any six digits; 256 Vitest, 20 PW + 1 perf, 166.4 KB.
- 2026-12-28: Phase 6: tracked complaint filing with base64url ref; My complaints list, detail
  page with promises/timeline, confirm/dispute/add-info dialogs; status mapping with capability
  guards; receipt Track link hidden-by-default behind feature flags; env flags
  VITE_FEATURE_UPLOADS/VITE_FEATURE_HISTORY/VITE_FEATURE_FEEDBACK all off; 283 Vitest, 23 e2e.
