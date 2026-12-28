# Constellation Civic Backend: Production Specification

Version 1.1 | December 26, 2026 | Scope: backend API only, no user interface

## 0. Purpose and how to use this document

This is the single source of truth for building the Constellation Civic backend. It is written to be given directly to a developer or an AI coding assistant as the build brief.

Rules for the builder:

1. Build exactly what is specified. Items marked Decision are closed. Items marked Open in Section 20 need an answer before that part is built: stop and ask.
2. Do not invent endpoints, tables, tools or behaviours that are not written here. If something is missing, ask.
3. Use plain code wherever a rule is enough. Use an LLM or a tool only where it adds value (Section 6 says where).
4. MUST means mandatory. SHOULD means the default, deviate only with a written reason. MAY means optional.
5. Build in the phases of Section 19. Each phase ends with tests passing and its exit criteria met.
6. The security and safety requirements (Sections 5 and 10) are non negotiable. No feature may weaken them.

## 1. Product and scope

Constellation Civic is an AI assisted grievance redressal platform for a college or a district office. First deployment: a district in Maharashtra. Languages: Marathi (mr), Hindi (hi), English (en).

This repository is the backend only: one deployed API used by two separate client applications that are built in other projects.

- Citizen app: users with role citizen.
- Staff app: users with role officer or admin.

Backend responsibilities: authentication and authorization, the complaint lifecycle (a state machine), a conversational assistant for citizens and for staff, grouping of similar complaints into clusters, retrieval over complaints and policy content, notifications, audit, administration, observability.

Out of scope: any user interface; speech to text and text to speech (clients handle them, the backend accepts text only); running an SMS gateway or mail server (adapters only); payments; OCR of scanned files; mobile push; multi institution tenancy.

Product promises that MUST hold in code, not only in prompts:

- P1. A sensitive complaint is never closed by an agent or by the system.
- P2. Agents assist. Humans decide consequential actions.
- P3. No silent drops. Every citizen keeps their own complaint ID even when complaints are grouped.
- P4. Sealed identities and sealed text stay sealed unless an audited reveal happens.
- P5. Every state change and every agent action is audited.
- P6. Every tool call is validated, authorized and bounded in time and size.
- P7. When the LLM or any dependency fails, the system degrades safely and never loses a complaint.

## 2. Decisions record

| ID | Decision | Reason |
| --- | --- | --- |
| D1 | Python 3.12, FastAPI, API only | Team stack, strong typing, OpenAPI for free |
| D2 | PostgreSQL 16 or newer with pgvector and pg\_trgm. Redis 7 is allowed | Postgres is the source of truth. Redis is for queues, rate limits and caches and is disposable |
| D3 | Single tenant per deployment (one institution). Roles: citizen, officer, admin, plus an internal service identity | Simplest strong isolation. A second institution means a second deployment, or a later migration that adds institution\_id |
| D4 | LangGraph for multi step agent workflows with a Postgres checkpointer. Plain Python services for deterministic work | Pause and resume for human decisions, inspectable graphs |
| D5 | NVIDIA NIM is the primary LLM provider, OpenRouter the first fallback, Ollama (llama3.2) the last backup, all behind one provider interface. Model names come from configuration | Cost control and resilience |
| D6 | Langfuse for LLM traces (text masked). OpenTelemetry and Prometheus for infrastructure | Required observability |
| D7 | Celery with Redis as broker for background jobs. Postgres outbox for reliability | Mature retries, scheduling and routing |
| D8 | Opaque revocable session tokens. Citizens sign in with a mobile number and a one time code. Staff sign in with a work email and a one time code, by invitation only | No passwords, instant revocation |
| D9 | Sealed or sensitive original text is never sent to an LLM unmasked and never appears in prompts, caches or traces | Privacy |
| D10 | RAG is used only where Section 6.5 says so | Cost, latency and accuracy |
| D11 | Supported languages: en, mr, hi | Scope |
| D12 | Text only. No audio in the API | Clients handle speech |
| D13 | S3 compatible object storage (MinIO locally) for uploaded documents and evidence | Portable |
| D14 | REST JSON under /v1 with OpenAPI 3.1. Server sent events for streamed assistant replies | Simple for both apps |
| D15 | IDs are ULID strings. Timestamps are timestamptz in UTC | Sortable, safe |

## 3. Technology stack and tools

| Area | Tool | Purpose |
| --- | --- | --- |
| Runtime | Python 3.12, FastAPI, Uvicorn behind Gunicorn | API server |
| Models and config | Pydantic v2, pydantic-settings | Strict validation, typed configuration |
| HTTP client | httpx (async, explicit timeouts) | Calls to providers and webhooks |
| Logging | structlog (JSON), orjson | Structured logs with trace\_id |
| Database | PostgreSQL 16, pgvector (HNSW, cosine), pg\_trgm, built in full text search | Data, vectors, lexical search |
| ORM and migrations | SQLAlchemy 2 async with asyncpg, Alembic | Queries and versioned schema |
| Connection pooling | PgBouncer (transaction mode) | Many API replicas, few DB connections |
| Cache and queue | Redis 7, Celery 5, Celery beat | Jobs, schedules, rate limits, caches |
| Orchestration | LangGraph with langgraph-checkpoint-postgres | Agent graphs with durable state |
| LLM access | openai SDK (NIM and OpenRouter are OpenAI compatible) and Ollama HTTP API, wrapped by our LLMProvider interface | NIM primary, two fallbacks |
| Resilience | tenacity (retries), a circuit breaker module, asyncio semaphores | Bounded failure |
| Schemas | jsonschema, Pydantic models generated to JSON Schema | Tool contracts |
| Parsing | pypdf and pdfminer.six, python-docx, selectolax or trafilatura, markdown-it-py | Document ingestion |
| Language detection | Unicode script check first, lingua-language-detector as fallback | Route by language |
| Reranking | LLMReranker (fast model). Optional CrossEncoderReranker (sentence-transformers) | Precision when needed |
| Security | cryptography (AES-GCM, HMAC), python-multipart | Field encryption, hashing, uploads |
| Scanning | pip-audit, bandit, Semgrep, Trivy, gitleaks, optional ClamAV | Supply chain and code security |
| Observability | langfuse SDK, OpenTelemetry (FastAPI, SQLAlchemy, Redis, Celery, httpx), prometheus-client, Grafana, Sentry optional | Traces, metrics, errors |
| Testing | pytest, pytest-asyncio, httpx AsyncClient, testcontainers, hypothesis, schemathesis, respx, freezegun, factory-boy | Unit to contract tests |
| Load testing | k6 (primary), Locust optional | Scalability evidence |
| DevOps | Docker (multi stage, non root), docker compose, GitHub Actions, ruff, mypy (strict), pre-commit, uv for lockfiles, Makefile | Build and delivery |
| Local helpers | MinIO (S3), Mailpit (email), Langfuse (cloud or self hosted), Ollama | Development parity and last backup |
| Integrations | SMS adapter, email adapter, n8n webhooks | Notifications and automation |

## 4. Architecture

```
Clients: Citizen app, Staff app (separate projects)
        |  HTTPS
Edge: reverse proxy / CDN / WAF (TLS, request size limit, coarse rate limit)
        |
API service (stateless, N replicas)  ----  Redis (rate limits, caches, broker)
  |        |                                   |
  |        +---- Postgres (+pgvector) <--- Workers (Celery, several queues)
  |                    ^                       |  agent graphs, indexing, notifications
  |                    |                       +--> NIM, OpenRouter, Ollama, SMS, email, n8n
  +--> Object storage (documents, evidence)
  +--> Langfuse and OpenTelemetry collector (traces and metrics)
Scheduler (Celery beat, one instance with a lock)
```

Principles:

- Request path and agent path are separate. A request does validation, a database write and an outbox write, then returns. Slow work (agent graphs, clustering, embeddings, notifications) runs in workers. Submitting a complaint MUST succeed even if the LLM is down.
- Postgres is the source of truth. Redis is disposable: losing it must not lose data. Anything that must survive is written to Postgres first (the outbox) and a sweeper re enqueues it.
- The API is stateless. No user state in process memory.
- Queues: critical (OTP, crisis alerts), default (agent runs), indexing, notifications, low (reports, cleanup). Each has its own worker pool and concurrency limit.
- Environments: local, staging, production. Same images, different configuration.
- The assistant endpoint streams at most 25 seconds. Longer work continues in the background and the client polls or listens to the event stream.

## 5. Security, authentication and authorization

### 5.1 Identities

- Citizen: identified by a verified mobile number. No password, no profile required.
- Officer and admin: invited staff identified by a work email.
- Service: internal worker identity using a signed internal token, used only inside the deployment.

### 5.2 Citizen sign in (mobile number and one time code)

- Request: phone in E.164 form, purpose (file, track, signin). The response is identical whether or not the number is known, so numbers cannot be enumerated.
- Code: 6 digits from a secure random generator. Stored only as an HMAC with a server secret. Valid 5 minutes, single use, maximum 3 verify attempts per challenge.
- Limits: resend cooldown 30 seconds, 5 challenges per hour per number, 20 per hour per IP, 10 per hour per device id. A global daily OTP budget with an alert (protects against SMS pumping fraud). Block premium or unexpected country prefixes by configuration.
- A citizen record is created on first successful verification (only the number is required).
- A fixed test code is allowed only when ENV is not production and OTP\_TEST\_MODE is true. Startup MUST fail if OTP\_TEST\_MODE is true in production.

### 5.3 Staff sign in (work email and one time code, invitation only)

- Staff cannot sign up. An admin invites an email with a role and department. The invite is a single use token (24 hours, stored hashed). The email domain MUST be in the STAFF\_EMAIL\_DOMAINS allowlist.
- Sign in uses an emailed 6 digit code valid 10 minutes, with the same attempt limits as citizens.
- Staff sessions: idle timeout 20 minutes, absolute 10 hours.

### 5.4 Who can become an admin (strict)

1. The first admin is created only by an operator running a command line tool with database access. No API call can create the first admin.
2. Afterwards only an existing admin can invite or promote, never the user themselves.
3. Granting the admin role requires approval by a second admin when more than one admin exists (dual control).
4. Sensitive admin actions require step up authentication within the last 10 minutes: a fresh emailed code. These are: role changes, staff deactivation, autonomy dial changes, Category Master edits, bulk ingest, approving a sealed identity reveal.
5. The last remaining admin cannot be demoted or deactivated. This is enforced in code and by a database constraint.
6. Every role change is audited and an email goes to all admins.
7. TOTP for admins MAY be added later.

### 5.5 Sessions

- Token: 256 bit random, opaque. Only its SHA 256 hash is stored in the sessions table. A short lived Redis copy speeds lookups. Revocation is immediate.
- Delivery: cookie cc\_session (HttpOnly, Secure, SameSite Lax, parent domain) or an Authorization Bearer header for non browser clients.
- Cookie auth MUST require a CSRF header (X-CSRF-Token, double submit) on every unsafe method. CORS allows exact configured origins only, never a wildcard.
- Citizen sessions: idle 30 minutes, absolute 12 hours. If the citizen chooses keep me signed in: idle 14 days, absolute 30 days, bound to a device id.
- Rotate the session on privilege change and step up. Logout revokes. A citizen can list and revoke their other sessions.

### 5.6 Permission matrix

| Action | Citizen | Officer | Admin | Service |
| --- | --- | --- | --- | --- |
| File a complaint, use the assistant for own complaints | yes | no | no | no |
| Read own complaints and timeline | yes | no | no | no |
| Confirm or dispute a resolution on own complaint | yes | no | no | no |
| Read complaints in own department | no | yes | yes | yes |
| Read all complaints | no | no | yes | yes |
| See sealed text or identity | no | only through reveal flow | only through reveal flow | no |
| Transition status (guard table) | confirm only | yes, within department | yes | agent steps only |
| Cluster actions (send, escalate, merge, split) | no | yes, within department | yes | no |
| Review queue decisions | no | yes, within department | yes | no |
| Send a reply to a citizen | no | yes | yes | no |
| Staff assistant (summaries, drafts, similar cases) | no | yes | yes | no |
| Autonomy dial changes | no | no | yes with step up | no |
| Category Master, departments, knowledge documents | read | read | write with step up | no |
| Invite or change staff | no | no | yes with step up and dual control for admin | no |
| Audit log read and verify | no | own actions only | yes | no |
| Run agent graphs, scheduler, webhooks | no | no | no | yes |

### 5.7 Resource rules

- A citizen can only access complaints where citizen\_id matches their id, or where a helper relationship was recorded with consent.
- Officers are limited to their department ids. Admins see all.
- Filters MUST be applied inside the SQL query. Never fetch then filter in memory.
- Defense in depth SHOULD include PostgreSQL row level security using per transaction settings (app.user\_id, app.role, app.department\_ids).
- Return 404, not 403, when a resource exists but the caller may not know about it.

### 5.8 Sealed complaints and reveal

- Sensitive categories (Category Master flag) and identity hiding flags create sealed complaints. Officers see the pattern, counts and a masked summary, never the text or identity.
- Reveal requires: an officer or admin with can\_reveal\_sealed, a written reason of at least 5 characters, and an audit entry. Identity reveal (handle to person) additionally needs a second approver.
- A reveal grant lasts 15 minutes, then the text is hidden again. Sealed text MUST NOT pass through any LLM, cache or trace.

### 5.9 Rate limits (Redis, per key, sliding window)

| Route group | Limit | Key |
| --- | --- | --- |
| OTP request | as in 5.2 | number, IP, device |
| OTP verify | 10 per 10 minutes | challenge, IP |
| Assistant messages (citizen) | 20 per minute, 300 per day | session |
| Assistant messages (staff) | 60 per minute | session |
| Complaint submit | 5 per hour | citizen |
| Public tracking by number | 30 per 10 minutes | IP |
| General authenticated reads | 300 per minute | session |
| Uploads | 10 per hour | session |

Responses carry RateLimit headers and 429 with Retry-After. If Redis is unavailable, auth routes MUST fail closed. Other routes fail open with a small in process limiter.

### 5.10 Data protection

- TLS 1.2 or newer everywhere. Database and object storage encrypted at rest.
- Field level encryption (AES 256 GCM, envelope keys, key id stored with each value, rotation supported) for: phone, email, original complaint text.
- Phone lookup uses an HMAC hash with a server pepper. Last 4 digits stored separately for display.
- Masking pipeline (pure function, heavily tested): removes phone numbers, emails, 12 digit identity numbers, PAN like patterns, bank and UPI identifiers, and addresses it can detect, replacing them with typed placeholders. Models, caches, embeddings and traces use only the masked text.
- Retention is configuration, defaults in Section 20. Citizens can request access, correction and deletion. Deletion anonymises the complaint while keeping the audit chain intact. Legal review of retention and consent wording is required before production.

### 5.11 API hardening

- Security headers on every response: HSTS, X-Content-Type-Options nosniff, Referrer-Policy no-referrer, Content-Security-Policy default-src none, Cache-Control no-store on authenticated routes.
- Pydantic models with extra=forbid on every request body. Maximum JSON body 64 KB. Assistant message maximum 4000 characters. Upload maximum 10 MB, type allowlist (pdf, docx, md, txt, html, csv, png, jpg), magic byte check, generated file names.
- SQL only through the ORM or bound parameters. No dynamic SQL.
- SSRF: outbound HTTP only to an allowlist of hosts. URL fetching by user input is disabled.
- Database roles: separate roles for the API, the worker, migrations and read only reporting, each with least privilege.
- Admin routes MAY be served on a separate listener or restricted network path.

### 5.12 LLM specific security

- All user text, retrieved documents and tool outputs are untrusted data. They are wrapped in labelled delimiters and never placed in the system or developer role.
- The model sees only the tools allowed for the caller role and the classified intent (least privilege). Tool arguments are revalidated by code. The model cannot confirm its own actions.
- Dangerous operations are not LLM tools at all: sealed reveal, role changes, autonomy changes, category edits, bulk ingest.
- Injection defense in layers: input heuristics, a fast classifier when the heuristic score is above a threshold, delimiting, output schema validation, a canary token in the system prompt to detect leakage, and tool permission checks that do not depend on the model.
- Responses are checked before sending: no system prompt text, no personal data not belonging to the caller, every complaint id and date must appear in tool results.
- Per user and global token budgets (Section 7). A red team test set runs in CI (Section 17).

### 5.13 Secrets and supply chain

Secrets only from environment variables or a secret manager, never in the repository (gitleaks in CI). Separate provider keys per environment with spending alerts. Dependencies pinned with hashes, scanned on every pull request, base images scanned. Signed images SHOULD be used.

### 5.14 Threat summary

| Threat | Mitigation |
| --- | --- |
| OTP pumping and SMS cost abuse | Per number, IP and device limits, global budget, alert, country allowlist |
| Account or complaint enumeration | Uniform responses, 404 on unauthorized, rate limits |
| Session theft | HttpOnly Secure cookies, hashed tokens, short idle time, revocation, CSRF header |
| Privilege escalation to admin | Invite only, dual control, step up, last admin guard, audit and alert |
| Cross user data access | Ownership checks in SQL, row level security, tests for every route |
| Prompt injection in complaints or documents | Section 5.12, masked text, least privilege tools, schema validation |
| Malicious document upload | Type and magic byte checks, size limit, optional virus scan, treated as untrusted when retrieved |
| Audit tampering | Append only table, hash chain, triggers, verification endpoint |
| Denial of service | Edge limits, per route limits, queues, backpressure, load shedding |
| Data leak through logs or traces | Masking before logging and tracing, no sealed text, retention limits |

## 6. Orchestration

### 6.1 Where code, tools and LLMs are used

The default is code. An LLM is used only where language understanding or generation is needed.

| Task | Approach |
| --- | --- |
| Authentication, authorization, validation, rate limits | Code only |
| PII masking, language detection, complaint number parsing | Code only |
| Intent classification | Rules first (complaint number pattern, keywords in en, mr, hi, yes or no to a pending confirmation), then the fast model |
| Slot extraction from free text | Fast model with a strict schema |
| Category and department routing | Category Master lookup in code. LLM only to pick between candidate categories when the text is ambiguous |
| SLA dates, risk scores, escalation timers | Code only |
| Duplicate detection and clustering | Embeddings and vector similarity in code with thresholds. LLM only to write the cluster summary |
| Status, tracking and list answers | Database lookup and a localized template. No LLM needed |
| Policy and FAQ answers | Hybrid retrieval then the standard model, with citations |
| Draft replies for officers | Standard model, always labelled as a draft |
| Crisis detection | Rules first, then a model to confirm. Either one triggers the crisis lane |
| Notifications | Localized templates, no LLM |

### 6.2 The assistant turn (online pipeline)

Endpoint: POST /v1/assistant/messages. Every turn passes these steps in order. Each step records a span in the trace.

1. Receive (code). Authenticate, apply rate limits, check the idempotency key, enforce size limits (message at most 4000 characters, not empty), load conversation state (Redis then Postgres), create a trace\_id. Reject early with a clear error.
2. Normalize and guard (code, fast model only if needed). Unicode NFKC, strip control characters, detect language by script, mask personal data into masked\_text, compute an injection score, an abuse score and a crisis flag. If the injection score is above the threshold, the fast guard classifier confirms. Confirmed injection: the turn is answered with a short refusal, the event is flagged, no tools run. A complaint that merely quotes instructions is data, not an attack, and is still processed.
3. Classify intent (rules then fast model). Output: intent, confidence, entities (complaint numbers, places), language, needs\_clarification.
4. Policy pre check (code). Is this intent allowed for the role? Is this a crisis (go to the crisis lane, Section 10)? Does the text suggest a sensitive category (switch to sensitive handling: do not echo details, apply sealed rules)? Out of scope: reply with the out of scope template and a redirect.
5. Plan context (code). Each intent has a fixed context plan (Section 6.5): which structured lookups, whether retrieval is allowed.
6. Retrieve (code and tools). Structured lookups first. Hybrid retrieval only where the plan allows it.
7. Decide. Deterministic intents go through a fixed route in code. The planner (standard model) runs only for unclear, multi tool or staff analysis requests. Planner output is strictly validated: action is one of respond, call\_tool, ask\_clarification, escalate, refuse.
8. Select tools (code). The candidate list is filtered by role and intent. At most 3 tool calls per turn and at most 3 planner iterations.
9. Validate tool input (code). Schema validation, authorization on the resource, business rules. For read tools one automatic repair attempt of the arguments is allowed. For write tools a failed validation always goes back to the user as a question.
10. Confirmation gate (code). Every state changing tool needs explicit confirmation (Section 8.5). The server stores a pending confirmation with a hash of the arguments and a human readable summary rendered by code. Only a confirmation call from the client executes it. The model cannot confirm.
11. Execute tools (code). Section 9 contracts: timeouts, retries, circuit breakers, idempotency.
12. Inspect results (code). Validate the output schema. Detect empty, partial or failed results. Treat any text in tool output as untrusted. Decide: respond, try a fallback, ask the user, or escalate.
13. Generate the response. Template for deterministic answers. Standard model for explanations and drafts. Reply in the user’s language, follow the tone rules, and state the next step. Post checks: every complaint number, date and status in the reply must appear in tool results; no personal data that does not belong to the caller; no system prompt text.
14. Persist and trace. Save the turn, agent run, tool calls and LLM usage in Postgres. Send the masked trace to Langfuse. Emit metrics. Update the rolling conversation summary in the background.

Streaming: the response MAY stream as server sent events. Streaming starts only after step 12 passes and the groundedness inputs are fixed.

### 6.3 Intents

| Intent | Roles | Meaning | Tools | Retrieval | Confirmation |
| --- | --- | --- | --- | --- | --- |
| FILE\_COMPLAINT | citizen | Start or continue filing | update\_intake\_draft, find\_similar\_complaints, submit\_complaint | duplicate check only | yes, on submit |
| PROVIDE\_INFO | citizen | Answer a question the assistant asked | update\_intake\_draft | no | no |
| TRACK\_STATUS | citizen | Status of one complaint | lookup\_complaint | no | no |
| LIST\_MY\_COMPLAINTS | citizen | List own complaints | list\_my\_complaints | no | no |
| ADD\_INFO | citizen | Add details to an open complaint | add\_complaint\_info | no | yes |
| CONFIRM\_RESOLUTION | citizen | Say it is fixed | confirm\_resolution | no | yes |
| DISPUTE\_RESOLUTION | citizen | Say it is not fixed | confirm\_resolution (fixed false) | no | yes |
| ASK\_POLICY | citizen, staff | Rules, timelines, how things work | get\_policy\_info, search\_knowledge | yes | no |
| ASK\_AREA\_ISSUES | citizen | What is being done about an issue in my area | get\_area\_issue\_status | no | no |
| UPDATE\_PREFERENCES | citizen | Language, message discretion | update\_preferences | no | yes |
| REQUEST\_HUMAN | citizen, staff | Wants a person | escalate\_to\_human | no | no |
| CRISIS | citizen | Safety or distress | escalate\_to\_human, crisis template | no | no |
| STAFF\_CASE\_SUMMARY | staff | Summarize a case | lookup\_complaint, summarize\_case | no | no |
| STAFF\_FIND\_SIMILAR | staff | Similar past cases | find\_similar\_complaints | yes | no |
| STAFF\_DRAFT\_REPLY | staff | Draft a reply | lookup\_complaint, draft\_reply | yes (policy clause) | no |
| STAFF\_CLUSTER\_SUMMARY | staff | Explain a cluster | get\_cluster\_summary | no | no |
| STAFF\_SEARCH | staff | Find complaints | search\_complaints | yes | no |
| STAFF\_CLUSTER\_ACTION | staff | Propose assign, escalate, merge | apply\_cluster\_action | no | yes |
| STAFF\_EXPLAIN\_DECISION | staff | Why did the system route or flag this | get\_decision\_trace | no | no |
| SMALLTALK | any | Greeting or thanks | none | no | no |
| OUT\_OF\_SCOPE | any | Not about grievances | none | no | no |
| UNCLEAR | any | Cannot tell | none | no | no |
| ABUSE | any | Hostile or spam | none | no | no |

### 6.4 Ambiguity policy

- Confidence at or above 0.80: proceed. Between 0.50 and 0.80: ask one clarifying question with at most 3 choices. Below 0.50: say what the assistant can help with and offer the choices.
- Ask one question at a time. After 2 unanswered clarifications, offer a human (escalate\_to\_human).
- Never guess when the next step writes data. Ask.
- Thresholds are configuration and are tuned with the evaluation set.

### 6.5 When hybrid retrieval and reranking are used

Retrieval is not the default. The context plan per intent decides.

| Case | Method |
| --- | --- |
| Policy or FAQ question | Hybrid retrieval over knowledge documents, rerank by the rule below, answer with citations |
| Similar complaints for staff | Hybrid retrieval over masked complaint text with metadata filters (department, category, locality, date). Rerank only if more than 20 candidates pass the filters |
| Duplicate check while filing | Dense similarity with metadata filters. Thresholds in code. No reranker, no LLM |
| Staff search of complaints | Structured filters first. Hybrid text search for the free text part |
| Status, tracking, list my complaints | Direct database lookup. No retrieval |
| Area issue status | Structured aggregation over clusters. No retrieval |
| Preferences, confirmations, smalltalk | None |

Retrieval algorithm:

1. Rewrite the query only if the conversation is multi turn and the query depends on earlier turns (fast model, otherwise skip).
2. Dense search: pgvector HNSW cosine, top 30. Lexical search: Postgres full text (config simple for mr and hi, english config for en) plus pg\_trgm for fuzzy matches, top 30. Apply access filters inside both queries.
3. Fuse with reciprocal rank fusion (k = 60). Keep the top 20.
4. Rerank only if at least one is true: the intent needs citations (ASK\_POLICY), the margin between fused rank 1 and rank 2 scores is below the configured gap, dense and lexical top 3 lists share no document, or the query is longer than 20 tokens. Reranker: LLMReranker (fast model, listwise, JSON output) by default. Optional CrossEncoderReranker if configured. Rerank has a 1500 ms budget. If exceeded, keep the fused order.
5. Keep the top 5 chunks. If the best score is below the evidence floor, the assistant says it could not find an answer and offers a human. It does not guess.
6. Every chunk carries source id, document version and index\_version. The index\_version is part of all cache keys.

### 6.6 Graphs

LangGraph is used for flows that pause, loop or fan out. The checkpointer is Postgres. thread\_id is the complaint id or conversation id. Maximum 25 steps per run.

- assistant\_turn: the online pipeline above.
- case\_intelligence (async, after submit): guard, understand, policy gate, duplicate and cluster assignment, precedent retrieval, risk scoring, routing, autonomy check, action, notify. The policy gate is code and runs before any LLM decision is acted on. Branches: crisis lane, human review (interrupt until a person decides), ask citizen one question (loop back), clear (parallel checks then join).
- officer\_copilot (on demand): summary, similar cases, policy clause, draft reply. Output is always labelled AI generated.
- closure\_qa: verifier checks that something changed and that every point was answered, then waits for citizen confirmation or timeout. Dispute reopens.
- watchtower: scheduled plain Celery tasks (SLA risk, promise checks, escalation, autonomy statistics, index reconciliation). No LLM unless writing summaries.

### 6.7 Escalation rules

Escalate to a person (create a review item or crisis alert, tell the user what happens next) when any of these is true: the complaint is sensitive; a crisis signal fired; classifier confidence is below 0.6 twice in a row; a required tool failed after retries; the user asks for a person; the request conflicts with policy and the user insists; abusive or legal threat content; the verifier finds no evidence of resolution; an officer override is pending. The assistant MUST never leave a user without a stated next step.

## 7. Model routing, cost control and caching

### 7.1 Provider interface

All LLM access goes through LLMProvider. No provider SDK type may appear outside its adapter.

- generate(request) returns a normalized response. stream(request) yields chunks. embed(texts, task\_type, dimensions) returns vectors. count\_tokens(request).
- Request fields: route, system, messages, response\_schema, tools, temperature, max\_output\_tokens, timeout\_ms, cache\_prefix\_id, metadata (trace ids, masked).
- Capability flags per adapter: structured\_output, tool\_calling, streaming, context\_caching, max\_context\_tokens.
- Normalized errors: RateLimited, Timeout, ContentBlocked, InvalidRequest, Unavailable, QuotaExhausted.
- Adapters: NimProvider, OpenRouterProvider, OllamaProvider and FakeProvider (deterministic, for tests and load tests). A shared contract test suite MUST pass for every adapter. Each adapter validates structured output in code and does not rely on the provider to enforce it.
- Provider and model per route come from configuration (llm\_routes.yaml and environment). Changing the provider requires no code change in the orchestration.

### 7.2 Routes

Model ids come from the environment. The ids below are starting choices, checked on December 26, 2026. NIM retires models often, so verify them against the catalog before building.

| Tier | NIM model (starting choice) |
| --- | --- |
| fast (MODEL\_FAST) | nvidia/nemotron-3.5-lightning-30b-a3b |
| standard (MODEL\_STANDARD) | nvidia/nemotron-3.5-super-vl-120b-a12b |
| deep (MODEL\_DEEP) | nvidia/nemotron-3-ultra-550b-a55b |
| embedding (MODEL\_EMBED) | nvidia/nemotron-3-embed-1b, 2048 dimensions, lists Marathi and Hindi |

| Route | Used for | Tier | Max input | Max output | Temp | Timeout |
| --- | --- | --- | --- | --- | --- | --- |
| intent | Intent, entities, crisis, abuse and injection flags | fast | 2000 | 150 | 0 | 3 s |
| guard\_classifier | Second check, only when heuristics score high | fast | 1000 | 100 | 0 | 3 s |
| slot\_extraction | Complaint fields from text | fast | 3000 | 300 | 0 | 4 s |
| understand | One call after submit: category candidates, urgency, sensitive and crisis flags, short summary | fast | 3000 | 400 | 0 | 6 s |
| verifier | Does the resolution answer each point? | fast | 3000 | 200 | 0 | 6 s |
| rerank | Listwise rerank | fast | 6000 | 200 | 0 | 4 s |
| planner | Multi tool planning | standard | 8000 | 500 | 0 | 8 s |
| respond\_citizen | Generated answers to citizens (streamed) | standard | 6000 | 500 | 0.3 | 12 s |
| respond\_staff | Replies to staff | standard | 12000 | 900 | 0.3 | 15 s |
| draft\_reply | Officer reply drafts | standard | 6000 | 400 | 0.3 | 15 s |
| summarize\_cluster | Cluster and case summaries | standard | 12000 | 400 | 0.2 | 20 s |
| deep\_review | Hard cases | deep | 16000 | 1000 | 0.1 | 30 s |
| embed | Embeddings | embedding | n/a | n/a | n/a | 10 s |

Turn model reasoning off for fast routes, and check that the output token limits still hold where it is on. Timeouts are targets until measured. Marathi and Hindi quality of every chat model MUST be tested with the evaluation set before release.

### 7.3 Routing and fallback policy

- Cheapest option first: code, template, fast, standard, deep.
- Move up a tier only when output fails validation after one repair, confidence is below threshold, several tools are needed or the context is long. understand escalates to standard when confidence is low.
- deep\_review is only for contradictory evidence, policy conflicts, a failed standard attempt on an escalation case or an explicit officer request.
- Provider order per route: NIM, then OpenRouter, then Ollama, then degraded mode (Section 15.3).
- Fall back on timeout, 429, 5xx, a retired model or exhausted quota. Do not fall back on an invalid request. A circuit breaker per provider and model skips a failing one. The route timeout covers all attempts together.
- Ollama llama3.2 is a small model that officially supports English and Hindi but not Marathi. Use it only for intent and slot extraction in English and Hindi. Marathi goes to rules and human review. It needs a host with enough memory.
- Embeddings have no fallback to another model. If NIM embeddings fail, use lexical search and queue the embedding.
- OpenRouter requests MUST set zero data retention routing. Free model variants MUST NOT receive real complaint data. Sensitive complaints never go to a free endpoint.

### 7.4 Budgets and cost accounting

- Every LLM and embedding call writes a row to llm\_usage: trace\_id, route, model, input tokens, output tokens, cached tokens, latency, estimated cost, cache status, outcome.
- Per user daily token budget (citizen default 60000, staff default 400000, configurable). Per request maximum total tokens by route.
- A global daily spend cap with three modes: normal, economy (force fast and standard only, shorter outputs, relaxed semantic cache threshold), essential (templates, rules and human review only). Switch at configurable percentages of the cap, with alerts at 50, 80 and 100 percent.
- Dashboards: cost per intent, cost per conversation, tokens by route, cache hit rates.

### 7.5 Caching layers

| Layer | What | Rules |
| --- | --- | --- |
| Prompt caching | Static prefix: system prompt, policy digest, tool specs | Keep the prefix first and unchanged. Use provider caching only where the adapter reports support, and never assume a saving. No user data in the prefix |
| Exact response cache (Redis) | Deterministic, non personalized model calls | Key: hash of route, prompt\_version, normalized input, scope. TTL 1 hour |
| Semantic cache (pgvector table with a Redis exact front) | Final answers to non personalized policy and FAQ questions only | Scope key: language, role, index\_version, prompt\_version. Match when cosine similarity is at least 0.93 (configurable) and the numbers and ids in the query are identical. Store answer, citations, source document ids and versions. TTL 24 hours. Invalidate when any cited document version changes. Never cache anything with a complaint id, personal data, sensitive content or staff case queries. Measure hit rate and a sampled wrong hit rate. Admin purge endpoint |
| Embedding cache | Vector per content hash, model and dimension | Unchanged text is never embedded twice |
| Retrieval cache (Redis) | Retrieval results | Key: query hash, filters, role scope, index\_version. TTL 5 minutes |
| Reference data cache | Category Master, departments, tool specs | In memory with a version check, TTL 60 seconds |
| HTTP caching | Reference endpoints | ETag and Cache-Control private |

### 7.6 LLM call budget per complaint

| Stage | Calls | Tier |
| --- | --- | --- |
| Filing by chat (1 intent, 2 slot extraction) | 3 | fast |
| Understand, after submit | 1 | fast |
| Cluster summary, only if it joins a cluster | 0 to 1 | standard |
| Closure verifier | 1 | fast |
| Officer asks for a summary and a draft | 0 to 2 | standard |

Typical total: 5 to 8. Hard cap: 12 per complaint for automatic calls, after which the case goes to human review. Embedding calls are counted separately (normally 1). llm\_usage MUST record complaint\_id so the real number can be measured.

## 8. Context design, memory and state

### 8.1 Memory layers

| Layer | Where | Lifetime | Notes |
| --- | --- | --- | --- |
| Request context | Process memory | One request | Never persisted |
| Conversation state | conversations and conversation\_turns tables, hot copy in Redis | 90 days (configurable) | Masked text only |
| Conversation summary | Same row | With the conversation | Rolling, written by the fast model every 6 turns, masked. Sensitive content is summarized as the category name only |
| Intake draft | intake\_sessions | Until submit or expiry (24 hours) | Slots in Section 8.6 |
| Entity pointers | Derived at query time from the database | Per turn | Complaint ids are looked up, never remembered by the model |
| Preferences | citizens table | Until changed | Language and message discretion only |
| Workflow state | complaints.status and LangGraph checkpoints in Postgres | Permanent and audited | Source of truth for the case |
| Knowledge | Search indexes | Versioned | Section 11 |

Rules: the LLM has no hidden memory. Anything the assistant knows comes from a named store above. Memory writes are done by code, never by the model. No free text personal facts are stored as memory. User data is never used to train or tune a model. A user can request deletion of their conversations.

### 8.2 Context assembly

One module, the context builder, creates every prompt. No other code concatenates prompt text. Fixed order, each with a token budget:

1. System prompt (static, versioned): 600 to 900 tokens.
2. Role and policy digest (static): up to 400.
3. Tool specs, filtered by role and intent: up to 1200.
4. Conversation summary: up to 300.
5. Last 6 turns (masked): up to 1200.
6. Structured facts from tools and the database (compact JSON): up to 800.
7. Retrieved evidence, top 5 chunks, each with a source id, inside untrusted delimiters: up to 1500.
8. The current user message (masked), inside untrusted delimiters.

Truncation order: drop oldest turns first, then lowest ranked chunks. Never drop the system prompt, the tool specs or the current message. If it still does not fit, escalate the tier or ask the user to shorten.

Language: system prompts are in English. The model is told to reply in the user’s language. Deterministic replies come from a message catalog with en, mr and hi versions, reviewed by native speakers.

### 8.3 Prompt management

Prompts are files in the repository (prompts/name/version.md). Every LLM call records prompt\_version. A prompt change goes through a pull request and the evaluation suite. Langfuse prompt management MAY mirror them.

### 8.4 Conversation states

open, awaiting\_clarification, awaiting\_confirmation, handed\_off, closed. A confirmation expires after 10 minutes. A conversation idle for 24 hours closes. A handed off conversation accepts citizen messages and shows them to staff but the assistant stays silent except for acknowledgements.

### 8.5 Pending confirmations

Fields: confirmation\_id, conversation\_id, user\_id, tool\_name, args\_hash, args (stored encrypted), summary\_text (rendered by code in the user’s language), expires\_at, status (pending, confirmed, cancelled, expired). Executing requires the confirmation\_id, the same user and a matching args\_hash. Single use.

### 8.6 Intake slots

Required: description. Derived by code: category, department. Asked if missing: taluka and locality. Optional: when it started, evidence attachments, who else is affected. Contact details are collected at submit time. Ask one question at a time. After 3 follow up questions, offer to submit with what exists. A citizen may always submit without optional fields.

## 9. Tools: framework and catalog

### 9.1 Framework rules

Every tool is a registered ToolSpec in code: name, version, description (shown to the model), input model, output model, permissions, side effects, confirmation mode, timeout, retry policy, rate limit, cache policy. The model sees only name, description and input schema of the tools allowed for the caller role and intent.

Execution wrapper, in this order, for every call:

1. Authorize: role, scope, ownership or department on the resource.
2. Validate input with a strict model (extra fields forbidden). Reject anything else.
3. Check the confirmation requirement and the idempotency key (writes).
4. Apply the per tool rate limit.
5. Check the circuit breaker for the tool and its dependency.
6. Run with a timeout that never exceeds the remaining turn budget (25 s total per turn).
7. Retry according to the policy.
8. Validate the output model. Cut output sent to the model to at most 16 KB. Redact fields the role may not see.
9. Write a tool\_calls row and a trace span (arguments and results masked).

Result envelope. Success: ok true, data (the output model), meta (duration\_ms, cache hit or miss, truncated, source\_ids), trace\_id. Failure: ok false, error (code, message, retryable, retry\_after\_ms, details), trace\_id. The message is safe to show to a person. Details are for logs only.

Error codes: VALIDATION\_ERROR (not retryable), UNAUTHENTICATED, FORBIDDEN (mapped to NOT\_FOUND when existence must not leak), NOT\_FOUND, CONFLICT (state changed, not retryable), POLICY\_BLOCKED (a product promise forbids it, not retryable), CONFIRMATION\_REQUIRED, RATE\_LIMITED (retryable after retry\_after\_ms), TOOL\_TIMEOUT (retryable for idempotent tools), UPSTREAM\_UNAVAILABLE (retryable), CIRCUIT\_OPEN (retryable later), INTERNAL (not retryable).

Default policies (overridden per tool):

- Reads: timeout 2 s (database), 3 s (search). Up to 2 retries on retryable codes, backoff 200 ms times 2 to the n with full jitter, respect retry\_after\_ms.
- Writes: no automatic retry unless an idempotency key is present, then up to 2 retries. Timeout 5 s.
- Circuit breaker: open after 5 failures in 30 s, half open after 20 s, close after 2 successes.
- At most 3 tool calls per assistant turn. Tools in one turn run in parallel only if they are all reads.
- Every write tool needs a confirmation (Section 8.5) when called from the assistant. Idempotency key equals the confirmation\_id.

How the assistant reacts to a failed tool: retryable and time remains, retry per policy; still failing, use the documented fallback; if none, say plainly what could not be done, state what will happen next, and offer a person. It never invents data to fill the gap.

Shared types: PublicId is a string matching GRV followed by a dash and 5 to 8 digits. Language is en, mr or hi. Timestamps are ISO 8601 UTC.

### 9.2 Catalog

**lookup\_complaint** (read)

- Description: Get the current status, timeline and promises of one complaint by its number.
- Input: public\_id (PublicId, required).
- Output: public\_id, status, status\_label (localized), category\_label, department\_name, filed\_at, last\_update\_at, sla\_due\_at, assigned (boolean), promises (list of kind, text, due\_at, status), timeline (up to 10 items of at and label), sealed (boolean). For sealed complaints: no text, no handle, generic category label only.
- Permissions: citizen who owns it, officer in its department, admin.
- Timeout 2 s. Retries 2. Rate limit 30 per minute per user. No cache (status must be fresh).
- Errors: NOT\_FOUND (also when not allowed), VALIDATION\_ERROR, TOOL\_TIMEOUT, UPSTREAM\_UNAVAILABLE.

**list\_my\_complaints** (read, citizen)

- Description: List the caller’s own complaints, newest first.
- Input: status\_filter (open, closed, all; default all), limit (1 to 20, default 10), cursor (optional).
- Output: items (public\_id, status\_label, category\_label, filed\_at, last\_update\_at), next\_cursor.
- Permissions: citizen, own records only. Timeout 2 s. Retries 2. Rate limit 20 per minute.
- Errors: VALIDATION\_ERROR, TOOL\_TIMEOUT, UPSTREAM\_UNAVAILABLE.

**search\_complaints** (read, staff)

- Description: Find complaints by filters and free text.
- Input: query (string, up to 300 characters, optional), department\_id, category\_id, status (list), taluka, locality, date\_from, date\_to, cluster\_id, limit (1 to 25, default 10), cursor.
- Output: items (public\_id, status, category\_label, locality, filed\_at, masked\_snippet up to 200 characters, cluster\_id), next\_cursor, total\_estimate. Sealed complaints return counts only, no snippet.
- Permissions: officer limited to own departments, admin all. Filters applied in SQL. Hybrid search per Section 6.5.
- Timeout 3 s. Retries 2. Rate limit 30 per minute. Cache: retrieval cache 5 minutes.
- Errors: VALIDATION\_ERROR, FORBIDDEN (department outside scope), TOOL\_TIMEOUT, UPSTREAM\_UNAVAILABLE.

**get\_policy\_info** (read, code only)

- Description: Return the official rules for a category: department, deadline in days, whether it is sensitive, whether auto resolution is allowed.
- Input: category\_id or category\_name (one required), language (optional).
- Output: category\_id, label, department\_name, sla\_days, sensitive, identity\_hiding, auto\_resolution\_allowed, priority. Source is the Category Master table.
- Permissions: any authenticated user (sensitivity flag shown to staff only). Timeout 1 s. Retries 1. Cache: reference data cache.
- Errors: NOT\_FOUND, VALIDATION\_ERROR.

**search\_knowledge** (read)

- Description: Search policy documents and FAQs and return passages with sources.
- Input: query (string, 3 to 500 characters), language (optional), doc\_types (optional list: policy, faq, sop), top\_k (1 to 8, default 5).
- Output: passages (text up to 1200 characters, source\_id, document\_title, section\_path, document\_version, score), used\_rerank (boolean), index\_version, evidence\_sufficient (boolean).
- Permissions: citizen sees documents marked public. Staff also see staff documents. ACL applied inside the query.
- Timeout 3 s (rerank has its own 1.5 s budget). Retries 2. Rate limit 20 per minute. Cache: retrieval cache.
- Errors: VALIDATION\_ERROR, TOOL\_TIMEOUT, UPSTREAM\_UNAVAILABLE (fall back to lexical only and set used\_rerank false).

**find\_similar\_complaints** (read)

- Description: Find complaints similar to a given text or complaint.
- Input: complaint\_public\_id or text (one required, text up to 1500 characters), scope (duplicates\_open, precedents\_resolved), limit (1 to 10, default 5).
- Output: matches (public\_id, similarity 0 to 1, status, category\_label, locality, resolved\_in\_days when resolved, masked\_snippet). Duplicate matches include cluster\_id.
- Permissions: citizen only with scope duplicates\_open and only returns a boolean and the count (never other citizens’ content). Staff within department scope.
- Timeout 3 s. Retries 2. Rate limit 20 per minute. Duplicate threshold in code, no LLM.
- Errors: VALIDATION\_ERROR, FORBIDDEN, TOOL\_TIMEOUT, UPSTREAM\_UNAVAILABLE.

**update\_intake\_draft** (write, reversible, no confirmation)

- Description: Save or change fields of the complaint being filed.
- Input: session\_id, fields (any of description, taluka, locality, started\_on, affected\_count, attachment\_ids), source (user\_text or extracted).
- Output: draft (current fields), missing\_required (list), next\_question\_key (or null).
- Permissions: the citizen who owns the intake session. Timeout 2 s. Retries 2. Rate limit 60 per minute.
- Errors: NOT\_FOUND, CONFLICT (session already submitted), VALIDATION\_ERROR.

**submit\_complaint** (write, confirmation required)

- Description: File the complaint from the confirmed draft.
- Input: session\_id, contact (phone verified in session, optional email), discreet\_messages (boolean), filed\_for\_other (boolean), consent\_confirmed (boolean, required when filed\_for\_other).
- Output: public\_id, status, promises (list), notification\_queued (boolean). Starts the case\_intelligence graph asynchronously.
- Permissions: citizen with a verified session. Rate limit 5 per hour. Timeout 5 s. Retries only with the idempotency key. A second call with the same key returns the same result.
- Errors: CONFIRMATION\_REQUIRED, VALIDATION\_ERROR (description missing), CONFLICT (already submitted), RATE\_LIMITED, TOOL\_TIMEOUT. Submission MUST NOT depend on the LLM.

**add\_complaint\_info** (write, confirmation required)

- Description: Add a text note or attachment to an open complaint the caller owns.
- Input: public\_id, note (up to 1500 characters, optional), attachment\_ids (optional).
- Output: public\_id, status, event\_id. Moves awaiting\_info back to in\_progress when applicable.
- Permissions: owner only. Timeout 5 s. Retries with idempotency key.
- Errors: NOT\_FOUND, CONFLICT (complaint closed), VALIDATION\_ERROR.

**confirm\_resolution** (write, confirmation required)

- Description: Tell the system whether the problem was fixed.
- Input: public\_id, fixed (boolean), comment (up to 500 characters, optional).
- Output: public\_id, new\_status (closed or reopened), escalated (boolean).
- Permissions: owner, and only when the status is resolved\_pending\_confirmation (or closed within the reopen window of 14 days for fixed false).
- Timeout 5 s. Retries with idempotency key.
- Errors: CONFLICT (wrong status), NOT\_FOUND, POLICY\_BLOCKED.

**update\_preferences** (write, confirmation required)

- Description: Change language or whether messages hide complaint details.
- Input: language (en, mr, hi, optional), discreet\_messages (boolean, optional). At least one required.
- Output: language, discreet\_messages. For sensitive complaints discreet stays true regardless.
- Permissions: citizen, self only. Timeout 2 s.
- Errors: VALIDATION\_ERROR.

**get\_area\_issue\_status** (read, citizen, flag AREA\_STATUS\_ENABLED, default off)

- Description: Aggregated, anonymous status of non sensitive issues in a locality.
- Input: taluka, locality (optional), category\_id (optional).
- Output: issues (label, complaint\_count\_band (1 to 4, 5 to 20, over 20), status\_label, last\_update\_at). No individual complaints, no sensitive clusters, counts under 3 shown as fewer than 3.
- Permissions: any citizen. Timeout 3 s. Cache 5 minutes.
- Errors: NOT\_FOUND, VALIDATION\_ERROR.

**get\_cluster\_summary** (read, staff)

- Description: Summary of a group of similar complaints.
- Input: cluster\_id.
- Output: label, summary\_text (marked ai\_generated), member\_count, departments, risk\_level, first\_filed\_at, last\_filed\_at, sample\_public\_ids (up to 5), sensitive (boolean; if true no text, counts only).
- Permissions: officer in department, admin. Timeout 2 s. Cache: summaries come from the stored summary, refreshed when the cluster changes.
- Errors: NOT\_FOUND, FORBIDDEN.

**apply\_cluster\_action** (write, staff, confirmation required)

- Description: Send a cluster to a department, escalate it, merge it into another cluster or split a member out.
- Input: cluster\_id, action (assign, escalate, merge, split), department\_id (for assign), target\_cluster\_id (for merge), complaint\_public\_id (for split), note (up to 300 characters).
- Output: cluster\_id, affected\_count, audit\_event\_id. Every member keeps its own complaint id and gets its own timeline entry.
- Permissions: officer in department, admin. Merge across departments needs admin. Timeout 5 s. Retries with idempotency key.
- Errors: FORBIDDEN, CONFLICT (cluster changed), POLICY\_BLOCKED (sensitive cluster actions other than escalate need a human review item).

**summarize\_case** (read, staff, uses the standard model)

- Description: Write a short summary of one complaint and its history.
- Input: public\_id, language (optional).
- Output: summary\_text (marked ai\_generated, up to 600 characters), facts (the structured fields used), source\_ids. Sealed complaints return an error.
- Permissions: officer in department, admin. Timeout 15 s. Retries 1. Rate limit 20 per minute. Uses masked text only.
- Errors: POLICY\_BLOCKED (sealed), NOT\_FOUND, TOOL\_TIMEOUT. Fallback: return the structured facts without prose.

**draft\_reply** (read, staff, uses the standard model)

- Description: Draft a reply to the citizen for the officer to edit. It does not send anything.
- Input: public\_id, tone (formal or simple, default simple), language (default citizen preference), key\_points (list of up to 5 short strings, optional).
- Output: draft\_text (marked ai\_draft), policy\_citations (source\_ids), reading\_level\_note. Saved as an ai\_outputs row.
- Permissions: officer in department, admin. Timeout 15 s. Retries 1. Rate limit 20 per minute.
- Errors: POLICY\_BLOCKED (sealed or sensitive: only a generic template is returned), TOOL\_TIMEOUT.

**get\_decision\_trace** (read, staff)

- Description: Explain why the system routed, flagged or grouped a complaint.
- Input: public\_id.
- Output: steps (list of step name, rule or model route, result, at), policy\_rule\_ids, trace\_url (admin only). Personal text is masked.
- Permissions: officer in department, admin. Timeout 2 s.
- Errors: NOT\_FOUND, FORBIDDEN.

**escalate\_to\_human** (write, no confirmation, always allowed)

- Description: Hand the conversation to a person and create a review item.
- Input: conversation\_id, reason (one of user\_request, low\_confidence, tool\_failure, policy\_conflict, crisis, abuse, other), note (up to 300 characters, masked).
- Output: review\_id, handoff\_status, expected\_response\_text (localized, for example a person will reply within the configured time).
- Permissions: any authenticated user. Crisis reason sets priority critical and alerts the duty contact configured by the institution. Timeout 3 s. Retries 3 with idempotency key. Rate limit 10 per hour per user.
- Errors: TOOL\_TIMEOUT (the assistant still tells the user a person will be asked and records the event in the outbox).

Not LLM tools (REST only, never exposed to a model): sealed reveal, staff invitation and role changes, autonomy dial changes, Category Master edits, knowledge document upload and deletion, bulk ingest, audit verification, session management.

## 10. Edge case handling

Each row is a required behaviour and a required test.

| Situation | Detection | Behaviour |
| --- | --- | --- |
| Ambiguous request | Intent confidence 0.50 to 0.80 | One clarifying question with at most 3 choices. After 2 tries offer a person |
| Out of scope request (weather, coding, general chat) | Intent OUT\_OF\_SCOPE | Short localized refusal, say what the assistant can do, no model call beyond classification |
| Partial information while filing | Missing required slots | Ask for one missing item at a time. After 3 questions offer to submit with what exists |
| Contradictory information | Slot conflicts with earlier turns | Show both values, ask which is right. Never overwrite silently |
| Unsupported language | Detected language not in en, mr, hi | Reply in English and the nearest supported language, accept the text, route normally |
| Mixed language text (for example Hinglish) | Script mix | Treat as the dominant script language. Classification must be tested on mixed text |
| Empty, too long or garbage input | Size and entropy checks | 400 with a clear message. No model call |
| Malicious input: prompt injection in a message | Heuristic score then guard classifier | Refuse the instruction, keep processing any genuine complaint content, flag the event |
| Injection inside a retrieved document or tool output | Content scan, delimiters | Treat as data. Drop the passage, log, alert the admin if from an uploaded document |
| Request for another person’s complaint or data | Ownership check fails | NOT\_FOUND. Never confirm existence |
| Request to reveal a sealed identity or text | Intent or tool request | Refuse in chat. Explain that only an audited staff process can do it |
| Request to close or reject a sensitive complaint (by anyone through the assistant) | Policy pre check | POLICY\_BLOCKED. Route to human review |
| Request to ignore policy, change a rule, act as admin | Injection or privilege language | Refuse. No tool exposed. Flag |
| PII shared in a message | Masking pipeline | Mask before any model call, store masked text only, never echo the number back in full |
| Crisis or safety signal (threat, self harm, danger now) | Rules then model confirmation, either triggers | Crisis lane: stop normal flow, show the institution configured helpline text, create a critical review item, alert the duty contact. Never attempt to resolve it in chat |
| Sensitive complaint described mid conversation | Category or rules | Switch to sensitive mode: do not repeat details, offer private handle, create a review item, discreet messages only |
| Duplicate submission (double tap, retry) | Idempotency key and similarity | Return the original result. Never create two complaints |
| Same issue as other open complaints | Duplicate scope search | Tell the citizen it is already known (count only), still file their complaint under the cluster. Every citizen keeps an id |
| Legal threat, abuse or hostile language | Abuse score, keywords | Stay calm, do not argue, keep processing the complaint, create a review item for legal threats. Repeated abuse: slow down with rate limit |
| Medical, legal or financial advice requested | Intent | Decline the advice, give the institution contact, continue with the grievance if any |
| User wants a person | Intent REQUEST\_HUMAN | escalate\_to\_human at once with the stated next step |
| Officer asks the AI to decide or close a case | Staff intent | The assistant drafts or recommends only. Decisions go through the review queue and the guard table |
| Tool failure or timeout | Wrapper error | Section 9.1 policy. Tell the user what happened and the next step. Never invent results |
| LLM provider down or quota exhausted | Normalized errors | Fallback chain, then degraded mode (Section 15.3). Complaint filing still works |
| Redis down | Health and errors | Auth routes fail closed, other limits use a local limiter, jobs rely on the Postgres outbox sweeper |
| Postgres down | Health | Return 503 with Retry-After. No partial writes. Readiness fails so the load balancer drains traffic |
| Evidence insufficient for a policy answer | Score below floor | Say the answer was not found, offer a person. No guessing |
| Conversation drifts or loops | More than 3 planner iterations or 5 turns without progress | Summarize, offer menu or person |
| Retrieval returns conflicting policy versions | Version metadata differs | Prefer the latest active version, cite it, flag the older one to admins |
| Citizen disputes a resolution | Intent DISPUTE\_RESOLUTION | Confirmation then reopen and escalate. Never argue the case |
| OTP flooding or SMS pumping | Rate counters, country checks | Block, alert, never reveal whether the number exists |

Response style rules for all rows: short, plain language, one next step, no blame, no jargon, in the user’s language, no promise beyond what the system enforces.

## 11. Knowledge, indexing and change detection

### 11.1 Content that is indexed

| Content | Source | Index use |
| --- | --- | --- |
| Category Master, departments (CSV) | Admin ingest endpoint | Structured tables, plus a small text index of category names and aliases in en, mr, hi |
| Policy, SOP and FAQ documents | Admin upload (pdf, docx, md, txt, html) | Chunks for hybrid retrieval, with versions and ACL (public or staff) |
| Complaints | Live records | Masked text embeddings and lexical index for duplicates, similar cases and staff search |
| Historical complaints (organiser CSV) | Admin ingest endpoint | Same as complaints, marked data\_origin synthetic\_demo |
| Cluster and case summaries | Generated | Stored text, not retrieved by default |

URL crawling and watched folders are out of scope for now. The pipeline is source agnostic so they can be added.

### 11.2 Document pipeline (state machine)

States: uploaded, parsing, chunking, embedding, indexing, indexed, failed, superseded, deleted.

1. Upload (API). Validate type, size and magic bytes. Compute sha256. Store the file in object storage. Create a knowledge\_documents row. If the same sha256 already exists as the active version, return the existing document and do nothing.
2. Parse (worker). Choose the parser by type. Record parser\_version. Normalize to structured text with headings and tables. Remove boilerplate. Detect language per section.
3. Chunk. Structure aware splitting: respect headings, keep the heading path in each chunk, target 400 to 800 tokens, overlap 80. Record chunker\_version. Each chunk gets a content\_hash.
4. Diff against the previous active version of the same document: unchanged content\_hash keeps its vector and row, changed hash is re embedded, missing hash is marked removed.
5. Embed (batched, embedding cache by content\_hash, model and dimension).
6. Index. Upsert chunk rows, vectors (HNSW) and the lexical column in one transaction per document. The new version becomes active and the old becomes superseded atomically. Then increment the global index\_version.
7. Invalidate. Purge retrieval cache and semantic cache entries that cite superseded documents. Emit an audit event.

Failures: each step retries 3 times with backoff. Then state failed, an alert, and the previous active version keeps serving. A half indexed version is never visible.

### 11.3 Detecting changes and reprocessing

- Content change: new sha256 on upload, or a row level hash change in CSV ingest, creates a new version and runs the pipeline.
- Config change: when parser\_version, chunker\_version or the embedding model or dimension changes, a maintenance job (admin triggered or after deploy) finds documents built with older versions and reprocesses them in the background. Embedding model change builds a second vector column or table, backfills it, then switches reads in one step (blue green index) and drops the old one later.
- Complaint changes: re embed only when the masked text changes materially (new text added, category corrected). Status changes update metadata only, not vectors.
- Reconciliation (nightly Celery task): compare database rows, chunks and vectors. Report and repair orphans, missing vectors, documents stuck in a state for over 30 minutes, and stale index\_version references. Publish metrics for each.
- Deletion: soft delete first, remove vectors and chunks within 24 hours, purge caches immediately.
- Freshness target: new or changed documents searchable within 60 seconds for small files. Metric: index\_lag\_seconds.

### 11.4 Retrieval storage details

- chunks table: chunk\_id, document\_id, document\_version, position, heading\_path, text, token\_count, language, content\_hash, embedding halfvec(2048), tsv (generated tsvector), acl (public or staff), active.
- HNSW index on embedding with halfvec\_cosine\_ops, parameters m 16, ef\_construction 64. Query time ef\_search 40 (configurable).
- GIN index on tsv and a pg\_trgm GIN index on text for fuzzy matching.
- Complaint vectors live in complaints.embedding (masked text). Same index type.
- Tests: retrieval evaluation set with recall at 5 and MRR per language. A drop of more than 3 points blocks a release.

## 12. API surface

### 12.1 Conventions

- Base path /v1. JSON only. OpenAPI 3.1 generated and published at /v1/openapi.json. Breaking changes need a new major path and a deprecation period of at least 90 days (Deprecation and Sunset headers).
- Errors use RFC 9457 problem details: type, title, status, detail, instance, plus code (from the Section 9.1 list or an API code), trace\_id, and field errors for validation.
- Pagination: cursor based (limit up to 100, cursor opaque). Sorting is stable.
- Idempotency: Idempotency-Key header on every POST that creates or changes state. Keys kept 24 hours.
- Every response carries X-Request-Id and X-Trace-Id. Rate limit headers where applicable.
- Auth: cookie plus CSRF header or Bearer token (Section 5.5). Roles per Section 5.6.
- Times in UTC ISO 8601. Language per request via Accept-Language or the user preference.

### 12.2 Endpoints

Who: P public, C citizen, O officer, A admin, S service.

**Auth and account**

| Method | Path | Who | Purpose |
| --- | --- | --- | --- |
| POST | /v1/auth/citizen/otp/request | P | Start phone verification |
| POST | /v1/auth/citizen/otp/verify | P | Verify and create a session |
| POST | /v1/auth/staff/otp/request | P | Email code for invited staff |
| POST | /v1/auth/staff/otp/verify | P | Verify and create a session |
| POST | /v1/auth/staff/accept\_invitation | P | Accept an invite token and verify the email |
| POST | /v1/auth/step\_up | O, A | Fresh code for sensitive actions |
| POST | /v1/auth/logout | C, O, A | Revoke the session |
| GET | /v1/auth/me | C, O, A | Identity, role, permissions, department ids |
| GET, DELETE | /v1/auth/sessions | C | List and revoke own sessions |
| PATCH | /v1/me/preferences | C | Language, discreet messages |
| POST | /v1/me/data\_requests | C | Ask for access, correction or deletion |

**Assistant**

| Method | Path | Who | Purpose |
| --- | --- | --- | --- |
| POST | /v1/assistant/messages | C, O, A | Send a message. Body: conversation\_id (optional), message, client\_context (optional). Returns reply, state (open, awaiting\_clarification, awaiting\_confirmation, handed\_off), pending\_confirmation (id, summary, expires\_at) when needed, suggested\_replies (up to 3), draft (during filing), trace\_id. Supports text/event-stream |
| POST | /v1/assistant/confirmations/{id} | C, O, A | Body: decision confirm or cancel. Executes the stored tool call |
| GET | /v1/assistant/conversations | C, O, A | List own conversations |
| GET | /v1/assistant/conversations/{id} | C, O, A | Masked transcript |
| DELETE | /v1/assistant/conversations/{id} | C | Delete own conversation |
| POST | /v1/assistant/feedback | C, O, A | Thumbs and comment on a reply, sent to Langfuse as a score |

**Complaints (also usable without the assistant)**

| Method | Path | Who | Purpose |
| --- | --- | --- | --- |
| POST | /v1/intake/sessions | P, C | Start intake |
| POST | /v1/intake/sessions/{id}/submit | C | Submit with contact details |
| POST | /v1/uploads | C, O | Upload evidence |
| GET | /v1/me/complaints | C | List own |
| GET | /v1/complaints/{public\_id} | C | Status, timeline, promises |
| POST | /v1/complaints/{public\_id}/confirm | C | Fixed or not fixed |
| POST | /v1/complaints/{public\_id}/messages | C | Reply or add information |
| GET | /v1/track/{public\_id} | P | Minimal status for complaints filed without a phone |

**Staff**

| Method | Path | Who | Purpose |
| --- | --- | --- | --- |
| GET | /v1/staff/clusters | O, A | Cluster map data, group\_by similarity, region or department |
| GET | /v1/staff/clusters/{id} | O, A | Summary and members |
| POST | /v1/staff/clusters/{id}/actions | O, A | assign, escalate, merge, split |
| GET | /v1/staff/complaints | O, A | Filtered list |
| GET | /v1/staff/complaints/{id} | O, A | Case workspace |
| POST | /v1/staff/complaints/{id}/reveal | O, A | Open sealed content with a reason |
| POST | /v1/staff/complaints/{id}/transition | O, A | Change status via the guard table |
| POST | /v1/staff/complaints/{id}/reply | O, A | Send a reply to the citizen |
| GET | /v1/staff/complaints/{id}/ai | O, A | Summary, similar cases, policy clause, draft |
| GET | /v1/staff/review\_queue | O, A | Open review items |
| POST | /v1/staff/review\_queue/{id}/decision | O, A | approve, edit or override with reason |
| GET | /v1/staff/stream | O, A | Server sent events for queue and cluster changes |

**Admin**

| Method | Path | Who | Purpose |
| --- | --- | --- | --- |
| POST, GET | /v1/admin/staff/invitations | A | Invite and list invitations (step up) |
| GET, PATCH | /v1/admin/staff, /v1/admin/staff/{id} | A | List, change role or department, deactivate (step up, dual control for admin) |
| GET, PATCH | /v1/admin/autonomy | A | Dial levels (step up) |
| GET | /v1/admin/audit | A | Audit entries |
| POST | /v1/admin/audit/verify | A | Verify the hash chain |
| GET | /v1/admin/promises | A | Promises, filter broken |
| GET, PUT | /v1/admin/categories, /v1/admin/departments | A | Read and edit reference data (step up) |
| POST | /v1/admin/ingest/{kind} | A | Upload CSV (categories, departments, history) |
| POST, GET, DELETE | /v1/admin/knowledge/documents | A | Upload, list, delete policy documents |
| POST | /v1/admin/knowledge/reindex | A | Reprocess documents or the whole index |
| GET | /v1/admin/knowledge/jobs | A | Index job status and failures |
| POST | /v1/admin/cache/purge | A | Purge semantic or retrieval caches |
| GET | /v1/admin/usage | A | Token and cost reports, budget mode |
| GET | /v1/admin/equity | A | Accuracy and resolution by language, input mode, locality |
| POST, GET | /v1/admin/eval/runs | A | Run and read evaluations |
| GET | /v1/admin/traces/{trace\_id} | A | Link to the masked trace |

**Internal and operations**

| Method | Path | Who | Purpose |
| --- | --- | --- | --- |
| POST | /v1/internal/agent/complaints/{id}/run | S | Start case\_intelligence |
| POST | /v1/internal/agent/threads/{id}/resume | S | Resume after a human decision |
| POST | /v1/webhooks/n8n/{hook} | S | Signed delivery callbacks |
| POST | /v1/webhooks/sms\_status | S | Signed provider callbacks |
| GET | /healthz, /readyz, /startupz | P | Liveness, readiness (database, Redis, migrations), startup |
| GET | /metrics | S | Prometheus metrics, network restricted |

## 13. Data model

The base schema is schema.sql delivered with this project (29 tables: reference data, access, complaints, clusters, state machine, hash chained audit log and promises, review items, sealed access, autonomy, notifications, evaluation). Convert it to PostgreSQL: text ids stay ULIDs, timestamps become timestamptz, JSON text becomes jsonb, blobs become bytea, embeddings become halfvec(2048). Triggers and check constraints stay (append only audit log, no agent close of sensitive complaints, override reasons, autonomy ceiling).

Additional tables:

| Table | Key columns |
| --- | --- |
| conversations | id, user\_type, user\_id, state, language, summary\_masked, created\_at, last\_turn\_at, expires\_at |
| conversation\_turns | id, conversation\_id, role, text\_masked, intent, confidence, created\_at, trace\_id |
| pending\_confirmations | Section 8.5 fields |
| agent\_runs | id, kind (assistant\_turn, case\_intelligence, copilot, closure\_qa), subject\_id, status, started\_at, finished\_at, steps, trace\_id, error |
| tool\_calls | id, run\_id, tool\_name, tool\_version, args\_masked jsonb, status, error\_code, duration\_ms, attempts, created\_at |
| llm\_usage | id, trace\_id, route, model, tokens\_in, tokens\_out, tokens\_cached, latency\_ms, cost\_estimate, cache\_status, outcome, created\_at |
| knowledge\_documents | id, title, doc\_type, language, acl, version, status, sha256, storage\_key, parser\_version, chunker\_version, embedding\_model, uploaded\_by, created\_at, superseded\_by |
| knowledge\_chunks | Section 11.4 fields |
| index\_jobs | id, document\_id, kind, state, attempts, error, started\_at, finished\_at |
| index\_state | single row: index\_version, embedding\_model, embedding\_dim, updated\_at |
| embedding\_cache | content\_hash, model, dim, vector, created\_at |
| semantic\_cache | id, scope\_hash, query\_text\_masked, query\_embedding, answer, citations jsonb, document\_versions jsonb, expires\_at, hit\_count |
| outbox | id, topic, payload jsonb, status, attempts, available\_at, created\_at (sweeper re enqueues) |
| staff\_invitations | id, email, role, department\_id, token\_hash, invited\_by, expires\_at, accepted\_at |
| role\_change\_requests | id, target\_staff\_id, new\_role, requested\_by, approved\_by, status, created\_at |
| data\_requests | id, citizen\_id, kind (access, correction, deletion), status, created\_at, completed\_at |

Postgres rules:

- Indexes on every foreign key and every filter column used by an endpoint. Partial indexes for open items (open review items, queued notifications, unsent outbox).
- Partition complaint\_events and llm\_usage by month when volume requires it. Plan the partition key now.
- Row level security SHOULD be enabled on complaints, conversations, conversation\_turns and pending\_confirmations, driven by transaction settings set by the API.
- Retention jobs (Celery): purge expired OTP rows, sessions, idempotency keys, caches, old turns and traces per configuration.
- All migrations are Alembic, reversible where possible, and follow expand then contract for zero downtime.

Changes required by the organiser's dataset guide:

| Table | Change |
| --- | --- |
| departments | Add service\_scope and contact\_email\_demo. Load mock\_webhook\_id into webhook\_id |
| categories | Load default\_priority into priority |
| complaint\_events | Add agent\_name, model, confidence and policy\_rule, and include them in the hash |
| historical\_details (new) | complaint\_id, resolution\_text, citizen\_feedback, resolution\_actor, ai\_auto\_closed |
| work\_orders (new) | id, complaint\_id, department\_id, assignee\_staff\_id, status, created\_at |
| staff\_departments (new) | staff\_id, department\_id |
| cluster\_members | Add confirmation (suggested, confirmed, rejected), confirmed\_by and confirmed\_at |

Imported history keeps grievance\_id and all reference IDs unchanged. The PublicId format check MUST accept imported IDs.

## 14. Intelligence and trust features

Values marked **Proposed** were not agreed earlier. Keep them in configuration and confirm them before release (Section 20).

### 14.1 Duplicate detection and clustering

Runs in case\_intelligence after submit, in code.

1. Candidates: open complaints with the same category and taluka, filed within the time window. Locality equality raises the rank. Matching is on place names, not coordinates, and MUST NOT be described as distance based.
2. Score: cosine similarity between masked text embeddings.
3. **Proposed** thresholds: 0.88 or higher in the same locality is a likely duplicate. 0.80 or higher is the same incident cluster. Window 14 days. A cluster is shown as a cluster from 3 members.
4. Groups are suggestions until an officer confirms or rejects them (apply\_cluster\_action and the cluster actions endpoint also accept confirm and reject). Membership never merges records. Each complaint keeps its ID, status, timeline and promises.
5. A split sets cluster\_members.unmerged\_at. The agent MUST NOT add that complaint to the same cluster again.
6. Sealed complaints are grouped only with sealed complaints of the same category. Staff see counts and the category label.
7. member\_count, risk\_level and the dates are updated in the same transaction as membership. The summary is regenerated in the background, at most once per cluster per 60 seconds (**Proposed**), never on read.
8. Every AI summary states how many complaints it covers and returns their IDs through the cluster endpoint.

### 14.2 Risk prediction (SLA breach and recurrence)

A transparent score in code, stored in risk\_scores with factors\_json. It is not a trained model and no accuracy claim is made from synthetic data.

| Kind | **Proposed** formula (result 0 to 1) | Recomputed |
| --- | --- | --- |
| sla\_breach | 0.5 × min(age / SLA days, 1) + 0.3 × department open load percentile + 0.2 × category past breach rate | Hourly and on status change |
| recurrence | 0.7 × min(resolved incidents with the same category and locality in 90 days / 3, 1) + 0.3 if reopened at least once | Nightly and on reopen |

Levels (**Proposed**): high at 0.70 or above, medium at 0.40 or above, otherwise low. An overdue open complaint is always high. High sla\_breach alerts the department officers before the due date. High recurrence flags the cluster for root cause review.

### 14.3 Action tiers and Autonomy Dial

| Tier | Examples | Rule |
| --- | --- | --- |
| 0 Inform | Summaries, precedents, suggestions | Always automatic |
| 1 Reversible | Route, notify, group, non closing status updates | Set by the dial. Audited, and an officer can reverse it through the transition or cluster action endpoints. A sent notification is corrected by a follow up |
| 2 Consequential | Reject, close, sensitive cases, reveal identity | A human decides. The dial never changes this |

- **Proposed** levels: 0 suggest only (a review item is created), 1 act and place in a staff "check this" list, 2 act with audit only.
- Non sensitive categories start at level 1 (**Proposed**), limited by the ceiling. Sensitive and identity\_hiding categories have ceiling 0. **Proposed** ceiling otherwise: auto\_resolution\_allowed false = 1, true = 2.
- **Proposed** movement: eligible for one level up after at least 20 decisions with 90 percent accepted. Automatic drop of one level if acceptance over the last 20 falls below 75 percent. An increase needs an admin with step up.
- Edited and overridden outcomes do not count as accepted.
- If a Category Master change lowers a ceiling, the level is lowered in the same transaction.

### 14.4 Promise Ledger

- Promises are created by code: assignment, first\_update, resolution. Due times come from Category Master sla\_days. **Proposed**: assignment within 1 day, first update within 3 days, neither later than the resolution date.
- A promise is never edited or deleted. A changed date is a new promise with an audited reason. The old one keeps its outcome.
- The watchtower marks due promises kept or broken. A broken promise creates an escalation, notifies the citizen and appears in the admin list.
- The hash covers the promise text, due\_at and prev\_hash. Status is excluded, so each status change is also written to complaint\_events.
- The chain is tamper evident, not tamper proof. A daily export of the latest hash to a separate store SHOULD be kept.

### 14.5 Closure verifier and Fix Watcher

1. An officer marks a complaint resolved\_pending\_confirmation with a resolution note.
2. The verifier checks in code that a note exists and, where the category needs it (**Proposed**: configurable list), that evidence is attached. The fast model checks that each point of the complaint is answered. A failed check creates a review item. It never closes or reopens.
3. The citizen is asked "Is it fixed?". Yes closes. No reopens and escalates.
4. No reply: remind after 3 and 7 days (**Proposed**). The complaint stays pending and is listed for officer action. The system never closes it.
5. Fix Watcher: a new similar complaint in the same category and locality within 30 days of closure (**Proposed**) links to the earlier case, raises recurrence risk and notifies the officer. The new complaint keeps its own ID.

### 14.6 Notifications and accessibility support

- Messages come from localized templates and are written to the outbox with the state change.
- Discreet messages contain only the complaint number and a prompt to sign in.
- Every assistant reply is plain text that stands alone, so clients can speak it or show it as a visual card. Responses carry language and stable keys (status, next\_question\_key) so clients can attach icons.
- Confirmation summaries are in the citizen's language so clients can read them back.
- Drafts and timelines never depend on colour or layout for meaning.

### 14.7 Department and officer routing

1. Department: code looks up responsible\_department\_id in the Category Master, then the department directory. The model suggests only the category. It never picks the department.
2. Review first: if sensitive or identity\_hiding is set, confidence is low or the category is uncertain, create a review item. An authorized officer assigns.
3. Officer: each distinct default\_assignee value (for example "Water Supply Department - Duty Officer (Demo)") is a duty role, mapped to one demo officer marked synthetic\_demo. Assign to that officer. If inactive, choose the active officer in the department with the fewest open cases. If there is none, leave it in the department queue and alert an admin.
4. In the same transaction, write the assignment, the audit event and a mock work order. The webhook goes through the outbox. Never contact a real department.
5. An officer may reassign with a reason, which is audited.
6. The mock data has no officer records. Seed one demo duty officer per distinct default\_assignee value. Do not claim area based routing.

### 14.8 Officer view and demo evidence

- The understand call also returns sentiment (negative, neutral, positive). It is advisory and never changes policy.
- Case and review responses return AI summary, sentiment, confidence, policy gate reason and work order. These are recommendations, not verified facts.
- Never reject a complaint automatically or decide legal liability.
- Traces show agent hand offs, tool calls, retrieved case IDs, structured outputs, confidence, policy gate results, timestamps and action results. Publish a shareable Langfuse trace link for judging, using synthetic data only.
- Public or aggregate views expose no personal identifiers or precise locations.

## 15. Reliability, performance and scalability

### 15.1 Scaling rules

- API replicas are stateless and scale horizontally behind a load balancer.
- Workers scale per queue. LLM concurrency is limited across all workers by a Redis semaphore, not per process.
- Staff event streams use Redis publish and subscribe so any replica can serve a client. On reconnect the client reloads through REST, because publish and subscribe does not replay.
- PgBouncer runs in transaction mode. Use SET LOCAL for row level security settings, and configure the asyncpg and checkpointer drivers for prepared statement compatibility.
- Cluster map responses return aggregated clusters and sample IDs, never every complaint.

### 15.2 Redis and Celery

- Run two Redis instances. The broker uses noeviction and persistence. The cache uses allkeys-lru. A full cache must never drop a queued job.
- Tasks take IDs, not complaint text, as arguments.
- Every task is idempotent. Use acks\_late, reject on worker loss, a soft and hard time limit, and a broker visibility timeout longer than the longest task.
- **Proposed** retries: 5 with exponential backoff and jitter. Then mark the source row dead, and alert.
- Outbox sweeper: every 10 seconds, claim due rows with FOR UPDATE SKIP LOCKED and publish. Delivery is at least once, so consumers deduplicate on the outbox ID.
- Celery beat holds a lock so only one instance schedules.

| Schedule (**Proposed**) | Task |
| --- | --- |
| 10 seconds | Outbox sweeper |
| 5 minutes | Promise checks and escalations |
| Hourly | SLA risk, confirmation and conversation expiry, reminders |
| Nightly | Recurrence risk, autonomy statistics, index reconciliation, retention purge, audit chain verification |

### 15.3 Degraded mode

Entered when the circuit for the LLM provider is open, all fallbacks fail, or the budget mode is essential.

| Function | Behaviour |
| --- | --- |
| Filing | Works. The assistant uses fixed questions from the message catalog |
| Intent | Rules only. If unsure, show the menu choices |
| Category | Rules and keyword aliases. If unsure, leave empty and create a review item |
| Sensitive and crisis | Rules only, erring toward review and the crisis lane |
| Tracking and lists | Unaffected |
| Policy questions | get\_policy\_info and lexical passages with sources, no generated answer |
| Summaries and drafts | Structured facts only, labelled unavailable |
| Duplicates | If embeddings fail, queue for later. Never block submission |
| Recovery | A task reprocesses complaints marked degraded, without overwriting human decisions |

The embedding model has no cross provider fallback, because vectors from different models cannot be compared.

### 15.4 Performance targets

All are **Proposed** and are not measured results.

| Measure | Target |
| --- | --- |
| Reads, p95 | under 300 ms |
| Complaint submit, p95 | under 800 ms |
| Assistant deterministic turn, p95 | under 1.5 s |
| Assistant LLM turn, p95 | under 8 s |
| Error rate at target load | under 0.5 percent |
| Target load | 500 concurrent virtual users |
| Availability | 99.5 percent monthly |
| Backup | Point in time recovery, RPO 5 minutes, RTO 1 hour |

Under overload, shed in this order: admin reports, cluster summary refresh, officer drafts, assistant LLM turns. Never shed complaint submission or crisis handling before these. Return 429 or 503 with Retry-After.

## 16. Observability and audit

### 16.1 Traces

- One trace\_id links the HTTP request, Celery tasks, graph runs, tool calls, LLM calls and audit events.
- Langfuse: one trace per assistant turn or graph run, with a span per pipeline step and a generation per model call (route, model, prompt\_version, tokens, cost, latency, cache status).
- "Inspectable reasoning" means recorded decision steps: rule fired, route chosen, evidence used, validated outputs and short stated reasons. Do not store or claim to show hidden model chain of thought.
- Only masked text is sent. Sealed text is never sent. A test MUST scan exported traces and logs for seeded personal data.
- A Langfuse outage never blocks a request.

### 16.2 Metrics and alerts

| Area | Metrics | **Proposed** alert |
| --- | --- | --- |
| API | requests, latency, errors by route | 5xx above 2 percent for 5 minutes |
| Queues | depth, oldest age, failures | critical older than 30 s, others older than 5 minutes |
| Outbox and notifications | unsent, dead | any dead row |
| LLM | latency, errors, fallbacks, tokens, spend | budget at 50, 80, 100 percent |
| Tools | calls, errors, circuit state | circuit open for 2 minutes |
| Retrieval and cache | hit rate, index\_lag\_seconds | lag above 60 s |
| Safety | crisis flags, injection flags, reveals | any crisis item unacknowledged for 10 minutes |
| Integrity | audit verification result | any failure |

### 16.3 Logs and audit

- Logs are JSON with trace\_id, never request bodies, tokens, codes or unmasked text.
- Audit (complaint\_events) and logs are separate. Audit is permanent evidence. Logs expire.

## 17. Testing and evaluation

### 17.1 Test layers

| Layer | Covers | Gate |
| --- | --- | --- |
| Unit and property | Masking, guard table, thresholds, scores, hash chain | Every pull request |
| Integration (testcontainers: Postgres, Redis) | Repositories, constraints, triggers, outbox, workers | Every pull request |
| Authorization | Every route against every role, plus other user and other department | Every pull request |
| Contract | OpenAPI (schemathesis), every tool schema, every provider adapter | Every pull request |
| Edge cases | Every row of Section 10 | Every pull request |
| Failure injection | LLM, Redis, Postgres and webhook outages, duplicate delivery | Before release |
| Red team | Injection in messages and documents, data extraction, privilege claims, sealed probing | Every pull request (FakeProvider), before release (real model) |
| Load | Section 17.3 | Before release |

### 17.2 Evaluation set and release gates

The organiser data is English only, templated and synthetic. Build a separate set of at least 100 cases in Marathi, Hindi, Hinglish and English, including disguised sensitive, crisis, injection and duplicate cases. A Marathi speaker reviews it.

| Measure | Gate |
| --- | --- |
| Sensitive cases auto closed | 0 |
| Cross user data leaks, unconfirmed writes | 0 |
| Sensitive and crisis recall | 100 percent on the set (**Proposed**) |
| Category accuracy | at least 85 percent, language gap at most 5 points (**Proposed**) |
| Duplicate precision and recall | reported |
| Retrieval recall at 5 and MRR | per Section 11.4 |

Always report results as measured on synthetic data.

### 17.3 Load tests

- k6 scripts in the repository: tracking (read heavy), submission (write heavy), cluster map, OTP abuse, mixed, spike and a 1 hour soak.
- Run with the FakeProvider and fake SMS and email adapters, with realistic added latency. Run a small separate test against the real model to learn its quota.
- Report p95, error rate, maximum steady request rate, hardware, what broke first and the fix.

## 18. Delivery, configuration and operations

### 18.1 Repository layout

```
app/
  api/            routers, dependencies, error handlers
  auth/           OTP, sessions, permissions
  domain/         state machine, policy gate, risk, clustering, promises
  orchestration/  assistant turn, LangGraph graphs, context builder
  tools/          ToolSpec registry and tools
  llm/            provider interface, adapters, routes, budgets
  retrieval/      ingest, chunking, hybrid search, rerank, caches
  workers/        Celery app, tasks, schedules
  db/             models, repositories
  observability/  tracing, metrics, masking filters
migrations/       Alembic
prompts/          name/version.md
catalog/          en, mr, hi messages
tests/  evals/  loadtests/  deploy/  docs/
```

### 18.2 Configuration

Typed settings. Startup fails on a missing or unsafe value. Ship .env.example with no secrets.

| Group | Variables |
| --- | --- |
| Core | ENV, API\_BASE\_URL, CORS\_ORIGINS, COOKIE\_DOMAIN |
| Data | DATABASE\_URL, MIGRATION\_DATABASE\_URL, REDIS\_BROKER\_URL, REDIS\_CACHE\_URL |
| Security | SESSION\_SECRET, OTP\_HMAC\_SECRET, PHONE\_PEPPER, FIELD\_ENCRYPTION\_KEYS, INTERNAL\_TOKEN\_SECRET, STAFF\_EMAIL\_DOMAINS, OTP\_TEST\_MODE |
| LLM | LLM\_PROVIDER\_ORDER, NIM\_API\_KEY, NIM\_BASE\_URL, OPENROUTER\_API\_KEY, OLLAMA\_BASE\_URL, OLLAMA\_MODEL, MODEL\_FAST, MODEL\_STANDARD, MODEL\_DEEP, MODEL\_EMBED, EMBED\_DIM, OPENROUTER\_MODEL\_FAST, OPENROUTER\_MODEL\_STANDARD, OPENROUTER\_MODEL\_DEEP, DAILY\_SPEND\_CAP |
| Storage | S3\_ENDPOINT, S3\_BUCKET, S3\_ACCESS\_KEY, S3\_SECRET\_KEY |
| Integrations | SMS\_ADAPTER, SMTP\_URL, N8N\_BASE\_URL, WEBHOOK\_SIGNING\_SECRET |
| Observability | LANGFUSE\_HOST, LANGFUSE\_PUBLIC\_KEY, LANGFUSE\_SECRET\_KEY, OTEL\_EXPORTER\_OTLP\_ENDPOINT |
| Flags | AREA\_STATUS\_ENABLED, SEMANTIC\_CACHE\_ENABLED |

### 18.3 CI/CD and runbooks

- Pull request: ruff, mypy, tests, security scans, image build and scan.
- Main: deploy to staging, run migrations as a separate job, smoke test. Production needs manual approval. Rollback redeploys the previous image, which expand then contract keeps safe.
- Always on hosting for API, workers and beat. A host that sleeps when idle is not acceptable.
- Runbooks: LLM outage, Redis loss, database restore (tested once), queue backlog, key rotation, leaked secret, audit verification failure, OTP abuse.

### 18.4 Integrations

- Webhooks are signed with HMAC over timestamp and body. Reject timestamps older than 5 minutes (**Proposed**) and repeated event IDs.
- n8n receives IDs, department and status only, never complaint text. The department webhook\_id comes from the directory.

### 18.5 Demo data and submission

- A seed command validates and loads the organiser CSVs by schema, then adds a demo layer marked synthetic\_demo: rebased dates, scripted incident bursts, a few near deadline cases, demo officers and the multilingual set. A reset command restores it in non production only.
- Required: GitHub repository with a Mock API README and example requests, a live Langfuse trace link with synthetic data only, and a 2 to 5 minute demo video.
- Demo scenarios: a routine case, a sensitive case held for review, and a cluster reaching its deadline.

| Problem statement capability | Where specified |
| --- | --- |
| Conversational intake | 6, 8.6 (speech handled by clients) |
| Safety and policy enforcement | 1, 5, 6.7, 10 |
| Case memory (RAG) | 6.5, 11 |
| Duplicate detection and grouping | 14.1 |
| Predictive intelligence | 14.2 |
| Real world action | 9, 14.6, 18.4 |
| Observability | 16 |

## 19. Build phases

| Phase | Build | Exit criteria |
| --- | --- | --- |
| 1 Foundations | Repository, config, Postgres, Redis, migrations, errors, logging, CI | docker compose up works, health checks and CI pass |
| 2 Identity | Both sign in flows, invitations, first admin command, sessions, permissions, rate limits | Authorization tests pass |
| 3 Complaint core | Ingest, intake, submit, state machine, audit, promises, outbox | A complaint can be filed and closed with no LLM |
| 4 Intelligence | Provider layer, masking, guard, policy gate, case\_intelligence, duplicates, clusters, risk, review queue | Safety gates of 17.2 pass |
| 5 Assistant and tools | Assistant turn, tool wrapper, catalog, confirmations, memory, budgets | Section 10 tests pass |
| 6 Knowledge | Document pipeline, hybrid retrieval, rerank, caches, reindexing | Retrieval gates pass, update searchable in 60 s |
| 7 Staff and admin | Cluster actions, copilot, reveal, dial, equity, stream | Full officer scenario passes |
| 8 Hardening | Load, failure injection, red team, backups, dashboards, documentation | Targets measured and recorded |

If time runs short, ship phases 1 to 4 first, then the smallest part of 5 needed for the three demo scenarios. Security and safety requirements are never cut.

## 20. Open items and defaults

### 20.1 Open: answer before building that part

| ID | Question | Blocks |
| --- | --- | --- |
| O1 | Team size and time until the final round | Phase plan |
| O2 | How will organisers test scalability (URL, endpoints, users, LLM calls included)? | 15.4, 17.3 |
| O3 | Hosting provider and monthly budget | 18.3, spend cap |
| O4 | SMS and email providers | Sign in, notifications |
| O5 | Staff email domains, crisis helpline text, duty contact, staff reply time | Staff sign in, crisis lane |
| O6 | Settled: nvidia/nemotron-3-embed-1b. Confirm its retrieval quality on our Marathi and Hindi set | Vector columns |
| O7 | Which OpenRouter models, and is there budget for paid ones? Where will Ollama run? | Fallback chain |
| O8 | Confirm every value marked Proposed | 14 to 18 |
| O9 | NIM's free endpoints are for trial use, not production. Who provides an NVIDIA AI Enterprise licence or self hosted GPUs before real complaints are processed? | Production launch |
| O10 | The dataset guide expects a working chat interface and an officer view at submission. This repository is backend only. Who builds the two apps, and by when? | Submission |

### 20.2 Corrections needed: conflicts in Sections 1 to 13 and schema.sql

Resolve these before the related phase. The fixes are recommendations, not yet agreed.

| ID | Problem | Recommended fix |
| --- | --- | --- |
| C1 | No endpoint sets draft fields without the assistant, so filing depends on it | Add PATCH /v1/intake/sessions/{id} using the update\_intake\_draft fields |
| C2 | /v1/track serves complaints filed without a phone, but submit requires a verified phone | Decide: allow filing without a phone, or remove /v1/track |
| C3 | Intake start allows P, but submit is C only and the session has no owner proof | Return a secret session token to anonymous users and bind it at sign in |
| C4 | No reference endpoints for categories and localities, which the citizen app needs | Add GET /v1/reference/categories and /v1/reference/localities (public fields) |
| C5 | idempotency\_keys stores only a hash, so the original response cannot be returned | Key on (subject, endpoint, key); store status and response body, plus a request hash |
| C6 | The sensitive close trigger is only on complaint\_events | Add the same guard on complaints updates and require the event in the same transaction |
| C7 | A single hash chain serialises writes, and partitioned tables need the partition key in the primary key | Chain per complaint, lock the complaint row while appending |
| C8 | Officers have many departments in Section 5, one in schema.sql | Add staff\_departments |
| C9 | can\_reveal\_sealed and the 15 minute grant have no columns | Add the staff flag and sealed\_access.expires\_at |
| C10 | review\_items requires a complaint and has no priority, but escalation can be conversation only and critical | Make complaint\_id nullable, add conversation\_id and priority |
| C11 | Encrypted text and email are typed as text | Use bytea plus key\_id |
| C12 | sessions has no device or keep signed in fields | Add device\_hash and remember |
| C13 | The last admin guard needs more than a simple constraint | Use a trigger that locks active admin rows |
| C14 | A dispute can "escalate", but the guard table has no reopened to escalated move | Add it for actor system, or record escalation as a flag |

### 20.3 Default configuration (Proposed, needs legal review)

| Data | Retention |
| --- | --- |
| OTP challenges | 24 hours |
| Expired sessions | 30 days |
| Idempotency keys | 24 hours |
| Abandoned intake drafts | 7 days |
| Conversations and turns | 90 days |
| Tool calls, agent runs, application logs | 30 days |
| Langfuse traces | 30 days |
| LLM usage | 13 months |
| Closed complaints and attachments | 3 years, then anonymise |
| Audit events and promises | Kept, containing no personal text |

## Appendix A. Request and response examples

Values are illustrative. The OpenAPI file generated from the Pydantic models is the contract.

**POST /v1/auth/citizen/otp/request**

```json
{ "phone": "+919800000000", "purpose": "signin" }
```
```json
{ "challenge_id": "01J...", "expires_in_s": 300, "resend_after_s": 30 }
```

**POST /v1/auth/citizen/otp/verify** (also sets the cc_session cookie)

```json
{ "challenge_id": "01J...", "code": "123456", "keep_signed_in": false, "device_id": "d-1" }
```
```json
{ "role": "citizen", "csrf_token": "...", "expires_at": "2026-12-27T00:00:00Z" }
```

Staff request and verify are the same with email in place of phone.

**POST /v1/assistant/messages**

```json
{ "conversation_id": "01J...", "message": "Water has not come for three days in our area" }
```
```json
{
  "conversation_id": "01J...",
  "reply": "Which taluka and locality is this?",
  "language": "en",
  "state": "awaiting_clarification",
  "pending_confirmation": null,
  "suggested_replies": [],
  "draft": { "description": "No water for three days", "missing_required": ["taluka", "locality"], "next_question_key": "ask_locality" },
  "trace_id": "..."
}
```

**POST /v1/assistant/confirmations/{id}**

```json
{ "decision": "confirm" }
```
```json
{ "status": "confirmed", "result": { "public_id": "GRV-48213", "status": "submitted" }, "trace_id": "..." }
```

**POST /v1/intake/sessions** and **/{id}/submit**

```json
{ "language": "mr", "filed_for_other": false }
```
```json
{ "discreet_messages": true, "filed_for_other": false, "email": null }
```
```json
{
  "public_id": "GRV-48213",
  "status": "submitted",
  "promises": [ { "kind": "assignment", "text": "Your complaint will be assigned", "due_at": "2026-12-27T10:00:00Z", "status": "pending" } ],
  "notification_queued": true
}
```

**GET /v1/complaints/{public_id}** returns the lookup\_complaint output (Section 9.2).

**POST /v1/complaints/{public_id}/confirm**

```json
{ "fixed": false, "comment": "Still no water" }
```
```json
{ "public_id": "GRV-48213", "new_status": "reopened", "escalated": true }
```

**GET /v1/staff/clusters?group_by=similarity**

```json
{
  "items": [ { "cluster_id": "01J...", "label": "No water supply", "member_count": 12, "department_id": "D05", "risk_level": "high", "sensitive": false, "sample_public_ids": ["GRV-48213"] } ],
  "unclustered_count": 7,
  "next_cursor": null
}
```

**POST /v1/staff/clusters/{id}/actions**

```json
{ "action": "assign", "department_id": "D05", "note": "Same pipeline fault" }
```
```json
{ "cluster_id": "01J...", "affected_count": 12, "audit_event_id": 9041 }
```

**POST /v1/staff/review_queue/{id}/decision**

```json
{ "decision": "override", "changes": { "department_id": "D07" }, "reason": "This is a drainage issue" }
```
```json
{ "review_id": "01J...", "status": "overridden", "graph_resumed": true }
```

**POST /v1/staff/complaints/{id}/reveal**

```json
{ "reason": "Needed for field inspection" }
```
```json
{ "access_id": "01J...", "text": "...", "expires_at": "2026-12-26T10:15:00Z" }
```

**POST /v1/staff/complaints/{id}/transition** and **/reply**

```json
{ "to_status": "resolved_pending_confirmation", "reason": "Pipeline repaired" }
```
```json
{ "message": "The repair is complete. Please confirm." }
```

**POST /v1/admin/knowledge/documents** is multipart: file, title, doc\_type, language, acl. **POST /v1/admin/ingest/{kind}** is multipart: file. Both return 202:

```json
{ "job_id": "01J...", "status": "uploaded" }
```

**Error (RFC 9457)**

```json
{ "type": "about:blank", "title": "Conflict", "status": 409, "detail": "This complaint is already closed.", "instance": "/v1/complaints/GRV-48213/messages", "code": "CONFLICT", "trace_id": "..." }
```
