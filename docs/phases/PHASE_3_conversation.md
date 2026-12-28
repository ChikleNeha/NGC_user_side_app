# Phase 3: Assistant conversation and filing (typed only)

**Backend spec to read** (`docs/Constellation_Civic_Backend_Spec_v1_1.md`): lines 292-319 (intents), 486-497 (conversation states), 782-874 (endpoints), 1263-1398 (examples).
**Skills:** impeccable, only for a final UI pass.

Read `progress.md`. Voice comes in phases 4 and 5.

Filing happens only through `POST /v1/assistant/messages`. Do not use the intake endpoints.

## Flow
1. A signed out person can type the first message. Keep it in memory and `sessionStorage`, ask them to sign in, then send it automatically.
2. Show their message, the `reply`, and up to 3 `suggested_replies` as buttons.
3. While `draft` is present, show "What we have so far": the description and `missing_required` in plain words.
4. `pending_confirmation`: show the confirmation card.
5. After confirm, show the receipt.
6. `handed_off`: say that a person will reply. "Talk to a person" is always available and sends that request as a message.
7. Safety or crisis replies are shown in full, immediately, never collapsed.

Do not invent progress steps such as "finding the department". Show a thinking state only.

## What it looks like
- Home before any message: centred large serif line "Tell us what happened", a placeholder circle where the sphere will go, and a composer pinned at the bottom: a rounded pill with a text field "Type your complaint" and a send button (a mic joins it in phase 4).
- Conversation: single column, max 640 px. The person's words are right aligned on a very pale tint; assistant replies are plain serif text on the page, no avatar.
- Confirmation card: white card with the server's `summary` exactly as sent, then three buttons stacked: "Read it to me" (hidden until phase 4), "Looks right" (primary), "Change something".
- Receipt: a check mark, "Your complaint is filed", the promises as a short list with due dates and pending/kept/broken, one line on what happens next, buttons "Track this complaint" and "Add a photo" (works in phase 6; hide until then). No complaint number.

No attach or camera button in the composer: the message endpoint has no attachment field.

## Rules
- "Looks right" calls `POST /v1/assistant/confirmations/{id}` with `confirm`; "Change something" calls it with `cancel`, then focuses the input. Confirmations expire after 10 minutes. Text like "yes" never executes anything on the client.
- The receipt reads promises from `GET /v1/complaints/{public_id}`.
- In assistant text, replace each `GRV-...` number with a chip naming the complaint (category and date from cache) or "your complaint".
- Message limit 4000 characters; 20 per minute, 300 per day. Disable send while in flight.
- Use JSON replies. Add the event stream only when its format is confirmed.

## Acceptance
- [ ] A complaint can be filed by typing, in all three languages
- [ ] Signed out first message survives sign in
- [ ] Expired confirmation, 429, 503 and offline handled without losing text
