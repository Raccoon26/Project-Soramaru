CREATE TABLE birthday_card_opt_ins (
  member_id TEXT PRIMARY KEY NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  accepted_at INTEGER NOT NULL CHECK(accepted_at>=0)
) STRICT;
-- statement
CREATE TABLE badge_details (
  badge_id TEXT PRIMARY KEY NOT NULL REFERENCES badge_catalog(id),
  owner_id TEXT NOT NULL REFERENCES members(id),
  identity_id TEXT NOT NULL,
  grant_id TEXT NOT NULL CHECK(length(grant_id)=36),
  description TEXT NOT NULL CHECK(length(description)<=600),
  icon TEXT NOT NULL CHECK(icon IN ('sun','star','flower','ribbon')),
  rule TEXT NOT NULL CHECK(rule IN ('welcome','days','years','special','manual')),
  threshold INTEGER NOT NULL CHECK(threshold BETWEEN 0 AND 36500),
  media_id TEXT REFERENCES media_reservations(id),
  version INTEGER NOT NULL CHECK(version>0),
  recipients_public INTEGER NOT NULL CHECK(recipients_public IN (0,1)),
  stopped INTEGER NOT NULL DEFAULT 0 CHECK(stopped IN (0,1)),
  publish_at INTEGER NOT NULL CHECK(publish_at>=0),
  expires_at INTEGER CHECK(expires_at>publish_at),
  FOREIGN KEY(identity_id,owner_id) REFERENCES official_identities(id,member_id)
) STRICT;
-- statement
CREATE TABLE card_templates (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
  owner_id TEXT NOT NULL REFERENCES members(id),
  identity_id TEXT NOT NULL,
  grant_id TEXT NOT NULL CHECK(length(grant_id)=36),
  kind TEXT NOT NULL CHECK(kind IN ('welcome','birthday','anniversary','special','individual')),
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 100),
  body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 600),
  icon TEXT NOT NULL CHECK(icon IN ('sun','star','flower','ribbon')),
  state TEXT NOT NULL CHECK(state IN ('draft','released','withdrawn')),
  media_id TEXT REFERENCES media_reservations(id),
  version INTEGER NOT NULL CHECK(version>0),
  personalize INTEGER NOT NULL CHECK(personalize IN (0,1)),
  stopped INTEGER NOT NULL DEFAULT 0 CHECK(stopped IN (0,1)),
  publish_at INTEGER NOT NULL CHECK(publish_at>=0),
  expires_at INTEGER CHECK(expires_at>publish_at),
  FOREIGN KEY(identity_id,owner_id) REFERENCES official_identities(id,member_id)
) STRICT;
-- statement
CREATE TABLE card_deliveries (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id)=36),
  member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  template_id TEXT NOT NULL REFERENCES card_templates(id),
  occurrence TEXT NOT NULL CHECK(length(occurrence) BETWEEN 4 AND 48),
  applied_day TEXT NOT NULL CHECK(length(applied_day)=10),
  template_version INTEGER NOT NULL CHECK(template_version>0),
  years INTEGER CHECK(years>=1),
  read_at INTEGER CHECK(read_at>=created_at),
  created_at INTEGER NOT NULL CHECK(created_at>=0),
  UNIQUE(member_id,occurrence)
) STRICT;
-- statement
CREATE TABLE reward_operator_scopes (
  grant_id TEXT NOT NULL REFERENCES content_operator_grants(id),
  kind TEXT NOT NULL CHECK(kind IN ('badge','card')),
  PRIMARY KEY(grant_id,kind)
) STRICT;
-- statement
CREATE TABLE badge_award_details (
  member_id TEXT NOT NULL,
  badge_id TEXT NOT NULL,
  event_id TEXT NOT NULL UNIQUE CHECK(length(event_id)=36),
  method TEXT NOT NULL CHECK(method IN ('auto','manual')),
  PRIMARY KEY(member_id,badge_id),
  FOREIGN KEY(member_id,badge_id) REFERENCES badge_awards(member_id,badge_id) ON DELETE CASCADE
) STRICT;
-- statement
CREATE INDEX rewards_birthday ON member_profiles(birth_month,birth_day,member_id) WHERE birth_month IS NOT NULL;
-- statement
CREATE INDEX rewards_join_day ON members(strftime('%m-%d',joined_at/1000+32400,'unixepoch'),id) WHERE state='active';
-- statement
CREATE INDEX card_delivery_pages ON card_deliveries(member_id,created_at DESC,id DESC);
-- statement
CREATE INDEX card_template_release ON card_templates(state,kind,publish_at DESC,id DESC);
-- statement
CREATE INDEX card_template_owner ON card_templates(owner_id,publish_at DESC,id DESC);
-- statement
CREATE INDEX badge_detail_release ON badge_details(publish_at DESC,badge_id DESC);
-- statement
CREATE INDEX badge_detail_owner ON badge_details(owner_id,publish_at DESC,badge_id DESC);
-- statement
CREATE INDEX reward_badge_media ON badge_details(media_id) WHERE media_id IS NOT NULL;
-- statement
CREATE INDEX reward_card_media ON card_templates(media_id) WHERE media_id IS NOT NULL;
-- statement
CREATE TRIGGER birthday_opt_in_resets AFTER UPDATE OF birth_month,birth_day ON member_profiles
WHEN OLD.birth_month IS NOT NEW.birth_month OR OLD.birth_day IS NOT NEW.birth_day
BEGIN DELETE FROM birthday_card_opt_ins WHERE member_id=NEW.member_id; END;
-- statement
CREATE TRIGGER record_card_delivery AFTER INSERT ON card_deliveries
WHEN EXISTS(SELECT 1 FROM feature_flags WHERE name='notifications_enabled' AND enabled=1)
BEGIN
  INSERT INTO scheduled_jobs(id,kind,dedupe_key,payload,required,state,run_at,max_attempts)
    VALUES(NEW.id,'deliver_outbox','outbox:card:'||NEW.id,json_object('eventId',NEW.id),0,'ready',NEW.created_at,5);
  INSERT INTO outbox SELECT NEW.id,'card:'||NEW.id,
    CASE kind WHEN 'welcome' THEN 'welcome_card.delivered' WHEN 'birthday' THEN 'birthday_card.delivered'
      WHEN 'anniversary' THEN 'anniversary_card.delivered' ELSE 'card.delivered' END,
    json_object('recipientId',NEW.member_id,'targetKind','card','targetId',NEW.id),NEW.id,NEW.created_at,NULL
    FROM card_templates WHERE id=NEW.template_id;
END;
-- statement
CREATE TRIGGER record_badge_award AFTER INSERT ON badge_award_details
WHEN EXISTS(SELECT 1 FROM feature_flags WHERE name='notifications_enabled' AND enabled=1)
BEGIN
  INSERT INTO scheduled_jobs(id,kind,dedupe_key,payload,required,state,run_at,max_attempts)
    VALUES(NEW.event_id,'deliver_outbox','outbox:badge:'||NEW.event_id,json_object('eventId',NEW.event_id),0,'ready',
      (SELECT awarded_at FROM badge_awards WHERE member_id=NEW.member_id AND badge_id=NEW.badge_id),5);
  INSERT INTO outbox SELECT NEW.event_id,'badge:'||NEW.event_id,'badge.awarded',
    json_object('recipientId',NEW.member_id,'targetKind','badge','targetId',NEW.badge_id),NEW.event_id,awarded_at,NULL
    FROM badge_awards WHERE member_id=NEW.member_id AND badge_id=NEW.badge_id;
END;
-- statement
CREATE TRIGGER retire_applied_badge AFTER UPDATE OF state ON badge_catalog WHEN NEW.state='retired'
BEGIN DELETE FROM applied_badges WHERE badge_id=NEW.id; END;
-- statement
CREATE TRIGGER enqueue_welcome_rewards AFTER UPDATE OF configured_at ON member_profiles
WHEN OLD.configured_at IS NULL AND NEW.configured_at IS NOT NULL
BEGIN
  INSERT INTO scheduled_jobs(id,kind,dedupe_key,payload,required,state,run_at,max_attempts)
  VALUES(NEW.member_id,'reward_member','reward:profile:'||NEW.member_id,json_object('memberId',NEW.member_id),0,'ready',NEW.configured_at,5)
  ON CONFLICT(dedupe_key) DO NOTHING;
END;
