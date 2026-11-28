CREATE TABLE audio_catalog (
  content_id TEXT PRIMARY KEY NOT NULL REFERENCES content_items(id),
  identity_id TEXT NOT NULL REFERENCES official_identities(id),
  cover_id TEXT REFERENCES media_objects(id),
  description TEXT NOT NULL DEFAULT '' CHECK(length(description)<=2000),
  rights_state TEXT NOT NULL CHECK(rights_state IN ('pending','approved','synthetic','withdrawn')),
  rights_expires_at INTEGER CHECK(rights_expires_at>=0),
  stream_allowed INTEGER NOT NULL DEFAULT 0 CHECK(stream_allowed IN (0,1)),
  download_allowed INTEGER NOT NULL DEFAULT 0 CHECK(download_allowed IN (0,1))
) STRICT;
-- statement
CREATE TRIGGER audio_catalog_identity BEFORE INSERT ON audio_catalog
WHEN NOT EXISTS (SELECT 1 FROM content_items c JOIN official_identities o ON o.id=NEW.identity_id
  WHERE c.id=NEW.content_id AND c.kind IN ('voice','radio','word') AND c.publisher_id=o.member_id)
BEGIN SELECT RAISE(ABORT,'invalid_audio_publisher'); END;
-- statement
CREATE TRIGGER audio_catalog_binding BEFORE UPDATE OF content_id,identity_id ON audio_catalog
WHEN OLD.content_id<>NEW.content_id OR OLD.identity_id<>NEW.identity_id
BEGIN SELECT RAISE(ABORT,'immutable_audio_publisher'); END;
-- statement
CREATE TABLE audio_tracks (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
  content_id TEXT NOT NULL REFERENCES audio_catalog(content_id),
  position INTEGER NOT NULL CHECK(position BETWEEN 0 AND 19),
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 120),
  media_id TEXT NOT NULL UNIQUE REFERENCES media_objects(id),
  duration_ms INTEGER NOT NULL CHECK(duration_ms BETWEEN 1 AND 1500000),
  sample_rate INTEGER NOT NULL CHECK(sample_rate IN (44100,48000)),
  channels INTEGER NOT NULL CHECK(channels BETWEEN 1 AND 2),
  bitrate_kbps INTEGER NOT NULL CHECK(bitrate_kbps IN (96,128)),
  UNIQUE(content_id,position)
) STRICT;
-- statement
CREATE TRIGGER audio_track_media BEFORE INSERT ON audio_tracks
WHEN NOT EXISTS (SELECT 1 FROM content_items c JOIN media_objects m ON m.owner_id=c.publisher_id
  JOIN media_reservations r ON r.id=m.id
  WHERE c.id=NEW.content_id AND c.state<>'deleted' AND m.id=NEW.media_id AND m.mime='audio/mp4'
    AND r.state IN ('approved','attached'))
BEGIN SELECT RAISE(ABORT,'invalid_audio_media'); END;
-- statement
CREATE TRIGGER audio_track_binding BEFORE UPDATE OF content_id,media_id ON audio_tracks
WHEN OLD.content_id<>NEW.content_id OR OLD.media_id<>NEW.media_id
BEGIN SELECT RAISE(ABORT,'immutable_audio_media'); END;
-- statement
CREATE TRIGGER audio_media_retain BEFORE UPDATE OF state ON media_reservations
WHEN NEW.state='deleting' AND EXISTS(SELECT 1 FROM audio_tracks t WHERE t.media_id=NEW.id)
BEGIN SELECT RAISE(ABORT,'referenced_audio_media'); END;
-- statement
CREATE TRIGGER audio_cover_insert BEFORE INSERT ON audio_catalog
WHEN NEW.cover_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM media_objects m
  JOIN media_reservations r ON r.id=m.id JOIN content_items c ON c.publisher_id=m.owner_id
  WHERE m.id=NEW.cover_id AND c.id=NEW.content_id AND r.purpose='gallery' AND r.state IN ('approved','attached'))
BEGIN SELECT RAISE(ABORT,'invalid_audio_cover'); END;
-- statement
CREATE TRIGGER audio_cover_update BEFORE UPDATE OF cover_id ON audio_catalog
WHEN NEW.cover_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM media_objects m
  JOIN media_reservations r ON r.id=m.id JOIN content_items c ON c.publisher_id=m.owner_id
  WHERE m.id=NEW.cover_id AND c.id=NEW.content_id AND r.purpose='gallery' AND r.state IN ('approved','attached'))
BEGIN SELECT RAISE(ABORT,'invalid_audio_cover'); END;
-- statement
CREATE INDEX audio_cover_reference ON audio_catalog(cover_id) WHERE cover_id IS NOT NULL;
-- statement
CREATE TABLE audio_search_documents (
  content_id TEXT NOT NULL UNIQUE REFERENCES audio_catalog(content_id),
  kind TEXT NOT NULL CHECK(kind IN ('voice','radio','word')),
  version INTEGER NOT NULL CHECK(version>=1),
  prefix TEXT NOT NULL CHECK(length(prefix)<=240),
  body TEXT NOT NULL CHECK(length(body)<=4800)
) STRICT;
-- statement
CREATE INDEX audio_search_prefix ON audio_search_documents(kind,prefix,content_id);
-- statement
CREATE VIRTUAL TABLE audio_search_fts USING fts5(body,tokenize='trigram');
-- statement
CREATE TRIGGER audio_search_insert AFTER INSERT ON audio_search_documents
BEGIN INSERT INTO audio_search_fts(rowid,body) VALUES(NEW.rowid,NEW.body); END;
-- statement
CREATE TRIGGER audio_search_update AFTER UPDATE ON audio_search_documents
BEGIN
  DELETE FROM audio_search_fts WHERE rowid=OLD.rowid;
  INSERT INTO audio_search_fts(rowid,body) VALUES(NEW.rowid,NEW.body);
END;
-- statement
CREATE TRIGGER audio_search_delete AFTER DELETE ON audio_search_documents
BEGIN DELETE FROM audio_search_fts WHERE rowid=OLD.rowid; END;
