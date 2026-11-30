import {startAuthentication,startRegistration} from '@simplewebauthn/browser';
import type {PublicKeyCredentialCreationOptionsJSON,PublicKeyCredentialRequestOptionsJSON} from '@simplewebauthn/browser';

export type RecordData=Record<string,unknown>;
export type StaffUser={member:string;scopes:string[];expiresAt:number};
export type Page={items:RecordData[];nextCursor:string|null};
const base='/v1/staff';

const messages:Record<string,string>={authentication_required:'もう一度ログインしてください。',
  recent_auth_required:'メールアドレスとパスワードでもう一度ログインしてください。',
  access_denied:'この操作を行う権限がありません。',invalid_request:'入力項目を確認してください。',
  conflict:'別の操作で変更されました。一覧を更新して確認してください。',not_found:'対象を確認できませんでした。',
  rate_limited:'時間をおいて再試行してください。',cost_limited:'使用量の上限に近いため、一時的に制限されています。',
  unavailable:'現在接続できません。時間をおいて再試行してください。'};

export async function api<T>(path:string,{body,token,proof,signal}:{body?:RecordData;token?:string;proof?:string;signal?:AbortSignal}={}) {
  const response=await fetch(base+path,{cache:'no-store',credentials:'same-origin',
    signal:signal?AbortSignal.any([signal,AbortSignal.timeout(12000)]):AbortSignal.timeout(12000),
    ...(body?{method:'POST',body:JSON.stringify(body)}:{}),
    headers:{...(body?{'Content-Type':'application/json','X-Staff-Request':'1'}:{}),
      ...(token?{Authorization:`Bearer ${token}`}:{}),...(proof?{'X-Staff-Proof':proof}:{})}});
  if(!response.ok) {
    const value=await response.json().catch(()=>null) as {error?:{code?:string}}|null;
    const code=value?.error?.code??'unavailable';
    throw new ConsoleError(response.status,messages[code]??messages['unavailable']!);
  }
  return await response.json() as T;
}

export class ConsoleError extends Error {
  readonly status:number;

  constructor(status:number,message:string) {
    super(message);
    this.status=status;
  }
}

export function message(error:unknown) {
  if(error instanceof ConsoleError) return error.message;
  if(error instanceof Error&&(error.name==='NotAllowedError'||error.name==='AbortError')) return 'パスキー操作を中止しました。';
  return '操作を完了できませんでした。接続を確認して再試行してください。';
}

export async function passkey(kind:'login'|'registration'|'step_up',options:{token?:string;handoff?:string;alias?:string;intent?:RecordData}) {
  const {token,...payload}=options;
  const authentication={...(token?{token}:{})};
  const start=await api<PublicKeyCredentialCreationOptionsJSON|PublicKeyCredentialRequestOptionsJSON>('/auth/begin',
    {body:{kind,...payload},...authentication});
  const response=kind==='registration'?
    await startRegistration({optionsJSON:start as PublicKeyCredentialCreationOptionsJSON}):
    await startAuthentication({optionsJSON:start as PublicKeyCredentialRequestOptionsJSON});
  return api<{proof?:string}>('/auth/verify',{body:{kind,challenge:start.challenge,response,
    ...(kind==='registration'?{handoff:payload.handoff,alias:payload.alias}:{})},...authentication});
}

export const jst=(value:unknown)=>typeof value==='number'&&Number.isFinite(value)?new Intl.DateTimeFormat('ja-JP',
  {timeZone:'Asia/Tokyo',dateStyle:'short',timeStyle:'short'}).format(new Date(value)):'—';
export const number=(value:unknown)=>typeof value==='number'?new Intl.NumberFormat('ja-JP').format(value):'—';
export const valueOf=(value:unknown)=>value==null?'—':typeof value==='object'?JSON.stringify(value):String(value);
