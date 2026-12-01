import {useEffect,useRef,useState} from 'react';
import type {FormEvent,ReactNode} from 'react';
import {createRoot} from 'react-dom/client';
import {api,ConsoleError,jst,message,number,passkey,valueOf} from './client.ts';
import type {Page,RecordData,StaffUser} from './client.ts';
import {dashboardActions,labels,policies,reasons,sections} from './sections.ts';
import type {Field,Section} from './sections.ts';
import './style.css';

type Action=NonNullable<Section['actions']>[number];
const product='ぐーもるそらまる';
const states=['active','suspended','deleting','deleted','new','reviewing','resolved','dismissed','hidden','approved','pending',
  'revoked','received','closed','dead','ready','released','withdrawn','urgent'];
const groups=[['モニタリング',['status','jobs','push','audit','backups','recovery']],['コミュニティ',['members','reports','posts','comments']],
  ['サポート',['tickets','notices','deletion']],['公式コンテンツ',['official','badges','cards','stamps','rights','reviews','roles']]] as const;
const textValue=(key:string,value:unknown)=>key==='at'||key.endsWith('At')||key.endsWith('Until')?jst(value):labels[valueOf(value)]??valueOf(value);

function Brand() {
  return <div className="brand"><span className="mark" aria-hidden="true">そ</span><div><strong>運営コンソール</strong><span>{product}</span></div></div>;
}

function SignIn({complete}:{complete:()=>Promise<void>}) {
  const [mode,setMode]=useState<'login'|'registration'|'accept'|'recover'>('login');
  const [pending,setPending]=useState(false);
  const [feedback,setFeedback]=useState('');
  const [handoff,setHandoff]=useState('');
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(pending) return;
    const form=new FormData(event.currentTarget);
    setFeedback('');setPending(true);
    try {
      const {token}=await api<{token:string}>('/auth/token',{body:{email:form.get('email'),password:form.get('password')}});
      if(mode==='accept'||mode==='recover') {
        const response=await api<{role?:string;handoff?:string}>(mode==='accept'?'/auth/accept-role':'/auth/recover-credential',
          {token,body:{requestId:form.get('requestId')}});
        if(response.handoff) {setHandoff(response.handoff);setMode('registration');setFeedback('承認を受領しました。この画面でパスキーを登録してください。');}
        else setFeedback('承認済みの権限を受領しました。');
        return;
      }
      if(mode==='registration') {
        await passkey(mode,{token,handoff:String(form.get('handoff')??''),alias:String(form.get('alias'))});
        setHandoff('');
      }
      await passkey('login',{token});
      await complete();
    } catch(error) {setFeedback(message(error));}
    finally {setPending(false);}
  }
  return <main className="auth-shell"><section className="auth-card"><Brand />
    <div className="auth-heading"><h1>{mode==='login'?'運営スタッフのログイン':mode==='registration'?'パスキーを登録':mode==='recover'?'登録を復旧':'承認済みの権限を受領'}</h1>
      <p>開発環境の合成アカウントを使用してください。</p></div>
    <form onSubmit={event=>void submit(event)}>
      <label>メールアドレス<input name="email" type="email" required autoComplete="username" maxLength={180}/></label>
      <label>パスワード<input name="password" type="password" required autoComplete="current-password" maxLength={128}/></label>
      {mode==='registration'&&<><label>登録コード<input name="handoff" required autoComplete="off" value={handoff} onChange={event=>setHandoff(event.target.value)}/></label>
        <label>端末の表示名<input name="alias" defaultValue="パスキー" required maxLength={40}/></label></>}
      {(mode==='accept'||mode==='recover')&&<label>承認された申請ID<input name="requestId" required /></label>}
      {feedback&&<p role="status" className="feedback">{feedback}</p>}
      <button className="primary" disabled={pending}>{pending?'確認中…':mode==='login'?'パスキーでログイン':mode==='registration'?'登録してログイン':'承認を受領'}</button>
    </form>
    <div className="auth-links">{(['login','registration','accept','recover'] as const).filter(item=>item!==mode).map(item=><button key={item}
      disabled={pending} onClick={()=>{setMode(item);setHandoff('');setFeedback('');}}>{item==='login'?'ログインへ戻る':
      item==='registration'?'初回登録':item==='recover'?'登録を復旧する':'承認を受領する'}</button>)}</div>
  </section></main>;
}

function Rows({fields,rows,select,caption}:{fields:string[];rows:RecordData[];select?:(row:RecordData)=>void;caption:string}) {
  if(!rows.length) return <p className="empty">該当する記録はありません。</p>;
  return <div className="table-wrap" tabIndex={0} aria-label={`${caption}の表`}><table><caption className="sr-only">{caption}</caption>
    <thead><tr>{fields.map(key=><th scope="col" key={key}>{labels[key]??key}</th>)}{select&&<th scope="col">選択</th>}</tr></thead>
    <tbody>{rows.map((row,index)=><tr key={String(row['id']??row['name']??index)}>{fields.map(key=><td key={key}>
      {key==='state'?<span className={`state ${row['state']==='suspended'||row['state']==='dead'?'attention':''}`}>{textValue(key,row[key])}</span>:textValue(key,row[key])}
    </td>)}{select&&<td><button className="quiet" onClick={()=>select(row)}>詳細</button></td>}</tr>)}</tbody>
  </table></div>;
}

function Dashboard({data,select}:{data:RecordData;select:(row:RecordData)=>void}) {
  const usage=data['estimate'] as Record<string,number>??{};
  const sample=data['provider'] as {provider?:Record<string,number>;project?:Record<string,number>}|null;
  const allowances=data['allowances'] as Record<string,[string,number]>??{};
  const headline=['requests','d1Reads','d1Writes','r2A','r2B','r2StoredBytes'];
  const workload=data['workload'] as RecordData??{};
  const reading=data['readiness'] as RecordData??{};
  const countFields=[['registered','registered'],['activeMembers','active'],['newMembers','newMembers'],['suspendedMembers','suspended'],
    ['deletingMembers','deleting'],['dau','dau'],['mau','mau'],['openReports','openReports'],['openTickets','openTickets']];
  const reach=(key:string)=>reading[key]===true?'利用可能':reading[key]===false?'確認が必要':'未接続';
  const ratio=Math.max(0,...headline.map(key=>(usage[key]??0)/(allowances[key]?.[1]??1)));
  const cap=ratio>=.98?'上限近く':ratio>=.95?'非常制限':ratio>=.90?'新規メディアと任意更新を制限':ratio>=.80?'任意の処理を縮小':ratio>=.70?'警告':'通常';
  return <>
    <div className="dashboard-summary">
      <div><span>接続状態</span><strong>ローカル稼働中</strong></div>
      <div><span>供給元の計測</span><strong>{data['observedAt']==null?'未接続':data['stale']?'更新待ち':'同期済み'}</strong></div>
      <div><span>データベース</span><strong>v{valueOf((data['schema'] as RecordData)?.['schema'])}</strong></div>
      <div><span>同期日時（JST）</span><strong>{jst(data['observedAt'])}</strong></div>
    </div>
    <section className="panel"><h2>使用量の推定</h2><p>ローカル集計。日次・月次の期間は UTC で区切ります。</p>
      <div className="metric-grid">{headline.map(key=>{
        const current=usage[key]??0,limit=allowances[key]?.[1]??1;
        return <div className="metric" key={key}><span>{labels[key]??key}</span><strong>{number(current)}</strong>
          <progress value={Math.min(current,limit)} max={limit} aria-label={labels[key]??key}/><small>上限 {number(limit)}</small></div>;
      })}</div>
    </section>
    {sample?.provider&&<section className="panel"><h2>供給元の集計</h2>
      <p>{data['stale']?'前回の集計です。最新の数値を取得できていません。':'計測期間と集計時刻を確認してください。'}</p>
      <div className="metric-grid">{headline.map(key=><div className="metric" key={key}>
        <span>{labels[key]??key}</span><strong>アカウント全体 {number(sample.provider?.[key])}</strong>
        <small>プロジェクト {number(sample.project?.[key])}</small>
      </div>)}</div>
    </section>}
    <section className="panel"><h2>無料枠と費用</h2><p>ローカル推定の最大使用率 {Math.floor(ratio*100)}%。現在の目安は「{cap}」です。</p>
      <p>追加の運営費はローカル開発で0円。運営環境の請求見込みは供給元の計測が接続されるまで確定できません。</p></section>
    <section className="panel"><h2>会員・対応状況</h2><p>直近の最大5,001件の会員・セッション、最大1,001件の通報・問い合わせから集計。日次・月次は端末の最終利用を会員単位で数えます。</p>
      <p>{data['workloadAt']==null?'集計を取得できませんでした。':'集計時刻（JST） '+jst(data['workloadAt'])}</p>
      <div className="metric-grid">{countFields.map(([label,key])=><div className="metric" key={key}><span>{labels[label!]??label}</span>
        <strong>{number(workload[key!])}</strong></div>)}</div></section>
    <section className="panel"><h2>サービスの準備状況</h2><p>D1 {reach('d1')} ・ R2 {reach('r2')} ・ Firebase {reach('firebase')} ・ プッシュ {reach('push')}</p>
      <p>最後のバックアップ照合 {jst((data['lastBackup'] as RecordData)?.['backupAt'])}</p></section>
    <section className="panel"><h2>保存予算</h2><p>予約・保存済み {number((data['storage'] as RecordData)?.['held'])} バイト。公式枠 {number((data['officialStorage'] as RecordData)?.['held'])} バイト。</p>
      <Rows fields={['name','bytes','version','updatedAt']} rows={data['limits'] as RecordData[]} caption="保存上限" select={select}/></section>
    <section className="panel"><h2>サービス制限</h2><Rows fields={['name','enabled','version','updatedAt']} rows={(data['flags'] as RecordData[]).map(flag=>
      ({...flag,enabled:flag['enabled']===1?'有効':'無効'}))} caption="サービス制限" select={select}/></section>
    <section className="panel"><h2>最近のジョブ</h2><Rows fields={['kind','state','attempts','error','at']} rows={data['jobs'] as RecordData[]} caption="最近のジョブ"/></section>
    <section className="panel"><h2>公開予定</h2><Rows fields={['kind','publishAt','id']} rows={data['schedule'] as RecordData[]} caption="公開予定"/></section>
  </>;
}

function Dialog({title,children,close}:{title:string;children:ReactNode;close:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{dialog.current?.showModal();},[]);
  return <dialog ref={dialog} onCancel={event=>{event.preventDefault();close();}} aria-labelledby="dialog-title">
    <div className="dialog-heading"><h2 id="dialog-title">{title}</h2><button className="quiet" onClick={close}>閉じる</button></div>{children}
  </dialog>;
}

function inputValue(raw:FormDataEntryValue|null,field:Field):unknown {
  if(field.type==='check') return raw==='on';
  if(field.type==='list') return String(raw??'').split(',').map(value=>value.trim()).filter(Boolean);
  if(raw===null||raw==='') return null;
  if(field.type==='number') return Number(raw);
  if(field.type==='date') return Date.parse(raw+'+09:00');
  if(field.type==='json') return JSON.parse(String(raw)) as unknown;
  return raw;
}

function ActionDialog({item,row,close,saved}:{item:Action;row:RecordData|null;close:()=>void;saved:()=>void}) {
  const [pending,setPending]=useState(false);
  const [feedback,setFeedback]=useState('');
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(pending) return;
    const values=new FormData(event.currentTarget);
    setPending(true);setFeedback('');
    try {
      const body:RecordData={action:item.id,reason:values.get('reason')};
      for(const field of item.fields) body[field.name]=inputValue(values.get(field.name),field);
      let proof:string|undefined;
      if(item.proof) ({proof}=await passkey('step_up',{intent:body}));
      await api('/actions',{body,...(proof?{proof}:{})});
      saved();
    } catch(error) {setFeedback(error instanceof SyntaxError?'JSON の形式を確認してください。':message(error));}
    finally {setPending(false);}
  }
  return <Dialog title={item.label} close={()=>{if(!pending) close();}}>
    {item.proof&&<p className="caution">重要な操作です。対象と内容を確認し、パスキーで再認証してください。</p>}
    <form onSubmit={event=>void submit(event)}>{item.fields.map(field=>{
      const initial=field.name==='target'?row?.['name']??row?.['id']:row?.[field.name];
      const value=initial==null?'':String(initial);
      const required=!field.optional&&field.type!=='check'&&item.id!=='notice_change';
      return <label className={field.type==='check'?'check':undefined} key={field.name}>{field.label}
        {field.options?<select name={field.name} defaultValue={field.options.includes(value)?value:field.options[0]} required={required}>
          {field.options.map(option=><option key={option} value={option}>{labels[option]??option}</option>)}</select>:
          field.type==='textarea'||field.type==='json'?<textarea name={field.name} rows={4} maxLength={3500} required={required}/>:
          <input name={field.name} required={required} type={field.type==='date'?'datetime-local':field.type==='number'?'number':field.type==='check'?'checkbox':'text'}
            defaultValue={field.type==='check'||field.type==='date'?undefined:value} defaultChecked={field.type==='check'&&initial===true}/>}</label>;
    })}<label>理由<select name="reason" required>{Object.entries(reasons).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
      {feedback&&<p role="alert" className="feedback">{feedback}</p>}
      <button className="primary" disabled={pending}>{pending?'処理中…':item.proof?'追加認証して保存':'保存する'}</button>
    </form>
  </Dialog>;
}

function Details({section,row,close,action}:{section:Section;row:RecordData;close:()=>void;action:(item:Action)=>void}) {
  const [details,setDetails]=useState<RecordData|null>(null);
  const [error,setError]=useState('');
  const [reason,setReason]=useState('confirmed');
  const [photo,setPhoto]=useState<Blob|null>(null);
  const [preview,setPreview]=useState<string|null>(null);
  useEffect(()=>{
    if(!photo) return;
    const url=URL.createObjectURL(photo);setPreview(url);
    return ()=>URL.revokeObjectURL(url);
  },[photo]);
  async function evidence(id:string) {
    setError('');
    try {
      const response=await fetch(`/v1/staff/moderation/media/${encodeURIComponent(id)}?report=${encodeURIComponent(String(row['id']))}&reason=${encodeURIComponent(reason)}`,
        {credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(8000)});
      if(!response.ok||response.headers.get('content-type')!=='image/jpeg') throw new Error('Invalid evidence response');
      setPhoto(await response.blob());
    } catch(failure) {setError(message(failure));}
  }
  return <Dialog title={`${section.label}の詳細`} close={close}>
    <dl>{Object.entries(row).map(([key,value])=><div key={key}><dt>{labels[key]??key}</dt><dd>{textValue(key,value)}</dd></div>)}</dl>
    {section.detail&&<form onSubmit={event=>{
      event.preventDefault();setError('');
      void api<RecordData>(`${section.path}/${encodeURIComponent(String(row['id']))}?reason=${encodeURIComponent(reason)}`)
        .then(setDetails).catch(failure=>setError(message(failure)));
    }}><label>詳細を閲覧する理由<select value={reason} onChange={event=>setReason(event.target.value)}>
      {Object.entries(reasons).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label><button className="quiet">記録を確認する</button></form>}
    {details&&<section className="detail-json" aria-label="記録の内容">{Object.entries(details).map(([key,value])=><div key={key}>
      <h3>{labels[key]??key}</h3><pre>{JSON.stringify(value,null,2)}</pre></div>)}</section>}
    {section.id==='reports'&&Array.isArray(details?.['media'])&&details['media'].map((file:{id:string},index:number)=><button className="quiet"
      key={file.id} onClick={()=>void evidence(file.id)}>添付画像 {index+1} を確認</button>)}
    {preview&&<img className="evidence" alt="理由を記録して開いた通報添付画像" src={preview}/>}
    {error&&<p role="alert" className="feedback">{error}</p>}
    <div className="row-actions">{(section.id==='status'?dashboardActions:section.actions??[]).map(item=><button type="button" className="quiet"
      key={item.id} onClick={()=>action(item)}>{item.label}</button>)}</div>
  </Dialog>;
}

function Credentials({close}:{close:()=>void}) {
  const [rows,setRows]=useState<RecordData[]>([]);
  const [error,setError]=useState('');
  const [pending,setPending]=useState(false);
  const [revoking,setRevoking]=useState<string|null>(null);
  const load=()=>api<{items:RecordData[]}>('/auth/credentials').then(data=>setRows(data.items));
  useEffect(()=>{void api<{items:RecordData[]}>('/auth/credentials').then(data=>setRows(data.items)).catch(failure=>setError(message(failure)));},[]);
  async function register(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(pending) return;
    const form=event.currentTarget,data=new FormData(form);
    setPending(true);setError('');
    try {
      const {token}=await api<{token:string}>('/auth/token',{body:{email:data.get('email'),password:data.get('password')}});
      await passkey('registration',{token,alias:String(data.get('alias'))});
      form.reset();await load();
    } catch(failure) {setError(message(failure));}
    finally {setPending(false);}
  }
  async function revoke(id:string) {
    if(pending) return;
    setPending(true);setError('');
    try {
      const body={action:'credential_revoke',target:id,reason:'confirmed'};
      const {proof}=await passkey('step_up',{intent:body});
      if(!proof) throw new Error('Missing step-up');
      await api('/actions',{body,proof});
      setRevoking(null);await load();
    } catch(failure) {setError(message(failure));}
    finally {setPending(false);}
  }
  return <Dialog title="パスキーの管理" close={()=>{if(!pending) close();}}>
    <Rows fields={['alias','device','createdAt','revokedAt']} rows={rows} select={row=>setRevoking(String(row['id']))} caption="登録済みパスキー"/>
    {revoking&&<p className="caution">選択したパスキーを取り消しますか？<br/>
      <button className="quiet" disabled={pending} onClick={()=>void revoke(revoking)}>追加認証して取り消す</button></p>}
    <h3>予備のパスキーを登録</h3><p>パスキーでログインした直後に登録できます。</p>
    <form onSubmit={event=>void register(event)}><label>メールアドレス<input name="email" type="email" autoComplete="username" required/></label>
      <label>パスワード<input name="password" type="password" autoComplete="current-password" required/></label>
      <label>端末の表示名<input name="alias" maxLength={40} required/></label>
      <button className="primary" disabled={pending}>パスキーを追加</button></form>
    {error&&<p className="feedback" role="alert">{error}</p>}
  </Dialog>;
}

function Console({user,end}:{user:StaffUser;end:()=>void}) {
  const available=sections.filter(section=>user.scopes.includes(section.scope));
  const [sectionId,setSection]=useState(available[0]?.id??'');
  const section=available.find(item=>item.id===sectionId);
  const [search,setSearch]=useState('');
  const [filters,setFilters]=useState('');
  const [serial,refresh]=useState(0);
  const [pending,setPending]=useState(true);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [records,setRecords]=useState<RecordData[]>([]);
  const [next,setNext]=useState<string|null>(null);
  const [data,setData]=useState<RecordData|null>(null);
  const [row,setRow]=useState<RecordData|null>(null);
  const [operation,setOperation]=useState<Action|null>(null);
  const [mobileNav,setMobileNav]=useState(false);
  const [credentials,setCredentials]=useState(false);
  const ongoing=useRef<AbortController|null>(null);
  const endRef=useRef(end);endRef.current=end;

  useEffect(()=>{
    const timer=window.setTimeout(()=>endRef.current(),Math.max(0,user.expiresAt-Date.now()));
    return ()=>clearTimeout(timer);
  },[user.expiresAt]);

  useEffect(()=>{
    if(!sectionId) return;
    const selected=sections.find(item=>item.id===sectionId)!;
    const request=new AbortController();ongoing.current=request;
    const load=async()=>{
      setPending(true);setError('');setRecords([]);setNext(null);setData(null);
      try {
        if(sectionId==='status') {
          const status=await api<RecordData>(selected.path,{signal:request.signal});
          if(!request.signal.aborted) setData(status);
        } else {
          const page=await api<Page>(selected.path+'?'+filters,{signal:request.signal});
          if(!request.signal.aborted) {setRecords(page.items);setNext(page.nextCursor);}
        }
      } catch(failure) {
        if(request.signal.aborted) return;
        if(failure instanceof ConsoleError&&failure.status===401) endRef.current();
        else setError(message(failure));
      } finally {if(!request.signal.aborted) setPending(false);}
    };
    void load();
    return ()=>ongoing.current?.abort();
  },[sectionId,filters,serial]);

  async function page() {
    if(!section||!next||pending) return;
    const request=new AbortController();ongoing.current=request;setPending(true);setError('');
    const query=new URLSearchParams(filters);query.set('cursor',next);
    try {
      const result=await api<Page>(section.path+'?'+query,{signal:request.signal});
      if(!request.signal.aborted) {
        setRecords(rows=>[...rows,...result.items.filter(item=>!rows.some(current=>current['id']===item['id']))]);
        setNext(result.nextCursor);
      }
    } catch(failure) {if(!request.signal.aborted) setError(message(failure));}
    finally {if(!request.signal.aborted) setPending(false);}
  }
  async function logout() {
    try {await api('/auth/logout',{body:{}});end();}
    catch(failure) {
      if(failure instanceof ConsoleError&&failure.status===401) end();
      else setError('ログアウトを確認できませんでした。接続を確認して再試行してください。');
    }
  }
  const actions=section?.id==='status'?dashboardActions:section?.actions??[];
  return <div className="layout"><a href="#main-content" className="skip">メインコンテンツへ</a>
    <aside className={mobileNav?'sidebar expanded':'sidebar'}>
      <Brand/><nav aria-label="運営メニュー">{groups.map(([label,ids])=>{
        const items=available.filter(item=>ids.some(id=>id===item.id));
        return items.length?<section key={label}><h2>{label}</h2>{items.map(item=><button key={item.id}
          aria-current={item.id===sectionId?'page':undefined} onClick={()=>{
            setSearch('');setFilters('');setRow(null);setOperation(null);setNotice('');setSection(item.id);setMobileNav(false);
          }}>{item.label}</button>)}</section>:null;
      })}</nav>
    </aside>
    <div className="workspace"><header className="top-bar"><button className="menu-toggle quiet" aria-expanded={mobileNav}
      onClick={()=>setMobileNav(open=>!open)}>メニュー</button><span className="environment"><i/> ローカル開発</span>
      <span className="session-time">セッション期限 {jst(user.expiresAt)}</span><button className="quiet" onClick={()=>setCredentials(true)}>パスキー</button>
      <button className="quiet" onClick={()=>void logout()}>ログアウト</button></header>
      <main id="main-content" tabIndex={-1}><div className="heading"><h1>{section?.label??'運営コンソール'}</h1>
        <button className="quiet" onClick={()=>refresh(value=>value+1)} disabled={pending}>更新</button></div>
        {notice&&<p className="success" role="status">{notice}</p>}{error&&<p className="feedback" role="alert">{error}</p>}
        {!section&&<p>このアカウントに表示できる管理機能はありません。</p>}
        {actions.length>0&&<div className="row-actions">{actions.filter(()=>section?.id!=='stamps'||user.scopes.includes('rights'))
          .map(item=><button key={item.id} className="quiet" onClick={()=>{setRow(null);setOperation(item);}}>{item.label}</button>)}</div>}
        {(section?.search||section?.id==='audit')&&<form className="filters" onSubmit={event=>{
          event.preventDefault();const form=new FormData(event.currentTarget);const params=new URLSearchParams();
          if(section.search&&search.trim()) params.set('q',search.trim());
          for(const name of ['state','action','target','author']) {const value=form.get(name);if(value) params.set(name,String(value));}
          for(const name of ['from','to']) {
            const date=form.get(name);if(date) params.set(name,String(Date.parse(String(date)+(name==='from'?'T00:00:00+09:00':'T23:59:59+09:00'))));
          }
          setFilters(params.toString());
        }}>{section.search&&<><label>検索<input value={search} maxLength={40} onChange={event=>setSearch(event.target.value)}/></label>
          <label>状態<select name="state"><option value="">すべて</option>{states.map(state=><option key={state} value={state}>{labels[state]??state}</option>)}</select></label></>}
          {section.id==='audit'&&<><label>操作種別<input name="action" maxLength={40}/></label><label>担当者ID<input name="author" maxLength={36}/></label>
            <label>対象ID<input name="target" maxLength={64}/></label><label>開始日（JST）<input name="from" type="date"/></label>
            <label>終了日（JST）<input name="to" type="date"/></label></>}
          <button className="quiet">絞り込む</button></form>}
        {pending&&<p role="status">読み込み中…</p>}
        {section?.id==='status'&&data&&<Dashboard data={data} select={setRow}/>}
        {section&&section.id!=='status'&&(!pending||records.length>0)&&!error&&<section className="panel">
          <Rows fields={section.fields} rows={records} select={setRow} caption={section.label}/>
          {next&&<button className="quiet next" disabled={pending} onClick={()=>void page()}>次のページ</button>}</section>}
        {operation&&<ActionDialog item={operation} row={row} close={()=>setOperation(null)} saved={()=>{
          setOperation(null);setRow(null);setNotice('更新しました。');refresh(value=>value+1);
        }}/>}
        {!operation&&row&&section&&<Details section={section} row={row} close={()=>setRow(null)} action={setOperation}/>}
        {credentials&&<Credentials close={()=>setCredentials(false)}/>}
      </main>
    </div>
  </div>;
}

function App() {
  const [user,setUser]=useState<StaffUser|null>(null);
  const [restoring,setRestoring]=useState(true);
  useEffect(()=>{
    const controller=new AbortController();
    void api<StaffUser>('/auth/session',{signal:controller.signal}).then(setUser).catch(()=>{}).finally(()=>{
      if(!controller.signal.aborted) setRestoring(false);
    });
    return ()=>controller.abort();
  },[]);
  if(restoring) return <main className="auth-shell"><p role="status">セッションを確認しています…</p></main>;
  if(!user) return <SignIn complete={async()=>setUser(await api<StaffUser>('/auth/session'))}/>;
  return <Console user={{...user,scopes:user.scopes.filter(scope=>policies.includes(scope))}} end={()=>setUser(null)}/>;
}

const root=document.getElementById('root');
if(root) createRoot(root).render(<App/>);
