# Phase 2: Sign in and settings

**Backend spec to read** (`docs/Constellation_Civic_Backend_Spec_v1_1.md`): lines 123-130 (citizen sign in), 147-154 (sessions), 190-204 (rate limits), 782-874 (endpoints).
**Skills:** impeccable, only for a final UI pass.

Read `progress.md`.

## Sign in (`/signin`)
Screen: centred narrow column, large serif heading "Where should we reach you?", one line explaining that no password is needed, a phone field with a fixed +91 prefix and numeric keypad, one primary button "Send code". Then, in the same column: six digit code field, "Keep me signed in" checkbox, "Verify", a 30 second resend countdown, and "Change number".

Behaviour:
- `POST /v1/auth/citizen/otp/request` with `phone` (E.164) and `purpose`, then `/verify` with `challenge_id`, `code`, `keep_signed_in`, `device_id` (random, stored locally).
- Code expires in 5 minutes, 3 attempts. Support paste, `autocomplete="one-time-code"` and WebOTP where available.
- Never reveal whether a number is known. Reject a role other than `citizen`.
- On 401 anywhere, keep unsent text, sign in again and resume. Idle timeout is 30 minutes.
- Sign in can be asked for in the middle of another action and must return to it.

## Settings (`/settings`)
Screen: heading "Settings", then white grouped cards, each with a sentence case section title and rows divided by hairlines.
1. Account: phone number, read only, shown only if `/v1/auth/me` returns it.
2. Language: segmented control EN, मराठी, हिन्दी.
3. Messages: one switch "Keep complaint details out of messages" (`PATCH /v1/me/preferences`). Note that sensitive complaints always stay private.
4. Accessibility (stored on this device): Larger text, Switch scanning, Spoken replies, Reduce effects.
5. Signed in devices: list and revoke (`GET`, `DELETE /v1/auth/sessions`).
6. Your data: request access, correction or deletion (`POST /v1/me/data_requests`) with a confirmation step.
7. Link to conversation history, and "Sign out" (`POST /v1/auth/logout`, then clear caches and session storage).

Changes apply immediately with a small "Saved" confirmation. There is no Save button.

There are no name, ward, district, SMS, WhatsApp or email fields. The backend does not have them.

## Accessibility tools built here
- Larger text: about 25 percent bigger, layout intact.
- Switch scanning: a highlight moves through actions every 1.7 s (adjustable); Space or Enter selects.

## Acceptance
- [ ] Sign in, expiry, wrong code, lockout, rate limit (429 with countdown) tested
- [ ] Session token never stored in JavaScript
- [ ] Switch scanning can complete sign in
