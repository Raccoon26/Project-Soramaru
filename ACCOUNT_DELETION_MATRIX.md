# 계정 데이터 삭제 매트릭스

로컬 D1을 구성하고 `PRAGMA table_list` 및 `PRAGMA foreign_key_list`를 읽었다. 아래는 D1 v19 논리 테이블 98개다. SQLite 내부 메타데이터와 FTS 그림자 테이블 13개를 제외한다. `official_publishing_grants`는 뷰이며 원본의 접근 정책을 따른다. 트리거는 기존 관계 변경을 파생 인덱스에 반영한다.

삭제 순서는 권한 철회, 개인 데이터, 미디어와 참조 확인, Firebase, 완료다. 공식 권리가 있는 경우 보호 서비스를 닫은 채 별도 심사를 기다린다. 복원에서는 최신 저널로 접근 차단을 먼저 적용하고 같은 작업으로 정리한다. 서비스의 30일 목표와 보관 기간의 법적 결정은 구분한다.

| 테이블 | 확인된 FK와 식별 | 계정 삭제 처리 | 보호 데이터와 보존 |
|---|---|---|---|
| `album_fts` | FTS 파생 | 콘텐츠 정리 | 내용 제거 및 조인 삭제 또는 원본 참조 대사 |
| `applied_badges` | badge_id → badge_awards.badge_id, member_id → badge_awards.member_id | 수신·개인 기능 삭제 | 회원 소유 기록 및 관련 조인 |
| `audio_catalog` | content_id → content_items.id, cover_id → media_objects.id, identity_id → official_identities.id | 공식 소유권 검토 | 발행권과 공개를 즉시 철회하고 이전 또는 보존 결정을 기다림 |
| `audio_search_documents` | content_id → audio_catalog.content_id | 공식 소유권 검토 | 공식 콘텐츠 보존 여부에 따라 재생성 |
| `audio_search_fts` | FTS 파생 | 공식 소유권 검토 | 발행권과 공개를 즉시 철회하고 이전 또는 보존 결정을 기다림 |
| `audio_tracks` | content_id → audio_catalog.content_id, media_id → media_objects.id | 공식 소유권 검토 | 발행권과 공개를 즉시 철회하고 이전 또는 보존 결정을 기다림 |
| `audit_events` | actor_id → members.id | 최소 기록 제한 | 변경 금지 기록의 최소 식별자만 남음. 운영 만료 정책 승인 필요 |
| `badge_award_details` | badge_id → badge_awards.badge_id, member_id → badge_awards.member_id | 수신·개인 기능 삭제 | 회원 소유 기록 및 관련 조인 |
| `badge_awards` | badge_id → badge_catalog.id, member_id → members.id | 수신·개인 기능 삭제 | 회원 소유 기록 및 관련 조인 |
| `badge_catalog` | 직접 FK 없음 | 공식 소유권 검토 | 발행권과 공개를 즉시 철회하고 이전 또는 보존 결정을 기다림 |
| `badge_details` | badge_id → badge_catalog.id, identity_id → official_identities.id, media_id → media_reservations.id, owner_id → members.id, owner_id → official_identities.member_id | 공식 소유권 검토 | 발행권과 공개를 즉시 철회하고 이전 또는 보존 결정을 기다림 |
| `birthday_card_opt_ins` | member_id → members.id | 자격·개인 설정 삭제 | 프로필·개인 식별자·세션·인증과 계정 설정 |
| `blocks` | blocked_id → members.id, blocker_id → members.id | 수신·개인 기능 삭제 | 회원 소유 기록 및 관련 조인 |
| `card_deliveries` | member_id → members.id, template_id → card_templates.id | 수신·개인 기능 삭제 | 회원 소유 기록 및 관련 조인 |
| `card_templates` | identity_id → official_identities.id, media_id → media_reservations.id, owner_id → members.id, owner_id → official_identities.member_id | 공식 소유권 검토 | 발행권과 공개를 즉시 철회하고 이전 또는 보존 결정을 기다림 |
| `collection_entries` | album_id → content_items.id, folder_id → collection_folders.id, photo_id → media_objects.id, post_id → posts.id | 수신·개인 기능 삭제 | 회원 소유 기록 및 관련 조인 |
| `collection_folders` | owner_id → members.id | 수신·개인 기능 삭제 | 회원 소유 기록 및 관련 조인 |
| `comment_media` | comment_id → comments.id, media_id → media_objects.id | 콘텐츠 정리 | 내용 제거 및 조인 삭제 또는 원본 참조 대사 |
| `comments` | author_id → members.id, parent_id → comments.id, post_id → comments.post_id, post_id → posts.id, stamp_id → stamp_items.id | 콘텐츠 정리 | 본문·스탬프 제거. 스레드 구조는 비공개 묘비로 보존 |
| `community_reports` | reporter_id → members.id, target_member_id → members.id | 최소 기록 제한 | 회원 관계와 분류만 유지. 해당 신고 설명 제거 |
| `content_items` | publisher_id → members.id | 공식 소유권 검토 | 발행권과 공개를 즉시 철회하고 이전 또는 보존 결정을 기다림 |
| `content_operator_grants` | approved_by → members.id, granted_by → members.id, member_id → members.id | 공식 소유권 검토 | 발행권과 공개를 즉시 철회하고 이전 또는 보존 결정을 기다림 |
| `deletion_progress` | request_id → deletion_requests.id | 최소 기록 제한 | 접수 해시 45일 조회. 완료 이력 외부 저널과 대사 |
| `deletion_requests` | member_id → members.id | 최소 기록 제한 | 원문이 없는 작업 이력 또는 제한된 기간으로 관리할 보안 기록 |
| `discovery_backfill` | 직접 FK 없음 | 서비스 공용 | 회원 원문을 저장하지 않는 공용 분류·집계·제어 |
| `favorite_members` | owner_id → members.id, target_id → members.id | 수신·개인 기능 삭제 | 회원 소유 기록 및 관련 조인 |
| `favorite_posts` | owner_id → members.id, target_id → posts.id | 수신·개인 기능 삭제 | 회원 소유 기록 및 관련 조인 |
| `favorite_tags` | owner_id → members.id, target_id → tags.id | 수신·개인 기능 삭제 | 회원 소유 기록 및 관련 조인 |
| `feature_flags` | 직접 FK 없음 | 서비스 공용 | 회원 원문을 저장하지 않는 공용 분류·집계·제어 |
| `idempotency_keys` | actor_id → members.id | 수신·개인 기능 삭제 | 회원 소유 기록 및 관련 조인 |
| `media_capacity` | 직접 FK 없음 | 참조 확인 후 객체 정리 | 미디어 소유자와 사용 중인 참조 확인, R2 삭제 확인 뒤 용량 반납 |
| `media_objects` | id → media_reservations.id, owner_id → media_objects.owner_id, owner_id → media_reservations.owner_id, variant_of → media_objects.id | 참조 확인 후 객체 정리 | 미디어 소유자와 사용 중인 참조 확인, R2 삭제 확인 뒤 용량 반납 |
| `media_owner_capacity` | owner_id → members.id | 참조 확인 후 객체 정리 | 미디어 소유자와 사용 중인 참조 확인, R2 삭제 확인 뒤 용량 반납 |
| `media_reservations` | official_publication → official_publications.id, owner_id → members.id, variant_id → media_reservations.id | 참조 확인 후 객체 정리 | 미디어 소유자와 사용 중인 참조 확인, R2 삭제 확인 뒤 용량 반납 |
| `member_numbers` | 직접 FK 없음 | 최소 기록 제한 | 번호의 재사용을 막는 최소 장부 |
| `member_profiles` | avatar_media_id → media_objects.id, member_id → members.id | 자격·개인 설정 삭제 | 프로필·개인 식별자·세션·인증과 계정 설정 |
| `member_sessions` | member_id → members.id | 자격·개인 설정 삭제 | 프로필·개인 식별자·세션·인증과 계정 설정 |
| `members` | member_no → member_numbers.number | 최소 기록 제한 | UID 제거 뒤 UUID·번호의 최소 묘비 |
| `membership_audit` | actor_id → members.id | 최소 기록 제한 | 원문이 없는 작업 이력 또는 제한된 기간으로 관리할 보안 기록 |
| `notification_entries` | actor_id → members.id, notification_id → notifications.id | 수신·개인 기능 삭제 | 삭제 대상 발신자·수신자 알림 관계 삭제 |
| `notification_preferences` | member_id → members.id | 자격·개인 설정 삭제 | 프로필·개인 식별자·세션·인증과 계정 설정 |
| `notification_reads` | member_id → members.id, notification_id → notifications.id | 자격·개인 설정 삭제 | 프로필·개인 식별자·세션·인증과 계정 설정 |
| `notification_watermarks` | member_id → members.id | 자격·개인 설정 삭제 | 프로필·개인 식별자·세션·인증과 계정 설정 |
| `notifications` | recipient_id → members.id | 수신·개인 기능 삭제 | 회원 소유 기록 및 관련 조인 |
| `official_audio_inspections` | media_id → media_objects.id | 공식 소유권 검토 | 발행권과 공개를 즉시 철회하고 이전 또는 보존 결정을 기다림 |
| `official_identities` | member_id → members.id | 공식 소유권 검토 | 발행권과 공개를 즉시 철회하고 이전 또는 보존 결정을 기다림 |
| `official_link_approvals` | reviewed_by → members.id | 공식 소유권 검토 | 발행권과 공개를 즉시 철회하고 이전 또는 보존 결정을 기다림 |
| `official_media_pool` | 직접 FK 없음 | 참조 확인 후 객체 정리 | 미디어 소유자와 사용 중인 참조 확인, R2 삭제 확인 뒤 용량 반납 |
| `official_operator_scopes` | grant_id → content_operator_grants.id | 공식 소유권 검토 | 발행권과 공개를 즉시 철회하고 이전 또는 보존 결정을 기다림 |
| `official_publication_audit` | owner_id → members.id, publication_id → official_publications.id | 최소 기록 제한 | 원문이 없는 작업 이력 또는 제한된 기간으로 관리할 보안 기록 |
| `official_publications` | identity_id → official_identities.id, owner_id → members.id, owner_id → official_identities.member_id | 공식 소유권 검토 | 발행권과 공개를 즉시 철회하고 이전 또는 보존 결정을 기다림 |
| `official_track_order` | content_id → audio_catalog.content_id, track_id → audio_tracks.id | 공식 소유권 검토 | 발행권과 공개를 즉시 철회하고 이전 또는 보존 결정을 기다림 |
| `outbox` | job_id → scheduled_jobs.id | 최소 기록 제한 | 해당 회원의 수신자·발신자 페이로드를 비움. 전달 완료 이력은 30일 순환 |
| `personal_notices` | issuer_id → members.id, recipient_id → members.id | 수신·개인 기능 삭제 | 회원 소유 기록 및 관련 조인 |
| `photo_album_items` | album_id → photo_albums.content_id, media_id → media_objects.id | 공식 소유권 검토 | 발행권과 공개를 즉시 철회하고 이전 또는 보존 결정을 기다림 |
| `photo_albums` | content_id → content_items.id, identity_id → official_identities.id | 공식 소유권 검토 | 발행권과 공개를 즉시 철회하고 이전 또는 보존 결정을 기다림 |
| `playlist_tracks` | playlist_id → playlists.id, track_id → audio_tracks.id | 수신·개인 기능 삭제 | 회원 소유 기록 및 관련 조인 |
| `playlists` | owner_id → members.id | 수신·개인 기능 삭제 | 회원 소유 기록 및 관련 조인 |
| `policy_acceptances` | member_id → members.id | 자격·개인 설정 삭제 | 프로필·개인 식별자·세션·인증과 계정 설정 |
| `post_media` | media_id → media_objects.id, post_id → posts.id | 콘텐츠 정리 | 내용 제거 및 조인 삭제 또는 원본 참조 대사 |
| `post_photo_origins` | media_id → media_objects.id, post_id → posts.id | 콘텐츠 정리 | 내용 제거 및 조인 삭제 또는 원본 참조 대사 |
| `post_tags` | post_id → posts.id, tag_id → tags.id | 콘텐츠 정리 | 내용 제거 및 조인 삭제 또는 원본 참조 대사 |
| `posts` | author_id → members.id, author_id → official_identities.member_id, displayed_identity_id → official_identities.id, quote_album_id → content_items.id, quote_post_id → posts.id | 콘텐츠 정리 | 일반 게시물 본문·해시 제거. 공용 공식 콘텐츠는 별도 검토 |
| `push_attempts` | installation_id → push_installations.id, notification_id → notifications.id | 수신·개인 기능 삭제 | 회원 소유 기록 및 관련 조인 |
| `push_installations` | member_id → members.id, session_id → member_sessions.id | 수신·개인 기능 삭제 | 회원 소유 기록 및 관련 조인 |
| `rate_limits` | 직접 FK 없음 | 서비스 공용 | 회원 원문을 저장하지 않는 공용 분류·집계·제어 |
| `reactions` | comment_id → comments.id, member_id → members.id, post_id → posts.id | 수신·개인 기능 삭제 | 회원 소유 기록 및 관련 조인 |
| `recent_albums` | album_id → content_items.id, owner_id → members.id | 수신·개인 기능 삭제 | 회원 소유 기록 및 관련 조인 |
| `reward_operator_scopes` | grant_id → content_operator_grants.id | 공식 소유권 검토 | 발행권과 공개를 즉시 철회하고 이전 또는 보존 결정을 기다림 |
| `role_grants` | approved_by → members.id, granted_by → members.id, member_id → members.id | 공식 소유권 검토 | 발행권과 공개를 즉시 철회하고 이전 또는 보존 결정을 기다림 |
| `scheduled_jobs` | 직접 FK 없음 | 최소 기록 제한 | 상태 이력과 조정 최소 ID. 운영 보존 기간 확정 필요 |
| `schema_migrations` | 직접 FK 없음 | 서비스 공용 | 회원 원문을 저장하지 않는 공용 분류·집계·제어 |
| `search_documents` | 직접 FK 없음 | 콘텐츠 정리 | 회원·일반 게시물 원문 색인 행 삭제 |
| `search_fts` | FTS 파생 | 콘텐츠 정리 | 내용 제거 및 조인 삭제 또는 원본 참조 대사 |
| `staff_challenges` | grant_id → role_grants.id, member_id → members.id | 자격·개인 설정 삭제 | 프로필·개인 식별자·세션·인증과 계정 설정 |
| `staff_credentials` | member_id → members.id | 자격·개인 설정 삭제 | 프로필·개인 식별자·세션·인증과 계정 설정 |
| `stamp_items` | set_id → stamp_sets.id, media_id → media_objects.id | 서비스 공용 | 회원 원문을 저장하지 않는 공용 분류·집계·제어 |
| `stamp_sets` | 직접 FK 없음 | 서비스 공용 | 회원 원문을 저장하지 않는 공용 분류·집계·제어 |
| `support_tickets` | assignee_id → members.id, member_id → members.id | 수신·개인 기능 삭제 | 회원 소유 기록 및 관련 조인 |
| `tag_discovery_snapshot` | 직접 FK 없음 | 서비스 공용 | 회원 원문을 저장하지 않는 공용 분류·집계·제어 |
| `tags` | 직접 FK 없음 | 서비스 공용 | 회원 원문을 저장하지 않는 공용 분류·집계·제어 |
| `terms_acceptances` | member_id → members.id | 자격·개인 설정 삭제 | 프로필·개인 식별자·세션·인증과 계정 설정 |
| `usage_windows` | 직접 FK 없음 | 서비스 공용 | 회원 원문을 저장하지 않는 공용 분류·집계·제어 |

## DEV-14 운영자 테이블

| 테이블 | 확인된 FK와 식별 | 계정 삭제 처리 | 보호 데이터와 보존 |
|---|---|---|---|
| `staff_scopes` | grant_id → role_grants.id | 역할 철회 | 업무 범위만 유지 |
| `staff_registration_slots` | grant_id → role_grants.id, member_id → members.id | 즉시 삭제 | 등록 코드 해시만 보유 |
| `staff_sessions` | credential_id → staff_credentials.id, grant_id → role_grants.id, member_id → members.id | 즉시 철회 후 삭제 | 세션 해시와 수명 |
| `staff_action_proofs` | session_id → staff_sessions.id | 세션 삭제 시 연쇄 삭제 | 증명 해시와 작업 목적 해시 |
| `staff_role_requests` | requested_by/reviewed_by/target_id → members.id | 역할 철회 | 내부 ID, 상태·범위와 심사 이력 |
| `staff_audit` | actor_id → members.id | 최소 기록 제한 | 감사 원문과 인증정보는 저장하지 않음 |
| `staff_report_cases` | report_id → community_reports.id, assignee_id → members.id | 신고 설명 정리 후 최소 업무 상태 | 담당 및 조치 분류 |
| `staff_support_actions` | ticket_id → support_tickets.id, actor_id → members.id, notice_id → personal_notices.id | 문의 삭제 시 연쇄 삭제 | 내부 메모·회신 링크 |
| `staff_sanctions` | member_id/actor_id → members.id, report_id → community_reports.id | 최소 기록 제한 | 제재 상태·기간·사유 코드 |
| `staff_rights_decisions` | actor_id → members.id | 공식 소유권 검토 | 증거 참조만 유지 |
| `staff_recovery_cases` | requested_by/reviewed_by → members.id | 최소 기록 제한 | 대상·독립 심사 결과 |
| `staff_backup_manifests` | recorded_by → members.id | 최소 기록 제한 | 백업 SHA·검증 및 시각 |
| `staff_service_notices` | issuer_id → members.id | 서비스·발행 범위에 따라 유지 | 전문은 공지 전용 범위 |
| `staff_limits` | 직접 FK 없음 | 서비스 공용 | 사용자 데이터 미포함 |
| staff_editorial_reviews | opened_by/reviewed_by → members.id | 최소 기록 제한 | 합성 링크와 수정 이력의 내부 ID·상태 |


## DEV-15 재차단

복원 시 계정 삭제, 세션·직원 자격·발행 역할 철회, 정지, 콘텐츠 및 미디어 삭제를 최신 저널로 적용한다. 접수 식별키 만료 정리와 삭제 작업 상태, 재차단 근거는 서로 구분한다. [재난 복구](DISASTER_RECOVERY_GUIDE.md)
