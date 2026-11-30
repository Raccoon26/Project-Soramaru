import type {Database} from './platform.ts';
import {query} from './platform.ts';
import {staffRights} from './staff-effects.ts';

export function rewardAuthority(owner:string,identity:string,grant:string,category:'badge'|'card',at:string) {
  return `EXISTS(SELECT 1 FROM official_identities o JOIN members issuer ON issuer.id=o.member_id AND issuer.state='active'
    WHERE o.id=${identity} AND o.member_id=${owner} AND o.active=1)
    AND (EXISTS(SELECT 1 FROM role_grants g WHERE g.id=${grant} AND g.member_id=${owner} AND g.role='artist'
      AND g.revoked_at IS NULL AND g.starts_at<=${at} AND (g.ends_at IS NULL OR g.ends_at>${at}))
    OR (NOT EXISTS(SELECT 1 FROM role_grants g WHERE g.member_id=${owner} AND g.role='administrator'
      AND g.revoked_at IS NULL AND g.starts_at<=${at} AND (g.ends_at IS NULL OR g.ends_at>${at}))
      AND EXISTS(SELECT 1 FROM content_operator_grants g JOIN reward_operator_scopes s ON s.grant_id=g.id
        WHERE g.id=${grant} AND g.member_id=${owner} AND g.revoked_at IS NULL AND g.starts_at<=${at}
        AND g.ends_at>${at} AND s.kind='${category}')))`;
}

export function rewardVisible(alias:string,category:'badge'|'card',at:string) {
  return `${alias}.publish_at<=${at} AND (${alias}.expires_at IS NULL OR ${alias}.expires_at>${at})
    AND ${staffRights(category,`${alias}.${category==='badge'?'badge_id':'id'}`,at)}
    AND ${rewardAuthority(`${alias}.owner_id`,`${alias}.identity_id`,`${alias}.grant_id`,category,at)}`;
}

export async function visibleBadges(db:Database,owners:string[],at:number) {
  if(!owners.length) return new Map<string,{id:string;label:string;icon:string;mediaId:string|null}>();
  const rows=await query(db,`WITH arguments(at) AS (VALUES (?1))
    SELECT a.member_id AS memberId,b.id,b.label,d.icon,d.media_id AS mediaId FROM applied_badges a
    JOIN badge_catalog b ON b.id=a.badge_id JOIN badge_details d ON d.badge_id=b.id
    WHERE a.member_id IN (SELECT value FROM json_each(?2)) AND b.state='approved'
      AND d.recipients_public=1 AND ${rewardVisible('d','badge','(SELECT at FROM arguments)')}`,
  at,JSON.stringify(owners)).all<{memberId:string;id:string;label:string;icon:string;mediaId:string|null}>();
  return new Map(rows.results.map(({memberId,...badge})=>[memberId,badge]));
}
