import {policyDocuments,policyVersion} from './membership-policy.ts';

const root='/support/account';
const privacyPath='/support/privacy';
const emailOrigin='http://127.0.0.1:9099';
const htmlText=(text:string)=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const privacy=`<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>ぐーもるそらまる · プライバシーポリシー</title><body><main><h1>プライバシーポリシー</h1>
<p>${htmlText(policyVersion)}</p>${policyDocuments[1].text.split('\n\n').map(text=>'<p>'+htmlText(text)+'</p>').join('')}
<p><a href="${root}">アカウント削除へ戻る</a></p></main></body></html>`;

const page=`<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>ぐーもるそらまる · アカウント削除</title>
<body><main><h1>ぐーもるそらまる</h1><p>会員向けのファンコミュニティです。このページは開発用です。</p>
<h2>アカウント削除</h2>
<p>アプリを再インストールする必要はありません。本人確認後に削除を受け付け、ログインを停止します。
プロフィール、投稿、コメント、写真、個人設定、ダウンロード権利を整理します。安全のため必要な最小限の記録を分離して保管する場合があります。</p>
<form id="remove">
<p><label>メールアドレス <input name="email" type="email" autocomplete="username" required maxlength="254"></label></p>
<p><label>パスワード <input name="password" type="password" autocomplete="current-password" required></label></p>
<p><label><input name="confirm" type="checkbox" required>削除を申し込みます</label></p>
<button type="submit">本人確認して削除を申し込む</button></form>
<h2>処理状況</h2><form id="status"><label>照会コード <input name="receipt" autocomplete="off" required maxlength="43"></label>
<button type="submit">確認する</button></form><p id="message" role="status" aria-live="polite"></p>
<h2>ログインできないとき</h2><form id="reset"><label>メールアドレス <input name="email" type="email" required maxlength="254"></label>
<button type="submit">再設定の案内を申し込む</button></form>
<h2>プライバシーとお問い合わせ</h2><p><a href="${privacyPath}">プライバシーポリシー</a></p><p>確認には登録済みの認証情報を使います。照会コードは第三者に伝えないでください。
確認できない場合は、まず上の再設定手続きをお試しください。現在は開発環境の受付です。</p>
<p lang="en">Account deletion is available without the app. Sign in, confirm deletion, and retain your private status code.</p>
</main><script src="/support/account.js" defer></script></body></html>`;

const script=`'use strict';
const output=document.querySelector('#message');
const report=text=>{output.textContent=text;};
const post=(url,data,token)=>fetch(url,{method:'POST',credentials:'omit',redirect:'error',
  headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:JSON.stringify(data)});
function setup(id,action){
  document.querySelector('#'+id).addEventListener('submit',async event=>{
    event.preventDefault();
    const form=event.currentTarget, values=new FormData(form), button=form.querySelector('button');
    if(button.disabled)return;
    button.disabled=true;
    try{await action(values);}catch{report('確認できませんでした。入力内容を確認し、時間をおいてお試しください。');}
    finally{button.disabled=false;const password=form.querySelector('[type=password]');if(password)password.value='';}
  });
}
let pending;
setup('remove',async fields=>{
  const login=await post('${emailOrigin}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-local-key',
    {email:fields.get('email'),password:fields.get('password'),returnSecureToken:true});
  if(!login.ok)throw Error();
  const user=await login.json();
  if(typeof user.idToken!=='string'||typeof user.localId!=='string')throw Error();
  if(pending?.owner!==user.localId){
    const code=crypto.getRandomValues(new Uint8Array(32));
    pending={owner:user.localId,receipt:btoa(String.fromCharCode(...code)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','')};
  }
  const r=await post('/v1/public/deletion-requests',{confirm:true,receipt:pending.receipt},user.idToken);
  if(!r.ok)throw Error();
  document.querySelector('#status input').value=pending.receipt;
  report('削除を受け付けました。照会コードを安全な場所に保存してください。');
});
setup('status',async fields=>{
  const receipt=fields.get('receipt');
  if(!/^[A-Za-z0-9_-]{43}$/.test(receipt))throw Error();
  const r=await fetch('/v1/public/deletion-status',{credentials:'omit',redirect:'error',headers:{authorization:'Bearer '+receipt}});
  if(!r.ok)throw Error();
  const data=await r.json();
  report(data.stage==='completed'?'削除が完了しました。':data.stage==='review'?'確認中です。':'削除を処理しています。');
});
setup('reset',async fields=>{
  await post('/v1/auth/email',{kind:'reset',email:fields.get('email')});
  report('確認できる場合は再設定の案内をお送りします。');
});`;

export function supportWeb(path:string,request:Request,environment:string) {
  if(path!==root&&path!==root+'.js'&&path!==privacyPath) return null;
  const url=new URL(request.url);
  if(environment!=='local'||url.origin!=='http://127.0.0.1:8787'||url.search) return new Response(null,{status:404});
  if(request.method!=='GET') return new Response(null,{status:405,headers:{Allow:'GET'}});
  return new Response(path===root?page:path===privacyPath?privacy:script,{headers:{
    'content-type':path===root+'.js'?'text/javascript; charset=utf-8':'text/html; charset=utf-8',
    'content-security-policy':"default-src 'none'; script-src 'self'; connect-src 'self' "+emailOrigin+"; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer',
  }});
}
