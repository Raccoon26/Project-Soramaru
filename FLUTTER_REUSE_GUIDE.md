# Flutter 공용 코드 재사용 가이드

기준 저장소는 `Raccoon26/Project-Soramaru`다. 코드 통합 PR #19와 정상 병합 후의 `main` CI를 확인하고 `git rev-parse origin/main`으로 대상 커밋을 고정한다. 최종 SHA와 검증 결과는 병합 후 인수 기록에 남긴다. 이 가이드에서는 소스 경계와 재검증 범위를 설명한다. [DEV-17 PR](https://github.com/Raccoon26/Project-Soramaru/pull/19)

## 모듈과 이식 범위

| 범위 | 재사용 분류 | 소스와 주요 경계 |
|---|---|---|
| 앱 엔트리·상태·화면 이동 | 설정 변경 | [main.dart](apps/mobile/lib/main.dart), [NavigationApp·NavigationController](apps/mobile/lib/navigation/navigation_app.dart), [Screen·Destination](apps/mobile/lib/navigation/destinations.dart), [DeepLinks](apps/mobile/lib/navigation/deep_links.dart). Riverpod과 GoRouter의 독립 탭 스택, 복원 범위와 보호 링크 회복을 가져온다. 화면 목록, 링크 허용 목록, 앱의 로그인 진입과 배포 엔트리는 프로젝트별로 정의한다. |
| 디자인·접근성·일본어 | 설정 변경 | [design.dart](apps/mobile/lib/ui/design.dart), [controls.dart](apps/mobile/lib/ui/controls.dart), [ja.dart](apps/mobile/lib/navigation/ja.dart). 토큰·컴포넌트와 안정적인 접근성 식별자 패턴을 사용한다. 색상, 이름, 문구와 그래픽을 교체하고 긴 문자열·글꼴 확대·색상 대비·스크린리더를 새 도메인에서 검증한다. |
| HTTP 전송 및 오류 | 거의 그대로 | [ApiClient·ApiScope·ApiTransport·IoApiTransport·TransferCancel](apps/mobile/lib/network/api_client.dart), [api_notice.dart](apps/mobile/lib/network/api_notice.dart). 연결 재사용, 제한된 본문, 취소·타임아웃 구조를 가져온다. 인증 헤더 발급, 경로, 응답 스키마, TLS 신뢰 및 재시도 정책을 새 서비스로 검증한다. |
| 가입·로그인·권리·세션 | 도메인 분리 | [MembershipController·OSVault](apps/mobile/lib/membership/controller.dart), [MembershipGateway](apps/mobile/lib/membership/gateway.dart), [회원 화면](apps/mobile/lib/membership/screens.dart), [Firebase 검증](services/api/src/firebase.ts), [회원 API](services/api/src/membership-api.ts). 토큰 갱신, 서버 세션 확인·철회, 보안 저장과 계정 격리 패턴을 사용한다. 회원 약관·단계·ID 및 운영 Firebase 프로젝트를 새로 구성한다. |
| Drift와 암호화 저장 | 설정 변경 | [DraftDatabase·DraftRepository·OsDraftKeys](apps/mobile/lib/community/drafts.dart), [OfflineStorage·SecureOfflineKeys](apps/mobile/lib/audio/offline_storage.dart). Drift, flutter_secure_storage, cryptography를 쓴다. DB 이름·경로·계정 네임스페이스, 키 식별과 마이그레이션·삭제 정책을 새 앱 경계에 맞춘다. |
| 게시판·글·댓글·반응 | 도메인 분리 | [ForumList·ForumObject](apps/mobile/lib/community/forum.dart), [ForumComposer](apps/mobile/lib/community/composer.dart), [CommentBoard](apps/mobile/lib/community/comments.dart), [ReactionButton](apps/mobile/lib/community/reactions.dart), [Worker 커뮤니티 API](services/api/src/community-api.ts). 권한, 정렬·페이지네이션, 신고·차단과 삭제 효과의 API 계약을 먼저 정한다. |
| 검색·즐겨찾기·컬렉션 | 도메인 분리 | [DiscoveryPage·SearchPage·FavoriteList](apps/mobile/lib/community/discovery.dart), [FolderList·FolderContents](apps/mobile/lib/community/collections.dart), [검색 인덱스](services/api/src/search-index.ts). 새 엔터티와 태그 분류·검색 권리·페이지 토큰을 추가한다. |
| 사진·갤러리·프로필 | 설정 변경과 추가 기기 검증 | [PhotoSelection](apps/mobile/lib/photos/selection.dart), [PhotoJobs](apps/mobile/lib/photos/photo_jobs.dart), [변환](apps/mobile/lib/photos/processing.dart), [PhotoMemory·RemotePhoto](apps/mobile/lib/photos/photo_view.dart), [AvatarPicker](apps/mobile/lib/photos/avatar.dart), [GalleryPage](apps/mobile/lib/photos/gallery.dart), [Worker 검사](services/api/src/photo-format.ts). image_picker, image, 스케일·EXIF 제거·업로드 검역을 함께 사용한다. HEIC/HEIF, 색 프로필·회전, 여러 장, OS 제한 접근을 새 앱의 실제 기기에서 별도 확인한다. |
| 알림·지원·계정 삭제 | 도메인 분리 | [NotificationInbox](apps/mobile/lib/member_services/inbox.dart), [설정·지원·삭제 화면](apps/mobile/lib/member_services/settings.dart), [푸시](apps/mobile/lib/member_services/push.dart), [계정 삭제](services/api/src/account-deletion.ts), [서버 알림](services/api/src/notifications.ts). 알림 권리와 철회, 원격 푸시 자격, 지원 주소, 삭제 후 복원·재로그인 정책을 새로 검증한다. |
| 음성 재생·재생 목록 | 도메인 분리 | [AudioPlayback](apps/mobile/lib/audio/playback.dart), [AudioMiniPlayer·AudioPlayerPage](apps/mobile/lib/audio/screens.dart), [플레이리스트](apps/mobile/lib/audio/playlist_screens.dart). just_audio, audio_service, audio_session을 사용한다. 미디어 식별자, 스트림 인증, 백그라운드와 인터럽트 정책을 새 서비스에 맞춘다. |
| 오프라인 미디어 | 도메인 분리와 추가 기기 검증 | [다운로드](apps/mobile/lib/audio/downloads.dart), [서명 권리](apps/mobile/lib/audio/offline_rights.dart), [로컬 프록시](apps/mobile/lib/audio/offline_proxy.dart), [저장](apps/mobile/lib/audio/offline_storage.dart), [서버 권리](services/api/src/offline-rights.ts). Ed25519, AES-256-GCM 청크, 다운로드 재개, 계정별 격리와 이어듣기를 같이 검증한다. 완전 오프라인 상태의 권리 만료는 마지막에 받은 서명 권리의 유효기간에 의존한다. |
| 네이티브 녹음·변환·오디오 | 설정 변경과 추가 기기 검증 | [iOS StudioAudio·AppDelegate.convertHeif](apps/mobile/ios/Runner/AppDelegate.swift), [iOS Info.plist](apps/mobile/ios/Runner/Info.plist), [Android 채널](apps/mobile/android/app/src/main/kotlin/dev/soramaru/bootstrap/MainActivity.kt), [Android StudioAudio](apps/mobile/android/app/src/main/kotlin/dev/soramaru/bootstrap/StudioAudio.kt), [Android Manifest](apps/mobile/android/app/src/main/AndroidManifest.xml). 채널명·권한 문구, AAC 96/128 계측, AVAudioSession 및 Android Media3, 미디어 서비스 등록을 검증한다. |
| Worker·D1/R2·관리자 | 도메인 분리 | [Worker 진입](services/api/src/index.ts), [D1/R2 플랫폼](services/api/src/platform.ts), [미디어 저장](services/api/src/media.ts), [관리자 웹](apps/admin/src/app.tsx), [관리자 API Client](apps/admin/src/client.ts), [역할 승인](services/api/src/official-authorization.ts). 독립 관리자 WebAuthn과 회원 권한 분리를 유지한다. 새 리소스·원점·RP ID와 신고/회원 운영 절차는 별도 승인한다. |
| 비용·백업·복구 | 설정 변경 | [비용 게이트](services/api/src/cost.ts), [비용 모델](tools/model-cost.mjs), [백업 검증](tools/local-backup.mjs), [암호화 청크 백업](tools/chunk-backup.mjs), [미디어 백업](tools/media-backup.mjs). 새 저장소·전송량 모델, 키 관리, 삭제·숨김 저널 재적용과 운영 한도를 검증한다. |
| 팬클럽 기능과 원본 자료 | Project-Soramaru 전용 | [회원 혜택](apps/mobile/lib/membership/rewards.dart), [공식 발행](apps/mobile/lib/studio/screens.dart)과 브랜드·카드·팬 전용 정책. 일반 앱에 필요한 부분은 인터페이스를 검토하고 도메인 규칙을 새로 정의한다. |

화면은 데이터 게이트웨이를 거쳐 `ApiClient`에 연결된다. 서버가 세션·콘텐츠 권리를 확인하며 Drift와 보안 저장은 로컬 계정별 상태만 갖는다. 오디오 서비스·네이티브 미디어 채널은 플레이어와 녹음 화면에서만 사용한다.

## 성능 코드와 시험

- [플레이어 화면](apps/mobile/lib/audio/screens.dart)의 `ValueListenableBuilder<AudioProgress>`는 위치·버퍼 갱신을 타임라인과 미니 플레이어 진행 막대에 한정한다. [재생 상태](apps/mobile/lib/audio/playback.dart)의 현재 권리 재검사는 유지한다. [회귀 시험](apps/mobile/test/audio_catalog_test.dart)
- [피드](apps/mobile/lib/community/forum.dart)는 복귀 시 기존 내용을 유지한 채 권한을 확인한다. 인증·미확인 알림의 진행 중 요청 병합, `IoApiTransport`와 개발 음원 클라이언트의 연결 재사용, [별도 Isolate의 사진 처리](apps/mobile/lib/photos/processing.dart)를 적용한다. 플랫폼별 위젯 빌드 수와 응답 시간을 동일 환경에서 비교한다. [계측 문서](APP_PERFORMANCE_OPTIMIZATION_REPORT.md)
- [Flutter 테스트 디렉터리](apps/mobile/test), [합성 서버 실연결 절차](FIREBASE_EMULATOR_GUIDE.md), [iOS 네이티브 시험](apps/mobile/ios/RunnerTests/RunnerTests.swift), [iPhone UI 시험](apps/mobile/ios/RunnerUITests/MemberProfileUITests.swift), [UI 러너](tools/run-ios-profile-ui.py), [GitHub Actions](.github/workflows/ci.yml)의 구조를 사용한다. 고정 합성 값, 접근성 식별자, Golden 글꼴 및 픽셀 조건, 네이티브 서명과 링크는 새 앱에 맞춰 바꾼다. Flutter 위젯·실연결, 플랫폼 빌드, 실제 기기의 입력·권한·잠금·음원 제어를 각각 기록한다.
- [개발 규칙](AGENTS.md)의 영향 기반 시험 재사용, 사진 증거 확인, 실패 원인 수정, 다음 시험 하나의 체크포인트 및 선택적 정리 정책을 적용한다. SDK와 Flutter·Gradle·SPM·npm 캐시를 사용하고 합성 DB·브라우저 데이터와 증거를 서로 다른 경로에 둔다.

## 새 프로젝트에 적용하는 순서

1. 권한이 있는 소스만 새 앱에서 가져온다. `pubspec.yaml`, `pubspec.lock`, `package-lock.json`과 iOS SPM 잠금 파일의 버전·라이선스를 검토한 뒤 이름과 앱 엔트리를 설정한다.
2. Android [build.gradle.kts](apps/mobile/android/app/build.gradle.kts)의 `namespace`와 `applicationId`, Kotlin 패키지·매니페스트와 App Links를 변경한다. iOS [Xcode 프로젝트](apps/mobile/ios/Runner.xcodeproj/project.pbxproj)의 앱·시험 번들 ID, 개발/릴리스 서명·entitlement와 Universal Links를 새 앱용으로 발급한다. 로컬 서명 파일과 시험 기기 식별자는 해당 작업 환경에서만 보관한다.
3. 승인된 새로운 Firebase 프로젝트, API 주소 및 허용 원점을 구성한다. 실제 운영 설정 전에는 새 프로젝트용 Emulator와 합성 데이터로 회원·관리자 경계를 시험한다. [Profile 개발 모드](apps/mobile/lib/membership/preview_mode.dart)의 합성 서버 핀을 배포 앱에 적용하지 않는다. 현 저장소 Release의 엔트리는 운영 설정을 기다리는 기본 화면이다.
4. 앱과 환경별 DB 위치, Keychain 서비스·접근 그룹, Keystore 별칭, 계정별 키 네임스페이스를 분리한다. 이전 앱 데이터·운영 키를 이전하지 않는다. 이전·로그아웃·철회·삭제·백업 복원 뒤의 교차 계정 격리를 자동 및 실기기 시험으로 검사한다.
5. 프로젝트 디자인 토큰, 로고·권리 문구, 탐색 모델·번역, 접근성 식별자를 새 서비스에 맞추고 Golden과 실기기 회귀를 승인한다. 플랫폼별 최소 OS, Android API와 16KB 페이지 정렬, iOS Privacy Manifest·권한 문구를 확인한다.

공개 Git 이력의 표시와 소스 재사용 권한은 별도로 확인한다. 현재 체크아웃에는 저장소 루트의 `LICENSE` 파일이 없다. 코드 이용 범위를 권리자와 확인하고 Flutter/Dart, Firebase, 이미지·오디오·암호 라이브러리 및 패키지의 버전별 라이선스·고지 요건은 잠금 파일과 배포 패키지에서 확인한다. 사용자 데이터, 실제·합성 서명 자격, 운영 Firebase, 서버 비밀, 기기 식별자와 암호화 키는 옮기지 않는다. 팬클럽 명칭·디자인, 아티스트 이름·초상·공식 음성, 로고·스탬프, 보호 원본 이미지 53개와 영상 1개는 제외한다. [권리 상태](RIGHTS_STATUS.md)

현재 잠금 버전과 로컬 패키지의 고지를 대조했다. Riverpod·Drift·image·audio_service·audio_session은 MIT, GoRouter·FlutterFire Core/Messaging·flutter_secure_storage는 BSD-3-Clause, cryptography·just_audio·image_picker는 Apache-2.0이다. material_ui의 현 잠금 버전에는 Flutter의 BSD 계열 고지가 포함된다. 새 버전, 전이 의존성, Firebase 네이티브 SDK, 오디오·그래픽 합성 휘처는 별도로 확인한다.

## 星空ひろば 적용 범위

Flutter 탭과 독립 탐색을 앱 뼈대로 삼고 회원 인증·세션, 일반 커뮤니티 게시판·사진 첨부·댓글·좋아요·검색·신고·차단을 새 접근 정책에 매핑한다. 갤러리는 천체·장비·촬영 조건 같은 새 분류를 추가하고 일반 사진의 EXIF/GPS 제거와 권리 확인을 유지한다. 알림함과 관리자 운영 화면에는 새 알림 유형, 담당자 권한과 신고 교정 흐름을 적용한다. Cloudflare Workers·D1/R2, 비용 게이트와 암호화 백업은 새 파일 크기·보존·요청 모델에서 검증한다. 천문 이벤트와 광고 시스템은 별도 구현 및 권리·개인정보·비용 검토 대상이다.

[현재 기기 검증 범위](DEV17_DEVICE_TEST_MATRIX.md) · [남은 출시 조건](RELEASE_CHECKLIST.md) · [연속 작업 기록](DEV17_RESUME_CHECKPOINT.md)
