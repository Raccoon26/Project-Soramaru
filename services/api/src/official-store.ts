import {indexAudio,type AudioKind} from './audio-catalog.ts';
import {moderate,postInput,tagValue} from './community-input.ts';
import {HttpError} from './http.ts';
import {officialGrant,officialKinds,officialSession,sessionValues,type OfficialKind} from './official-authorization.ts';
import {staffPublicationDeadline,staffRights} from './staff-effects.ts';
import type {MembershipContext} from './membership-store.ts';
import {indexedText} from './search-index.ts';
import {isId,query,type Database,type Statement} from './platform.ts';
import {postVisible} from './visibility.ts';
import {albumJoin,galleryVisible} from './photo-access.ts';

const audioKinds=['word','voice','radio'];
const requestFields=['title','description','tracks','photos','coverId','download','stream','rightsUntil','publishAt','wordDate','link','important','tags','quoteId','quoteAlbumId'];
const allowedHosts=new Set(['t.pia.jp','l-tike.com','eplus.jp','www.animate-onlineshop.jp']);
const day=86_400_000;
type State='draft'|'released'|'withdrawn'|'cancelled';
interface Entry {
  id:string;owner_id:string;identity_id:string;kind:OfficialKind;body:string;
  state:State;publish_at:number;word_date:string|null;version:number;updated_at:number;mutation:string;
}
interface AudioUpload {mediaId:string;title:string}
interface Fields {
  title:string;description:string;tracks:AudioUpload[];photos:string[];coverId:string|null;
  stream:boolean;download:boolean;rightsUntil:number|null;publishAt:number;wordDate:string|null;link:string|null;
  important:boolean;tags:string[];
  quoteId:string|null;quoteAlbumId:string|null;
}

function invalid():never {throw new HttpError(400,'invalid_request');}
export function kindOf(kind:unknown):OfficialKind {
  if(typeof kind!=='string'||!officialKinds.some(value=>value===kind)) return invalid();
  return kind as OfficialKind;
}
function text(value:unknown,max:number) {
  if(typeof value!=='string'||[...value].length>max) return invalid();
  const cleaned=value.trim().normalize('NFC');
  moderate(cleaned);
  return cleaned;
}
function idOf(value:unknown) {
  if(typeof value!=='string'||!isId(value)) return invalid();
  return value;
}
function jstDate(now:number) {return new Date(now+9*3_600_000).toISOString().slice(0,10);}
function validLink(value:unknown,synthetic:boolean) {
  if(value===null||value==='') return null;
  if(typeof value!=='string'||value.length>500||/\s|\\/u.test(value)||[...value].some(char=>char.charCodeAt(0)<32||char.charCodeAt(0)===127)) return invalid();
  try {
    const link=new URL(value);
    const allowed=allowedHosts.has(link.hostname)||synthetic&&link.hostname.endsWith('.invalid')&&!link.search;
    if(link.protocol==='https:'&&allowed&&!link.username&&!link.password&&!link.port&&!link.hash) return link.href;
  } catch {return invalid();}
  return invalid();
}

export function publicationFields(data:Record<string,unknown>,kind:OfficialKind,now:number,synthetic=false):Fields {
  if(Object.keys(data).some(key=>!requestFields.includes(key))) return invalid();
  const audio=audioKinds.includes(kind);
  const rawTracks=data.tracks??[], rawPhotos=data.photos??[];
  if(!Array.isArray(rawTracks)||!Array.isArray(rawPhotos)||rawTracks.length>(kind==='radio'?20:kind==='voice'?10:kind==='word'?1:0)||
    rawPhotos.length>(kind==='gallery'?30:kind==='post'?10:0)) return invalid();
  const tracks=rawTracks.map((value:unknown)=>{
    if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>key!=='mediaId'&&key!=='title')) return invalid();
    const raw=value as Record<string,unknown>;
    return {mediaId:idOf(raw.mediaId),title:text(raw.title??'',120)};
  });
  const photos=rawPhotos.map(idOf);
  const coverId=data.coverId==null?null:idOf(data.coverId);
  if(coverId&&!audio&&kind!=='notice'||new Set([...tracks.map(track=>track.mediaId),...photos,...(coverId?[coverId]:[])]).size!==tracks.length+photos.length+Number(!!coverId)) return invalid();
  const publishAt=data.publishAt??0, rightsUntil=data.rightsUntil??null;
  if(typeof publishAt!=='number'||!Number.isSafeInteger(publishAt)||publishAt<0||publishAt>now+180*day||
    rightsUntil!==null&&(typeof rightsUntil!=='number'||!Number.isSafeInteger(rightsUntil)||rightsUntil<=Math.max(now,publishAt))) return invalid();
  const stream=data.stream??audio, download=data.download??false;
  if(typeof stream!=='boolean'||typeof download!=='boolean'||(!audio&&(stream||download||rightsUntil!==null))||download&&!stream) return invalid();
  const wordDate=data.wordDate??null;
  if(wordDate!==null&&(kind!=='word'||typeof wordDate!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(wordDate)||
    jstDate(publishAt||now)!==wordDate)) return invalid();
  const link=validLink(data.link??null,synthetic);
  if(link!==null&&kind!=='notice') return invalid();
  const important=data.important??false;
  const rawTags=data.tags??[];
  if(typeof important!=='boolean'||important&&!['post','notice'].includes(kind)||!Array.isArray(rawTags)||kind!=='post'&&rawTags.length) return invalid();
  const quoteId=data.quoteId==null?null:idOf(data.quoteId);
  const quoteAlbumId=data.quoteAlbumId==null?null:idOf(data.quoteAlbumId);
  if((quoteId||quoteAlbumId)&&(kind!=='post'||quoteId&&quoteAlbumId)) return invalid();
  const post=kind==='post'?postInput({body:data.description??'',tags:rawTags,attachments:photos},true):null;
  return {title:text(data.title??'',120),description:post?.body??text(data.description??'',2000),tracks,photos,coverId,stream,download,
    rightsUntil,publishAt,wordDate,link,important,tags:post?.tags.map(tag=>tag.label)??[],quoteId,quoteAlbumId};
}

const json=(row:Entry)=>({id:row.id,kind:row.kind,identityId:row.identity_id,state:row.state,version:row.version,
  updatedAt:row.updated_at,...JSON.parse(row.body) as Fields,publishAt:row.publish_at,wordDate:row.word_date});

export async function publishingCapabilities(db:Database,member:string,now:number) {
  return (await query(db,`WITH p(member,at) AS (VALUES (?,?))
    SELECT oi.id,oi.display_name AS name,k.value AS kind FROM p JOIN official_identities oi ON oi.member_id=p.member
    CROSS JOIN json_each(?) k WHERE ${officialGrant('p.member','oi.id','k.value','p.at')}
    ORDER BY oi.id,k.value`,member,now,JSON.stringify([...officialKinds,'download'])).all<{id:string;name:string;kind:string}>()).results;
}

export class PublishingStore {
  private readonly owner:string;
  private readonly db:Database;
  private readonly ctx:MembershipContext;
  private readonly now:number;
  private readonly synthetic:boolean;
  constructor(db:Database,ctx:MembershipContext,now:number,synthetic=false) {
    this.db=db;
    this.ctx=ctx;
    this.now=now;
    this.synthetic=synthetic;
    this.owner=ctx.member.id;
  }

  async own(id:string) {
    const row=await query(this.db,'SELECT * FROM official_publications WHERE id=? AND owner_id=?',id,this.owner).first<Entry>();
    if(!row) throw new HttpError(404,'not_found');
    await this.allowed(row.identity_id,row.kind);
    return row;
  }

  async visibleHistory() {
    const rows=(await query(this.db,`SELECT op.* FROM official_publications op WHERE op.owner_id=?1
      AND ${officialGrant('op.owner_id','op.identity_id','op.kind','?2')} ORDER BY updated_at DESC,id DESC LIMIT 50`,
    this.owner,this.now).all<Entry>()).results;
    return rows.map(row=>{
      const item=json(row);
      return {id:item.id,kind:item.kind,identityId:item.identityId,state:item.state,version:item.version,
        title:item.title,publishAt:item.publishAt,wordDate:item.wordDate,updatedAt:item.updatedAt};
    });
  }

  view(row:Entry) {return json(row);}

  private async allowed(identity:string,kind:string) {
    const row=await query(this.db,`SELECT id,ends_at FROM official_publishing_grants WHERE member_id=?1 AND kind IN ('*',?3)
      AND starts_at<=?4 AND ends_at>?4 AND ${officialGrant('?1','?2','?3','?4')} ORDER BY ends_at DESC,id LIMIT 1`,
      this.owner,identity,kind,this.now).first<{id:string;ends_at:number}>();
    if(!row) throw new HttpError(403,'access_denied');
    return row;
  }

  async create(id:string,identity:string,kind:OfficialKind,mutation:string) {
    const authorization=await this.allowed(identity,kind);
    const data=publicationFields({},kind,this.now);
    const row=await this.db.batch([
      query(this.db,`INSERT INTO official_publications (id,owner_id,identity_id,kind,body,state,publish_at,word_date,version,created_at,updated_at,mutation,authorization_id,authorization_until)
        SELECT ?1,?2,?3,?4,?5,'draft',0,NULL,1,?6,?6,?7,?12,?13
        WHERE ${officialGrant('?2','?3','?4','?6')} AND ${officialSession('?2','?8','?9','?10','?11','?6')}
        AND NOT EXISTS(SELECT 1 FROM posts WHERE id=?1) AND NOT EXISTS(SELECT 1 FROM content_items WHERE id=?1)
        ON CONFLICT(id) DO NOTHING`,id,this.owner,identity,kind,JSON.stringify(data),this.now,mutation,...sessionValues(this.ctx).slice(1),authorization.id,authorization.ends_at),
      query(this.db,`INSERT INTO official_publication_audit SELECT ?,?,?,'created',1,? WHERE changes()=1`,
        crypto.randomUUID(),id,this.owner,this.now),
    ]);
    const result=await this.own(id);
    if(row[0]?.meta.changes!==1&&(result.identity_id!==identity||result.kind!==kind||result.mutation!==mutation)) throw new HttpError(409,'conflict');
    return json(result);
  }

  async mutate(row:Entry,input:Record<string,unknown>,action:'edited'|'released'|'withdrawn'|'cancelled',version:number,mutation:string) {
    if(!isId(row.id)||!/^[-_A-Za-z0-9]{16,80}\.[0-9a-f]{64}$/.test(mutation)) return invalid();
    if(row.mutation===mutation&&row.version===version+1) return json(row);
    if(row.version!==version||row.state==='cancelled'||row.state==='withdrawn'||
      action==='cancelled'&&row.state==='released'&&row.publish_at<=this.now||
      action==='withdrawn'&&row.state!=='released'||action==='released'&&row.state==='released'&&row.publish_at<=this.now) throw new HttpError(409,'conflict');
    const previous=JSON.parse(row.body) as Fields;
    const editing=action==='edited'||action==='released';
    const data=editing?publicationFields({...previous,publishAt:row.publish_at,...input},row.kind,this.now,this.synthetic):previous;
    const state=action==='cancelled'?'cancelled':action==='withdrawn'?'withdrawn':action==='released'?'released':row.state;
    const publishAt=state==='released'?(row.state==='released'&&row.publish_at<=this.now?row.publish_at:data.publishAt||this.now):data.publishAt;
    if(state==='released') {
      if(!data.title||row.kind==='word'&&(!data.wordDate||data.tracks.length!==1)||
        audioKinds.includes(row.kind)&&!data.tracks.length||row.kind==='gallery'&&!data.photos.length||
        row.kind==='post'&&!data.description&&!data.photos.length&&!data.quoteId&&!data.quoteAlbumId||row.kind==='notice'&&!data.description) return invalid();
      if(row.kind==='word'&&data.wordDate!==jstDate(publishAt)) return invalid();
    }
    const authorization=await this.allowed(row.identity_id,row.kind);
    if(state==='released'&&publishAt>=authorization.ends_at) throw new HttpError(403,'access_denied');
    if(data.download&&editing) await this.allowed(row.identity_id,'download');
    if(editing) await this.validateMedia(row,data);
    const db=this.db, next=version+1;
    const changed=`EXISTS(SELECT 1 FROM official_publications WHERE id='${row.id}' AND mutation='${mutation}' AND version=${next})`;
    const statements=[
      query(db,`UPDATE official_publications SET body=?1,state=?2,publish_at=?3,word_date=?4,updated_at=?5,version=version+1,mutation=?6,
          authorization_id=?16,authorization_until=max(0,min(?17,${staffPublicationDeadline('official_publications.id')}+1))
        WHERE id=?7 AND version=?8 AND owner_id=?9 AND
          ${officialSession('?9','?10','?11','?12','?13','?5')} AND ${officialGrant('owner_id','identity_id','kind','?5')}
          AND (?2<>'released' OR max(?3,?5)<=${staffPublicationDeadline('official_publications.id')})
          AND (?14=0 OR (${officialGrant('owner_id','identity_id',"'download'",'?5')}))
          AND NOT EXISTS(SELECT 1 FROM json_each(?15) j WHERE NOT EXISTS(SELECT 1 FROM media_reservations r
            WHERE r.id=j.value AND r.official_publication=?7 AND r.owner_id=?9 AND r.state IN ('approved','attached')))
          AND NOT EXISTS(SELECT 1 FROM posts p WHERE p.id=?7 AND (p.author_id<>?9 OR p.displayed_identity_id IS NOT identity_id))
          AND NOT EXISTS(SELECT 1 FROM content_items c WHERE c.id=?7 AND (c.publisher_id<>?9 OR c.kind<>official_publications.kind))
          AND EXISTS(SELECT 1 FROM official_publishing_grants g WHERE g.id=?16 AND g.member_id=?9
            AND g.kind IN ('*',official_publications.kind) AND g.ends_at=?17 AND g.starts_at<=?5 AND g.ends_at>?5)
          AND (?18 IS NULL OR EXISTS(SELECT 1 FROM official_link_approvals a WHERE a.url=?18 AND a.reviewed_at<=?5
            AND a.expires_at>max(?5,?3) AND a.revoked_at IS NULL))
          AND (?19 IS NULL OR (?19<>?7 AND EXISTS(SELECT 1 FROM posts quoted WHERE quoted.id=?19 AND ${postVisible('quoted','?9','?5')})))
          AND (?20 IS NULL OR EXISTS(SELECT 1 ${albumJoin} WHERE c.id=?20 AND ${galleryVisible('?9','?5')}))`,
        JSON.stringify(data),state,publishAt,data.wordDate,this.now,mutation,row.id,version,...sessionValues(this.ctx),Number(data.download&&editing),
        JSON.stringify(editing?[...data.tracks.map(track=>track.mediaId),...data.photos,...(data.coverId?[data.coverId]:[])]:[]),authorization.id,authorization.ends_at,
        editing?data.link:null,editing?data.quoteId:null,editing?data.quoteAlbumId:null),
      query(db,`INSERT INTO official_publication_audit SELECT ?,?,?,?,?,? WHERE ${changed}`,
        crypto.randomUUID(),row.id,this.owner,action,next,this.now),
    ];
    if(state==='released') {
      statements.push(...this.project(row,data,publishAt,next,changed));
      if(audioKinds.includes(row.kind)) statements.push(query(db,`UPDATE audio_catalog SET
        stream_allowed=stream_allowed AND ${staffRights('publication','audio_catalog.content_id','?1','stream')},
        download_allowed=download_allowed AND ${staffRights('publication','audio_catalog.content_id','?1','download')}
        WHERE content_id=?2 AND ${changed}`,this.now,row.id));
      statements.push(query(db,`UPDATE media_reservations SET state='attached',updated_at=? WHERE official_publication=?
        AND state='approved' AND (id IN (SELECT value FROM json_each(?)) OR variant_id IN (SELECT value FROM json_each(?))) AND ${changed}`,
        this.now,row.id,JSON.stringify([...data.tracks.map(track=>track.mediaId),...data.photos,...(data.coverId?[data.coverId]:[])]),
        JSON.stringify([...data.photos,...(data.coverId?[data.coverId]:[])])));
      if(row.state!=='released'||row.publish_at>this.now) {
        statements.push(query(db,`INSERT INTO scheduled_jobs (id,kind,dedupe_key,payload,state,run_at)
          SELECT ?,'publish_notice',?,?,'ready',? WHERE ${changed} ON CONFLICT(dedupe_key) DO NOTHING`,crypto.randomUUID(),
          'official:'+row.id+':'+next,JSON.stringify({id:row.id,version:next}),publishAt));
      }
    } else if(row.state==='released') {
      statements.push(query(db,`UPDATE ${row.kind==='post'?'posts':'content_items'} SET state='hidden',updated_at=max(created_at,?),version=?
        WHERE id=? AND ${changed}`,this.now,next,row.id));
      if(audioKinds.includes(row.kind)) statements.push(query(db,`UPDATE audio_catalog SET rights_state='withdrawn',stream_allowed=0,download_allowed=0
        WHERE content_id=? AND ${changed}`,row.id));
    }
    try {
      const affected=await db.batch(statements);
      if(affected[0]?.meta.changes!==1) throw new HttpError(409,'conflict');
    } catch(error) {
      if(error instanceof Error&&/UNIQUE constraint|invalid_(audio|attachment|album)|FOREIGN KEY/i.test(error.message)) throw new HttpError(409,'conflict');
      throw error;
    }
    if(state==='released'&&publishAt<=this.now) await emitOfficialPublication(db,row.id,next,this.now);
    return json(await this.own(row.id));
  }

  private async validateMedia(row:Entry,data:Fields) {
    const requested=[...data.tracks.map(track=>[track.mediaId,'audio']),...data.photos.map(id=>[id,row.kind==='post'?'post':'gallery']),
      ...(data.coverId?[[data.coverId,'gallery']]:[])];
    if(!requested.length) return;
    const found=(await query(this.db,`SELECT r.id,r.purpose,i.media_id,i.duration_ms FROM media_reservations r
      LEFT JOIN official_audio_inspections i ON i.media_id=r.id
      WHERE r.official_publication=? AND r.owner_id=? AND r.state IN ('approved','attached')
        AND r.id IN (SELECT value FROM json_each(?))`,row.id,this.owner,JSON.stringify(requested.map(pair=>pair[0])))
      .all<{id:string;purpose:string|null;media_id:string|null;duration_ms:number|null}>()).results;
    if(requested.some(([id,purpose])=>!found.some(media=>media.id===id&&(purpose==='audio'?
      media.media_id===id&&(!['word','voice'].includes(row.kind)||media.duration_ms!==null&&media.duration_ms<=(row.kind==='word'?120_000:600_000)):
      media.purpose===purpose)))) throw new HttpError(409,'conflict');
  }

  private project(row:Entry,data:Fields,publishAt:number,version:number,changed:string):Statement[] {
    const db=this.db,id=row.id;
    if(row.kind==='post') return [
      query(db,`INSERT INTO posts (id,author_id,displayed_identity_id,body,state,created_at,updated_at,publish_at,version,pin_rank,quote_post_id,quote_album_id)
        SELECT ?,?,?,?,'approved',?,?,?,?,?,?,? WHERE ${changed}
        ON CONFLICT(id) DO UPDATE SET body=excluded.body,created_at=excluded.created_at,updated_at=excluded.updated_at,
          publish_at=excluded.publish_at,version=excluded.version,pin_rank=excluded.pin_rank,
          quote_post_id=excluded.quote_post_id,quote_album_id=excluded.quote_album_id
        WHERE posts.displayed_identity_id=excluded.displayed_identity_id AND posts.author_id=excluded.author_id`,
        id,this.owner,row.identity_id,data.description||data.title,publishAt,Math.max(this.now,publishAt),publishAt,version,
        Number(data.important),data.quoteId,data.quoteAlbumId),
      ...this.photos('post',id,data.photos,changed),
      query(db,`DELETE FROM post_tags WHERE post_id=? AND ${changed}`,id),
      ...data.tags.flatMap(label=>{
        const tag=tagValue(label);
        return [query(db,`INSERT INTO tags SELECT ?,?,? WHERE ${changed} ON CONFLICT(normalized) DO NOTHING`,crypto.randomUUID(),tag.normalized,tag.label),
          query(db,`INSERT INTO post_tags SELECT ?,id FROM tags WHERE normalized=? AND ${changed}`,id,tag.normalized)];
      }),
      indexedText(db,'post',id,data.description||data.title,version),
    ];
    const rows=[
      query(db,`INSERT INTO content_items SELECT ?,?,?,?,'approved','members',?,?,?,? WHERE ${changed}
        ON CONFLICT(id) DO UPDATE SET title=excluded.title,publish_at=excluded.publish_at,updated_at=excluded.updated_at,version=excluded.version
        WHERE content_items.publisher_id=excluded.publisher_id AND content_items.kind=excluded.kind`,
        id,this.owner,row.kind,data.title,publishAt,this.now,this.now,version),
    ];
    if(row.kind==='gallery') return [...rows,
      query(db,`INSERT INTO photo_albums SELECT ?,?,'synthetic' WHERE ${changed} ON CONFLICT(content_id) DO NOTHING`,id,row.identity_id),
      ...this.photos('album',id,data.photos,changed),
      indexedText(db,'album',id,data.title,version),
    ];
    if(row.kind==='notice') return rows;
    const selected=JSON.stringify(data.tracks.map(track=>track.mediaId));
    rows.push(
      query(db,`INSERT INTO audio_catalog(content_id,identity_id,cover_id,description,rights_state,rights_expires_at,stream_allowed,download_allowed)
        SELECT ?,?,?,?,'synthetic',?,?,? WHERE ${changed} ON CONFLICT(content_id) DO UPDATE SET cover_id=excluded.cover_id,
        description=excluded.description,rights_expires_at=excluded.rights_expires_at,stream_allowed=excluded.stream_allowed,download_allowed=excluded.download_allowed`,
        id,row.identity_id,data.coverId,data.description,data.rightsUntil,Number(data.stream),Number(data.download)),
      query(db,`DELETE FROM audio_tracks WHERE content_id=? AND media_id NOT IN(SELECT value FROM json_each(?)) AND ${changed}`,id,selected),
      query(db,`DELETE FROM official_track_order WHERE content_id=? AND ${changed}`,id),
    );
    for(const [position,track] of data.tracks.entries()) rows.push(query(db,`INSERT INTO audio_tracks
       SELECT r.id,?1,coalesce((SELECT position FROM audio_tracks WHERE id=r.id),
         (SELECT min(n.value) FROM json_each(?2) n WHERE NOT EXISTS(SELECT 1 FROM audio_tracks a WHERE a.content_id=?1 AND a.position=n.value))),
         ?3,r.id,i.duration_ms,i.sample_rate,i.channels,i.bitrate_kbps
       FROM official_audio_inspections i JOIN media_reservations r ON r.id=i.media_id
       WHERE r.id=?4 AND r.official_publication=?1 AND r.state IN ('approved','attached') AND ${changed}
       ON CONFLICT(id) DO UPDATE SET title=excluded.title`,id,JSON.stringify(Array.from({length:20},(_,slot)=>slot)),track.title||data.title,track.mediaId),
      query(db,`INSERT INTO official_track_order SELECT ?,?,? WHERE ${changed}`,track.mediaId,id,position));
    return [...rows,indexAudio(db,id,row.kind as AudioKind,version,data.title,data.description,data.tracks.map(track=>track.title))];
  }

  private photos(kind:'post'|'album',id:string,ids:string[],changed:string) {
    const table=kind==='post'?'post_media':'photo_album_items', parent=kind==='post'?'post_id':'album_id';
    return [
      query(this.db,`DELETE FROM ${table} WHERE ${parent}=? AND ${changed}`,id),
      query(this.db,`INSERT INTO ${table} (${parent},media_id,position)
        SELECT ?,value,cast(key AS INTEGER) FROM json_each(?) WHERE ${changed}`,id,JSON.stringify(ids)),
    ];
  }
}

export async function emitOfficialPublication(db:Database,id:string,version:number,now:number) {
  const key='official-published:'+id;
  const job=crypto.randomUUID(),event=crypto.randomUUID();
  await db.batch([
    query(db,`INSERT INTO scheduled_jobs (id,kind,dedupe_key,payload,state,run_at)
      SELECT ?4,'deliver_outbox',?5,json_object('eventId',?6),'ready',?3 FROM official_publications op
      JOIN members m ON m.id=op.owner_id AND m.state='active'
      WHERE op.id=?1 AND op.version=?2 AND op.state='released' AND op.publish_at<=?3 AND op.authorization_until>?3
        AND ${officialGrant('op.owner_id','op.identity_id','op.kind','?3')}
      ON CONFLICT(dedupe_key) DO NOTHING`,id,version,now,job,'outbox:'+key,event),
    query(db,`INSERT INTO outbox (id,dedupe_key,event_type,event_payload,job_id,created_at)
      SELECT ?,?,'official.published',json_object('id',op.id,'kind',op.kind,'version',op.version),?,?
      FROM official_publications op WHERE op.id=? AND changes()=1`,event,key,job,now,id),
  ]);
}

export async function pruneRetiredOfficialMedia(db:Database,now:number) {
  const rows=(await query(db,`SELECT id,kind FROM official_publications WHERE state IN ('withdrawn','cancelled')
    AND updated_at<=? AND retired_at IS NULL ORDER BY updated_at,id LIMIT 2`,now-7*day).all<{id:string;kind:OfficialKind}>()).results;
  for(const item of rows) {
    const cleanup=item.kind==='post'?[query(db,'DELETE FROM post_media WHERE post_id=?',item.id)]
      :item.kind==='gallery'?[query(db,'DELETE FROM photo_album_items WHERE album_id=?',item.id)]
      :audioKinds.includes(item.kind)?[query(db,'DELETE FROM audio_tracks WHERE content_id=?',item.id),
        query(db,'UPDATE audio_catalog SET cover_id=NULL WHERE content_id=?',item.id)]:[];
    await db.batch([...cleanup,query(db,'UPDATE official_publications SET retired_at=? WHERE id=?',now,item.id)]);
  }
}
