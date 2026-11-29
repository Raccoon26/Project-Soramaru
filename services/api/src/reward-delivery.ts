import {eligibleRewardMember} from './reward-member.ts';
import type {CalendarGuard} from './reward-member.ts';
import {calendarParts,dayMillis,elapsedDays,jstDate,jstMidnight,recentOccurrence} from './reward-calendar.ts';
import {rewardVisible} from './reward-access.ts';
import type {Database,SqlValue} from './platform.ts';
import {query} from './platform.ts';

type Member={id:string;joined_at:number;birth_month:number|null;birth_day:number|null;accepted_at:number|null};
type Badge={id:string;rule:string;threshold:number};
type Card={id:string;kind:string;version:number;publish_at:number};

export function deliverRewardBatch(db:Database,ids:string[],template:string,category:'badge'|'card',now:number) {
  const recipients=JSON.stringify(ids.map(member=>({member,id:crypto.randomUUID()})));
  const candidates=`WITH recipients AS (SELECT json_extract(value,'$.member') member,json_extract(value,'$.id') event
    FROM json_each(?3))`;
  if(category==='card') return db.batch([query(db,`${candidates}
    INSERT INTO card_deliveries(id,member_id,template_id,occurrence,applied_day,template_version,created_at)
    SELECT r.event,r.member,t.id,CASE t.kind WHEN 'welcome' THEN 'welcome' ELSE 'special:'||t.id END,
      CASE t.kind WHEN 'welcome' THEN strftime('%Y-%m-%d',m.joined_at/1000+32400,'unixepoch') ELSE ?4 END,t.version,?1
    FROM recipients r JOIN members m ON m.id=r.member JOIN card_templates t ON t.id=?2
    WHERE t.state='released' AND t.stopped=0 AND t.kind IN ('welcome','special') AND ${rewardVisible('t','card','?1')}
    AND ${eligibleRewardMember('r.member')} ON CONFLICT DO NOTHING`,now,template,recipients,jstDate(now))]);
  return db.batch([
    query(db,`${candidates} INSERT INTO badge_awards SELECT r.member,b.id,?1 FROM recipients r
      JOIN badge_catalog b ON b.id=?2 JOIN badge_details d ON d.badge_id=b.id WHERE b.state='approved' AND d.stopped=0
      AND d.rule IN ('welcome','special') AND ${rewardVisible('d','badge','?1')}
      AND ${eligibleRewardMember('r.member')} ON CONFLICT DO NOTHING`,now,template,recipients),
    query(db,`${candidates} INSERT INTO badge_award_details SELECT r.member,a.badge_id,r.event,'auto' FROM recipients r
      JOIN badge_awards a ON a.member_id=r.member AND a.badge_id=?2 AND a.awarded_at=?1 WHERE 1 ON CONFLICT DO NOTHING`,now,template,recipients),
  ]);
}

export function badgeStatements(db:Database,member:string,id:string,now:number,guard:CalendarGuard,method:'auto'|'manual') {
  return [
    query(db,`INSERT INTO badge_awards(member_id,badge_id,awarded_at)
      SELECT ?2,b.id,?1 FROM badge_catalog b JOIN badge_details d ON d.badge_id=b.id
      WHERE b.id=?3 AND b.state='approved' AND d.stopped=0 AND ${rewardVisible('d','badge','?1')}
      AND ${eligibleRewardMember('?2')} AND ${guard.sql} ON CONFLICT DO NOTHING`,now,member,id,...guard.values),
    query(db,`INSERT INTO badge_award_details SELECT ?,?,?,? WHERE changes()=1`,member,id,crypto.randomUUID(),method),
  ];
}

export function cardStatement(db:Database,member:string,id:string,stamp:string,day:string,now:number,
  years:number|null,guard:CalendarGuard) {
  return query(db,`INSERT INTO card_deliveries(id,member_id,template_id,occurrence,applied_day,template_version,years,created_at)
    SELECT ?4,?2,t.id,?5,?6,t.version,?7,?1 FROM card_templates t WHERE t.id=?3 AND t.state='released' AND t.stopped=0
    AND ${rewardVisible('t','card','?1')} AND ${eligibleRewardMember('?2')} AND ${guard.sql} ON CONFLICT DO NOTHING`,
  now,member,id,crypto.randomUUID(),stamp,day,years,...guard.values);
}

export async function reconcileRewards(db:Database,member:string,now:number,session:(starts:number)=>CalendarGuard,
  calendarAt=now,admit?: (count:number)=>Promise<void>) {
  const row=await query(db,`SELECT m.id,m.joined_at,p.birth_month,p.birth_day,o.accepted_at FROM members m
    JOIN member_profiles p ON p.member_id=m.id LEFT JOIN birthday_card_opt_ins o ON o.member_id=m.id
    WHERE m.id=? AND ${eligibleRewardMember('m.id')}`,member).first<Member>();
  if(!row) return;
  const [joinedYear,joinedMonth,joinedDay]=calendarParts(row.joined_at);
  const anniversary=recentOccurrence(joinedMonth,joinedDay,calendarAt);
  const years=anniversary.year-joinedYear;
  const days=elapsedDays(row.joined_at,calendarAt);
  const birthday=row.accepted_at===null||row.birth_month===null||row.birth_day===null?null:
    recentOccurrence(row.birth_month,row.birth_day,calendarAt);
  const windowStart=jstMidnight(calendarAt)-30*dayMillis;
  const openBirthday=birthday&&row.accepted_at!==null&&birthday.at>=windowStart&&
    birthday.at>=jstMidnight(Math.max(row.joined_at,row.accepted_at))?birthday:null;
  const date=jstDate(calendarAt);
  const welcomeDay=jstDate(row.joined_at);
  const badges=await query(db,`SELECT b.id,d.rule,d.threshold FROM badge_details d JOIN badge_catalog b ON b.id=d.badge_id
    WHERE b.state='approved' AND d.stopped=0 AND ${rewardVisible('d','badge','?1')}
    AND (d.rule='welcome' OR d.rule='special' OR d.rule='days' AND d.threshold<=?2 OR d.rule='years' AND d.threshold<=?3)
    AND NOT EXISTS(SELECT 1 FROM badge_awards a WHERE a.member_id=?4 AND a.badge_id=d.badge_id)
    ORDER BY d.publish_at,d.badge_id LIMIT 8`,now,days,years,member).all<Badge>();
  const birthdayKey=openBirthday?`birthday:${openBirthday.year}`:null;
  const anniversaryKey=years>=1&&anniversary.at>=windowStart?`anniversary:${anniversary.year}`:null;
  const cards=await query(db,`WITH eligible AS MATERIALIZED (
      SELECT t.id,t.kind,t.version,t.publish_at,CASE t.kind WHEN 'welcome' THEN 'welcome'
        WHEN 'birthday' THEN ?2 WHEN 'anniversary' THEN ?3 ELSE 'special:'||t.id END occurrence
      FROM card_templates t WHERE t.state='released' AND t.stopped=0 AND t.kind<>'individual'
        AND ${rewardVisible('t','card','?1')}
        AND (t.kind IN ('welcome','special') OR t.kind='birthday' AND t.publish_at<?4 OR t.kind='anniversary' AND t.publish_at<?5)
    ), matching AS (SELECT *,row_number() OVER (PARTITION BY occurrence ORDER BY publish_at DESC,id DESC) rank FROM eligible
      WHERE occurrence IS NOT NULL AND NOT EXISTS(SELECT 1 FROM card_deliveries d WHERE d.member_id=?6 AND d.occurrence=eligible.occurrence))
    SELECT id,kind,version,publish_at,occurrence FROM matching WHERE rank=1
    ORDER BY publish_at,id LIMIT 10`,now,birthdayKey,anniversaryKey,
  (openBirthday?.at??0)+dayMillis,anniversary.at+dayMillis,member).all<Card & {occurrence:string}>();
  const candidates=badges.results.length+cards.results.length;
  if(candidates&&admit) await admit(candidates);
  const statements=badges.results.flatMap(badge=>badgeStatements(db,member,badge.id,now,session(4),'auto'));
  for(const card of cards.results) {
    const birthdayCard=card.kind==='birthday', annualCard=card.kind==='anniversary';
    const day=birthdayCard?jstDate(openBirthday!.at):annualCard?jstDate(anniversary.at):card.kind==='welcome'?welcomeDay:date;
    const consent:SqlValue[]=[row.birth_month,row.birth_day,row.accepted_at];
    const guard=session(8);
    const consentGuard=birthdayCard?{
      sql:`(${guard.sql}) AND EXISTS(SELECT 1 FROM birthday_card_opt_ins o JOIN member_profiles p ON p.member_id=o.member_id
        WHERE o.member_id=?2 AND p.birth_month=? AND p.birth_day=? AND o.accepted_at=?)`,values:[...guard.values,...consent],
    }:guard;
    statements.push(cardStatement(db,member,card.id,card.occurrence,day,now,annualCard?years:null,consentGuard));
  }
  if(statements.length) await db.batch(statements);
}
