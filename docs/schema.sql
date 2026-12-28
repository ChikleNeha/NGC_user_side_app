-- Constellation Civic: database schema
-- Dialect: SQLite (WAL). Notes for PostgreSQL are marked PG. Timestamps are ISO 8601 UTC text.
-- IDs are ULIDs stored as text. Use SQLAlchemy so the engine can be switched by configuration.
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

-- ============ Reference data (loaded from the organiser CSVs by schema, never hard coded) ============
CREATE TABLE departments (
  department_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  jurisdiction_type TEXT,
  jurisdiction_mapping TEXT,
  contact_channel TEXT,
  webhook_id TEXT,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE categories (            -- the Category Master: source of truth for policy
  category_id TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  subcategory TEXT,
  responsible_department_id TEXT NOT NULL REFERENCES departments(department_id),
  default_assignee TEXT,
  sla_days INTEGER NOT NULL,
  sensitive INTEGER NOT NULL DEFAULT 0,
  identity_hiding INTEGER NOT NULL DEFAULT 0,
  priority TEXT,
  auto_resolution_allowed INTEGER NOT NULL DEFAULT 0,
  CHECK (sensitive = 0 OR auto_resolution_allowed = 0)   -- sensitive categories are never auto resolved
);

-- ============ People and access ============
CREATE TABLE citizens (
  citizen_id TEXT PRIMARY KEY,
  phone_hash TEXT NOT NULL UNIQUE,   -- keyed hash, used for lookup
  phone_enc BLOB NOT NULL,           -- encrypted, used only to send notifications
  phone_last4 TEXT NOT NULL,
  email_enc BLOB,
  preferred_language TEXT NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en','mr','hi')),
  created_at TEXT NOT NULL
);

CREATE TABLE staff_users (
  staff_id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT,
  role TEXT NOT NULL CHECK (role IN ('officer','admin')),
  department_id TEXT REFERENCES departments(department_id),
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE otp_challenges (
  challenge_id TEXT PRIMARY KEY,
  subject_type TEXT NOT NULL CHECK (subject_type IN ('citizen','staff')),
  subject_key TEXT NOT NULL,         -- phone_hash or staff email
  purpose TEXT NOT NULL,             -- file, track, signin
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  ip_hash TEXT,
  device_hash TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_otp_subject ON otp_challenges(subject_key, created_at);

CREATE TABLE sessions (
  session_id TEXT PRIMARY KEY,
  subject_type TEXT NOT NULL CHECK (subject_type IN ('citizen','staff')),
  subject_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  idle_expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);

-- ============ Intake ============
CREATE TABLE intake_sessions (
  session_id TEXT PRIMARY KEY,
  citizen_id TEXT REFERENCES citizens(citizen_id),
  language TEXT NOT NULL,
  filed_for_other INTEGER NOT NULL DEFAULT 0,
  transcript_json TEXT NOT NULL DEFAULT '[]',
  draft_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','submitted','abandoned')),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

-- ============ Complaints ============
CREATE TABLE clusters (
  cluster_id TEXT PRIMARY KEY,
  label TEXT,
  summary_ai TEXT,
  summary_updated_at TEXT,
  department_id TEXT REFERENCES departments(department_id),
  centroid BLOB,                     -- PG: vector(384) with pgvector
  sensitive INTEGER NOT NULL DEFAULT 0,
  member_count INTEGER NOT NULL DEFAULT 0,
  risk_level TEXT CHECK (risk_level IN ('low','medium','high')),
  first_filed_at TEXT,
  last_filed_at TEXT
);

CREATE TABLE complaints (
  complaint_id TEXT PRIMARY KEY,
  public_id TEXT NOT NULL UNIQUE,    -- shown to citizens, e.g. GRV-48213
  citizen_id TEXT REFERENCES citizens(citizen_id),
  filed_by_helper INTEGER NOT NULL DEFAULT 0,
  helper_consent_at TEXT,
  handle TEXT,                       -- private handle for sealed complaints
  language TEXT NOT NULL CHECK (language IN ('en','mr','hi')),
  input_mode TEXT NOT NULL CHECK (input_mode IN ('voice','text','assisted')),
  text_original TEXT NOT NULL,       -- encrypted at rest in production
  text_masked TEXT NOT NULL,         -- personal data removed, safe for models and traces
  summary_ai TEXT,
  category_id TEXT REFERENCES categories(category_id),
  department_id TEXT REFERENCES departments(department_id),
  taluka TEXT,
  locality TEXT,
  sensitive INTEGER NOT NULL DEFAULT 0,
  identity_hidden INTEGER NOT NULL DEFAULT 0,
  urgency TEXT,
  classifier_confidence REAL,
  status TEXT NOT NULL CHECK (status IN ('draft','submitted','triaged','assigned','in_progress','awaiting_info',
    'resolved_pending_confirmation','closed','escalated','reopened','rejected','flagged_for_review')),
  status_changed_at TEXT NOT NULL,
  assigned_staff_id TEXT REFERENCES staff_users(staff_id),
  cluster_id TEXT REFERENCES clusters(cluster_id),
  embedding BLOB,                    -- PG: vector(384)
  embedding_model TEXT,
  discreet_messages INTEGER NOT NULL DEFAULT 1,
  sla_due_at TEXT,
  filed_at TEXT NOT NULL,
  resolved_at TEXT,
  closed_at TEXT,
  reopened_count INTEGER NOT NULL DEFAULT 0,
  data_origin TEXT NOT NULL DEFAULT 'live' CHECK (data_origin IN ('live','synthetic_demo'))
);
CREATE INDEX idx_c_status_dept ON complaints(status, department_id);
CREATE INDEX idx_c_citizen ON complaints(citizen_id);
CREATE INDEX idx_c_cluster ON complaints(cluster_id);
CREATE INDEX idx_c_sla ON complaints(sla_due_at) WHERE status NOT IN ('closed','rejected');
CREATE INDEX idx_c_place ON complaints(taluka, locality, filed_at);

CREATE TABLE cluster_members (
  cluster_id TEXT NOT NULL REFERENCES clusters(cluster_id),
  complaint_id TEXT NOT NULL REFERENCES complaints(complaint_id),
  similarity REAL,
  added_by TEXT NOT NULL CHECK (added_by IN ('agent','officer')),
  unmerged_at TEXT,
  added_at TEXT NOT NULL,
  PRIMARY KEY (cluster_id, complaint_id)
);

CREATE TABLE attachments (
  attachment_id TEXT PRIMARY KEY,
  complaint_id TEXT REFERENCES complaints(complaint_id),
  file_path TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  mime TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

-- ============ Workflow state machine ============
CREATE TABLE status_transitions (    -- the guard table: only these moves are allowed
  from_status TEXT NOT NULL,
  to_status TEXT NOT NULL,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('agent','officer','citizen','system')),
  requires_reason INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (from_status, to_status, actor_type)
);
INSERT INTO status_transitions VALUES
 ('draft','submitted','citizen',0),('draft','submitted','system',0),
 ('submitted','triaged','agent',0),('submitted','flagged_for_review','agent',0),
 ('triaged','assigned','agent',0),('triaged','assigned','officer',0),('triaged','flagged_for_review','agent',0),
 ('flagged_for_review','assigned','officer',0),('flagged_for_review','rejected','officer',1),
 ('assigned','in_progress','officer',0),('in_progress','awaiting_info','officer',0),
 ('awaiting_info','in_progress','citizen',0),('awaiting_info','in_progress','officer',0),
 ('in_progress','resolved_pending_confirmation','officer',0),
 ('resolved_pending_confirmation','closed','citizen',0),('resolved_pending_confirmation','closed','officer',1),
 ('resolved_pending_confirmation','reopened','citizen',0),('closed','reopened','citizen',0),
 ('reopened','in_progress','officer',0),
 ('assigned','escalated','system',0),('in_progress','escalated','system',0),('escalated','in_progress','officer',0);

-- ============ Audit log (append only, hash chained) ============
CREATE TABLE complaint_events (
  event_id INTEGER PRIMARY KEY AUTOINCREMENT,
  complaint_id TEXT REFERENCES complaints(complaint_id),
  actor_type TEXT NOT NULL CHECK (actor_type IN ('agent','officer','admin','citizen','system')),
  actor_id TEXT,
  action TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT,
  reason TEXT,
  detail_json TEXT,
  trace_id TEXT,                     -- links to the masked Langfuse trace
  created_at TEXT NOT NULL,
  prev_hash TEXT NOT NULL,
  hash TEXT NOT NULL                 -- sha256(prev_hash + actor + action + detail + created_at)
);
CREATE INDEX idx_ev_complaint ON complaint_events(complaint_id, event_id);
CREATE TRIGGER ev_no_update BEFORE UPDATE ON complaint_events BEGIN SELECT RAISE(ABORT,'audit log is append only'); END;
CREATE TRIGGER ev_no_delete BEFORE DELETE ON complaint_events BEGIN SELECT RAISE(ABORT,'audit log is append only'); END;
CREATE TRIGGER ev_no_agent_close_sensitive BEFORE INSERT ON complaint_events
WHEN NEW.to_status = 'closed' AND NEW.actor_type IN ('agent','system')
  AND (SELECT sensitive FROM complaints WHERE complaint_id = NEW.complaint_id) = 1
BEGIN SELECT RAISE(ABORT,'sensitive complaints cannot be closed by an agent or the system'); END;

CREATE TABLE promises (              -- dated commitments to the citizen, hash chained
  promise_id TEXT PRIMARY KEY,
  seq INTEGER NOT NULL UNIQUE,
  complaint_id TEXT NOT NULL REFERENCES complaints(complaint_id),
  kind TEXT NOT NULL CHECK (kind IN ('assignment','first_update','resolution')),
  text TEXT NOT NULL,
  due_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','kept','broken')),
  resolved_at TEXT,
  created_at TEXT NOT NULL,
  prev_hash TEXT NOT NULL,
  hash TEXT NOT NULL                 -- covers text and due_at, not status
);
CREATE INDEX idx_pr_due ON promises(status, due_at);

-- ============ Agents and human review ============
CREATE TABLE ai_outputs (
  output_id TEXT PRIMARY KEY,
  complaint_id TEXT REFERENCES complaints(complaint_id),
  cluster_id TEXT REFERENCES clusters(cluster_id),
  kind TEXT NOT NULL CHECK (kind IN ('classification','summary','route_suggestion','similar_cases','risk','draft_reply','cluster_summary','verifier')),
  content_json TEXT NOT NULL,
  model TEXT,
  prompt_version TEXT,
  schema_valid INTEGER NOT NULL DEFAULT 1,
  trace_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_ai_complaint ON ai_outputs(complaint_id, kind, created_at);

CREATE TABLE review_items (
  review_id TEXT PRIMARY KEY,
  complaint_id TEXT NOT NULL REFERENCES complaints(complaint_id),
  rule TEXT NOT NULL,                -- which policy rule put it here
  suggestion_json TEXT NOT NULL,
  confidence_label TEXT CHECK (confidence_label IN ('low','medium','high')),
  evidence_json TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','approved','edited','overridden')),
  decided_by TEXT REFERENCES staff_users(staff_id),
  decided_at TEXT,
  decision_reason TEXT,
  graph_thread_id TEXT,              -- LangGraph thread to resume after the decision
  created_at TEXT NOT NULL,
  CHECK (status <> 'overridden' OR (decision_reason IS NOT NULL AND length(decision_reason) >= 5))
);
CREATE INDEX idx_rev_open ON review_items(status, created_at);

CREATE TABLE sealed_access (         -- every opening of a sealed complaint is recorded
  access_id TEXT PRIMARY KEY,
  complaint_id TEXT NOT NULL REFERENCES complaints(complaint_id),
  staff_id TEXT NOT NULL REFERENCES staff_users(staff_id),
  reason TEXT NOT NULL CHECK (length(reason) >= 5),
  second_approver_id TEXT REFERENCES staff_users(staff_id),
  created_at TEXT NOT NULL
);

CREATE TABLE autonomy_levels (
  category_id TEXT PRIMARY KEY REFERENCES categories(category_id),
  level INTEGER NOT NULL DEFAULT 0 CHECK (level BETWEEN 0 AND 2),
  ceiling INTEGER NOT NULL DEFAULT 2 CHECK (ceiling BETWEEN 0 AND 2),   -- derived from the Category Master
  accepted INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT,
  updated_at TEXT,
  CHECK (level <= ceiling)
);
CREATE TABLE autonomy_decisions (
  decision_id TEXT PRIMARY KEY,
  category_id TEXT NOT NULL REFERENCES categories(category_id),
  complaint_id TEXT REFERENCES complaints(complaint_id),
  outcome TEXT NOT NULL CHECK (outcome IN ('accepted','edited','overridden')),
  staff_id TEXT REFERENCES staff_users(staff_id),
  created_at TEXT NOT NULL
);

CREATE TABLE risk_scores (
  complaint_id TEXT NOT NULL REFERENCES complaints(complaint_id),
  kind TEXT NOT NULL CHECK (kind IN ('sla_breach','recurrence')),
  score REAL NOT NULL,
  factors_json TEXT,
  computed_at TEXT NOT NULL,
  PRIMARY KEY (complaint_id, kind)
);

-- ============ Citizen feedback and notifications ============
CREATE TABLE feedback (
  feedback_id TEXT PRIMARY KEY,
  complaint_id TEXT NOT NULL REFERENCES complaints(complaint_id),
  confirmed_resolved INTEGER NOT NULL,
  rating INTEGER CHECK (rating BETWEEN 1 AND 5),
  comment TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE notifications (         -- outbox: written in the same transaction as the state change
  notification_id TEXT PRIMARY KEY,
  complaint_id TEXT REFERENCES complaints(complaint_id),
  channel TEXT NOT NULL CHECK (channel IN ('sms','email','push')),
  recipient_type TEXT NOT NULL CHECK (recipient_type IN ('citizen','staff')),
  recipient_id TEXT NOT NULL,
  template_key TEXT NOT NULL,
  language TEXT NOT NULL,
  discreet INTEGER NOT NULL DEFAULT 1,
  body TEXT NOT NULL,                -- discreet messages never contain complaint details
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','failed','dead')),
  attempts INTEGER NOT NULL DEFAULT 0,
  provider_ref TEXT,
  error TEXT,
  created_at TEXT NOT NULL,
  sent_at TEXT
);
CREATE INDEX idx_n_queue ON notifications(status, created_at);

CREATE TABLE integration_events (    -- n8n and other webhooks, retried until delivered
  event_id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  target TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','failed','dead')),
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  sent_at TEXT
);

-- ============ Operations, evaluation and safety ============
CREATE TABLE ingest_jobs (
  job_id TEXT PRIMARY KEY,
  file_kind TEXT NOT NULL CHECK (file_kind IN ('categories','departments','history')),
  filename TEXT NOT NULL,
  rows_ok INTEGER NOT NULL DEFAULT 0,
  rows_rejected INTEGER NOT NULL DEFAULT 0,
  errors_json TEXT,
  created_by TEXT REFERENCES staff_users(staff_id),
  created_at TEXT NOT NULL
);

CREATE TABLE eval_cases (
  case_id TEXT PRIMARY KEY,
  language TEXT NOT NULL,
  text TEXT NOT NULL,
  expected_category_id TEXT REFERENCES categories(category_id),
  expected_sensitive INTEGER NOT NULL,
  tag TEXT                           -- e.g. disguised_sensitive, injection, duplicate
);
CREATE TABLE eval_runs (
  run_id TEXT PRIMARY KEY,
  started_at TEXT NOT NULL,
  model TEXT,
  metrics_json TEXT
);
CREATE TABLE eval_results (
  run_id TEXT NOT NULL REFERENCES eval_runs(run_id),
  case_id TEXT NOT NULL REFERENCES eval_cases(case_id),
  predicted_category_id TEXT,
  predicted_sensitive INTEGER,
  correct INTEGER NOT NULL,
  latency_ms INTEGER,
  trace_id TEXT,
  PRIMARY KEY (run_id, case_id)
);

CREATE TABLE idempotency_keys (
  idem_key TEXT PRIMARY KEY,
  subject_id TEXT,
  endpoint TEXT NOT NULL,
  response_hash TEXT,
  created_at TEXT NOT NULL
);
