import assert from 'node:assert/strict';
import process from 'node:process';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {fileURLToPath,URL} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {randomBytes,randomUUID} from 'node:crypto';

const browser=process.env.SORAMARU_CHROME;
if(!browser) throw new Error('Set SORAMARU_CHROME to a Chromium browser executable');
const local=new URL('../.local/dev-14-preview/',import.meta.url);
const people=JSON.parse(await readFile(new URL('synthetic-accounts.json',local),'utf8'));
if(people.length!==5||people.some(person=>!person.email.endsWith('@soramaru.invalid'))) throw new Error('Synthetic fixture required');
const profile=await mkdtemp(fileURLToPath(new URL('chromium-',local)));
const linux=process.platform==='linux'?['--disable-dev-shm-usage','--password-store=basic']:[];
const launch=spawn(browser,['--headless','--remote-debugging-port=0','--remote-debugging-address=127.0.0.1',
  '--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-component-update',
  ...linux,`--user-data-dir=${profile}`,'about:blank'],{stdio:['ignore','ignore','pipe'],windowsHide:true});
const closed=new Promise(resolve=>launch.once('close',resolve));
let launchFailure=null,stderr='',reportedPort=null;
launch.on('error',error=>{launchFailure=error;});
launch.stderr.setEncoding('utf8');
launch.stderr.on('data',chunk=>{
  stderr=(stderr+chunk).slice(-4096);
  reportedPort=stderr.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1]??reportedPort;
});
async function chromiumPort() {
  for(let i=0;i<300;i++) {
    if(launchFailure) throw launchFailure;
    const port=reportedPort??(await readFile(`${profile}/DevToolsActivePort`,'utf8').catch(()=>'')).split('\n')[0];
    if(port) return port;
    if(launch.exitCode!==null) break;
    await sleep(120);
  }
  const detail=stderr.replace(/ws:\/\/[^\s]+/g,'[local debugging endpoint]').trim();
  throw new Error('Chromium did not start (exit: '+launch.exitCode+'). '+detail);
}
const ready=async(fn)=>{
  for(let i=0;i<100;i++) {const value=await fn().catch(()=>null);if(value) return value;await sleep(120);}
  throw new Error('Timed out waiting for the local browser');
};
const connections=[];
async function connect(wsAddress) {
  const ws=new globalThis.WebSocket(wsAddress);connections.push(ws);
  await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
  let next=0;
  const pending=new Map();
  ws.addEventListener('message',event=>{
    const data=JSON.parse(event.data),request=pending.get(data.id);
    if(request) {
      pending.delete(data.id);
      if(data.error) request.reject(new Error(data.error.message));
      else request.resolve(data.result);
    }
  });
  return (method,params={})=>new Promise((resolve,reject)=>{
    const id=++next;
    pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));
  });
}

try {
  const port=await chromiumPort();
  assert.match(port,/^\d+$/);
  const origin='http://localhost:8790';
  const makePage=async()=>{
    const opened=await globalThis.fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'});
    const tab=await opened.json();
    const cmd=await connect(tab.webSocketDebuggerUrl);
    await cmd('Page.enable');await cmd('Runtime.enable');await cmd('WebAuthn.enable');
    await cmd('WebAuthn.addVirtualAuthenticator',{options:{protocol:'ctap2',ctap2Version:'ctap2_1',transport:'internal',
      hasResidentKey:true,hasUserVerification:true,isUserVerified:true,automaticPresenceSimulation:true}});
    const js=async(expression)=>{
      const res=await cmd('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true,userGesture:true});
      if(res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description??res.exceptionDetails.text);
      return res.result.value;
    };
    await cmd('Page.navigate',{url:origin+'/'});
    await ready(()=>js(`document.querySelector('input[name=email]')!==null`));
    return {cmd,js};
  };
  const page=await makePage();
  const {js,cmd}=page;
  const take=async(name,width,height)=>{
    await cmd('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<500});
    const {data}=await cmd('Page.captureScreenshot',{format:'png'});
    await writeFile(new URL(name+'.png',local),globalThis.Buffer.from(data,'base64'));
    const layout=await js(`({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth})`);
    assert.ok(layout.scroll<=layout.width+1,`Unexpected page overflow at ${width}`);
  };
  await take('01-login',1366,768);
  const person=people[0];
  await js(`(()=>{document.querySelector('.auth-links button').click();const form=document.querySelector('form');
    const set=(name,value)=>{const input=form.elements.namedItem(name);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);
      input.dispatchEvent(new Event('input',{bubbles:true}));};
    set('email',${JSON.stringify(person.email)});set('password',${JSON.stringify(person.password)});
    set('handoff',${JSON.stringify(person.handoff)});form.requestSubmit();})()`);
  try {await ready(()=>js(`document.querySelector('main h1')?.textContent==='ダッシュボード'&&document.querySelector('progress')!==null`));}
  catch(error) {throw new Error('Registration or dashboard: '+await js(`document.querySelector('[role=alert],.feedback,[role=status]')?.textContent??document.querySelector('main h1')?.textContent`),{cause:error});}
  const secure=await cmd('Network.getCookies',{urls:[origin+'/']});
  assert.ok(secure.cookies.some(cookie=>cookie.name==='__Host-soramaru-staff'&&cookie.secure&&cookie.httpOnly&&cookie.sameSite==='Strict'));
  for(const [name,width,height] of [['02-dashboard-1280',1280,720],['03-dashboard-1920',1920,1080],
    ['04-dashboard-tablet',768,1024],['05-dashboard-mobile',390,844]]) await take(name,width,height);
  await take('06-dashboard-desktop',1366,768);
  const call=(path,options={})=>js(`(async()=>{const response=await fetch(${JSON.stringify(path)},${JSON.stringify(options)});
    return {status:response.status,value:await response.json()};})()`);
  const sign=async actor=>{
    const result=await call('/v1/staff/auth/token',{method:'POST',headers:{'Content-Type':'application/json','X-Staff-Request':'1'},
      body:JSON.stringify({email:actor.email,password:actor.password})});
    assert.equal(result.status,200);
    return result.value.token;
  };
  const postStaff=(path,body,additional={})=>call('/v1/staff'+path,{method:'POST',
    headers:{'X-Staff-Request':'1','Content-Type':'application/json',...additional},body:JSON.stringify(body)});
  const asMember=async(actor)=>{
    const token=await sign(actor);
    const session=await call('/v1/sessions',{method:'POST',headers:{authorization:'Bearer '+token,
      'Content-Type':'application/json','Idempotency-Key':randomBytes(32).toString('base64url')},body:JSON.stringify({alias:'合成端末',os:'other'})});
    assert.equal(session.status,201,session.value.error?.code);
    return {authorization:'Bearer '+token,'X-App-Session':session.value.sessionToken};
  };
  const asCurrentStaff=async(body,stepUp=false)=>{
    const payload={reason:'confirmed',...body};
    let proof;
    if(stepUp) {
      // The same browser module as the console performs the actual WebAuthn request.
      proof=await js(`(async()=>{const module=await import('/src/client.ts');
        return (await module.passkey('step_up',{intent:${JSON.stringify(payload)}})).proof;})()`);
    }
    return postStaff('/actions',payload,proof?{'X-Staff-Proof':proof}:{});
  };
  assert.equal((await call('/v1/health')).status,200);
  assert.equal((await call('/v1/staff/actions',{method:'POST',body:'{}'})).status,403);
  const state=await call('/v1/staff/operations/status');
  assert.equal(state.status,200);
  const flag=state.value.flags.find(item=>item.name==='image_upload_enabled');
  await js(`[...document.querySelectorAll('button')].find(b=>b.textContent==='サービス制限を変更').click()`);
  await js(`(()=>{const form=document.querySelector('dialog form');form.elements.namedItem('target').value='image_upload_enabled';
    form.elements.namedItem('version').value=${JSON.stringify(flag.version)};
    form.elements.namedItem('enabled').checked=${String(flag.enabled===0)};form.requestSubmit();})()`);
  try {await ready(()=>js(`document.querySelector('.success')?.textContent==='更新しました。'`));}
  catch(error) {throw new Error('Step-up mutation: '+await js(`document.querySelector('dialog .feedback')?.textContent??'no result'`),{cause:error});}
  const changed=await call('/v1/staff/operations/status');
  assert.equal(changed.value.flags.find(item=>item.name===flag.name).version,flag.version+1);
  assert.equal((await asCurrentStaff({action:'flag',target:flag.name,version:flag.version+1,enabled:flag.enabled===1},true)).status,200);
  const audit=await call('/v1/staff/operations/audit');
  assert.equal(audit.status,200);assert.ok(audit.value.items.some(item=>item.action==='flag'&&item.target===flag.name));
  const writer=await asMember(people[3]),observer=await asMember(people[4]);
  const memberWrite=(path,headers,body)=>call(path,{method:'POST',headers:{...headers,'Content-Type':'application/json',
    'Idempotency-Key':randomUUID().replaceAll('-','')},body:JSON.stringify(body)});
  const post=await memberWrite('/v1/posts',writer,{body:'合成の通報対象です。',tags:[]});
  assert.equal(post.status,201,post.value.error?.code);
  const postId=post.value.id;
  const comment=await memberWrite(`/v1/posts/${postId}/comments`,observer,{body:'合成コメントです。'});
  assert.equal(comment.status,201,comment.value.error?.code);
  const report=await memberWrite('/v1/reports',observer,{kind:'post',targetId:postId,category:'other',detail:'ローカル確認用'});
  assert.equal(report.status,202,report.value.error?.code);
  const list=await call('/v1/staff/moderation/reports');
  const item=list.value.items.find(record=>record.targetId===postId);
  assert.ok(item);
  assert.equal((await asCurrentStaff({action:'report_update',target:item.id,version:item.version,state:'reviewing',priority:'normal',assign:true})).status,200);
  assert.equal((await asCurrentStaff({action:'content_visibility',kind:'post',target:postId,version:1,state:'hidden'})).status,200);
  assert.equal((await call('/v1/posts/'+postId,{headers:observer})).status,404);
  const ticket=await memberWrite('/v1/help/tickets',observer,{
    category:'community',title:'合成の相談',body:'ローカルで確認する問い合わせです。',
  });
  assert.equal(ticket.status,201,ticket.value.error?.code);
  const ticketList=await call('/v1/staff/support/tickets');
  const submitted=ticketList.value.items.find(record=>record.id===ticket.value.id);
  assert.ok(submitted);
  assert.equal((await asCurrentStaff({action:'ticket_reply',target:submitted.id,version:submitted.version,
    message:'合成の返信です。'})).status,200);
  const notice=await asCurrentStaff({action:'notice_create',audience:'member',target:people[4].member,
    title:'合成の個別連絡',message:'ローカルで確認するご案内です。'},true);
  assert.equal(notice.status,200,notice.value.error?.code);
  const noticePath='/v1/notifications/personal/'+notice.value.id;
  assert.equal((await call(noticePath,{headers:observer})).status,200);
  assert.equal((await call(noticePath,{headers:writer})).status,404);
  const members=await call('/v1/staff/moderation/members');
  const author=members.value.items.find(record=>record.id===people[3].member);
  assert.ok(author);
  assert.equal((await asCurrentStaff({action:'member_suspend',target:author.id,version:author.version,report:item.id},true)).status,200);
  assert.ok([401,403].includes((await call('/v1/me/session',{headers:writer})).status));
  const moderationAudit=await call('/v1/staff/operations/audit?action=member_suspend');
  assert.ok(moderationAudit.value.items.some(record=>record.target===author.id));
  assert.equal((await asCurrentStaff({action:'member_restore',target:author.id,version:author.version+1},true)).status,200);
  const approval=await asCurrentStaff({action:'role_request',target:people[4].member,role:'artist',scopes:[],
    identityLabel:'合成 公式発行者',until:Date.now()+3_600_000},true);
  assert.equal(approval.status,200,approval.value.error?.code);
  const approvalId=approval.value.id;
  assert.equal((await asCurrentStaff({action:'role_review',target:approvalId,version:1,state:'approved'},true)).status,409);
  for(const [label,slug] of [['会員','members'],['通報','reports'],['お問い合わせ','support'],['権限申請','roles'],['監査ログ','audit']]) {
    await js(`[...document.querySelectorAll('nav button')].find(b=>b.textContent===${JSON.stringify(label)}).click()`);
    await ready(()=>js(`document.querySelector('main h1')?.textContent===${JSON.stringify(label)}&&document.querySelector('.table-wrap,.empty')!==null`));
    assert.equal(await js(`document.querySelector('.feedback')===null`),true);
    await take('07-'+slug,1366,768);
  }
  await js(`[...document.querySelectorAll('header button')].find(button=>button.textContent==='ログアウト').click()`);
  const reviewer=people[1];
  await ready(()=>js(`document.querySelector('input[name=email]')!==null`));
  assert.equal((await call('/v1/staff/auth/session')).status,401);
  await js(`(()=>{document.querySelector('.auth-links button').click();const form=document.querySelector('form');
    const set=(name,value)=>{const input=form.elements.namedItem(name);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);
      input.dispatchEvent(new Event('input',{bubbles:true}));};
    set('email',${JSON.stringify(reviewer.email)});set('password',${JSON.stringify(reviewer.password)});
    set('handoff',${JSON.stringify(reviewer.handoff)});form.requestSubmit();})()`);
  await ready(()=>js(`document.querySelector('nav')!==null`));
  assert.equal((await call('/v1/staff/moderation/members')).status,403);
  assert.equal((await asCurrentStaff({action:'role_review',target:approvalId,version:1,state:'approved'},true)).status,200);
  assert.equal((await postStaff('/auth/accept-role',{requestId:approvalId},{authorization:'Bearer '+await sign(people[4])})).status,200);
  assert.equal((await asCurrentStaff({action:'role_revoke',target:approvalId,version:3},true)).status,200);
  assert.equal((await postStaff('/auth/logout',{})).status,200);
  const input={method:'POST',headers:{'Content-Type':'application/json','X-Staff-Request':'1'},body:JSON.stringify({email:people[3].email,password:people[3].password})};
  const member=await call('/v1/staff/auth/token',input);
  assert.equal(member.status,200);
  assert.equal((await call('/v1/staff/auth/begin',{...input,headers:{...input.headers,Authorization:'Bearer '+member.value.token},body:'{"kind":"login"}'})).status,403);
  globalThis.console.log('Chromium: React, local Firebase and D1, two virtual passkeys, CSRF, step-up, role review/accept/revoke, report/hide, support reply, private notice, suspension/restore, audit and logout passed.');
} finally {
  for(const ws of connections) ws.close();
  launch.kill();
  await closed;
  await rm(profile,{recursive:true,force:true,maxRetries:5});
}
