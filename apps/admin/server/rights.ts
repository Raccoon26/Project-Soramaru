import {digest,query,type Database} from '../../../services/api/src/platform.ts';
import type {StaffSession} from './auth.ts';
import {choice,identifier,integer,invalid,reasons,text,type Write} from './records.ts';
import {officialDue,officialGrant} from '../../../services/api/src/official-authorization.ts';

const day=86_400_000;
const icons=['sun','heart','tea','party','spark','moon','flower','wave'] as const;
const assetKinds=['publication','badge','card','stamp','link'] as const;

function stampId(value:unknown) {
  if(typeof value!=='string'||!/^[a-z][a-z0-9_-]{0,39}$/.test(value)) throw invalid();
  return value;
}

function developmentLink(value:unknown) {
  const raw=text(value,500);
  let url:URL;
  try {url=new URL(raw);} catch {throw invalid();}
  if(url.protocol!=='https:'||!url.hostname.endsWith('.invalid')||url.username||url.password||url.port||url.search||url.hash||
    url.href!==raw||/[/%]2f|%5c/i.test(url.pathname)) throw invalid();
  return url.href;
}

export async function rightsAction(db:Database,session:StaffSession,action:string,body:Record<string,unknown>,now:number):Promise<Write|null> {
  const reason=choice(body['reason'],reasons);
  const version=()=>integer(body['version'],0,999_999_998);
  if(action==='editorial_request') {
    const kind=choice(body['kind'],['external_link','publication_revision']);
    const subject=kind==='external_link'?developmentLink(body['target']):identifier(body['target']);
    const expires=kind==='external_link'?integer(body['until'],now+minute,now+90*day):null;
    const id=crypto.randomUUID();
    return {scope:'rights',action,reason,target:id,primary:query(db,`INSERT INTO staff_editorial_reviews
      (id,subject,kind,state,opened_by,created_at,expires_at) SELECT ?1,?2,?3,'pending',?4,?5,?6
      WHERE ?3='external_link' OR EXISTS(SELECT 1 FROM official_publications WHERE id=?2 AND state IN ('draft','released'))`,
    id,subject,kind,session.member,now,expires)};
  }
  if(action==='editorial_review'||action==='editorial_withdraw') {
    const id=identifier(body['target']),v=version();
    const withdraw=action==='editorial_withdraw';
    const state=withdraw?'withdrawn':choice(body['state'],['approved','rejected']);
    return {scope:'rights',action,reason,target:id,before:v,after:v+1,primary:query(db,`UPDATE staff_editorial_reviews SET
      state=?1,reviewed_by=CASE WHEN ?1='withdrawn' THEN reviewed_by ELSE ?2 END,version=version+1
      WHERE id=?3 AND version=?4 AND (?1='withdrawn' AND state='approved' OR ?1<>'withdrawn' AND state='pending' AND opened_by<>?2)
      AND (?1<>'approved' OR expires_at IS NULL OR expires_at>?5+60000)`,state,session.member,id,v,now),
    also:withdraw?[query(db,`UPDATE official_link_approvals SET revoked_at=max(reviewed_at,?1) WHERE url IN (
      SELECT subject FROM staff_editorial_reviews WHERE id=?2 AND kind='external_link') AND revoked_at IS NULL`,now,id)]:
      state==='approved'?[query(db,`INSERT INTO official_link_approvals(url,reviewed_by,reviewed_at,expires_at,revoked_at)
        SELECT subject,?1,?2,expires_at,NULL FROM staff_editorial_reviews WHERE id=?3 AND kind='external_link'
        ON CONFLICT(url) DO UPDATE SET reviewed_by=excluded.reviewed_by,reviewed_at=excluded.reviewed_at,
          expires_at=excluded.expires_at,revoked_at=NULL`,session.member,now,id)]:[]};
  }
  if(action==='stamp_edit') {
    const id=stampId(body['target']),v=version();
    const state=choice(body['state'],['draft','published','retired']);
    const label=text(body['title'],60);
    const items=body['items'];
    if(!Array.isArray(items)||items.length>16) throw invalid();
    const names=new Set<string>();
    const entries=items.map((candidate:unknown,index)=>{
      if(!candidate||typeof candidate!=='object'||Array.isArray(candidate)) throw invalid();
      const value=candidate as Record<string,unknown>;
      const id=stampId(value['id']);
      if(names.has(id)) throw invalid();
      names.add(id);
      const mediaId=value['mediaId']==null?null:identifier(value['mediaId']);
      return {id,label:text(value['label'],40),description:text(value['description'],120),icon:choice(value['icon'],icons),index,mediaId};
    });
    if(state==='published'&&!entries.length) throw invalid();
    return {scope:'rights',action,target:id,reason,before:v,after:v+1,
      primary:query(db,`INSERT INTO stamp_sets(id,label,state,rights_state,version)
        SELECT ?1,?2,?3,'synthetic',1 WHERE (?4=0 OR EXISTS(SELECT 1 FROM stamp_sets WHERE id=?1))
          AND NOT EXISTS(SELECT 1 FROM json_each(?6) j JOIN stamp_items i ON i.id=json_extract(j.value,'$.id') WHERE i.set_id<>?1)
          AND NOT EXISTS(SELECT 1 FROM json_each(?6) j WHERE json_extract(j.value,'$.mediaId') IS NOT NULL AND NOT EXISTS(
            SELECT 1 FROM media_objects m JOIN media_reservations r ON r.id=m.id AND r.purpose='gallery' AND r.state IN ('approved','attached')
            JOIN photo_album_items a ON a.media_id=m.id JOIN photo_albums p ON p.content_id=a.album_id AND p.rights_state='synthetic'
            JOIN content_items c ON c.id=a.album_id AND c.state='approved' AND c.visibility='members' AND c.publisher_id=m.owner_id
            WHERE m.id=json_extract(j.value,'$.mediaId') AND m.mime='image/jpeg' AND m.actual_bytes<=240000
            AND m.width BETWEEN 1 AND 512 AND m.height BETWEEN 1 AND 512 AND ${officialDue('c.id','c.publish_at','?5')}
            AND ${officialGrant('c.publisher_id','p.identity_id',"'gallery'",'?5')})) AND
          (?3<>'published' OR EXISTS(SELECT 1 FROM staff_rights_decisions d WHERE d.target_kind='stamp' AND d.target_id=?1
          AND d.state='synthetic' AND d.expires_at>?5 AND NOT EXISTS(SELECT 1 FROM staff_rights_decisions x
            WHERE x.target_kind='stamp' AND x.target_id=?1 AND x.starts_at>=d.starts_at AND x.state='withdrawn')))
        ON CONFLICT(id) DO UPDATE SET label=?2,state=?3,version=stamp_sets.version+1
          WHERE stamp_sets.version=?4 AND stamp_sets.rights_state='synthetic'`,id,label,state,v,now,JSON.stringify(entries)),
      also:[
        query(db,`WITH staging(base) AS MATERIALIZED (SELECT coalesce(max(position),999)+1 FROM stamp_items WHERE set_id=?1)
          UPDATE stamp_items SET enabled=0,position=(SELECT base FROM staging)+rowid,version=version+1 WHERE set_id=?1 AND enabled=1`,id),
        ...entries.map(item=>query(db,`INSERT INTO stamp_items(id,set_id,label,description,icon,position,enabled,version,media_id)
          VALUES (?,?,?,?,?,?,1,1,?) ON CONFLICT(id) DO UPDATE SET label=excluded.label,description=excluded.description,
            icon=excluded.icon,position=excluded.position,enabled=1,version=stamp_items.version+1,media_id=excluded.media_id
          WHERE stamp_items.set_id=excluded.set_id`,item.id,id,item.label,item.description,item.icon,item.index,item.mediaId)),
      ]};
  }
  if(action!=='rights_record'&&action!=='rights_withdraw') return null;
  const kind=choice(body['kind'],assetKinds),grant=action==='rights_record';
  if(kind==='link'&&grant) throw invalid();
  const url=kind==='link'?developmentLink(body['target']):null;
  const subject=url?await digest(url):kind==='stamp'?stampId(body['target']):identifier(body['target']);
  const ref=choice(body['rightsRef'],['R01','R02','R03','R04','R05']);
  if((kind==='link'&&ref!=='R05')||(kind==='stamp'&&ref!=='R03')||
    (['publication','card','badge'].includes(kind)&&ref!=='R04')) throw invalid();
  const evidence=text(body['evidence'],80);
  if(!/^SYNTH-[A-Z0-9_-]{2,74}$/.test(evidence)) throw invalid();
  const expires=grant?integer(body['until'],now+60_000,now+90*day):now+minute;
  const scope={medium:'development',stream:body['stream']===true,download:body['download']===true,share:body['share']===true};
  const table={publication:'official_publications',stamp:'stamp_sets',badge:'badge_details',card:'card_templates',link:''}[kind];
  const column=kind==='badge'?'badge_id':'id';
  const id=crypto.randomUUID();
  const primary=query(db,`INSERT INTO staff_rights_decisions(id,target_kind,target_id,rights_ref,evidence_ref,scope,state,actor_id,starts_at,expires_at)
    SELECT ?,?,?,?,?,?,?,?,?,? ${url?'':'WHERE EXISTS(SELECT 1 FROM '+table+' WHERE '+column+'=? )'}`,
  id,kind,subject,ref,evidence,JSON.stringify(scope),grant?'synthetic':'withdrawn',session.member,now,expires,...(url?[]:[subject]));
  const changes=url?[query(db,'UPDATE official_link_approvals SET revoked_at=max(reviewed_at,?) WHERE url=? AND revoked_at IS NULL',now,url)]:
    grant?(kind==='publication'?[
      query(db,`UPDATE official_publications SET authorization_until=min(authorization_until,?1),
        updated_at=max(updated_at,?2) WHERE id=?3 AND state IN ('draft','released')`,expires,now,subject),
      query(db,`UPDATE audio_catalog SET stream_allowed=stream_allowed AND ?1,download_allowed=download_allowed AND ?2,
        rights_expires_at=min(coalesce(rights_expires_at,?3),?3) WHERE content_id=?4`,Number(scope.stream),Number(scope.download),expires,subject),
    ]:[]):[
      kind==='publication'?query(db,`UPDATE official_publications SET state='withdrawn',authorization_until=0,updated_at=?1,version=version+1
        WHERE id=?2 AND state IN ('draft','released')`,now,subject):
      kind==='badge'?query(db,"UPDATE badge_catalog SET state='retired' WHERE id=? AND state<>'retired'",subject):
      kind==='card'?query(db,"UPDATE card_templates SET state='withdrawn',version=version+1 WHERE id=? AND state<>'withdrawn'",subject):
      query(db,"UPDATE stamp_sets SET rights_state='revoked',version=version+1 WHERE id=? AND rights_state<>'revoked'",subject),
    ];
  return {scope:'rights',action,target:subject,reason,primary,also:changes};
}

const minute=60_000;
