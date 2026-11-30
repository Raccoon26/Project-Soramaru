import {
  generateAuthenticationOptions,generateRegistrationOptions,verifyAuthenticationResponse,verifyRegistrationResponse,
} from '@simplewebauthn/server';
import type {AuthenticationResponseJSON,RegistrationResponseJSON} from '@simplewebauthn/server';
import {base64url,type FirebaseVerifier} from '../../../services/api/src/firebase.ts';
import {HttpError} from '../../../services/api/src/http.ts';
import {bearer} from '../../../services/api/src/membership-api.ts';
import {policyDocuments,policyVersion} from '../../../services/api/src/membership-policy.ts';
import {digest,query,type Database} from '../../../services/api/src/platform.ts';

const alphabet=/^[A-Za-z0-9_-]{43}$/;
const credentialId=/^[A-Za-z0-9_-]{16,1400}$/;
const minute=60_000;
const cookieName='__Host-soramaru-staff';
export const scopes=['members','moderation','support','privacy','official','rights','operations','audit','recovery','approvals'] as const;
export type Scope=typeof scopes[number];
export type StaffConfig={origin:string;rpId:string;verify:FirebaseVerifier};
type Principal={member:string;grant:string;authAt:number};
export type StaffSession=Principal&{id:string;credential:string;createdAt:number;idleUntil:number;expiresAt:number;scopes:Scope[]};
type Credential={id:string;credential_id:string;public_key:string;sign_count:number;alias:string;device_type:string};
type Action='login'|'registration'|'step_up';

const token=()=>base64url(crypto.getRandomValues(new Uint8Array(32)));
const decode=(data:string)=>Uint8Array.from(atob(data.replaceAll('-','+').replaceAll('_','/')),char=>char.charCodeAt(0));
const invalid=()=>new HttpError(400,'invalid_request');
const denied=()=>new HttpError(403,'access_denied');
const unauthenticated=()=>new HttpError(401,'authentication_required');
const policyCount=`(SELECT count(*) FROM policy_acceptances p WHERE p.member_id=m.id AND p.version=?)=?`;

function endpointGuard(config:StaffConfig) {
  const url=new URL(config.origin);
  if(url.origin!==config.origin||url.hostname!==config.rpId||
    (url.protocol!=='https:'&&!(url.protocol==='http:'&&['127.0.0.1','localhost'].includes(url.hostname)))) throw new Error('Invalid staff origin');
}

export function staffCookie(value:string,maxAge:number) {
  return `${cookieName}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${maxAge}`;
}

function fromCookie(request:Request) {
  const matched=request.headers.get('cookie')?.split(';').map(part=>part.trim()).filter(part=>part.startsWith(cookieName+'='));
  const value=matched?.length===1?matched[0]?.slice(cookieName.length+1):null;
  return value&&alphabet.test(value)?value:null;
}

function canonical(value:unknown,depth=0):string {
  if(depth>10) throw invalid();
  if(Array.isArray(value)) return '['+value.map(item=>canonical(item,depth+1)).join(',')+']';
  if(value&&typeof value==='object') {
    const obj=value as Record<string,unknown>;
    return '{'+Object.keys(obj).sort().map(key=>JSON.stringify(key)+':'+canonical(obj[key],depth+1)).join(',')+'}';
  }
  return JSON.stringify(value??null);
}

export const intentDigest=(path:string,payload:Record<string,unknown>)=>digest(canonical([path,payload]));

export function audit(db:Database,actor:string,scope:string,action:string,target:string,reason:string,now:number,requestId:string,
  before:number|null=null,after:number|null=null,requireChange=false) {
  return query(db,`INSERT INTO staff_audit(id,actor_id,scope,action,target_id,reason_code,prior_version,next_version,created_at,request_id)
    VALUES (CASE WHEN ${requireChange?'changes()=1':'1'} THEN ?1 ELSE NULL END,?2,?3,?4,?5,?6,?7,?8,?9,?10)`,
  crypto.randomUUID(),actor,scope,action,target,reason,before,after,now,requestId);
}

export class StaffAuth {
  private readonly db:Database;
  private readonly config:StaffConfig;
  private readonly now:number;

  constructor(db:Database,config:StaffConfig,now:number) {
    endpointGuard(config);
    this.db=db;
    this.config=config;
    this.now=now;
  }

  async identity(request:Request,requireStaff=true):Promise<Principal> {
    const identity=await this.config.verify(bearer(request),this.now);
    if(!identity?.verifiedEmail||identity.authAt>this.now||identity.authAt<this.now-5*minute)
      throw new HttpError(401,'recent_auth_required');
    const data=await query(this.db,`SELECT m.id AS member,g.id AS grant FROM members m LEFT JOIN role_grants g
      ON g.member_id=m.id AND g.role='administrator' AND g.revoked_at IS NULL AND g.starts_at<=?2
      AND (g.ends_at IS NULL OR g.ends_at>?2) WHERE m.auth_uid=?1 AND m.state='active' AND m.revoked_before<=?3
      AND (SELECT count(*) FROM policy_acceptances p WHERE p.member_id=m.id AND p.version=?4)=?5`,
    identity.uid,this.now,identity.authAt,policyVersion,policyDocuments.length).first<{member:string;grant:string|null}>();
    if(!data||requireStaff&&!data.grant) throw denied();
    return {...data,grant:data.grant??'',authAt:identity.authAt};
  }

  async session(request:Request,touch=true):Promise<StaffSession> {
    const cookie=fromCookie(request);
    if(!cookie) throw unauthenticated();
    const row=await query(this.db,`SELECT s.id,s.member_id AS member,s.grant_id AS grant,s.credential_id AS credential,
      s.firebase_auth_at AS authAt,s.created_at AS createdAt,s.idle_until AS idleUntil,s.expires_at AS expiresAt,
      (SELECT json_group_array(scope) FROM staff_scopes WHERE grant_id=s.grant_id) AS allowed
      FROM staff_sessions s JOIN members m ON m.id=s.member_id AND m.state='active'
      JOIN staff_credentials c ON c.id=s.credential_id AND c.member_id=m.id AND c.revoked_at IS NULL
      JOIN role_grants g ON g.id=s.grant_id AND g.member_id=m.id AND g.role='administrator'
      WHERE s.token_digest=? AND s.revoked_at IS NULL AND s.idle_until>? AND s.expires_at>? AND s.firebase_auth_at>=m.revoked_before
        AND g.revoked_at IS NULL AND g.starts_at<=? AND (g.ends_at IS NULL OR g.ends_at>?) AND ${policyCount}`,
    await digest(cookie),this.now,this.now,this.now,this.now,policyVersion,policyDocuments.length)
      .first<Omit<StaffSession,'scopes'>&{allowed:string}>();
    if(!row) throw unauthenticated();
    if(touch&&row.idleUntil<=this.now+7*minute&&row.idleUntil<row.expiresAt) {
      await query(this.db,`UPDATE staff_sessions SET idle_until=min(expires_at,?1)
        WHERE id=?2 AND idle_until=?3 AND revoked_at IS NULL`,this.now+10*minute,row.id,row.idleUntil).run();
    }
    return {...row,scopes:JSON.parse(row.allowed) as Scope[]};
  }

  async enrollmentSession(request:Request) {
    if(!fromCookie(request)) return null;
    try {return await this.session(request);}
    catch(error) {if(error instanceof HttpError&&error.status===401) return null;throw error;}
  }

  private credentials(member:string) {
    return query(this.db,`SELECT id,credential_id,public_key,sign_count,alias,device_type
      FROM staff_credentials WHERE member_id=? AND revoked_at IS NULL ORDER BY created_at,id LIMIT 8`,member).all<Credential>();
  }

  async enrollment(principal:Principal,handoff:unknown,session:StaffSession|null) {
    if(session&&session.member===principal.member&&this.now-session.createdAt<5*minute) return null;
    if(typeof handoff!=='string'||!alphabet.test(handoff)) throw denied();
    const hashed=await digest(handoff);
    if(!await query(this.db,`SELECT 1 FROM staff_registration_slots WHERE member_id=? AND grant_id=?
      AND handoff_digest=? AND expires_at>?`,principal.member,principal.grant,hashed,this.now).first()) throw denied();
    return hashed;
  }

  async begin(kind:Action,actor:Principal,session:StaffSession|null,purpose:string|null) {
    const credentials=(await this.credentials(actor.member)).results;
    if(kind==='registration'&&credentials.length>=8||kind!=='registration'&&!credentials.length) throw denied();
    const challenge=token();
    const options=kind==='registration'?
      await generateRegistrationOptions({rpName:'ぐーもるそらまる 運営',rpID:this.config.rpId,
        userID:new TextEncoder().encode(actor.member),userName:actor.member,userDisplayName:'運営スタッフ',
        challenge:decode(challenge),timeout:90_000,attestationType:'none',supportedAlgorithmIDs:[-7,-257],
        authenticatorSelection:{residentKey:'preferred',userVerification:'required'},
        excludeCredentials:credentials.map(row=>({id:row.credential_id}))}):
      await generateAuthenticationOptions({rpID:this.config.rpId,challenge:decode(challenge),timeout:90_000,
        userVerification:'required',allowCredentials:credentials.map(row=>({id:row.credential_id}))});
    await query(this.db,`INSERT INTO staff_challenges(digest,member_id,expires_at,kind,grant_id,session_id,purpose_digest)
      VALUES (?,?,?,?,?,?,?)`,await digest(challenge),actor.member,this.now+90_000,kind,actor.grant,session?.id??null,purpose).run();
    return options;
  }

  private async consume(challenge:unknown,kind:Action,actor:Principal,session:StaffSession|null) {
    if(typeof challenge!=='string'||!alphabet.test(challenge)) throw invalid();
    const used=await query(this.db,`UPDATE staff_challenges SET consumed_at=?1 WHERE digest=?2 AND member_id=?3 AND kind=?4 AND grant_id=?5
      AND session_id IS ?6 AND consumed_at IS NULL AND expires_at>?1 RETURNING purpose_digest`,
    this.now,await digest(challenge),actor.member,kind,actor.grant,session?.id??null).all<{purpose_digest:string|null}>();
    if(!used.results.length) throw denied();
    return {challenge,purpose:used.results[0]?.purpose_digest??null};
  }

  async register(actor:Principal,session:StaffSession|null,body:Record<string,unknown>,id:string) {
    const handoff=await this.enrollment(actor,body['handoff'],session);
    const challenge=await this.consume(body['challenge'],'registration',actor,session);
    if(challenge.purpose!==handoff) throw denied();
    const alias=body['alias'];
    if(typeof alias!=='string'||!/^[\p{L}\p{N} _.-]{1,40}$/u.test(alias)) throw invalid();
    let result:Awaited<ReturnType<typeof verifyRegistrationResponse>>;
    try {
      result=await verifyRegistrationResponse({response:body['response'] as RegistrationResponseJSON,
        expectedChallenge:challenge.challenge,expectedOrigin:this.config.origin,expectedRPID:this.config.rpId,
        requireUserPresence:true,requireUserVerification:true,supportedAlgorithmIDs:[-7,-257]});
    } catch {throw denied();}
    if(!result.verified||!result.registrationInfo) throw denied();
    const {credential,credentialDeviceType}=result.registrationInfo;
    const next=crypto.randomUUID();
    await this.db.batch([
      query(this.db,`INSERT INTO staff_credentials(id,member_id,credential_id,public_key,sign_count,alias,device_type,created_at)
        SELECT ?1,?2,?3,?4,?5,?6,?7,?8 WHERE (SELECT count(*) FROM staff_credentials WHERE member_id=?2 AND revoked_at IS NULL)<8
          AND EXISTS(SELECT 1 FROM role_grants g JOIN members m ON m.id=g.member_id
            WHERE g.id=?9 AND g.member_id=?2 AND g.role='administrator' AND g.revoked_at IS NULL AND g.starts_at<=?8
              AND (g.ends_at IS NULL OR g.ends_at>?8) AND m.state='active' AND m.revoked_before<=?10)
          AND ((?11 IS NOT NULL AND EXISTS(SELECT 1 FROM staff_registration_slots h WHERE h.member_id=?2 AND h.grant_id=?9
            AND h.handoff_digest=?11 AND h.expires_at>?8)) OR (?11 IS NULL AND EXISTS(SELECT 1 FROM staff_sessions s
            JOIN staff_credentials c ON c.id=s.credential_id AND c.revoked_at IS NULL
            WHERE s.id=?12 AND s.member_id=?2 AND s.grant_id=?9 AND s.revoked_at IS NULL AND s.idle_until>?8 AND s.expires_at>?8)))`,
      next,actor.member,credential.id,base64url(credential.publicKey),credential.counter,alias,credentialDeviceType,
      this.now,actor.grant,actor.authAt,handoff,session?.id??null),
      audit(this.db,actor.member,'auth','credential_registered',next,'confirmed',this.now,id,null,null,true),
      ...(handoff?[query(this.db,'DELETE FROM staff_registration_slots WHERE member_id=? AND handoff_digest=?',actor.member,handoff)]:[]),
    ]);
  }

  async authenticate(kind:'login'|'step_up',actor:Principal,session:StaffSession|null,body:Record<string,unknown>,id:string,request:Request) {
    const challenge=await this.consume(body['challenge'],kind,actor,session);
    const assertion=body['response'] as AuthenticationResponseJSON|undefined;
    if(!assertion||typeof assertion.id!=='string'||!credentialId.test(assertion.id)) throw invalid();
    const row=(await this.credentials(actor.member)).results.find(credential=>credential.credential_id===assertion.id);
    if(!row) throw denied();
    let checked:Awaited<ReturnType<typeof verifyAuthenticationResponse>>;
    try {
      checked=await verifyAuthenticationResponse({response:assertion,expectedChallenge:challenge.challenge,
        expectedOrigin:this.config.origin,expectedRPID:this.config.rpId,requireUserVerification:true,
        credential:{id:row.credential_id,publicKey:decode(row.public_key),counter:row.sign_count}});
    } catch {throw denied();}
    if(!checked.verified||checked.authenticationInfo.credentialDeviceType!==row.device_type) throw denied();
    const counter=checked.authenticationInfo.newCounter;
    const secret=token(),hashed=await digest(secret),next=crypto.randomUUID();
    const previous=kind==='login'?fromCookie(request):null;
    await this.db.batch([
      query(this.db,`UPDATE staff_credentials SET sign_count=?1 WHERE id=?2 AND member_id=?3 AND sign_count=?4 AND revoked_at IS NULL
        AND EXISTS(SELECT 1 FROM role_grants g JOIN members m ON m.id=g.member_id WHERE g.id=?5 AND g.member_id=?3 AND
          g.role='administrator' AND g.revoked_at IS NULL AND g.starts_at<=?6 AND (g.ends_at IS NULL OR g.ends_at>?6)
          AND m.state='active' AND m.revoked_before<=?7)`,counter,row.id,actor.member,row.sign_count,actor.grant,this.now,actor.authAt),
      audit(this.db,actor.member,'auth',kind,kind==='login'?next:session?.id??'', 'confirmed',this.now,id,null,null,true),
      ...(previous?[query(this.db,'UPDATE staff_sessions SET revoked_at=? WHERE token_digest=? AND revoked_at IS NULL',
        this.now,await digest(previous))]:[]),
      ...(kind==='login'?[query(this.db,`INSERT INTO staff_sessions(id,token_digest,member_id,grant_id,credential_id,
        firebase_auth_at,created_at,idle_until,expires_at) VALUES (?,?,?,?,?,?,?,?,?)`,
      next,hashed,actor.member,actor.grant,row.id,actor.authAt,this.now,this.now+10*minute,this.now+30*minute)]:
      [query(this.db,`INSERT INTO staff_action_proofs(digest,session_id,purpose_digest,expires_at) VALUES (?,?,?,?)`,
      hashed,session?.id??null,challenge.purpose,this.now+minute)]),
    ]);
    return secret;
  }

  async revokeCredential(session:StaffSession,credential:string,supplied:string,purpose:string,requestId:string) {
    const proof=await digest(supplied);
    try {
      await this.db.batch([
        query(this.db,`UPDATE staff_credentials SET revoked_at=?1 WHERE id=?2 AND member_id=?3 AND revoked_at IS NULL
          AND (SELECT count(*) FROM staff_credentials WHERE member_id=?3 AND revoked_at IS NULL)>1
          AND EXISTS(SELECT 1 FROM staff_sessions s JOIN staff_credentials c ON c.id=s.credential_id AND c.revoked_at IS NULL
            JOIN members m ON m.id=s.member_id AND m.state='active' JOIN role_grants g ON g.id=s.grant_id AND g.role='administrator'
            WHERE s.id=?4 AND s.member_id=?3 AND s.revoked_at IS NULL AND s.idle_until>?1 AND s.expires_at>?1
            AND g.revoked_at IS NULL AND g.starts_at<=?1 AND (g.ends_at IS NULL OR g.ends_at>?1) AND s.firebase_auth_at>=m.revoked_before
            AND (SELECT count(*) FROM policy_acceptances p WHERE p.member_id=m.id AND p.version=?5)=?6)
          AND EXISTS(SELECT 1 FROM staff_action_proofs p WHERE p.digest=?7 AND p.session_id=?4
            AND p.purpose_digest=?8 AND p.expires_at>?1 AND p.consumed_at IS NULL)`,this.now,credential,session.member,
        session.id,policyVersion,policyDocuments.length,proof,purpose),
        audit(this.db,session.member,'auth','credential_revoked',credential,'confirmed',this.now,requestId,null,null,true),
        query(this.db,'UPDATE staff_action_proofs SET consumed_at=? WHERE digest=? AND session_id=?',this.now,proof,session.id),
        query(this.db,'UPDATE staff_sessions SET revoked_at=? WHERE credential_id=? AND revoked_at IS NULL',this.now,credential),
      ]);
    } catch(error) {
      if(error instanceof Error&&error.message.includes('NOT NULL constraint failed: staff_audit.id')) throw denied();
      throw error;
    }
  }

  async end(session:StaffSession,id:string) {
    await this.db.batch([
      query(this.db,'UPDATE staff_sessions SET revoked_at=? WHERE id=? AND revoked_at IS NULL',this.now,session.id),
      audit(this.db,session.member,'auth','logout',session.id,'confirmed',this.now,id),
    ]);
  }
}
