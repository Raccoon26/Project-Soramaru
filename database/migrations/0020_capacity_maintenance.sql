CREATE INDEX retention_notifications_created ON notifications(created_at,id);
-- statement
CREATE INDEX retention_notification_reads ON notification_reads(notification_id);
-- statement
CREATE INDEX retention_push_activity ON push_installations(updated_at,id);
-- statement
CREATE INDEX retention_push_session ON push_installations(session_id);
-- statement
CREATE INDEX retention_push_installation_attempts ON push_attempts(installation_id,state);
-- statement
CREATE INDEX retention_push_notification_attempts ON push_attempts(notification_id,state);
-- statement
CREATE INDEX retention_receipt_expiry ON deletion_progress(receipt_expires_at,request_id) WHERE receipt_digest IS NOT NULL;
-- statement
CREATE INDEX dashboard_open_jobs ON scheduled_jobs(run_at,id) WHERE state IN ('ready','leased','dead');
-- statement
CREATE INDEX dashboard_audit_scope ON staff_audit(scope,created_at DESC,id DESC);
