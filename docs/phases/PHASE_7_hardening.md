# Phase 7: Hardening and release

**Backend spec to read** (`docs/Constellation_Civic_Backend_Spec_v1_1.md`): lines 205-221 (protection, hardening), 1049-1065 (performance).
**Skills:** impeccable, design-taste-frontend, emil-design-eng.

Read `progress.md`. Add no features.

## Do
1. Security headers: CSP (scripts self; connect self and API; media self and blob:), HSTS, nosniff, `Referrer-Policy: no-referrer`, `frame-ancestors 'none'`, microphone for self only. No public source maps. Dependency and secret scan.
2. Privacy check: storage, logs and any error monitoring contain no text, phone numbers, URL parameters or complaint numbers. Caches cleared on sign out. Mock backend absent from the build.
3. Accessibility: axe plus a manual pass with keyboard, screen reader, 200 percent zoom, larger text, switch scanning, in all three languages.
4. Performance: measure against the targets on a throttled mid to low Android profile with Slow 4G; add Lighthouse CI budgets. Report measured numbers only.
5. Resilience: offline, slow network, 401, 404, 409, 429, 503, denied mic, no speech support, TTS failure.
6. Test on a real low end Android phone, iPhone Safari, desktop Chrome, Edge, Safari, Firefox. List what you could not test.
7. Run `impeccable` audit and polish, taste-skill anti-slop check, emil-design-eng review.
8. README: setup, env, deployment on a parent domain shared with the backend (`CORS_ORIGINS`, `COOKIE_DOMAIN`), known limits.

## Acceptance
- [ ] No critical accessibility or security finding
- [ ] Performance results recorded in progress.md
- [ ] All unverified API assumptions resolved or listed for the owner
