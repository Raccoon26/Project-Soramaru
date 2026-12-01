export type Field={name:string;label:string;options?:string[];type?:'number'|'date'|'textarea'|'check'|'list'|'json';optional?:boolean};
type Action={id:string;label:string;fields:Field[];proof?:boolean};
export type Section={id:string;label:string;scope:string;path:string;fields:string[];search?:boolean;detail?:boolean;actions?:Action[]};
const target={name:'target',label:'対象ID'};
const version={name:'version',label:'版番号',type:'number'} as const;
const note={name:'message',label:'内容',type:'textarea'} as const;
const title={name:'title',label:'件名'};
const till={name:'until',label:'有効期限（日本時間）',type:'date'} as const;
const kind=(...options:string[])=>({name:'kind',label:'種類',options});
const state=(...options:string[])=>({name:'state',label:'状態',options});
const a=(id:string,label:string,fields:Field[],proof=false):Action=>({id,label,fields,proof});

export const policies=['members','moderation','support','privacy','official','rights','operations','audit','recovery','approvals'];
const section=(id:string,label:string,scope:string,path:string,fields:string[],extra:Partial<Section>={}):Section=>
  ({id,label,scope,path,fields, ...extra});
const changeContent=(resource:string)=>a('content_visibility','表示を制限・再開',[
  target,version,kind(resource),state('hidden','approved'),
]);
const deletion=(resource:string)=>a('content_delete','削除の審査を依頼',[target,version,kind(resource)],true);
const noticeAudience={name:'audience',label:'公開範囲',options:['member','all']};
const rightsFields=[kind('publication','badge','card','stamp','link'),target,
  {name:'rightsRef',label:'権利区分',options:['R03','R04','R05']},{name:'evidence',label:'合成の証跡番号'}];
const rewardPause=(resource:string)=>a('reward_pause','発行を停止・再開',[target,version,kind(resource),
  {name:'stopped',label:'新規発行を停止する',type:'check'}],true);
export const sections:Section[]=[
  section('status','ダッシュボード','operations','/operations/status',[]),
  section('members','会員','members','/moderation/members',['nickname','memberNumber','state','createdAt','version'],{search:true,detail:true,
    actions:[a('session_revoke','端末をログアウト',[target,{name:'session',label:'セッションID（全端末の場合は空欄）',optional:true}])]}),
  section('reports','通報','moderation','/moderation/reports',['category','targetKind','targetId','state','priority','createdAt','version'],{detail:true,
    actions:[a('report_update','通報の対応を記録',[target,version,state('new','reviewing','needs_information','resolved','dismissed','reopened'),
      {name:'priority',label:'優先度',options:['normal','urgent']},{name:'assign',label:'自分が担当する',type:'check'}]),
    a('member_suspend','利用を停止',[target,version,{...till,optional:true},{name:'report',label:'通報ID',optional:true}],true),
    a('member_restore','利用を再開',[target,version],true)]}),
  section('posts','投稿','moderation','/moderation/posts',['preview','authorId','state','createdAt','version'],{search:true,
    actions:[changeContent('post'),deletion('post')]}),
  section('comments','コメント','moderation','/moderation/comments',['preview','postId','state','createdAt','version'],{search:true,
    actions:[changeContent('comment'),deletion('comment')]}),
  section('tickets','お問い合わせ','support','/support/tickets',['title','category','state','createdAt','version'],{detail:true,
    actions:[a('ticket_update','担当・状態を更新',[target,version,state('received','closed')]),
      a('ticket_reply','会員に回答',[target,version,note]),a('ticket_note','内部メモを追加',[target,version,note])]}),
  section('notices','お知らせ','support','/support/notices',['title','recipient','createdAt','withdrawnAt','version'],{
    actions:[a('notice_create','お知らせを作成',[noticeAudience,{...target,label:'会員ID（全員の場合は空欄）',optional:true},title,note,
      {name:'publishAt',label:'公開日時（日本時間）',type:'date',optional:true}],true),
    a('notice_change','お知らせを変更・取り下げ',[noticeAudience,target,version,title,note,
      {name:'withdraw',label:'取り下げる',type:'check'}],true)]}),
  section('deletion','アカウント削除','privacy','/privacy/deletion',['id','state','stage','updatedAt'],{
    actions:[a('deletion_retry','削除処理を再試行・審査後に再開',[target],true)]}),
  section('official','公式コンテンツ','official','/official/publications',['kind','title','state','createdAt','publishAt','authorizedUntil','version'],{detail:true}),
  section('badges','バッジ','official','/official/badges',['label','state','rule','threshold','createdAt','version','stopped'],{actions:[rewardPause('badge')]}),
  section('cards','メッセージカード','official','/official/cards',['title','kind','state','createdAt','version','stopped'],{actions:[rewardPause('card')]}),
  section('stamps','スタンプ','official','/official/stamps',['label','state','rights','version'],{
    actions:[a('stamp_edit','合成スタンプを編集',[target,version,title,state('draft','published','retired'),
      {name:'items',label:'項目（JSON、最大16件）',type:'json'}],true)]}),
  section('rights','権利と外部リンク','rights','/official/rights',['targetKind','targetId','rightsRef','state','createdAt','expiresAt'],{
    actions:[a('rights_record','合成の権利を記録',[...rightsFields,till,
      {name:'stream',label:'再生を許可',type:'check'},{name:'download',label:'ダウンロードを許可',type:'check'},
      {name:'share',label:'共有を許可',type:'check'}],true),a('rights_withdraw','権利を撤回',rightsFields,true),
    a('stamp_edit','合成スタンプを編集',[target,version,title,state('draft','published','retired'),
      {name:'items',label:'項目（JSON、最大16件）',type:'json'}],true)]}),
  section('reviews','リンク・修正審査','rights','/official/reviews',['kind','subject','state','createdAt','expiresAt','version'],{
    actions:[a('editorial_request','リンクの登録または修正を申請',[kind('external_link','publication_revision'),
      {...target,label:'合成リンクのURLまたはコンテンツID'},{...till,optional:true}],true),
    a('editorial_review','別の担当者が審査',[target,version,state('approved','rejected')],true),
    a('editorial_withdraw','公開承認を取り下げ',[target,version],true)]}),
  section('roles','権限申請','approvals','/official/roles',['target','role','state','requester','reviewer','endsAt','version'],{
    actions:[a('role_request','権限を申請',[target,{name:'role',label:'役割',options:['artist','content_operator','administrator']},
      {name:'scopes',label:'範囲（カンマ区切り、アーティストは空欄）',type:'list',optional:true},
      {name:'identityLabel',label:'表示名（合成）'},till],true),
    a('role_review','別の担当者が審査',[target,version,state('approved','rejected')],true),a('role_revoke','権限を取り消す',[target,version],true)]}),
  section('jobs','予約・通知ジョブ','operations','/operations/jobs',['kind','state','attempts','error','createdAt'],{
    actions:[a('job_retry','失敗したジョブを再試行',[target],true)]}),
  section('push','プッシュ配信','operations','/operations/push',['state','attempts','retryAt','createdAt','notice']),
  section('backups','バックアップ','recovery','/operations/backups',['id','schemaVersion','sha256','verifiedAt','createdAt']),
  section('recovery','復旧申請','recovery','/operations/recovery',['kind','subject','state','requester','reviewer','createdAt','version'],{
    actions:[a('recovery_request','復旧を申請',[kind('restore','credential_recovery','privacy_review','content_deletion'),target],true),
      a('recovery_review','別の担当者が審査',[target,version,state('approved','rejected')],true)]}),
  section('audit','監査ログ','audit','/operations/audit',['scope','action','target','actor','reason','before','after','createdAt']),
];
export const dashboardActions=[a('flag','サービス制限を変更',[target,version,{name:'enabled',label:'有効にする',type:'check'}],true),
  a('limit','保存上限を変更',[{...target,options:['total','owner','official']},version,{name:'bytes',label:'上限（バイト）',type:'number'}],true)];
export const reasons:Record<string,string>={confirmed:'確認済み',policy:'運営方針',safety:'安全対策',privacy:'個人情報の保護',
  rights:'権利確認',capacity:'使用量の調整',maintenance:'メンテナンス',recovery:'復旧対応'};
export const labels:Record<string,string>={nickname:'表示名',memberNumber:'会員番号',state:'状態',createdAt:'登録・作成日時',
  updatedAt:'更新日時',version:'版',category:'分類',targetKind:'対象の種類',targetId:'対象ID',priority:'優先度',preview:'本文の冒頭',
  authorId:'投稿者ID',postId:'投稿ID',title:'件名',recipient:'公開先',withdrawnAt:'取り下げ日時',stage:'処理段階',kind:'種類',
  publishAt:'公開日時',authorizedUntil:'発行権限の期限',label:'名称',rule:'条件',threshold:'基準値',stopped:'停止',rights:'権利状態',
  rightsRef:'権利区分',expiresAt:'期限',role:'役割',requester:'申請者ID',reviewer:'審査者ID',endsAt:'有効期限',attempts:'試行回数',
  error:'エラー区分',id:'ID',schemaVersion:'スキーマ版',sha256:'SHA-256',verifiedAt:'照合日時',subject:'対象ID',scope:'権限範囲',
  action:'操作',target:'対象ID',actor:'担当者ID',reason:'理由',before:'操作前の版',after:'操作後の版',
  active:'有効',suspended:'利用停止',deleting:'削除中',deleted:'削除済み',new:'未対応',reviewing:'確認中',resolved:'対応済み',
  dismissed:'対象外',needs_information:'追加情報待ち',reopened:'再確認',hidden:'非表示',approved:'承認済み',pending:'申請中',
  revoked:'取り消し済み',received:'受付中',closed:'対応終了',dead:'失敗',normal:'通常',urgent:'緊急',ready:'実行待ち',
  maintenance_mode:'メンテナンス',image_upload_enabled:'写真アップロード',registration_enabled:'新規登録',
  requests:'Workers リクエスト',d1Reads:'D1 読み取り行',d1Writes:'D1 書き込み行',d1IndexWrites:'D1 インデックス書き込み',
  r2A:'R2 Class A',r2B:'R2 Class B',r2StoredBytes:'R2 ストレージ',reservedBytes:'保存予約',date:'日時',
  name:'設定',bytes:'保存上限（バイト）',enabled:'有効状態',provider:'提供元',at:'日時',all:'全員',member:'会員',
  alias:'端末の表示名',device:'認証器の種類',revokedAt:'取り消し日時',singleDevice:'端末固有',multiDevice:'同期可能',
  registered:'登録会員',activeMembers:'有効な会員',newMembers:'最近の登録',suspendedMembers:'利用停止中',deletingMembers:'削除処理中',
  dau:'日次アクティブ',mau:'月次アクティブ',openReports:'未処理の通報',openTickets:'受付中の問い合わせ',retryAt:'次の実行',notice:'通知ID',
  external_link:'外部リンク',publication_revision:'公式コンテンツの修正',
};
