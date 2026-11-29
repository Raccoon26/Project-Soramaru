import {HttpError} from './http.ts';
import {openCursor,pageSize,sealCursor} from './paging.ts';
import {query} from './platform.ts';
import {literalMatch,normalizeSearch,searchInput} from './search-index.ts';
import type {Database} from './platform.ts';
import {memberVisible,officialKind,requestTime,viewer,visibilityCte} from './visibility.ts';
import {officialDue} from './official-authorization.ts';

export type AudioKind='voice'|'radio'|'word';
const join=`FROM content_items c JOIN audio_catalog a ON a.content_id=c.id
  JOIN official_identities o ON o.id=a.identity_id AND o.member_id=c.publisher_id`;
const visible=(member=viewer,mode:'stream'|'download'='stream',official=true)=>`c.kind IN ('voice','radio','word') AND c.state='approved' AND c.visibility='members'
  AND ${official?officialDue('c.id','c.publish_at',requestTime):`c.publish_at<=${requestTime}`} AND a.rights_state IN ('approved','synthetic') AND a.${mode}_allowed=1
  AND (a.rights_expires_at IS NULL OR a.rights_expires_at>${requestTime})
  AND ${memberVisible('c.publisher_id',member)}
  AND ${officialKind('c.publisher_id','o.active',requestTime)}<>'member'`;
export const audioAllowed=(id:string,member=viewer,official=true)=>`EXISTS(SELECT 1 ${join} WHERE c.id=${id} AND ${visible(member,'stream',official)})`;
const trackJoin=`JOIN media_objects m ON m.id=t.media_id AND m.owner_id=c.publisher_id
  JOIN media_reservations r ON r.id=m.id AND r.state IN ('approved','attached') AND r.mime='audio/mp4'`;
const trackFields=`t.id,t.title,coalesce((SELECT sort_index FROM official_track_order WHERE track_id=t.id),t.position) AS position,
  t.duration_ms AS durationMs,t.sample_rate AS sampleRate,
  t.channels,t.bitrate_kbps AS bitrateKbps,m.mime,m.actual_bytes AS bytes,m.version`;
export const audioCoverSource=`SELECT c.publisher_id AS owner,a.cover_id AS media_id ${join} WHERE c.id=? AND ${visible()}`;

export function indexAudio(db:Database,id:string,kind:AudioKind,version:number,title:string,description:string,tracks:readonly string[]) {
  const prefix=normalizeSearch(title).slice(0,240);
  const body=normalizeSearch([title,description,...tracks].join(' ')).slice(0,4800);
  return query(db,`INSERT INTO audio_search_documents(content_id,kind,version,prefix,body)
    SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM content_items WHERE id=? AND version=? AND kind=?)
    ON CONFLICT(content_id) DO UPDATE SET version=excluded.version,prefix=excluded.prefix,body=excluded.body`,
  id,kind,version,prefix,body,id,version,kind);
}

const itemFields=`c.id,c.kind,c.title,c.publish_at AS publishedAt,c.version,a.description,
  a.identity_id AS officialIdentityId,a.cover_id AS coverId,a.download_allowed AS downloadAllowed,
  (SELECT sum(t.duration_ms) FROM audio_tracks t WHERE t.content_id=c.id) AS durationMs`;
interface Item {id:string;kind:AudioKind;title:string;publishedAt:number;version:number;description:string;
  officialIdentityId:string;downloadAllowed:number;coverId:string|null;durationMs:number|null}
interface Track {id:string;title:string;position:number;durationMs:number;sampleRate:number;channels:number;bitrateKbps:number;
  mime:string;bytes:number;version:number}
export interface TrackObject extends Track {contentId:string;objectKey:string;sha256:string;mediaId:string;rightsExpiresAt:number|null;downloadAllowed:number}

export class AudioCatalog {
  readonly db:Database;
  readonly actor:string;
  readonly now:number;
  constructor(db:Database,actor:string,now:number) {
    this.db=db;
    this.actor=actor;
    this.now=now;
  }

  async list(kind:AudioKind,params:URLSearchParams,key:CryptoKey) {
    if([...params.keys()].some(name=>!['limit','cursor','q'].includes(name)||params.getAll(name).length!==1))
      throw new HttpError(400,'invalid_request');
    const limit=pageSize(params.get('limit'));
    const raw=params.get('q');
    const search=raw===null?null:searchInput(raw);
    const scope=JSON.stringify(['audio',this.actor,kind,search?.normalized??null]);
    const cursor=params.get('cursor');
    const position=cursor===null?null:await openCursor(key,cursor,scope,this.now);
    const cutoff=position?.cutoff??this.now;
    const long=search!==null&&search.tokens.every(token=>[...token].length>=3);
    const prefix=search?.normalized??'';
    const match=search?(long?`AND c.id IN (SELECT d.content_id FROM audio_search_fts f JOIN audio_search_documents d ON d.rowid=f.rowid
      WHERE audio_search_fts MATCH ? AND d.kind=? LIMIT 180)`:`AND c.id IN (SELECT d.content_id FROM audio_search_documents d
      WHERE d.kind=? AND d.prefix>=? AND d.prefix<? LIMIT 180)`):'';
    const current=search?'AND EXISTS(SELECT 1 FROM audio_search_documents d WHERE d.content_id=c.id AND d.version=c.version)':'';
    const rows=(await query(this.db,`${visibilityCte} SELECT ${itemFields}
      ${join} WHERE c.kind=? AND ${visible()} AND c.publish_at<=? ${match} ${current}
      ${position?'AND (c.publish_at,c.id)<(?,?)':''}
      ORDER BY c.publish_at DESC,c.id DESC LIMIT ?`,this.actor,this.now,kind,cutoff,
    ...(search?(long?[literalMatch(search.tokens),kind]:[kind,prefix,prefix+'\u{10ffff}']):[]),...(position?[position.created,position.id]:[]),limit+1).all<Item>()).results;
    const items=rows.slice(0,limit), last=items.at(-1);
    return {items,nextCursor:last&&rows.length>limit?await sealCursor(key,{scope,cutoff,id:last.id,created:last.publishedAt,
      expires:position?.expires??this.now+900000}):null};
  }

  async detail(id:string) {
    const item=await query(this.db,`${visibilityCte} SELECT ${itemFields} ${join} WHERE c.id=? AND ${visible()}`,
      this.actor,this.now,id).first<Item>();
    if(!item) throw new HttpError(404,'not_found');
    const tracks=(await query(this.db,`${visibilityCte} SELECT ${trackFields} ${join}
      JOIN audio_tracks t ON t.content_id=c.id ${trackJoin}
      WHERE c.id=? AND ${visible()} ORDER BY position,t.id LIMIT 20`,this.actor,this.now,id).all<Track>()).results;
    return {...item,tracks};
  }

  async tracks(ids:readonly string[],mode:'stream'|'download') {
    if(!ids.length) return [];
    return (await query(this.db,`${visibilityCte} SELECT ${trackFields},c.id AS contentId,a.rights_expires_at AS rightsExpiresAt,
      a.download_allowed AS downloadAllowed,m.id AS mediaId,m.object_key AS objectKey,m.sha256 ${join} JOIN audio_tracks t ON t.content_id=c.id
      ${trackJoin} WHERE t.id IN (SELECT value FROM json_each(?)) AND ${visible(viewer,mode)}`,
      this.actor,this.now,JSON.stringify(ids)).all<TrackObject>()).results;
  }

  async track(id:string,mode:'stream'|'download'='stream') {
    const [row]=await this.tracks([id],mode);
    if(!row) throw new HttpError(404,'not_found');
    return row;
  }
}
