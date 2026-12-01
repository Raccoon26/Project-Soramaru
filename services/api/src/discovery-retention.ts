import { query } from './platform.ts';
import type { Database } from './platform.ts';

const day=86_400_000;
const maximum=20;

export async function retentionDue(db:Database,now:number) {
  return Boolean(await query(db,`SELECT 1 AS due WHERE
    EXISTS(SELECT 1 FROM idempotency_keys WHERE expires_at<?1-86400000)
    OR EXISTS(SELECT 1 FROM rate_limits WHERE window<?2)
    OR EXISTS(SELECT 1 FROM outbox INDEXED BY delivered_outbox_cleanup
      WHERE delivered_at IS NOT NULL AND delivered_at<?1-2592000000)
    OR EXISTS(SELECT 1 FROM notifications WHERE created_at<?1-7776000000)
    OR EXISTS(SELECT 1 FROM push_installations WHERE updated_at<?1-2592000000)
    OR EXISTS(SELECT 1 FROM deletion_progress WHERE receipt_digest IS NOT NULL AND receipt_expires_at<=?1)`,
  now,Math.floor((now-2*day)/60_000)).first());
}

export function pruneDiscoveryData(db:Database,now:number) {
  const notificationCandidates=`WITH oldest AS MATERIALIZED (
      SELECT id FROM notifications WHERE created_at<? ORDER BY created_at,id LIMIT 80
    ), expired AS MATERIALIZED (SELECT id FROM oldest WHERE NOT EXISTS(
      SELECT 1 FROM push_attempts p WHERE p.notification_id=oldest.id AND p.state IN ('queued','sending','retry')))`;
  const inactiveInstallations=`WITH oldest AS MATERIALIZED (
      SELECT id FROM push_installations WHERE updated_at<? ORDER BY updated_at,id LIMIT 80
    ), expired AS MATERIALIZED (SELECT id FROM oldest WHERE NOT EXISTS(
      SELECT 1 FROM push_attempts p WHERE p.installation_id=oldest.id AND p.state IN ('queued','sending','retry')))`;
  return db.batch([
    query(db,`DELETE FROM idempotency_keys WHERE rowid IN (
      SELECT rowid FROM idempotency_keys WHERE expires_at<? ORDER BY expires_at LIMIT ?)`,now-day,maximum),
    // Ordinary admission windows use UTC minute numbers. Mail cooldowns use milliseconds.
    query(db,`DELETE FROM rate_limits WHERE scope IN (
      SELECT scope FROM rate_limits WHERE window<? ORDER BY window,scope LIMIT ?)`,
    Math.floor((now-2*day)/60_000),maximum),
    query(db,`DELETE FROM outbox WHERE id IN (
      SELECT o.id FROM outbox o INDEXED BY delivered_outbox_cleanup JOIN scheduled_jobs j ON j.id=o.job_id
      WHERE o.delivered_at IS NOT NULL AND o.delivered_at<? AND j.state='done' AND j.lease_token IS NULL
      ORDER BY o.delivered_at,o.id LIMIT ?)`,now-30*day,maximum),
    query(db,notificationCandidates+` DELETE FROM notification_reads WHERE rowid IN (
      SELECT r.rowid FROM expired e JOIN notification_reads r ON r.notification_id=e.id LIMIT ?)`,now-90*day,maximum),
    query(db,notificationCandidates+` DELETE FROM push_attempts WHERE rowid IN (
      SELECT p.rowid FROM expired e JOIN push_attempts p ON p.notification_id=e.id LIMIT ?)`,now-90*day,maximum),
    query(db,notificationCandidates+` DELETE FROM notifications WHERE id IN (
      SELECT e.id FROM expired e WHERE NOT EXISTS(SELECT 1 FROM notification_reads r WHERE r.notification_id=e.id)
      AND NOT EXISTS(SELECT 1 FROM push_attempts p WHERE p.notification_id=e.id) LIMIT ?)`,now-90*day,maximum),
    query(db,inactiveInstallations+` DELETE FROM push_attempts WHERE rowid IN (
      SELECT p.rowid FROM expired e JOIN push_attempts p ON p.installation_id=e.id LIMIT ?)`,now-30*day,maximum),
    query(db,inactiveInstallations+` DELETE FROM push_installations WHERE id IN (
      SELECT e.id FROM expired e WHERE NOT EXISTS(SELECT 1 FROM push_attempts p WHERE p.installation_id=e.id) LIMIT ?)`,now-30*day,maximum),
    query(db,`UPDATE deletion_progress SET receipt_digest=NULL WHERE request_id IN (
      SELECT request_id FROM deletion_progress WHERE receipt_digest IS NOT NULL AND receipt_expires_at<=?
      ORDER BY receipt_expires_at,request_id LIMIT ?)`,now,maximum),
  ]);
}
