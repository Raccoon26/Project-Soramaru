import {policyDocuments,policyVersion} from './membership-policy.ts';
import type {MembershipContext} from './membership-store.ts';

export const officialKinds=['word','voice','radio','post','notice','gallery'] as const;
export type OfficialKind=typeof officialKinds[number];

export function officialGrant(member:string,identity:string,kind:string,now:string) {
  const live=`g.member_id=${member} AND g.revoked_at IS NULL AND g.starts_at<=${now}`;
  const role=`SELECT 1 FROM role_grants g WHERE ${live} AND (g.ends_at IS NULL OR g.ends_at>${now})`;
  return `EXISTS(SELECT 1 FROM official_identities oi WHERE oi.id=${identity} AND oi.member_id=${member} AND oi.active=1)
    AND (EXISTS(${role} AND g.role='artist') OR (NOT EXISTS(${role} AND g.role='administrator') AND EXISTS(
      SELECT 1 FROM content_operator_grants g JOIN official_operator_scopes os ON os.grant_id=g.id
      WHERE ${live} AND g.ends_at>${now} AND os.kind=${kind})))`;
}

export function officialVisibility(content:string,now:string) {
  return `NOT EXISTS(SELECT 1 FROM official_publications op WHERE op.id=${content}
    AND (op.state<>'released' OR op.authorization_until<=${now}))`;
}

export function officialDue(content:string,published:string,now:string) {
  return `${now} BETWEEN ${published} AND coalesce((SELECT CASE
    WHEN state='released' THEN authorization_until-1 ELSE -1 END
    FROM official_publications WHERE id=${content}),9007199254740991)`;
}

export function sessionValues(ctx:MembershipContext) {
  return [ctx.member.id,ctx.session.id,ctx.identity.validSince??0,policyVersion,policyDocuments.length] as const;
}

export function officialSession(member:string,session:string,validSince:string,policy:string,documents:string,now:string) {
  return `EXISTS(SELECT 1 FROM member_sessions s JOIN members m ON m.id=s.member_id
    WHERE m.id=${member} AND s.id=${session} AND s.expires_at>${now} AND s.revoked_at IS NULL
      AND m.state='active' AND s.firebase_auth_at>=max(m.revoked_before,${validSince})
      AND (SELECT count(*) FROM policy_acceptances WHERE member_id=m.id AND version=${policy})=${documents})`;
}
