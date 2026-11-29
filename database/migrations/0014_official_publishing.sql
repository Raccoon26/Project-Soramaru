CREATE TABLE official_operator_scopes (
  grant_id TEXT NOT NULL REFERENCES content_operator_grants(id),
  kind TEXT NOT NULL CHECK(kind IN ('word','voice','radio','post','notice','gallery','download')),
  PRIMARY KEY(grant_id,kind)
) STRICT;
-- statement
CREATE TABLE official_publications (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
  owner_id TEXT NOT NULL REFERENCES members(id),
  identity_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('word','voice','radio','post','notice','gallery')),
  body TEXT NOT NULL CHECK(json_valid(body)),
  state TEXT NOT NULL CHECK(state IN ('draft','released','withdrawn','cancelled')),
  publish_at INTEGER NOT NULL CHECK(publish_at>=0),
  word_date TEXT CHECK(word_date IS NULL OR (kind='word' AND length(word_date)=10)),
  version INTEGER NOT NULL CHECK(version>0),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  mutation TEXT NOT NULL,
  authorization_id TEXT NOT NULL,
  authorization_until INTEGER NOT NULL CHECK(authorization_until>=0),
  retired_at INTEGER CHECK(retired_at>=updated_at),
  FOREIGN KEY(identity_id,owner_id) REFERENCES official_identities(id,member_id)
) STRICT;
-- statement
CREATE UNIQUE INDEX official_word_day ON official_publications(word_date)
  WHERE kind='word' AND word_date IS NOT NULL AND state IN ('draft','released');
-- statement
CREATE INDEX official_history ON official_publications(owner_id,updated_at DESC,id DESC);
-- statement
CREATE INDEX official_retirement_due ON official_publications(updated_at,id)
  WHERE state IN ('withdrawn','cancelled') AND retired_at IS NULL;
-- statement
CREATE TABLE official_media_pool (
  id INTEGER PRIMARY KEY CHECK(id=1),
  held_bytes INTEGER NOT NULL CHECK(held_bytes BETWEEN 0 AND 3000000000)
) STRICT;
-- statement
INSERT INTO official_media_pool VALUES(1,0);
-- statement
ALTER TABLE media_reservations ADD COLUMN official_publication TEXT REFERENCES official_publications(id);
-- statement
CREATE INDEX official_media_refs ON media_reservations(official_publication,state,id) WHERE official_publication IS NOT NULL;
-- statement
CREATE INDEX official_media_owner_active ON media_reservations(owner_id,reserved_bytes)
  WHERE official_publication IS NOT NULL AND state NOT IN ('cancelled','expired','deleted');
-- statement
CREATE TRIGGER official_reservation_immutable BEFORE UPDATE OF official_publication ON media_reservations
BEGIN SELECT RAISE(ABORT,'immutable_official_reservation'); END;
-- statement
CREATE TRIGGER official_capacity_insert AFTER INSERT ON media_reservations
WHEN NEW.official_publication IS NOT NULL
BEGIN UPDATE official_media_pool SET held_bytes=held_bytes+2*NEW.reserved_bytes WHERE id=1; END;
-- statement
CREATE TRIGGER official_capacity_settle AFTER UPDATE OF quarantine_released ON media_reservations
WHEN NEW.official_publication IS NOT NULL AND OLD.quarantine_released=0 AND NEW.quarantine_released=1
AND NEW.state IN ('approved','attached')
BEGIN UPDATE official_media_pool SET held_bytes=held_bytes-NEW.reserved_bytes WHERE id=1; END;
-- statement
CREATE TRIGGER official_capacity_release AFTER UPDATE OF state ON media_reservations
WHEN NEW.official_publication IS NOT NULL AND OLD.state='deleting' AND NEW.state IN ('cancelled','expired','deleted')
BEGIN UPDATE official_media_pool SET held_bytes=held_bytes-(2-NEW.quarantine_released)*NEW.reserved_bytes WHERE id=1; END;
-- statement
CREATE TABLE official_audio_inspections (
  media_id TEXT PRIMARY KEY NOT NULL REFERENCES media_objects(id) ON DELETE CASCADE,
  duration_ms INTEGER NOT NULL CHECK(duration_ms BETWEEN 1 AND 1500000),
  sample_rate INTEGER NOT NULL CHECK(sample_rate IN (44100,48000)),
  channels INTEGER NOT NULL CHECK(channels IN (1,2)),
  bitrate_kbps INTEGER NOT NULL CHECK(bitrate_kbps IN (96,128))
) STRICT;
-- statement
CREATE TABLE official_track_order (
  track_id TEXT PRIMARY KEY NOT NULL REFERENCES audio_tracks(id) ON DELETE CASCADE,
  content_id TEXT NOT NULL REFERENCES audio_catalog(content_id),
  sort_index INTEGER NOT NULL CHECK(sort_index BETWEEN 0 AND 19),
  UNIQUE(content_id,sort_index)
) STRICT;
-- statement
CREATE TABLE official_publication_audit (
  id TEXT PRIMARY KEY NOT NULL,
  publication_id TEXT NOT NULL REFERENCES official_publications(id),
  owner_id TEXT NOT NULL REFERENCES members(id),
  action TEXT NOT NULL CHECK(action IN ('created','edited','released','withdrawn','cancelled')),
  version INTEGER NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;
-- statement
CREATE INDEX official_publication_audit_history ON official_publication_audit(publication_id,version);
-- statement
CREATE TABLE official_link_approvals (
  url TEXT PRIMARY KEY NOT NULL CHECK(length(url) BETWEEN 10 AND 500),
  reviewed_by TEXT NOT NULL REFERENCES members(id),
  reviewed_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL CHECK(expires_at>reviewed_at),
  revoked_at INTEGER CHECK(revoked_at>=reviewed_at)
) STRICT;
-- statement
CREATE VIEW official_publishing_grants(id,member_id,kind,starts_at,ends_at) AS
  SELECT id,member_id,'*',starts_at,coalesce(ends_at,9007199254740991)
    FROM role_grants WHERE role='artist' AND revoked_at IS NULL
  UNION ALL
  SELECT g.id,g.member_id,s.kind,g.starts_at,g.ends_at FROM content_operator_grants g
    JOIN official_operator_scopes s ON s.grant_id=g.id WHERE g.revoked_at IS NULL;
-- statement
CREATE INDEX official_publication_authorization ON official_publications(authorization_id,kind);
-- statement
CREATE TRIGGER official_revoke_artist AFTER UPDATE OF revoked_at,ends_at ON role_grants
WHEN NEW.role='artist'
BEGIN
  UPDATE official_publications SET authorization_until=min(authorization_until,coalesce(NEW.revoked_at,NEW.ends_at,authorization_until))
    WHERE authorization_id=NEW.id;
END;
-- statement
CREATE TRIGGER official_revoke_operator AFTER UPDATE OF revoked_at,ends_at ON content_operator_grants
BEGIN
  UPDATE official_publications SET authorization_until=min(authorization_until,coalesce(NEW.revoked_at,NEW.ends_at))
    WHERE authorization_id=NEW.id;
END;
-- statement
CREATE TRIGGER official_revoke_identity AFTER UPDATE OF active ON official_identities WHEN NEW.active=0
BEGIN UPDATE official_publications SET authorization_until=0 WHERE identity_id=NEW.id; END;
-- statement
CREATE TRIGGER official_revoke_scope AFTER DELETE ON official_operator_scopes
BEGIN
  UPDATE official_publications SET authorization_until=0 WHERE authorization_id=OLD.grant_id AND kind=OLD.kind;
  UPDATE audio_catalog SET download_allowed=0 WHERE OLD.kind='download' AND content_id IN (
    SELECT id FROM official_publications WHERE authorization_id=OLD.grant_id);
END;
-- statement
CREATE TRIGGER official_admin_separation AFTER INSERT ON role_grants WHEN NEW.role='administrator' AND NEW.revoked_at IS NULL
BEGIN UPDATE official_publications SET authorization_until=min(authorization_until,NEW.starts_at) WHERE owner_id=NEW.member_id; END;
