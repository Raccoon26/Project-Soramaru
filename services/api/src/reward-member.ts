import {policyDocuments,policyVersion} from './membership-policy.ts';
import type {MembershipContext} from './membership-store.ts';
import {officialSession,sessionValues} from './official-authorization.ts';
import type {SqlValue} from './platform.ts';

export interface CalendarGuard {sql:string;values:readonly SqlValue[]}

export function rewardSession(context:MembershipContext,starts:number,at='?1'):CalendarGuard {
  const [member,session,since,policy,documents]=Array.from({length:5},(_,index)=>`?${starts+index}`) as [string,string,string,string,string];
  return {sql:officialSession(member,session,since,policy,documents,at),values:sessionValues(context)};
}

export function eligibleRewardMember(member:string) {
  return `EXISTS(SELECT 1 FROM members active JOIN member_profiles p ON p.member_id=active.id
    WHERE active.id=${member} AND active.state='active' AND p.configured_at IS NOT NULL
    AND (SELECT count(*) FROM policy_acceptances a WHERE a.member_id=active.id AND a.version='${policyVersion}')=${policyDocuments.length})`;
}
