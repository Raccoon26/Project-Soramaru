DROP INDEX inbox_unread;
-- statement
ALTER TABLE notifications RENAME COLUMN read_at TO legacy_read_at;
-- statement
ALTER TABLE notifications ADD COLUMN read_at INTEGER
  CHECK(read_at IS NULL OR (recipient_id IS NOT NULL AND read_at>=created_at));
-- statement
UPDATE notifications SET read_at=legacy_read_at WHERE legacy_read_at IS NOT NULL;
-- statement
ALTER TABLE notifications DROP COLUMN legacy_read_at;
-- statement
CREATE INDEX inbox_unread ON notifications(recipient_id,read_at,created_at DESC,id DESC) WHERE recipient_id IS NOT NULL;
