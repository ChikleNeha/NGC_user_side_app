# Phase 6: Tracking, detail, resolution, attachments, history

**Backend spec to read** (`docs/Constellation_Civic_Backend_Spec_v1_1.md`): lines 532-684 (tool outputs), 685-724 (edge cases), 782-874 (endpoints). In `docs/schema.sql`, search for `status_transitions` and read only that block.
**Skills:** impeccable, only for a final UI pass.

Read `progress.md`.

## My complaints (`/complaints`)
Looks like: large serif heading "My complaints" with a primary button "Report a problem" (beside it on desktop, below on mobile), a row of filter pills All, Open, Closed (selected pill is solid ink), then a stack of white rounded cards. Each card: category as the title, a status pill at the top right, filed date and "updated 2 days ago" below in muted text. The whole card is tappable.

Data: `GET /v1/me/complaints` (`category_label`, `status_label`, `filed_at`, `last_update_at`), filters `open`, `closed`, `all`, "Load more" with the cursor.
The list is only guaranteed to return `status_label`, not a status key. If a `status` key is present, colour the pill from the table below; otherwise use a neutral pill. Never work out the status from localized text.
Empty state: one line and the "Report a problem" button.

No search, counts, description, tags, photos or progress tracker on cards.

## Detail (`/c/:ref`, where ref = base64url of public_id; cosmetic, not security)
Looks like: back link, category as a serif heading with the status pill beside it. Desktop (1024 px up) has two white cards: left "Details", right "Progress". Mobile stacks them, with any action first.
- Details rows: department, filed, last update, expected by (`sla_due_at`), assigned or not. Below, "Our promises": text, due date, pending/kept/broken. At the bottom, a collapsed "Show reference number" with copy.
- Progress: vertical timeline, newest at top, a dot per entry joined by a thin line, latest dot filled; each entry has `label` and time (up to 10).
- Sealed (`sealed: true`): a lock note; show only what is returned.

Data: `GET /v1/complaints/{public_id}`. Refetch on focus and every 60 s while visible; under 30 lookups a minute.

No complaint text, photo, officer name, ward or rating. The API does not return or accept them.

## Status mapping (keys from schema.sql; words come from `status_label`)
| Key | Colour | Extra |
| --- | --- | --- |
| submitted, triaged | info | |
| flagged_for_review | info | a person is reviewing it |
| assigned, in_progress, reopened, escalated | warn | |
| awaiting_info | warn | show "Add information" first |
| resolved_pending_confirmation | warn | show "Is it fixed?" first |
| closed | success | "Still not fixed?" |
| rejected | neutral | no actions |
| draft or unknown | neutral | no actions, never crash |

## Actions
- "Is it fixed?": buttons "Yes, it is fixed" (hero gradient) and "No, it is not" (outlined), optional comment (500). `POST /v1/complaints/{public_id}/confirm` with `fixed`, `comment`. If the reply says `escalated`, say so.
- "Still not fixed?" on closed: allowed 14 days. The close date is not returned, so guide by `last_update_at` and handle `CONFLICT`.
- "Add information" on open complaints: note (1500) and files. `POST /v1/complaints/{public_id}/messages`.
- Files: `POST /v1/uploads`; png, jpg, pdf; 10 MB; 10 per hour; compress images to 1600 px; preview, progress, retry. Files cannot be listed back, so say "Added to your complaint" and show no gallery.
- Enable "Add a photo" and "Track this complaint" on the phase 3 receipt.
- Transition check: a citizen may only move `awaiting_info` to `in_progress`, `resolved_pending_confirmation` to `closed` or `reopened`, and `closed` to `reopened`.

## History (`/history`)
Simple list of past conversations; open a masked transcript; delete with confirmation. Thumbs and optional comment on assistant replies (`POST /v1/assistant/feedback`).

## Acceptance
- [ ] Every status in the table renders
- [ ] End to end: file, track, confirm, dispute, add information with a file
- [ ] No GRV number visible or spoken outside the collapsed reference
