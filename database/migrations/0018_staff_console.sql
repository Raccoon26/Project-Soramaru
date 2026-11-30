CREATE TABLE staff_scopes (
  grant_id TEXT NOT NULL REFERENCES role_grants(id),
  scope TEXT NOT NULL CHECK(scope IN ('members','moderation','support','privacy','official','rights','operations','audit','recovery','approvals')),
  PRIMARY KEY(grant_id,scope)
) STRICT;
-- statement
CREATE TABLE staff_registration_slots (
  member_id TEXT PRIMARY KEY REFERENCES members(id),
  grant_id TEXT NOT NULL REFERENCES role_grants(id),
  handoff_digest TEXT NOT NULL UNIQUE CHECK(length(handoff_digest)=64),
  expires_at INTEGER NOT NULL
) STRICT;
-- statement
ALTER TABLE staff_credentials ADD COLUMN alias TEXT NOT NULL DEFAULT 'パスキー' CHECK(length(alias) BETWEEN 1 AND 40);
-- statement
ALTER TABLE staff_credentials ADD COLUMN device_type TEXT NOT NULL DEFAULT 'singleDevice' CHECK(device_type IN ('singleDevice','multiDevice'));
-- statement
ALTER TABLE staff_credentials ADD COLUMN created_at INTEGER NOT NULL DEFAULT 0;
-- statement
CREATE INDEX staff_credentials_member ON staff_credentials(member_id,revoked_at,id);
-- statement
ALTER TABLE staff_challenges ADD COLUMN kind TEXT NOT NULL DEFAULT 'login' CHECK(kind IN ('login','registration','step_up'));
-- statement
ALTER TABLE staff_challenges ADD COLUMN grant_id TEXT REFERENCES role_grants(id);
-- statement
ALTER TABLE staff_challenges ADD COLUMN session_id TEXT;
-- statement
ALTER TABLE staff_challenges ADD COLUMN purpose_digest TEXT;
-- statement
CREATE INDEX staff_challenge_expiry ON staff_challenges(expires_at);
-- statement
CREATE TABLE staff_sessions (
  id TEXT PRIMARY KEY CHECK(length(id)=36),
  token_digest TEXT NOT NULL UNIQUE CHECK(length(token_digest)=64),
  member_id TEXT NOT NULL REFERENCES members(id),
  grant_id TEXT NOT NULL REFERENCES role_grants(id),
  credential_id TEXT NOT NULL REFERENCES staff_credentials(id) ON DELETE CASCADE,
  firebase_auth_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  idle_until INTEGER NOT NULL,
  expires_at INTEGER NOT NULL CHECK(expires_at>created_at),
  revoked_at INTEGER
) STRICT;
-- statement
CREATE INDEX staff_session_expiry ON staff_sessions(idle_until,id);
-- statement
CREATE TABLE staff_action_proofs (
  digest TEXT PRIMARY KEY CHECK(length(digest)=64),
  session_id TEXT NOT NULL REFERENCES staff_sessions(id) ON DELETE CASCADE,
  purpose_digest TEXT NOT NULL CHECK(length(purpose_digest)=64),
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER
) STRICT;
-- statement
CREATE INDEX staff_proof_expiry ON staff_action_proofs(expires_at);
-- statement
CREATE TABLE staff_role_requests (
  id TEXT PRIMARY KEY CHECK(length(id)=36),
  target_id TEXT NOT NULL REFERENCES members(id),
  requested_by TEXT NOT NULL REFERENCES members(id),
  reviewed_by TEXT REFERENCES members(id),
  role TEXT NOT NULL CHECK(role IN ('artist','content_operator','administrator')),
  identity_label TEXT NOT NULL CHECK(length(identity_label) BETWEEN 1 AND 60),
  scopes TEXT NOT NULL CHECK(json_valid(scopes) AND json_type(scopes)='array'),
  state TEXT NOT NULL CHECK(state IN ('pending','approved','rejected','active','revoked')),
  created_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL CHECK(ends_at>created_at),
  version INTEGER NOT NULL DEFAULT 1,
  CHECK(target_id<>requested_by AND (reviewed_by IS NULL OR (reviewed_by<>requested_by AND reviewed_by<>target_id)))
) STRICT;
-- statement
CREATE INDEX staff_role_queue ON staff_role_requests(state,created_at DESC,id);
-- statement
CREATE TABLE staff_audit (
  id TEXT PRIMARY KEY CHECK(length(id)=36),
  actor_id TEXT NOT NULL REFERENCES members(id),
  scope TEXT NOT NULL,
  action TEXT NOT NULL,
  target_id TEXT NOT NULL,
  reason_code TEXT NOT NULL,
  prior_version INTEGER,
  next_version INTEGER,
  created_at INTEGER NOT NULL,
  request_id TEXT NOT NULL CHECK(length(request_id)=36)
) STRICT;
-- statement
CREATE INDEX staff_audit_feed ON staff_audit(created_at DESC,id DESC);
-- statement
CREATE TRIGGER staff_audit_no_edit BEFORE UPDATE ON staff_audit
BEGIN SELECT RAISE(ABORT,'staff_audit_append_only'); END;
-- statement
CREATE TRIGGER staff_audit_no_delete BEFORE DELETE ON staff_audit
BEGIN SELECT RAISE(ABORT,'staff_audit_append_only'); END;
-- statement
CREATE TABLE staff_report_cases (
  report_id TEXT PRIMARY KEY REFERENCES community_reports(id) ON DELETE CASCADE,
  assignee_id TEXT REFERENCES members(id),
  state TEXT NOT NULL CHECK(state IN ('new','reviewing','resolved','dismissed','needs_information','reopened')),
  priority TEXT NOT NULL CHECK(priority IN ('normal','urgent')),
  updated_at INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
) STRICT;
-- statement
CREATE INDEX staff_report_queue ON staff_report_cases(state,priority,updated_at,report_id);
-- statement
ALTER TABLE support_tickets ADD COLUMN assignee_id TEXT REFERENCES members(id);
-- statement
ALTER TABLE support_tickets ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
-- statement
CREATE TABLE staff_support_actions (
  id TEXT PRIMARY KEY CHECK(length(id)=36),
  ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  actor_id TEXT NOT NULL REFERENCES members(id),
  internal_note TEXT CHECK(length(internal_note)<=2500),
  notice_id TEXT REFERENCES personal_notices(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  CHECK(internal_note IS NULL OR notice_id IS NULL)
) STRICT;
-- statement
CREATE INDEX staff_support_history ON staff_support_actions(ticket_id,created_at,id);
-- statement
CREATE TABLE staff_sanctions (
  id TEXT PRIMARY KEY CHECK(length(id)=36),
  member_id TEXT NOT NULL REFERENCES members(id),
  actor_id TEXT NOT NULL REFERENCES members(id),
  report_id TEXT REFERENCES community_reports(id),
  reason_code TEXT NOT NULL,
  starts_at INTEGER NOT NULL,
  ends_at INTEGER CHECK(ends_at>starts_at),
  lifted_at INTEGER
) STRICT;
-- statement
CREATE UNIQUE INDEX staff_sanctions_live ON staff_sanctions(member_id) WHERE lifted_at IS NULL;
-- statement
CREATE INDEX staff_sanctions_due ON staff_sanctions(ends_at,id) WHERE lifted_at IS NULL;
-- statement
CREATE TABLE staff_rights_decisions (
  id TEXT PRIMARY KEY CHECK(length(id)=36),
  target_kind TEXT NOT NULL CHECK(target_kind IN ('publication','badge','card','stamp','link')),
  target_id TEXT NOT NULL,
  rights_ref TEXT NOT NULL CHECK(rights_ref IN ('R01','R02','R03','R04','R05')),
  evidence_ref TEXT NOT NULL CHECK(length(evidence_ref) BETWEEN 4 AND 80),
  scope TEXT NOT NULL CHECK(json_valid(scope)),
  state TEXT NOT NULL CHECK(state IN ('synthetic','withdrawn')),
  actor_id TEXT NOT NULL REFERENCES members(id),
  starts_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL CHECK(expires_at>starts_at)
) STRICT;
-- statement
CREATE INDEX staff_rights_target ON staff_rights_decisions(target_kind,target_id,starts_at DESC,id);
-- statement
CREATE TABLE staff_recovery_cases (
  id TEXT PRIMARY KEY CHECK(length(id)=36),
  kind TEXT NOT NULL CHECK(kind IN ('restore','credential_recovery','privacy_review','content_deletion')),
  subject_id TEXT NOT NULL,
  requested_by TEXT NOT NULL REFERENCES members(id),
  reviewed_by TEXT REFERENCES members(id),
  state TEXT NOT NULL CHECK(state IN ('pending','approved','rejected')),
  reason_code TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  CHECK(reviewed_by IS NULL OR reviewed_by<>requested_by)
) STRICT;
-- statement
CREATE INDEX staff_recovery_queue ON staff_recovery_cases(state,created_at DESC,id);
-- statement
CREATE TABLE staff_backup_manifests (
  id TEXT PRIMARY KEY CHECK(length(id)=36),
  recorded_by TEXT NOT NULL REFERENCES members(id),
  sha256 TEXT NOT NULL CHECK(length(sha256)=64 AND sha256 NOT GLOB '*[^0-9a-f]*'),
  schema_version INTEGER NOT NULL CHECK(schema_version>0),
  verified_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;
-- statement
CREATE TABLE staff_service_notices (
  id TEXT PRIMARY KEY CHECK(length(id)=36),
  issuer_id TEXT NOT NULL REFERENCES members(id),
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 120),
  body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 2500),
  publish_at INTEGER NOT NULL,
  withdrawn_at INTEGER,
  version INTEGER NOT NULL DEFAULT 1
) STRICT;
-- statement
CREATE INDEX staff_service_notices_due ON staff_service_notices(publish_at,id) WHERE withdrawn_at IS NULL;
-- statement
CREATE TABLE staff_limits (
  name TEXT PRIMARY KEY CHECK(name IN ('total','owner','official')),
  byte_limit INTEGER NOT NULL CHECK(byte_limit BETWEEN 1 AND 8000000000),
  version INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
) STRICT;
