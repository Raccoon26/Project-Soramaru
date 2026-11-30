import {base64url} from './firebase.ts';

const tokenUrl='https://oauth2.googleapis.com/token';
const scopes={
  push:'https://www.googleapis.com/auth/firebase.messaging',
  identity:'https://www.googleapis.com/auth/identitytoolkit',
};
const encoder=new TextEncoder();

export function serviceAccountToken(email:string,key:CryptoKey,use:keyof typeof scopes,fetcher:typeof fetch=fetch,clock=Date.now) {
  if(!/^[a-z][a-z0-9-]{2,60}@[a-z][a-z0-9-]{4,60}\.iam\.gserviceaccount\.com$/.test(email)||
    key.algorithm.name!=='RSASSA-PKCS1-v1_5'||key.type!=='private'||!key.usages.includes('sign'))
    throw new Error('Invalid Google service credentials');
  let cached:{token:string;until:number}|undefined;
  let ongoing:Promise<string>|undefined;
  const serialize=(value:object)=>base64url(encoder.encode(JSON.stringify(value)));
  async function exchange(now:number) {
    const iat=Math.floor(now/1000);
    const claims=serialize({alg:'RS256',typ:'JWT'})+'.'+serialize({iss:email,scope:scopes[use],aud:tokenUrl,iat,exp:iat+600});
    const signature=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,encoder.encode(claims));
    const assertion=claims+'.'+base64url(new Uint8Array(signature));
    const response=await fetcher(tokenUrl,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(4000),
      body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion})});
    if(!response.ok) throw new Error('Google OAuth unavailable');
    const value=await response.json() as {access_token?:unknown;expires_in?:unknown;token_type?:unknown};
    const {access_token:token,expires_in:seconds,token_type:type}=value;
    if(type!=='Bearer'||typeof token!=='string'||!/^[A-Za-z0-9._~-]{16,4096}$/.test(token)||
      typeof seconds!=='number'||!Number.isSafeInteger(seconds)||seconds<1||seconds>3600) throw new Error('Invalid Google OAuth response');
    cached={token,until:now+Math.max(0,seconds-60)*1000};
    return token;
  }
  return async ()=>{
    const now=clock();
    if(cached&&cached.until>now) return cached.token;
    return ongoing??=exchange(now).finally(()=>ongoing=undefined);
  };
}

export function googleIdentityDeletion(project:string,accessToken:()=>Promise<string>,fetcher:typeof fetch=fetch) {
  if(!/^[a-z][a-z0-9-]{4,29}$/.test(project)||project.startsWith('demo-')) throw new Error('Identity project invalid');
  return async (uid:string)=>{
    const response=await fetcher('https://identitytoolkit.googleapis.com/v1/projects/'+project+'/accounts:delete',{
      method:'POST',redirect:'manual',signal:AbortSignal.timeout(6000),
      headers:{'content-type':'application/json',authorization:'Bearer '+await accessToken()},
      body:JSON.stringify({localId:uid}),
    });
    if(response.ok) return;
    if(response.status===400) {
      const result=await response.json() as {error?:{message?:unknown}};
      if(result.error?.message==='USER_NOT_FOUND') return;
    }
    throw new Error('Identity deletion unavailable');
  };
}
