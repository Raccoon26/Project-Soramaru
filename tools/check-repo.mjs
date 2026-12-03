import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
const read = (path) => readFileSync(join(root, path), 'utf8');

const documents = [
  'README.md', 'PROJECT_STATUS.md', 'MASTER_REQUIREMENTS.md', 'DEV_ROADMAP.md',
  'REQUIREMENTS_MATRIX.md', 'UI_REFERENCE.md', 'DESIGN_SYSTEM.md',
  'SCREEN_INVENTORY.md', 'ARCHITECTURE.md', 'DATABASE_DESIGN.md', 'API_DESIGN.md',
  'COST_POLICY.md', 'SECURITY_POLICY.md', 'CONTENT_GUIDE.md', 'RIGHTS_STATUS.md',
  'TEST_REPORT.md', 'RELEASE_CHECKLIST.md', 'OPERATION_GUIDE.md', 'AGENTS.md',
  'NAVIGATION_GUIDE.md', 'BACKEND_GUIDE.md', 'DATABASE_MIGRATION_GUIDE.md',
  'COST_CONTROL_GUIDE.md', 'BACKUP_RESTORE_GUIDE.md',
  'FAN_COMMUNITY_GUIDE.md', 'POST_LIFECYCLE_GUIDE.md', 'LOCAL_DRAFT_GUIDE.md', 'MODERATION_GUIDE.md',
  'AUTHENTICATION_GUIDE.md', 'FIREBASE_EMULATOR_GUIDE.md', 'SESSION_MANAGEMENT_GUIDE.md', 'MEMBER_LIFECYCLE_GUIDE.md',
  'MEDIA_UPLOAD_GUIDE.md', 'IMAGE_PROCESSING_GUIDE.md', 'MEDIA_ACCESS_GUIDE.md', 'GALLERY_GUIDE.md', 'MEDIA_LIFECYCLE_GUIDE.md',
  'COMMENT_GUIDE.md', 'REACTION_GUIDE.md', 'STAMP_GUIDE.md', 'INTERACTION_EVENT_GUIDE.md',
  'SEARCH_GUIDE.md', 'TAG_DISCOVERY_GUIDE.md', 'FAVORITES_GUIDE.md', 'COLLECTION_GUIDE.md',
  'RECENT_CONTENT_GUIDE.md', 'DATA_RETENTION_GUIDE.md',
  'AUDIO_PLAYBACK_GUIDE.md', 'AUDIO_STREAMING_GUIDE.md', 'AUDIO_FORMAT_GUIDE.md',
  'AUDIO_SESSION_GUIDE.md', 'AUDIO_RIGHTS_GUIDE.md', 'AUDIO_COST_MODEL.md',
  'AUDIO_DOWNLOAD_GUIDE.md', 'OFFLINE_PLAYBACK_GUIDE.md', 'OFFLINE_RIGHTS_GUIDE.md',
  'DOWNLOAD_SECURITY_GUIDE.md', 'PLAYLIST_GUIDE.md', 'LOCAL_STORAGE_GUIDE.md',
  'ARTIST_PUBLISHING_GUIDE.md', 'AUDIO_RECORDING_GUIDE.md', 'AUDIO_ENCODING_GUIDE.md',
  'DAILY_WORD_GUIDE.md', 'OFFICIAL_CONTENT_GUIDE.md', 'SCHEDULED_PUBLISHING_GUIDE.md',
  'OFFICIAL_STORAGE_BUDGET_GUIDE.md',
  'MEMBERSHIP_CARD_GUIDE.md', 'BADGE_GUIDE.md', 'MESSAGE_CARD_GUIDE.md', 'BENEFIT_AUTOMATION_GUIDE.md',
  'BENEFIT_COST_MODEL.md',
  'NOTIFICATION_GUIDE.md', 'PUSH_DELIVERY_GUIDE.md', 'PUSH_TOKEN_SECURITY_GUIDE.md',
  'APP_SETTINGS_GUIDE.md', 'SUPPORT_GUIDE.md', 'ACCOUNT_DELETION_GUIDE.md',
  'ACCOUNT_DELETION_MATRIX.md', 'EXTERNAL_DELETION_WEB_GUIDE.md', 'PRIVACY_DATA_INVENTORY.md',
  'NOTIFICATION_COST_MODEL.md', 'STORE_COMPLIANCE_GUIDE.md', 'TERMS_JA.md',
  'PRIVACY_JA.md', 'FAQ_JA.md', 'SUPPORT_JA.md',
];
documents.push('ADMIN_CONSOLE_GUIDE.md','ADMIN_AUTHENTICATION_GUIDE.md','WEBAUTHN_GUIDE.md','STAFF_PERMISSION_MATRIX.md',
  'OFFICIAL_IDENTITY_APPROVAL_GUIDE.md','SUPPORT_OPERATIONS_GUIDE.md','RIGHTS_APPROVAL_GUIDE.md','ADMIN_AUDIT_GUIDE.md',
  'EMERGENCY_OPERATION_GUIDE.md','ADMIN_COST_MODEL.md','ADMIN_BACKUP_RESTORE_GUIDE.md');
documents.push('INTEGRATED_COST_MODEL.md','PERFORMANCE_OPTIMIZATION_GUIDE.md','D1_CAPACITY_GUIDE.md',
  'LONG_TERM_STORAGE_GUIDE.md','LOAD_TEST_REPORT.md','BACKUP_FORMAT_GUIDE.md','DISASTER_RECOVERY_GUIDE.md',
  'DISASTER_RECOVERY_TEST_REPORT.md','MOBILE_PERFORMANCE_REPORT.md');
documents.push('FINAL_REQUIREMENTS_AUDIT.md','FINAL_INTEGRATION_TEST_REPORT.md','SECURITY_AUDIT_REPORT.md',
  'API_AUTHORIZATION_MATRIX.md','FINAL_PRIVACY_AUDIT.md','BUG_FIX_REPORT.md','RELEASE_BLOCKERS.md',
  'DEV17_MAC_HANDOVER.md','DEV17_DEVICE_TEST_MATRIX.md','IOS_BUILD_GUIDE.md','IPHONE_INSTALLATION_GUIDE.md',
  'IPHONE_REAL_DEVICE_TEST_REPORT.md','IOS_NATIVE_COMPATIBILITY_REPORT.md','IPHONE_PERFORMANCE_REPORT.md',
  'CROSS_PLATFORM_DEVICE_TEST_REPORT.md','RELEASE_BUILD_REPORT.md','FINAL_RELEASE_READINESS_REPORT.md',
  'PRODUCTION_ACTIVATION_GUIDE.md');
const rows = (filename, pattern) =>
  read(filename).split(/\r?\n/).filter((line) => pattern.test(line))
    .map((line) => line.split('|').slice(1, -1).map((value) => value.trim()));

const master = rows('MASTER_REQUIREMENTS.md', /^\| [A-Z]+-\d+ \|/);
const matrix = rows('REQUIREMENTS_MATRIX.md', /^\| [A-Z]+-\d+ \|/);
const masterIds = master.map(([id]) => id);
assert.ok(masterIds.length >= 100, 'Requirements list is unexpectedly short');
assert.equal(new Set(masterIds).size, masterIds.length, 'Duplicate master requirement ID');
assert.deepEqual(matrix.map(([id]) => id), masterIds, 'Master and matrix IDs differ');
const audit = rows('FINAL_REQUIREMENTS_AUDIT.md', /^\| [A-Z]+-\d+ \|/);
assert.deepEqual(audit.map(([id]) => id), masterIds, 'Final audit and master IDs differ');
for (const [id, , , evidence, transition, implementation, validation, findings] of audit) {
  assert.ok(evidence && transition && implementation && validation && findings, 'Missing final audit evidence for ' + id);
}

const screenIds = new Set(rows('SCREEN_INVENTORY.md', /^\| [A-Z]\d\d \|/).map(([id]) => id));
const rightIds = new Set(rows('RIGHTS_STATUS.md', /^\| R\d\d \|/).map(([id]) => id));
for (const [id, phase, screen, proof, right, status] of matrix) {
  assert.match(phase, /^\d\d(?:[–/]\d\d)*$/, id);
  assert.ok(proof && status, 'Missing verification or status for ' + id);
  for (const [field, ids] of [[screen, screenIds], [right, rightIds]]) {
    assert.ok(field === '—' || field.split(' ').every((value) => ids.has(value)),
      'Unknown traceability reference for ' + id + ': ' + field);
  }
}

const refs = rows('UI_REFERENCE.md', /^\| \d{4}(?:\(1\))? \|/);
assert.equal(refs.length, 53, 'Reference inventory count');
assert.equal(new Set(refs.map(([id]) => id)).size, 53, 'Duplicate reference ID');
for (const [id, dimensions, screens] of refs) {
  assert.match(dimensions, /^\d+×\d+$/, 'Missing image dimensions: ' + id);
  assert.ok(screens.split('/').every((value) => screenIds.has(value)),
    'Unknown screen in source ' + id);
}

const ignored = ['references/verification-probe.mp4', '.local/verification-probe',
  'services/api/.env', 'apps/mobile/android/key.properties'];
for (const file of ignored) {
  assert.equal(git('check-ignore', '--no-index', file).trim(), file);
}
const paths = git('ls-files', '-z').split('\0').filter(Boolean);
const sdkImages = /^apps\/mobile\/(android\/app\/src\/main\/res\/mipmap-[a-z]+\/ic_launcher\.png|ios\/Runner\/Assets\.xcassets\/(AppIcon\.appiconset|LaunchImage\.imageset)\/[a-z0-9@_.-]+\.png)$/i;
const syntheticGoldens = new Set([
  'apps/mobile/test/goldens/category-and-empty.png',
  'apps/mobile/test/goldens/fan-feed.png',
  'apps/mobile/test/goldens/linux/category-and-empty.png',
  'apps/mobile/test/goldens/linux/fan-feed.png',
]);
for (const path of paths) {
  assert.doesNotMatch(path, /^(references|\.local)\/|\.(pem|p12|p8|jks|keystore|sqlite3?|mobileprovision)$/i,
    'Local data or credential path: ' + path);
  if (!path.endsWith('.example')) {
    assert.doesNotMatch(path, /(^|\/)(\.env(\..+)?|\.dev\.vars(\..+)?|key\.properties|google-services\.json|GoogleService-Info\.plist|firebase_options\.dart)$/i,
      'Credential configuration path: ' + path);
  }
  if (/\.(png|jpe?g|heic|webp|gif|mp4|mov|m4a|wav|zip)$/i.test(path)) {
    assert.ok(sdkImages.test(path) || syntheticGoldens.has(path),
      'Review media before changing the asset allowlist: ' + path);
  }
}

for (const filename of documents) {
  for (const [, link] of read(filename).matchAll(/\]\((?!https?:\/\/|#)([^)\s]+\.md)(?:#[^)]+)?\)/g)) {
    read(join(dirname(filename), link));
  }
}
globalThis.console.log('Verified ' + masterIds.length + ' requirement IDs, '
  + refs.length + ' source image entries, ' + documents.length + ' documents and Git guardrails.');
