ALTER TABLE stamp_items ADD COLUMN media_id TEXT REFERENCES media_objects(id) ON DELETE SET NULL;
-- statement
CREATE TABLE staff_editorial_reviews (
  id TEXT PRIMARY KEY CHECK(length(id)=36),
  subject TEXT NOT NULL CHECK(length(subject) BETWEEN 10 AND 500),
  kind TEXT NOT NULL CHECK(kind IN ('external_link','publication_revision')),
  state TEXT NOT NULL CHECK(state IN ('pending','approved','rejected','withdrawn')),
  version INTEGER NOT NULL DEFAULT 1 CHECK(version>=1),
  opened_by TEXT NOT NULL REFERENCES members(id),
  reviewed_by TEXT REFERENCES members(id),
  created_at INTEGER NOT NULL,
  expires_at INTEGER CHECK(expires_at>created_at),
  CHECK(reviewed_by IS NULL OR reviewed_by<>opened_by)
) STRICT;
-- statement
CREATE INDEX staff_editorial_recent ON staff_editorial_reviews(created_at DESC,id DESC);
-- statement
CREATE UNIQUE INDEX staff_editorial_pending ON staff_editorial_reviews(kind,subject) WHERE state='pending';
