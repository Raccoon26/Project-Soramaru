# DEV-16 API 권한 감사

라우팅 기준은 회원 [index.ts](services/api/src/index.ts)와 별도 [관리자 Worker](apps/admin/server/worker.ts)다. 표의 경로에서 중괄호는 서버가 허용하는 리터럴 집합이다. 비공개 응답은 `no-store`다. 존재·소유 여부를 숨겨야 하는 리소스는 404로 처리한다. 자격 증명, 본문 및 미디어 접근 자격은 구조화 로그에서 제외한다.

- **회원**은 검증된 Firebase ID 토큰, 앱 세션, 활성 회원, 적용 대상인 현행 정책 동의를 요구한다. 등록·정책·삭제 예외는 표에 명시한다.
- **발행**은 회원 인증에 현재 공식 정체성, 소유자, 발행 범위와 권리 조건을 더한다. 운영자 패스키 세션에는 발행 권한을 부여하지 않는다.
- **운영**은 별도 WebAuthn 세션과 D1 범위를 적용한다. 위험한 변경은 의도에 결박된 일회용 추가 인증, 버전 또는 상태 조건, 감사 이벤트를 적용한다.
- **로컬 기본값**은 에뮬레이터 대상과 합성 자격으로 제한한다. 실서비스 런타임의 회원·관리 경계에 활성 운영 설정이 없으므로 보호 기능은 닫혀 있다.

| 메서드와 경로 | 권한 및 자원 범위 | 구현 |
|---|---|---|
| GET `/v1/health`, `/v1/ready` | 공개 최소 상태. 준비 확인은 로컬 바인딩과 v20 확인 | [진입점](services/api/src/index.ts) |
| GET `/v1/auth/policies`; POST `/v1/auth/email` | 공개 버전 조회. 발급 종류별 검증/요청 제한과 계정 열거 방지 | [회원 인증](services/api/src/membership-api.ts) |
| POST `/v1/sessions` | Firebase 검증 및 가입 상태 검사. 앱 세션 발급 | [회원 인증](services/api/src/membership-api.ts) |
| GET/DELETE `/v1/sessions`, `/v1/sessions/:id`; POST `/v1/sessions/renew`; GET `/v1/me/session` | 본인 세션만. 재인증·만료·철회 검사, 기기 목록과 신규 발급 분리 | [세션](services/api/src/membership-store.ts) |
| GET/PATCH `/v1/me`; POST `/v1/me/terms` | 본인 프로필 버전과 현행 정책 목록. 온보딩 예외는 해당 작업에만 적용 | [회원 인증](services/api/src/membership-api.ts) |
| GET/POST `/v1/posts`; GET/PATCH/DELETE `/v1/posts/:id` | 작성자 상태, 차단, 시각, 공식 권리, 인용 원문 재검사. 수정·삭제는 작성자와 버전 결박 | [게시물](services/api/src/community-api.ts) |
| GET/POST `/v1/posts/:id/comments`; GET/PATCH/DELETE `/v1/comments/:id` | 부모 게시물과 댓글의 가시성, 사진 참조, 변경 소유자 검증 | [댓글](services/api/src/interactions.ts) |
| PUT/DELETE `/v1/reactions/{post,comment}/:id`; GET `/v1/stamps`; POST `/v1/reports` | 대상 가시성과 사용 가능한 스탬프. 사용자별 고유 반응·신고, 신고자 비공개 | [커뮤니티](services/api/src/community-api.ts) |
| GET `/v1/members/:id`, `/v1/me/activity`; GET `/v1/me/blocks`; PUT/DELETE `/v1/me/blocks/:id` | 공개 프로필 필드만, 양방향 가시성, 본인 활동과 차단 목록 | [커뮤니티](services/api/src/community-api.ts) · [탐색](services/api/src/discovery-api.ts) |
| GET `/v1/search`, `/v1/members/official`, `/v1/tags/popular` | 활성 회원. 현재 정책으로 필터링, 제한된 정규화·색인·커서 | [탐색](services/api/src/discovery-api.ts) |
| GET `/v1/favorites`; GET/PUT/DELETE `/v1/favorites/{post,member,tag}/:id` | 자기 즐겨찾기와 현재 대상 가시성 | [탐색](services/api/src/discovery-api.ts) |
| GET/POST `/v1/collections`; GET/PATCH/DELETE `/v1/collections/:id`; POST/PATCH `/v1/collections/:id/entries`; GET `/v1/members/:id/collections`, `/v1/gallery/:id/collectors` | 소유자·공개 범위·차단. 폴더 버전과 가시적인 항목만 | [컬렉션](services/api/src/collections.ts) |
| GET/DELETE `/v1/me/recents`; PUT/DELETE `/v1/me/recents/:id` | 본인 최근 기록, 보이는 앨범만 | [탐색](services/api/src/discovery-api.ts) |
| POST `/v1/uploads`; GET/DELETE `/v1/uploads/:id`; PUT `/v1/uploads/:id/body`; POST `/v1/uploads/:id/complete` | 예약 소유자·목적·해시·바이트 상한. R2 격리와 승인 상태 검사 | [사진](services/api/src/photo-api.ts) |
| POST `/v1/media/grants`; GET `/v1/media/:id`, `/v1/gallery`, `/v1/gallery/:id` | 부모 리소스·권리·차단·미디어 상태 재검사. 배치 권한 허용 최대 20, 인증 중계 | [미디어](services/api/src/photo-access.ts) |
| GET `/v1/content/{word,voice,radio}` 및 `/:id`; GET `/v1/audio/content/:id`, `/v1/audio/:id/grant` | 공개 시각·권리·공식 상태와 트랙의 가시성 확인 | [음성 카탈로그](services/api/src/audio-catalog.ts) |
| GET/HEAD `/v1/audio/:id/{stream,download}`; POST `/v1/audio/:id/download-grant`, `/v1/audio/download-rights/renew` | 본인 세션, 콘텐츠별 스트리밍/다운로드 별도 권리. 단일 유효 Range, 상한, 비용 및 버전 검사 | [음성 API](services/api/src/audio-api.ts) · [오프라인 권리](services/api/src/offline-rights.ts) |
| GET/POST `/v1/playlists`; GET/PATCH/DELETE `/v1/playlists/:id`; POST/PATCH `/v1/playlists/:id/tracks` | 소유자만 목록·변경. members 공개 설정과 차단 조건으로 공유 상세 허용, 버전·항목 중복·트랙 가시성 적용 | [플레이리스트](services/api/src/playlists.ts) |
| GET `/v1/notices` 및 `/:id` | 회원 열람과 실제 공개 상태 및 권리 | [공식 API](services/api/src/official-api.ts) |
| GET `/v1/official/access`; GET/POST `/v1/official/publications`; GET/PATCH/DELETE `/v1/official/publications/:id`; POST `/v1/official/publications/:id/{release,withdraw,uploads}` | 본인 기능 조회 및 해당 정체성·발행 종류·초안·조건부 변경. 권리 철회 시 노출 중단 | [발행](services/api/src/official-store.ts) |
| GET/DELETE `/v1/official/publications/:id/uploads/:media`; PUT `…/:media/body`; POST `…/:media/complete` | 발행과 업로드의 소유·매체 종류, 예약 상태, 검사 및 비용 | [공식 API](services/api/src/official-api.ts) |
| GET/POST `/v1/official/rewards`; GET/PATCH `/v1/official/rewards/:id`; POST `/v1/official/rewards/:id/issue` | 아티스트 또는 허용된 발행 범위, 초안/권리/캠페인 제약 | [혜택 스튜디오](services/api/src/reward-studio.ts) |
| GET `/v1/me/card`, `/v1/me/{badges,message-cards}` 및 `/:id`; POST `/v1/me/rewards/sync`; PUT `/v1/me/badges/applied`, `/v1/me/message-cards/:id/read`; GET/PUT `/v1/me/message-cards/birthday-opt-in` | 본인 회원증, 수령 이력·동의, 획득한 배지만 장착 | [회원 혜택](services/api/src/reward-api.ts) |
| GET `/v1/notifications`, `/v1/notifications/{unread,personal}`, `/v1/notifications/:id`, `/v1/notifications/personal/:id`; PUT `/v1/notifications/read-all`, `/v1/notifications/:id/read`; GET/PUT `/v1/me/notification-preferences` | 수신 대상, 차단·콘텐츠 가시성, 본인 설정 및 읽음만 | [알림](services/api/src/member-services.ts) |
| PUT/DELETE `/v1/push-installations/:id`; GET `/v1/help`; POST `/v1/help/tickets` | 설치와 문의는 본인만. 도움말은 공개. 푸시는 설정된 전달자만 전송 | [지원·푸시](services/api/src/member-services.ts) |
| POST `/v1/me/deletion-requests`, `/v1/public/deletion-requests`; GET `/v1/public/deletion-status` | 본인과 최근 로그인 확인 또는 해당 영수증. 영수증만으로 변경·회원 식별 불가 | [계정 삭제](services/api/src/account-deletion.ts) |
| GET `/support/account`, `/support/account.js`, `/support/privacy` | 현재 승인된 루프백 개발 호스트에서만 공개. CSP·외부 프레임 금지·referrer 제한 | [외부 삭제 안내](services/api/src/support-web.ts) |
| POST `/v1/staff/auth/{token,begin,verify,logout,accept-role,recover-credential}`; GET `/v1/staff/auth/{session,credentials}` | 토큰 교환은 로컬 설정 필요. 시작·등록·수락은 각각 별도 Firebase 신원/초대/승인 검증. 로그인은 WebAuthn, 위험 동작은 추가 인증 | [운영 인증](apps/admin/server/auth.ts) |
| GET `/v1/staff/moderation/{members,reports,posts,comments}`, `/v1/staff/moderation/media/:id` | 회원 목록은 members, 나머지는 moderation. 미디어는 특정 신고·기록된 사유·예산 필요 | [운영 조회](apps/admin/server/records.ts) |
| GET `/v1/staff/support/{tickets,notices}`, `/v1/staff/privacy/deletion` | support 또는 privacy. 개인 데이터 최소 필드와 상세 조회 감사 | [운영 조회](apps/admin/server/records.ts) |
| GET `/v1/staff/official/{publications,badges,cards,stamps,rights,roles,reviews}` | official, rights 또는 approvals 범위. 변경 권한 별도 | [운영 조회](apps/admin/server/records.ts) |
| GET `/v1/staff/operations/{status,jobs,audit,backups,recovery,push}` | operations, audit 또는 recovery 범위. 운영 측정값과 추정값 분리 | [운영 Worker](apps/admin/server/worker.ts) |
| GET 각 관리자 카탈로그 `/:id`; POST `/v1/staff/actions` | 지원되는 상세 대상과 원 경로의 범위. 변경 액션별 추가 범위·감사·재인증. 계정 삭제 재시도는 privacy | [운영 액션](apps/admin/server/actions.ts) |

서버 여러 라우터가 인식하는 `tags/popular`와 `me/blocks/:id`는 현재 탐색 라우터가 우선한다. 액션의 역할별 세부 범위는 [운영 권한표](STAFF_PERMISSION_MATRIX.md)를 따른다. 위 범주에는 알 수 없는 경로에 대한 404나 개발 Vite 경로를 포함하지 않았다.
