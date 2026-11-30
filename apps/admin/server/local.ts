import {emulatorVerifier,type ProviderStatus} from '../../../services/api/src/firebase.ts';
import {HttpError} from '../../../services/api/src/http.ts';
import worker,{createStaffHandler,type StaffBindings} from './worker.ts';

const endpoint='http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:';
const origin='http://localhost:8790';

function firebase(action:'lookup'|'signInWithPassword',body:object) {
  return fetch(endpoint+action+'?key=demo-local-key',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify(body),redirect:'manual',signal:AbortSignal.timeout(4500)});
}

const verify=emulatorVerifier(async token=>{
  const response=await firebase('lookup',{idToken:token});
  if(!response.ok) return null;
  const value=await response.json() as {users?:{localId?:string;emailVerified?:boolean;disabled?:boolean;validSince?:string}[]};
  const user=value.users?.[0];
  if(!user?.localId) return null;
  return {uid:user.localId,emailVerified:user.emailVerified===true,disabled:user.disabled===true,
    validSince:Number(user.validSince??0)*1000} satisfies ProviderStatus;
});

async function signIn(body:Record<string,unknown>) {
  const email=body['email'],password=body['password'];
  if(typeof email!=='string'||email.length>180||!email.toLowerCase().endsWith('.invalid')||
    typeof password!=='string'||password.length<6||password.length>128) throw new HttpError(400,'invalid_request');
  const response=await firebase('signInWithPassword',{email,password,returnSecureToken:true});
  if(!response.ok) throw new HttpError(401,'authentication_required');
  const result=await response.json() as {idToken?:string};
  if(!result.idToken) throw new HttpError(401,'authentication_required');
  return {token:result.idToken};
}

let active:{secret:string;handler:ReturnType<typeof createStaffHandler>}|undefined;
export default {
  async fetch(request:Request,env:StaffBindings&{MEMBER_API?:{fetch(request:Request):Promise<Response>}}) {
    const secret=env.STAFF_KEY;
    if(!['local','test'].includes(env.APP_ENV??'')||!secret||!/^[0-9a-f]{64}$/.test(secret)) {
      return worker.fetch(request,env);
    }
    const {pathname:path,origin:requestOrigin}=new URL(request.url);
    if(path.startsWith('/v1/')&&!path.startsWith('/v1/staff/')) {
      return env.MEMBER_API&&[origin,'http://127.0.0.1:8790','http://10.0.2.2:8790'].includes(requestOrigin)?
        env.MEMBER_API.fetch(request):new Response(null,{status:404});
    }
    if(active?.secret!==secret) {
      const bytes=Uint8Array.from(secret.match(/../g)??[],pair=>Number.parseInt(pair,16));
      const key=await crypto.subtle.importKey('raw',bytes,{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
      const providerReady=async()=>{
        const result=await fetch('http://127.0.0.1:9099/',{redirect:'manual',signal:AbortSignal.timeout(1000)});
        return result.ok;
      };
      active={secret,handler:createStaffHandler({key,verify,origin,rpId:'localhost',signIn,providerReady})};
    }
    return active.handler(request,env);
  },
};
