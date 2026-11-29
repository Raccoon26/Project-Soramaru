import {base64url} from './firebase.ts';
import {HttpError,readJson} from './http.ts';
import {opaquePattern,type MembershipContext} from './membership-store.ts';
import {policyVersion} from './membership-policy.ts';
import {isId} from './platform.ts';
import {type AudioCatalog,type TrackObject} from './audio-catalog.ts';

const encoder=new TextEncoder();
const lifetime=72*3_600_000;
export interface OfflineSigner {
  readonly kid:string;
  readonly publicKey:string;
  sign(payload:Uint8Array<ArrayBuffer>):Promise<Uint8Array<ArrayBuffer>>;
}

// Local emulator only. Derive this Ed25519 seed from the emulator secret with
// a distinct purpose, and never export the signing key to the client.
export async function localOfflineSigner(root:CryptoKey):Promise<OfflineSigner> {
  const seed=new Uint8Array(await crypto.subtle.sign('HMAC',root,encoder.encode('soramaru-local-offline-signing-v1')));
  const pkcs8=new Uint8Array(48);
  pkcs8.set([48,46,2,1,0,48,5,6,3,43,101,112,4,34,4,32]);
  pkcs8.set(seed,16);
  const key=await crypto.subtle.importKey('pkcs8',pkcs8,{name:'Ed25519'},true,['sign']);
  const publicKey=(await crypto.subtle.exportKey('jwk',key)).x;
  if(!publicKey) throw new Error('Missing offline public key');
  const kid=base64url(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(publicKey)))).slice(0,22);
  return {kid,publicKey,async sign(payload) {return new Uint8Array(await crypto.subtle.sign('Ed25519',key,payload));}};
}

async function lease(track:TrackObject,actor:MembershipContext,install:string,now:number,signer:OfflineSigner) {
  const expiresAt=Math.min(now+lifetime,track.rightsExpiresAt??Infinity,actor.session.absolute_expires_at??actor.session.expires_at);
  if(expiresAt<=now) throw new HttpError(404,'not_found');
  const payload={
    iss:'soramaru-offline-local',scope:'audio-download',policy:policyVersion,kid:signer.kid,
    member:actor.member.id,session:actor.session.id,install,contentId:track.contentId,trackId:track.id,
    mediaId:track.mediaId,version:track.version,sha256:track.sha256,bytes:track.bytes,mime:track.mime,
    issuedAt:now,expiresAt,rightsExpiresAt:track.rightsExpiresAt,
  };
  const data=encoder.encode(JSON.stringify(payload));
  return {payload:base64url(data),signature:base64url(await signer.sign(data)),
    title:track.title,durationMs:track.durationMs,path:`/v1/audio/${track.id}/download`};
}

export async function issueDownloadRights(request:Request,id:string|null,catalog:AudioCatalog,actor:MembershipContext,
  now:number,signer?:OfflineSigner) {
  if(!signer) throw new HttpError(503,'unavailable',60);
  const body=await readJson(request,4096);
  const install=body.install;
  const ids:unknown=id?[id]:body.trackIds;
  if(typeof install!=='string'||!opaquePattern.test(install)||!Array.isArray(ids)||ids.length<1||ids.length>20||
    !ids.every((track:unknown)=>typeof track==='string'&&isId(track))||new Set(ids).size!==ids.length||
    Object.keys(body).some(key=>key!=='install'&&(id!==null||key!=='trackIds'))) throw new HttpError(400,'invalid_request');
  const tracks=await catalog.tracks(ids,'download');
  if(id&&tracks.length!==1) throw new HttpError(404,'not_found');
  const items=await Promise.all(tracks.map(track=>lease(track,actor,install,now,signer)));
  const found=new Set(tracks.map(track=>track.id));
  return {kid:signer.kid,publicKey:signer.publicKey,serverTime:now,items,unavailable:ids.filter(track=>!found.has(track))};
}
