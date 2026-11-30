CREATE TABLE notification_entries (
  sequence INTEGER PRIMARY KEY AUTOINCREMENT,
  notification_id TEXT NOT NULL UNIQUE REFERENCES notifications(id) ON DELETE CASCADE,
  actor_id TEXT REFERENCES members(id),
  post_id TEXT,
  comment_id TEXT,
  source_version INTEGER NOT NULL DEFAULT 1 CHECK(source_version>=1)
) STRICT;
-- statement
CREATE INDEX notification_actor ON notification_entries(actor_id,notification_id);
-- statement
CREATE TABLE notification_watermarks (
  member_id TEXT PRIMARY KEY NOT NULL REFERENCES members(id),
  sequence INTEGER NOT NULL CHECK(sequence>=0)
) STRICT;
-- statement
CREATE TABLE notification_preferences (
  member_id TEXT PRIMARY KEY NOT NULL REFERENCES members(id),
  enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
  muted TEXT NOT NULL CHECK(json_valid(muted) AND json_type(muted)='array'),
  version INTEGER NOT NULL CHECK(version>=1),
  updated_at INTEGER NOT NULL
) STRICT;
-- statement
CREATE TABLE personal_notices (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
  recipient_id TEXT NOT NULL REFERENCES members(id),
  issuer_id TEXT NOT NULL REFERENCES members(id),
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 120),
  body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 2500),
  publish_at INTEGER NOT NULL,
  withdrawn_at INTEGER,
  version INTEGER NOT NULL DEFAULT 1 CHECK(version>=1)
) STRICT;
-- statement
CREATE INDEX personal_notice_recipient ON personal_notices(recipient_id,publish_at DESC,id);
-- statement
CREATE TABLE push_installations (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
  member_id TEXT NOT NULL REFERENCES members(id),
  session_id TEXT NOT NULL REFERENCES member_sessions(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK(platform IN ('android','ios')),
  token_digest TEXT NOT NULL UNIQUE CHECK(length(token_digest)=64),
  encrypted_token TEXT NOT NULL,
  permission TEXT NOT NULL CHECK(permission IN ('authorized','provisional')),
  updated_at INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK(version>=1)
) STRICT;
-- statement
CREATE INDEX push_installation_member ON push_installations(member_id,updated_at DESC,id);
-- statement
CREATE TABLE push_attempts (
  notification_id TEXT NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  installation_id TEXT NOT NULL REFERENCES push_installations(id) ON DELETE CASCADE,
  token_version INTEGER NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('queued','sending','sent','skipped','retry','failed')),
  attempts INTEGER NOT NULL CHECK(attempts BETWEEN 0 AND 5),
  retry_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(notification_id,installation_id)
) STRICT;
-- statement
CREATE INDEX push_attempts_due ON push_attempts(state,retry_at,notification_id,installation_id);
-- statement
CREATE TABLE support_tickets (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
  member_id TEXT NOT NULL REFERENCES members(id),
  category TEXT NOT NULL,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 100),
  body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 3000),
  app_version TEXT,
  submitted_at INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'received' CHECK(state IN ('received','closed')),
  fingerprint TEXT NOT NULL CHECK(length(fingerprint)=64)
) STRICT;
-- statement
CREATE INDEX support_tickets_member ON support_tickets(member_id,submitted_at DESC,id);
-- statement
CREATE INDEX support_tickets_repeat ON support_tickets(member_id,fingerprint,submitted_at DESC);
-- statement
CREATE TABLE deletion_progress (
  request_id TEXT PRIMARY KEY NOT NULL REFERENCES deletion_requests(id),
  stage TEXT NOT NULL CHECK(stage IN ('database','media','identity','review','completed')),
  cursor INTEGER NOT NULL DEFAULT 0 CHECK(cursor>=0),
  receipt_digest TEXT UNIQUE CHECK(length(receipt_digest)=64),
  receipt_expires_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
) STRICT;
-- statement
CREATE INDEX media_deletion_owner ON media_reservations(owner_id,state,id);
-- statement
CREATE INDEX outbox_member_recipient ON outbox(json_extract(event_payload,'$.recipientId'),id);
-- statement
CREATE INDEX outbox_member_actor ON outbox(json_extract(event_payload,'$.actorId'),id);
