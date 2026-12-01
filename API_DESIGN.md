# API 설계

## 규약

HTTPS JSON `/v1` 및 사용자 표시용 일본어 매핑. 응답에는 안정적인 기계 오류 코드, UI로 보내도 되는 필드 단위 오류, 절삭 추적 ID만 넣는다. 변경은 `Idempotency-Key` 또는 멱등 메서드, 편집은 버전/If-Match 충돌 409. 인증 누락/만료 401, 역할 부족 403, 접근을 숨겨야 하는 객체 404, 입력/API 경계 초과 400/413/415, 사용자 제한 429, 예산/점검 모드 503과 Retry-After. API가 허용하는 JSON 크기를 명시한다. 로그·오류에 원본 시크릿과 서명 URL은 넣지 않는다.

조회는 `?limit=20&cursor=...` 형태다. 서명된 불투명 커서에 사용자/뷰 조건, 마지막 정렬 키, 만료를 묶어 필터 이동이나 재사용 때 뒤섞이지 않게 한다. 피드는 내림차순 `created_at,id`. 알림은 읽지 않은 수의 스냅샷과 별도 페이지를 갖는다. 타깃 조회 시 차단·삭제·가시성 상태를 다시 검증한다.

| 주요 계약 | 권한 | DEV |
|---|---|---|
| `GET /v1/health` | 로컬 DEV-00의 무인증 liveness. 응답 `{"status":"ok"}` | 00 구현 |
| `POST /v1/sessions`, `GET/DELETE /v1/sessions/:id`, `GET/PATCH /v1/me`, `POST /v1/me/terms` | Firebase JWT로 앱 세션 생성, 소유자만 조회·철회. 인증/동의 상태 강제. | 04 |
| `GET/POST /v1/posts`, `GET/PATCH/DELETE /v1/posts/:id`, `GET /v1/tags/popular` | 가입·인증·게시 이용 동의. 자기 글 변경. 공식 표시용 grant 별도. | 05/08 |
| `GET/POST /v1/posts/:id/comments`, `PATCH/DELETE /v1/comments/:id`, `PUT/DELETE /v1/reactions/:kind/:id` | 차단·상태, 댓글 계층, 스탬프 권한, UNIQUE 멱등성. | 07 |
| `POST /v1/uploads`, `PUT /v1/uploads/:id/body`, `POST /v1/uploads/:id/complete`, `POST /v1/media/grants` | 예약 소유자. 1회 승인, 크기/수량 검증. 미디어 서명은 최대 20개 묶음. | 06/09 |
| `GET /v1/search`, `GET /v1/favorites`, `PUT/DELETE /v1/favorites/:type/:id`, `/v1/collections` | 정규화 키워드·태그·게시물. 폴더 CRUD, 저장한 리소스 상태 재검사. | 08 |
| `GET /v1/content/:kind`, `GET /v1/content/:kind/:id`, `/v1/me/recents`, `/v1/playlists` | 등록 회원. 상세와 트랙 참조. 오프라인 허가·라이선스 검사. | 06/08/09/10/11 |
| `/v1/notifications`, `PATCH /v1/me/notification-preferences`, `PUT/DELETE /v1/push-installations/:id` | 소유자. 읽기 이벤트 멱등 처리, OS 권한과 카테고리 설정 독립. | 13 |
| `GET /v1/me/card`, `GET /v1/me/badges`, `PUT /v1/me/badges/applied`, `GET /v1/me/message-cards` | 소유자. 카드 자격 검증에 고정 공개 QR 사용 금지. | 12 |
| `POST /v1/reports`, `PUT/DELETE /v1/me/blocks/:memberId` | 신고 대상/종류 검증, 반복 신고 제한, 개인정보 차단. | 05/07/08 |
| `POST /v1/me/deletion-requests`, `GET /v1/help`, `POST /v1/help/tickets`, `POST /v1/public/deletion-requests` | 앱 삭제는 최근 재인증. 외부 요청 시 이메일 소유 검증, 계정 유무 비공개, rate limit. | 13 |
| `/v1/staff/official/*`, `/v1/staff/moderation/*`, `/v1/staff/operations/*` | 별도 grant, 서버 측 범위 검사, 관리자 step-up·감사. 운영자 권한으로 아티스트 게시 금지. | 11/14 |

신규 엔드포인트는 구현 전에 계약과 권한을 갱신한다. 일반 모바일 API에는 웹 Origin 와일드카드가 필요 없다. 운영 웹은 동일 Origin 상위 경로에서 별도 세션을 사용하며 상태 변경에 Origin/CSRF 검사를 적용한다. 서명 발급과 미디어 콘텐츠 캐시는 토큰 유효 기간과 개체 버전을 고려하고 비공개 응답에 공유 CDN 캐시를 적용하지 않는다.

## 모바일 화면 이동과 서버 읽음 계약

DEV-02는 기존 Workers 상태 API와 공용 타입을 그대로 사용한다. 알림·링크 대상은 `종류 + 콘텐츠 ID`로 해석하고 댓글 ID의 상위 글은 데이터 계층에서 찾는다. URL과 복원 상태에는 토큰, 개인정보, 서명된 미디어 URL을 넣지 않는다. DEV-04 이후 각 대상 조회에서 세션·역할·가시성을 확인하고 만료(401)와 접근 제한(403/404)을 화면에 매핑한다.

알림 열기는 로컬 화면 이동이다. DEV-13에서 읽음 요청에 알림 ID를 사용하고 서버 성공 응답으로 읽음 상태와 배지 수를 갱신한다. 실패하면 기존 수를 유지하고 재시도할 수 있게 한다. 대상 로딩과 읽음 갱신 결과는 독립적으로 다룬다. 푸시 클릭과 앱 내 알림에는 같은 목적지 검증을 적용한다. [내비게이션 안내](NAVIGATION_GUIDE.md)

## DEV-03 공통 계약

`/v1/health`의 상태와 미지원 메서드의 405/Allow를 보존한다. `GET /v1/ready`는 유효한 모드·바인딩·스키마 버전에서 `{"status":"ready"}`를 반환한다. `GET /v1/me/session`은 유효한 세션의 유효 역할만 반환하는 기반이며 기본 실행에서 검증기가 연결될 때까지 401이다. 개발용 DI는 Test에서만 허용한다.

응답은 `no-store`, `nosniff`, 서버 생성 `X-Request-Id`를 쓴다. `{"error":{"code":"..."}}` 안의 기계 코드와 429/503의 `Retry-After`를 모바일에서 사용한다. JSON helper는 UTF-8 객체, 미압축 JSON MIME, 기본 16KiB 실제 스트림을 검증한다. 잘못된·중복 쿼리와 경로 인코딩 및 과대 요청을 거부한다. SQL·예외 원문 없이 상태·처리 시간·측정한 D1 메타 범위를 로그에 남긴다. 새 도메인 엔드포인트는 해당 권한·레이트·비용 우선순위 및 허용 요청 필드를 지정한다.

멱등성 키는 회원+작업+키 및 정규화 요청 해시에 연결한다. 결과·도메인 쓰기·outbox 등록은 동일 D1 batch다. 입력이 달라지거나 24시간이 지난 키는 409로 다룬다. 키 보존/정리 이후의 중복 방지는 도메인 고유 키로 적용한다. 외부 전달자는 이벤트 ID를 키로 재시도를 견뎌야 한다. [서버 안내](BACKEND_GUIDE.md)

## DEV-04 회원 API

| 메서드와 경로 | 계약 |
|---|---|
| POST /v1/sessions | Firebase 토큰, 무작위 발급 키, 기기 별칭·OS로 세션 발급 |
| GET /v1/me/session | 두 자격 증명으로 회원 단계·프로필·현재 세션 통합 조회 |
| POST /v1/sessions/renew | 만료 임박 세션의 제한 갱신 |
| GET /v1/sessions | 자기 기기 목록 |
| GET, DELETE /v1/sessions/:id | 자기 기기 상세·철회 |
| DELETE /v1/sessions | 재인증 뒤 전체 기기 철회 |
| GET, PATCH /v1/me | 자기 프로필. PATCH는 quoted `If-Match` 버전 |
| POST /v1/me/terms | 최신 정책 버전 및 세 문서의 멱등 동의 |
| GET /v1/auth/policies | 버전과 일본어 개발 문서 |
| POST /v1/auth/email | 메일 확인·재설정의 제한된 요청 |

일반 보호 요청은 `Authorization: Bearer` Firebase ID 토큰과 `X-App-Session`을 모두 사용한다. `POST /v1/sessions`는 발급 전이므로 Firebase만 사용한다. DEV-03 테스트 주입용 단일 Bearer 계약은 이전 회귀를 위해 격리했다. [세션 관리](SESSION_MANAGEMENT_GUIDE.md)

## DEV-05 팬 게시판

보호 경로는 `GET/POST /v1/posts`, `GET/PATCH/DELETE /v1/posts/:id`, `GET /v1/members/:id`, `POST /v1/reports`, `PUT /v1/me/blocks/:memberId`, `GET /v1/tags/popular`다. 목록은 `category`, `author`, `tag`, `cursor`, `limit`만 받으며 20/50 한도를 적용한다. 인기 태그와 즐겨찾기는 준비 상태이며 공유 링크는 승인된 도메인이 필요하다. [글 수명](POST_LIFECYCLE_GUIDE.md)


## DEV-06 사진 API

| 경로 | 요청 및 응답 |
|---|---|
| `POST /v1/uploads` | `Idempotency-Key`, JSON `purpose, bytes, mime, sha256, variantOf?`. 201 예약 상태. |
| `PUT /v1/uploads/:id/body` | `image/jpeg` 스트림, 예약 크기와 해시 검사, 200 격리 상태. |
| `POST /v1/uploads/:id/complete` | 소유자 요청으로 검역 및 승인, 200 상태. |
| `GET`, `DELETE /v1/uploads/:id` | 소유자 상태 200, 안전 취소 204. |
| `POST /v1/media/grants` | `parent, parentId, ids, variant, mode?`, 부모당 최대 20개, 순서 유지. |
| `GET /v1/media/:id` | `parent, parent_id, variant`, 인증된 JPEG 200/206과 private no-store. |
| `GET /v1/gallery`, `GET /v1/gallery/:id` | 공식 앨범 페이지와 정렬된 사진 ID. |

`POST/PATCH /v1/posts`의 선택적 `attachments`는 최대 10개의 순서 있는 게시용 ID다. 수정에서 필드를 생략하면 기존 사진을 유지한다. `PATCH /v1/me`의 `avatarMediaId`는 목적·소유권·프로필 버전을 적용하며 null은 제거다. 동시 변경·해시 충돌 409, 초과 413, 형식 오류 415, 부적절한 Range 416, 접근 실패 401/403/404, 레이트 429, 비용 또는 점검 503을 사용한다. [권한과 캐시](MEDIA_ACCESS_GUIDE.md)


## DEV-07 댓글과 반응

`GET/POST /v1/posts/:id/comments`, `GET/PATCH/DELETE /v1/comments/:id`, `PUT/DELETE /v1/reactions/:kind/:id`, `GET /v1/me/activity`, `GET /v1/stamps`, `POST /v1/reports`의 `kind=comment`를 사용한다. 답글 목록은 댓글 목록의 `parent` UUID를 받는다. 댓글 쓰기는 `Idempotency-Key`, 수정·삭제는 `If-Match`를 요구한다. 목록에는 `likes`, `liked`, `commentCount`가 포함된다. [상세 계약](COMMENT_GUIDE.md)

## DEV-08 계약

보호 GET은 /v1/search, /v1/tags/popular, /v1/members/official, /v1/favorites, /v1/collections, /v1/members/:id/collections, /v1/gallery/:id/collectors, /v1/me/recents, /v1/me/blocks다. 검색은 q와 kind(post/member/tag/album), limit, cursor를 받는다. 즐겨찾기는 /v1/favorites/:type/:id의 GET/PUT/DELETE를 사용한다. 컬렉션 생성은 POST /v1/collections의 UUID와 title, 폴더는 /v1/collections/:id의 GET/PATCH/DELETE, 항목은 /entries의 POST/PATCH로 처리한다. 최근은 /v1/me/recents/:albumId의 PUT/DELETE 및 목록 DELETE를 제공한다. DELETE /v1/me/blocks/:memberId는 자기 방향 차단만 해제한다. 앨범 인용은 게시물 작성의 quoteAlbumId 또는 목록의 album 필터로 연결한다. [컬렉션](COLLECTION_GUIDE.md)


## DEV-09 계약

| 경로 | 동작 |
|---|---|
| GET /v1/content/{voice,radio,word} | newest-first cursor, limit 20~50, 검색 q |
| GET /v1/content/{kind}/{id} | 종류와 ID를 모두 검증한 상세와 최대 20개 트랙 |
| GET /v1/audio/content/{id} | UUID 기존 딥링크에 사용하는 상세 |
| GET /v1/audio/{trackId}/grant | 권한 확인과 재생 경로·버전 |
| GET, HEAD /v1/audio/{trackId}/stream | 인증된 HTTP 단일 Range와 ETag |
| POST /v1/collections/{id}/entries | 기존 입력에 contentId 추가 |
| GET /v1/me/recents | 최근 앨범과 음성의 kind를 함께 반환 |

토큰·객체 키·서명은 응답에 넣지 않는다. 파일 크기와 SHA는 R2의 승인 메타데이터와 대조한다. [Range 계약](AUDIO_STREAMING_GUIDE.md).


## DEV-10 API

`POST /v1/audio/:trackId/download-grant`, `GET/HEAD /v1/audio/:trackId/download`, `POST /v1/audio/download-rights/renew`를 추가했다. 인증은 기존 Firebase 및 앱 세션으로 확인한다. 플레이리스트는 `GET/POST /v1/playlists`, `GET/PATCH/DELETE /v1/playlists/:id`, `POST/PATCH /v1/playlists/:id/tracks`를 사용한다. [다운로드](AUDIO_DOWNLOAD_GUIDE.md) · [플레이리스트](PLAYLIST_GUIDE.md).

## DEV-11 공식 발행

`GET /v1/official/access`는 가능한 정체성과 범위 및 용량을 반환한다. `GET/POST /v1/official/publications` 및 `GET/PATCH/DELETE /v1/official/publications/:id`는 조회, 초안과 변경에 사용한다. `POST :id/release`, `POST :id/withdraw`를 쓴다. `:id/uploads` 예약 후 `PUT :uploadId/body`, `POST :uploadId/complete`, `GET/DELETE :uploadId`를 지원한다. 변경은 멱등성 키 및 수정 버전을 확인한다. `GET /v1/notices[/:id]`는 활성 회원과 현재 공개 상태를 확인한다. [발행 안내](OFFICIAL_CONTENT_GUIDE.md)

## DEV-12 회원 혜택

회원 경로는 `GET /v1/me/card`, `GET /v1/me/badges[/:id]`, `PUT /v1/me/badges/applied`, `GET /v1/me/message-cards[/:id]`, 상세 읽음 PUT 및 생일 옵트인 GET/PUT이다. 보완 발급은 `POST /v1/me/rewards/sync`를 사용한다. `/v1/official/rewards`에는 초안 조회·생성, 개별 리소스의 대상 예측·버전 PATCH, `/:id/issue`가 있다.

## DEV-13 알림·지원·계정 삭제

`GET /v1/notifications` 및 `/unread`, `/personal[/:id]`, `/:id`; `PUT /v1/notifications/read-all` 및 `/:id/read`를 제공한다. `GET/PUT /v1/me/notification-preferences`, `PUT/DELETE /v1/push-installations/:id`, `GET /v1/help`, `POST /v1/help/tickets`를 제공한다. 앱·웹 삭제는 각각 `POST /v1/me/deletion-requests`와 `POST /v1/public/deletion-requests`다. `GET /v1/public/deletion-status`는 만료형 접수 코드만 받는다.

## DEV-14 관리자 전용 계약

| 경로 | 계약 |
|---|---|
| `POST /v1/staff/auth/{token,begin,verify}` | 로컬 Firebase 신원 및 WebAuthn 등록·로그인·추가 인증 |
| `POST /v1/staff/auth/{accept-role,recover-credential,logout}` | 독립 승인 수령, 자격 복구 승인 수령, 이전 세션 종료 |
| `GET /v1/staff/auth/{session,credentials}` | 스코프 및 만료, 본인에게 등록된 자격 별칭과 상태 |
| `GET /v1/staff/moderation/{members,reports,posts,comments}` | 업무 범위별 제한 조회. `members/:id`와 `reports/:id`는 `reason` 조회 기록 |
| `GET /v1/staff/support/{tickets,notices}`, `GET /v1/staff/privacy/deletion` | 문의와 개인·전체 공지, 삭제 진행. `tickets/:id`는 `reason` 조회 기록 |
| `GET /v1/staff/official/{publications,badges,cards,stamps,rights,roles,reviews}` | 발행·권리·독립 승인·링크 및 수정 심사 조회 |
| `GET /v1/staff/operations/{status,jobs,push,audit,backups,recovery}` | 로컬 상태·작업, 푸시 시도, 감사·복원 목록 |
| `POST /v1/staff/actions` | `action`, 서버 허용 이유 코드와 대상별 입력. 중요 변경은 정확한 요청에 결합된 `X-Staff-Proof`. |

POST는 정확한 Origin과 `X-Staff-Request: 1`을 요구한다. 요청마다 최대 25개 목록 항목, 세션·필터를 묶은 15분 커서, 보호 응답 `no-store`, 기존 오류 코드를 사용한다. 승인된 신고 첨부 JPEG는 `GET /v1/staff/moderation/media/:id?report=…&reason=…`에서 참조 확인 뒤 내려준다.

합성 스탬프 이미지는 `parent=stamp`와 스탬프 ID를 가진 기존 인증 미디어 중계로 내려준다. 갤러리와 스탬프 권리를 모두 확인하며 공유 URL 제공을 차단한다.


## DEV-15 집계 확장

보호 댓글 및 게시물 응답은 수량이 5,000을 초과하면 기존 정수 필드를 5,000으로 보내고 해당 `commentCountCapped` 또는 `likesCapped`를 추가한다. 목록 커서 동작은 유지한다. `/v1/staff/operations/status`는 `workloadAt`의 표본 시각 및 `provider.project`의 가용 지표를 줄 수 있다. 조회 시 인증/역할 검사를 계속 적용한다. [성능](PERFORMANCE_OPTIMIZATION_GUIDE.md)


## DEV-16 권한과 구현 경계

현재 회원·발행·운영 메서드와 경로는 [API 권한표](API_AUTHORIZATION_MATRIX.md)를 따른다. 회원용 사진과 음성은 인증 Worker 중계로 전달한다. 직접 R2 서명은 사용자가 운영 요금과 접근 철회 한계를 승인한 뒤에 별도로 검증한다. 발행 원장의 released 상태와 권리 시각은 남아 있는 카탈로그·저장소 파생 상태보다 우선한다.
