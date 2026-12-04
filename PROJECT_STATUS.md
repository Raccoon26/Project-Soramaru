# 프로젝트 상태

**2026-11-24(JST) · DEV-00 COMPLETE.** PR #1을 `main`에 병합했고 로컬 `main`을 갱신했다.

| 영역 | 결과 |
|---|---|
| Flutter | 일본어 최소 프리뷰, Android·iOS 프로젝트. Windows에서 Dart 포맷, 분석, 위젯 테스트 1건, ARM64 디버그 APK 빌드와 서명을 재확인했다. |
| API | TypeScript Workers 로컬 상태 경로, 공용 타입, Lint·타입 검사·번들 및 workerd 스모크를 포함한 테스트 3건 재통과. |
| 참조 | 스크린샷 53장과 영상 1개 분석. 원본 54건의 SHA-256이 최초 기록과 일치한다. |
| 공개 이력 감사 | 병합 전 원격이 광고한 브랜치·태그·PR 참조에서 도달하는 4개 커밋(임시 PR 병합 커밋 포함), 104개 고유 Git blob을 검사했다. 개인정보 값·인증 정보·보호된 참조 자료가 탐지되지 않았으며 바이너리는 Flutter 기본 이미지와 일치했다. |
| 구조·정책 | DEV-00~17 의존성, 125개 요구사항 ID와 필수 문서 19개. |
| GitHub | 사용자가 소스 저장소를 Public으로 전환하고 Allow auto-merge를 활성화했다. [PR #1](https://github.com/Raccoon26/Project-Soramaru/pull/1)의 검증 대상은 `57ffe10`, `main` 병합 커밋은 `0f5777b`다. [CI 두 작업](https://github.com/Raccoon26/Project-Soramaru/actions/runs/45394581354)이 모두 통과했고 병합 시점에 필수 리뷰나 활성 브랜치 보호 규칙은 없었다. |

## 남은 검증과 승인

- Windows에서 iOS 빌드와 실기기 실행은 미검증이다. Mac/Xcode 시뮬레이터·무서명 빌드·실기기 설치와 이후 APNs·음성·백그라운드 동작은 [출시 점검](RELEASE_CHECKLIST.md)을 따른다.
- Android 실제 기기의 성능·배터리 및 릴리스 서명은 DEV-16/17에서 확인한다.
- 정식 명칭·초상·콘텐츠의 사용 허락과 실제 운영 계정 인수는 [권리 상태](RIGHTS_STATUS.md)의 대기 항목이다. `references/`와 로컬 파생물은 계속 Git에서 제외한다.
- DEV-00 운영 리소스, 도메인, 유료 계약, 서비스 배포는 생성된 내역이 없다. R2 운영 활성화는 청구 조건 확인과 승인 후 결정한다. Public GitHub Actions는 표준 호스티드 러너를 사용하며 워크플로에 배포 권한이나 아티팩트 업로드 단계가 없다.

## DEV-01 디자인 시스템

DEV-01 **COMPLETE**. DEV-00 최종 main 위에서 토큰·공통 컴포넌트·대표 프리뷰 10개를 구현했으며 [PR #3](https://github.com/Raccoon26/Project-Soramaru/pull/3)으로 병합했다. DEV-01 최종 main은 eb1bd5e다. 검증 결과는 [테스트 보고](TEST_REPORT.md), UX 결정은 [디자인 시스템](DESIGN_SYSTEM.md)에 있다.

## DEV-02 모바일 내비게이션

DEV-02 **COMPLETE**. [PR #4](https://github.com/Raccoon26/Project-Soramaru/pull/4)를 병합한 최종 main은 `87bbf0c`이며 [CI가 통과했다](https://github.com/Raccoon26/Project-Soramaru/actions/runs/45416715923).

| 영역 | 결과 |
|---|---|
| 모바일 화면 | 58개 화면 경로와 루트 리다이렉트 1개. 하단 5개 Navigator, 전체 화면 닫기, 작성 보존, 알림 8종 복귀, 일본어 문구·JST 표시. |
| 세션과 링크 | 합성 세션·역할, 계정 전환 시 초기화, 수명 범위를 나눈 복원, 허용 목록 기반 링크 9종. 서버 권한과 푸시 및 운영 OS 연결은 예정 단계에서 검증한다. |
| Windows 자동 테스트 | 기존 29건과 신규 45건을 포함한 Flutter 74건, API 3건. 운영체제별 Golden 기준은 유지한다. 상세 범위는 [테스트 보고](TEST_REPORT.md)에 기록했다. |
| 자료·비용 | 원본 54개는 로컬에서 보호한다. 실제 운영 인프라·도메인·자동 과금 설정을 생성하지 않았으며 추가 서버 운영비는 0엔이다. |
| 인수인계 | [라우트·복원 계약](NAVIGATION_GUIDE.md), [DEV-02 PR 및 검사](https://github.com/Raccoon26/Project-Soramaru/pulls?q=is%3Apr+head%3Adev%2Fdev-02-navigation), [main CI](https://github.com/Raccoon26/Project-Soramaru/actions/workflows/ci.yml?query=branch%3Amain). |

실제 iOS 빌드·제스처, VoiceOver·TalkBack, 실제 기기 프레임 시간·메모리·배터리는 [출시 점검](RELEASE_CHECKLIST.md)에 둔다.

## DEV-03 서버 기반

DEV-02 **COMPLETE**의 [PR #4 병합](https://github.com/Raccoon26/Project-Soramaru/pull/4)과 `main` 커밋 `87bbf0c`에서 시작했다.

| 영역 | 결과 |
|---|---|
| 실행 환경 | Vite/workerd Local 및 독립 Miniflare Test에서 D1과 비공개·격리 R2를 사용한다. Staging·Production은 비활성 템플릿이다. |
| 데이터 | SQL 4개와 35개 테이블(마이그레이션 장부 포함), 기존 요구사항에서 후속으로 계획한 20개 테이블. 버전·SHA 검증과 테스트 복원. |
| 비용·보안 | 공유 원자적 비용 승인, 12개 플래그와 필수 예산 여유, D1 레이트, 직접 미디어 지표 신선도 검사, 파일 예약·대사·작업 임대. |
| 모바일 | 공통 API 클라이언트와 일본어 상태 안내. 개발용 설정을 지정한 경우 사용자가 직접 연결을 확인한다. |
| 검증·인수 | [테스트 보고](TEST_REPORT.md) · [서버 안내](BACKEND_GUIDE.md) · [DEV-03 PR 및 CI](https://github.com/Raccoon26/Project-Soramaru/pulls?q=is%3Apr+head%3Adev%2Fdev-03-backend-infrastructure) · [main CI](https://github.com/Raccoon26/Project-Soramaru/actions/workflows/ci.yml?query=branch%3Amain) |

운영 리소스 생성과 배포 없이 추가 서버 비용 0엔을 유지했다. 운영 인증·실제 미디어·푸시·계정 삭제 처리, Cloudflare 운영 CPU와 청구량, iOS·Android 실기기 확인은 후속 단계에 둔다.

## DEV-04 회원 인증

DEV-03 **COMPLETE**는 [PR #5](https://github.com/Raccoon26/Project-Soramaru/pull/5)의 병합 커밋 `c188dd0`과 [최종 main CI](https://github.com/Raccoon26/Project-Soramaru/actions/runs/45603491827)에서 확인한다.

이메일·비밀번호, 이메일 확인·비밀번호 재설정, 최신 정책 동의, 프로필과 기기 세션을 실제 Firebase Auth Emulator·workerd·D1에 연결했다. 기존 v1~4 SQL을 유지하고 v5~6으로 확장했다. 운영용 서명 검증기는 로컬 RSA 키로 검증하며 현재 기본 Worker와 릴리스 앱의 보호 기능은 닫혀 있다. [인증 가이드](AUTHENTICATION_GUIDE.md) · [DEV-04 PR 및 CI](https://github.com/Raccoon26/Project-Soramaru/pulls?q=is%3Apr+head%3Adev%2Fdev-04-membership-auth)

실제 운영 인증 이메일·Firebase 프로젝트·Cloudflare CPU와 청구량·iOS 빌드 및 실제 기기 보안 저장소는 후속 검증이다. 이번 서버 운영비 증분은 0엔이다.

## DEV-05 팬 게시판

DEV-04 **COMPLETE**는 [PR #6](https://github.com/Raccoon26/Project-Soramaru/pull/6), `bd61c288b8c9f616405530eb2fc7962517c8053f`와 [최종 CI](https://github.com/Raccoon26/Project-Soramaru/actions/runs/45613644911)에서 확인한다. DEV-05의 범위와 검증 결과는 [팬 게시판 가이드](FAN_COMMUNITY_GUIDE.md)와 [테스트 보고](TEST_REPORT.md)에 기록한다.


## DEV-06 사진과 공식 갤러리

DEV-05 **COMPLETE**는 [PR #7](https://github.com/Raccoon26/Project-Soramaru/pull/7)의 병합 커밋 `2c448e4fe8007d8f9f7b362d963dd4f255b446f1`로 확인했다.

DEV-06은 사진 선택·정제·암호화 초안, D1 예약·R2 검역·승인, 원자적 게시물 및 프로필 연결, 문맥 기반 회원 열람, 사진 뷰어, 로컬 합성 공식 앨범을 추가했다. D1 v8은 장부를 포함해 41개 테이블이다. [사진 업로드](MEDIA_UPLOAD_GUIDE.md) · [검증 기록](TEST_REPORT.md) · [DEV-06 PR와 검사](https://github.com/Raccoon26/Project-Soramaru/pulls?q=is%3Apr+head%3Adev%2Fdev-06-photo-gallery)

실기기 사진 권한·HEIC·색상·배터리, iOS 빌드와 Cloudflare 운영 CPU·공급자 청구는 출시 검증에 남아 있다. 운영 리소스와 실제 계정 추가 및 서버 운영비 증가 없이 로컬에서 개발했다. DEV-07은 별도 지시 후 시작한다.


## DEV-07 댓글과 반응

DEV-06 **COMPLETE**는 [PR #8](https://github.com/Raccoon26/Project-Soramaru/pull/8)의 main 병합 커밋 `3b43688db33dd4f7788077fa3752b511d65f8b20` 및 [최종 CI](https://github.com/Raccoon26/Project-Soramaru/actions/runs/45638088621)로 확인했다. DEV-07은 댓글·답글·반응과 사진·스탬프, 활동, 신고, 알림 이벤트를 추가한다. 현재 검증 범위는 [테스트 보고](TEST_REPORT.md), 공개 변경은 [DEV-07 PR](https://github.com/Raccoon26/Project-Soramaru/pulls?q=is%3Apr+head%3Adev%2Fdev-07-comments-reactions)에 기록한다.

## DEV-08 검색과 컬렉션

DEV-07 **COMPLETE**는 [PR #9](https://github.com/Raccoon26/Project-Soramaru/pull/9) 병합 커밋 `7eb9aa18a020f6dc53b15762f1124d56f5517abf`에서 확인했다. DEV-08의 병합과 최종 CI 증거는 [PR #10](https://github.com/Raccoon26/Project-Soramaru/pull/10)과 [main CI](https://github.com/Raccoon26/Project-Soramaru/actions?query=branch%3Amain)에서 확인한다. [검색](SEARCH_GUIDE.md) · [컬렉션](COLLECTION_GUIDE.md) · [테스트 보고](TEST_REPORT.md)

로컬 검증에서 API 55건, Flutter 164건, 별도 Firebase 및 Flutter 실연결 시험, D1 v11·R2, 일본어 검색 비교, Android 디버그 서명을 확인했다. 운영 D1 tokenizer·CPU·청구량과 실기기, iOS 빌드, 권리 승인은 출시 조건이다. 기존 공개 이력에서 보호된 원본이나 비밀 값이 발견되지 않았으며 원본 54개 해시가 일치했다.


## DEV-09 VOICE·RADIO

DEV-08 **COMPLETE**의 기준은 [PR #10](https://github.com/Raccoon26/Project-Soramaru/pull/10) 병합 커밋 `eff85c934ee417579e8d06828ea5a20d4eba5ada`다. DEV-09의 개발 브랜치는 `dev/dev-09-audio-playback`이다.

- D1 v12는 공식 음성 카탈로그·트랙·검색 문서를 추가한다. Worker가 회원·권리·공개 시각을 확인한 뒤 비공개 R2에서 단일 Range를 스트리밍한다.
- Flutter C03/C04/C05에 목록·상세와 공동 플레이어를 연결했다. 별도 재생 화면과 하단 미니를 공유하고 로컬 위치를 암호화한다.
- 로컬 실측과 미검증을 [테스트 보고](TEST_REPORT.md)에, 사용량과 발행 목표를 [음성 비용](AUDIO_COST_MODEL.md)에 기록한다. 외부 출시·권리·다운로드·실제 아티스트 발행은 해당 승인과 후속 DEV에 연결한다.
- 운영 서비스·계정·유료 리소스를 생성한 내역이 없고 서버 운영비 증분은 0엔이다. Android 실제 네이티브 재생 및 iOS 빌드는 출시 검증에 남는다. [DEV-09 PR와 병합](https://github.com/Raccoon26/Project-Soramaru/pulls?q=is%3Apr+head%3Adev%2Fdev-09-audio-playback) · [main CI](https://github.com/Raccoon26/Project-Soramaru/actions?query=branch%3Amain).


## DEV-10 다운로드와 플레이리스트

DEV-09 **COMPLETE**는 [PR #11](https://github.com/Raccoon26/Project-Soramaru/pull/11) 병합 커밋 `033c78d01bc1191672c553630d9d64366cf84cb0`과 [최종 CI](https://github.com/Raccoon26/Project-Soramaru/actions/runs/46151551728)로 확인했다. DEV-10 브랜치는 `dev/dev-10-downloads-playlists`다.

DEV-10에 보호 다운로드, 권리 임대, 암호화 로컬 저장·재생 및 플레이리스트를 연결했다. 운영 리소스는 추가하지 않았다. 로컬 검증 결과와 플랫폼별 남은 확인은 [시험 보고](TEST_REPORT.md)에, 병합 여부는 [DEV-10 PR](https://github.com/Raccoon26/Project-Soramaru/pulls?q=is%3Apr+head%3Adev%2Fdev-10-downloads-playlists)에 기록한다.

로컬 API 63건, Flutter 195건과 별도 실연결 2건, D1 v13 및 Drift v6, 암호화 복원과 ARM64 APK v2 서명을 확인했다. Android 에뮬레이터는 ADB에서 오프라인이었다. Android/iOS 네이티브 재생 및 실제 콘텐츠 권리와 운영 검증은 [출시 조건](RELEASE_CHECKLIST.md)에 남긴다. GitHub CI와 최종 합류 결과는 [main 실행 이력](https://github.com/Raccoon26/Project-Soramaru/actions?query=branch%3Amain)에서 확인한다.

## DEV-11 공식 발행

DEV-10 **COMPLETE**는 [PR #12](https://github.com/Raccoon26/Project-Soramaru/pull/12) 병합 커밋 `aaaab06a9e1edbee53c5f1268aea07e73c779e25`와 [main CI](https://github.com/Raccoon26/Project-Soramaru/actions/runs/46226231481)로 확인했다. DEV-11은 `dev/dev-11-official-publishing`에서 검증한다. 증거와 제한은 [시험 보고](TEST_REPORT.md)와 [PR 이력](https://github.com/Raccoon26/Project-Soramaru/pulls?q=is%3Apr+head%3Adev%2Fdev-11-official-publishing)을 따른다.

공식 권한·녹음 및 기기 변환·예약 발행을 기존 회원 앱에 연결했다. 로컬에서 D1 v14, Drift v7, API 64건, Flutter 211건과 실연결 3건, 원본 54개 해시를 확인했다. 운영 계정·권리 승인과 iOS 빌드, Android/iOS의 실제 마이크·기기 검증은 출시 조건에 기록한다. [아티스트 사용 안내](ARTIST_PUBLISHING_GUIDE.md) · [출시 조건](RELEASE_CHECKLIST.md)

## DEV-12 회원 혜택

DEV-11 **COMPLETE**는 [PR #13](https://github.com/Raccoon26/Project-Soramaru/pull/13), 병합 커밋 7d3e943a2243d9a9f702e19570301c46fff6938f 및 [main CI](https://github.com/Raccoon26/Project-Soramaru/actions/runs/46254489426)로 확인했다. DEV-12는 dev/dev-12-membership-benefits에서 검증한다. [검증 기록](TEST_REPORT.md)

회원증, 배지 및 메시지 카드와 공식 제작·예약 발급을 연결했다. 로컬에서 D1 v15(75개 논리 테이블), Drift v7, API 66건, Flutter 223건과 별도 실연결 4건, Firebase 통합, ARM64 디버그 APK v2 서명 및 원본 54개 해시를 확인했다. 운영 자원 및 추가 서버 비용은 0엔이다. Android/iOS 실기기, 운영 CPU·청구량 및 권리 승인은 출시 조건으로 남겨 둔다. [출시 조건](RELEASE_CHECKLIST.md)

병합 및 최종 CI 상태는 [DEV-12 PR](https://github.com/Raccoon26/Project-Soramaru/pulls?q=is%3Apr+head%3Adev%2Fdev-12-membership-benefits)과 [main 실행 이력](https://github.com/Raccoon26/Project-Soramaru/actions?query=branch%3Amain)에서 확인한다. DEV-13은 별도 요청 이후 시작한다.

## DEV-13 알림·지원·계정 삭제

DEV-12 **COMPLETE**는 [PR #14](https://github.com/Raccoon26/Project-Soramaru/pull/14)의 병합 커밋 `1b52ed6822618632eedc1508b31331c28f700dec`와 [main CI](https://github.com/Raccoon26/Project-Soramaru/actions/runs/46281728554)로 확인했다. DEV-13 브랜치는 `dev/dev-13-notifications-settings-deletion`이며 알림함, 지원 및 계정 삭제를 연결한다. [시험 보고](TEST_REPORT.md) · [DEV-13 PR](https://github.com/Raccoon26/Project-Soramaru/pulls?q=is%3Apr+head%3Adev%2Fdev-13-notifications-settings-deletion)

로컬에서 API 69건, Flutter 236건과 별도 실연결 5건, Firebase 통합 및 외부 삭제 웹 시험, D1 v17과 ARM64 APK v2 서명을 확인했다. 운영 리소스는 생성하지 않았고 서버 운영비 증분은 0엔이다. 실제 운영 FCM/APNs, 외부 HTTPS 주소, iOS 빌드와 양 플랫폼 실기기 검증은 출시 조건이다. DEV-14는 별도 요청 이후 시작한다. [출시 조건](RELEASE_CHECKLIST.md)

## DEV-14 운영자 웹

DEV-13 **COMPLETE**는 [PR #15](https://github.com/Raccoon26/Project-Soramaru/pull/15)의 병합 커밋 `756f6cc9bca2ad88bd0c41123cf05f7ac0ba2a89`와 [main CI](https://github.com/Raccoon26/Project-Soramaru/actions/runs/46434815027)에서 확인했다.

DEV-14는 `dev/dev-14-staff-admin-console`에서 진행한다. 합성 Firebase + WebAuthn, 제한된 관리자 API 및 React 화면, D1 v19와 기존 Drift v7, 회원 API의 권리·비용 제한, 격리 복원 절차를 연결했다. 운영 인프라와 결제 설정을 만들지 않아 추가 서버 운영비는 0엔이다. 일반 브라우저와 실제 보안 키·운영 공급자 검증의 범위는 [시험 보고](TEST_REPORT.md)에 구분한다. [운영자 안내](ADMIN_CONSOLE_GUIDE.md) · [출시 조건](RELEASE_CHECKLIST.md)


## DEV-15 비용·성능·복구

DEV-14 **COMPLETE**는 [PR #16](https://github.com/Raccoon26/Project-Soramaru/pull/16)과 최종 main `f2bbe02985cab5d41e75dd8c2d4f9324276e3691`, [main CI](https://github.com/Raccoon26/Project-Soramaru/actions/runs/46453713270)에서 확인했다. DEV-15 브랜치는 `dev/dev-15-performance-cost-recovery`다.

DEV-15는 D1 v20 보존 인덱스, 같은 세션의 동시 예약 최적화, 관리자 표본 집계, 공급자 대사 입력, 회원 상태 중복 요청 병합, 청크 암호화 및 제한 저널 복원을 연결한다. 실제 운영 리소스를 생성한 내역은 없고 추가 서버 운영비는 0엔이다. 로컬 API·저장소 84건, Flutter 237건과 로컬 실연결 5건, Chromium WebAuthn, 클린 ARM64 디버그 및 릴리스 APK를 검증했다. 집계 근거는 [부하 시험](LOAD_TEST_REPORT.md), [복구 시험](DISASTER_RECOVERY_TEST_REPORT.md)에 있다.

최종 CI와 병합 상태는 [DEV-15 PR](https://github.com/Raccoon26/Project-Soramaru/pulls?q=is%3Apr+head%3Adev%2Fdev-15-performance-cost-recovery)과 [main CI](https://github.com/Raccoon26/Project-Soramaru/actions?query=branch%3Amain)에서 확인한다. 공급자 CPU·실제 청구·운영 Time Travel·실기기 및 별도 운영의 승인 조건은 [출시 점검](RELEASE_CHECKLIST.md)에 남긴다.


## DEV-16 전체 감사와 출시 후보 준비

DEV-15 **COMPLETE**의 기준은 [PR #17](https://github.com/Raccoon26/Project-Soramaru/pull/17), main `7d878e9779ed24bf7dd17e5f8f3b40f908845017` 및 [최종 main CI](https://github.com/Raccoon26/Project-Soramaru/actions/runs/46661360159)다. DEV-16 전용 브랜치는 `dev/dev-16-final-integration-security-audit`다.

125개 요구사항을 [전수 감사](FINAL_REQUIREMENTS_AUDIT.md)에 연결했다. 발행 원장과 파생 가시성, 삭제 식별자 정리, 보류 삭제의 운영 권한, 복원 시 숨김 유지, Android Guava 의존성을 수정했다. D1 v20과 논리 테이블 98개를 유지한다. [오류 보고](BUG_FIX_REPORT.md) · [API 권한](API_AUTHORIZATION_MATRIX.md) · [통합 시험](FINAL_INTEGRATION_TEST_REPORT.md)

Windows에서 Flutter 번들, ARM64 디버그·릴리스 테스트 APK, AAB, APK v2 로컬 서명, API 36 및 16KB 배치를 확인했다. 승인된 운영 구성 없이 릴리스 보호 기능은 닫힌다. iOS는 설정 정적 검사만 수행했다. DEV-17 실기기·운영 공급자·권리 승인과 정식 서명은 출시 조건이다. [Mac 인계](DEV17_MAC_HANDOVER.md) · [기기 검증](DEV17_DEVICE_TEST_MATRIX.md) · [출시 차단](RELEASE_BLOCKERS.md)

Cloudflare/Firebase 운영 리소스, 결제 및 실제 배포는 활성화하지 않았다. 추가 서버 운영비는 0엔이다. DEV-16의 병합 여부와 CI는 [현재 PR 조회](https://github.com/Raccoon26/Project-Soramaru/pulls?q=is%3Apr+head%3Adev%2Fdev-16-final-integration-security-audit)에서 확인한다. DEV-17 시작은 별도 지시 후 진행한다.


## DEV-17 Mac 인수 및 플랫폼 검증

Mac 체크아웃 `cb05259`에서 `dev/dev-17-platform-release-validation`로 시작했다. iPhone 17e(iOS 27.2) Simulator와 Apple Development 자격을 확인했다. 실제 iPhone 13 Pro Max(iOS 27.3)는 Device Hub의 무선 페어링으로 연결했다. [출시 준비도](FINAL_RELEASE_READINESS_REPORT.md) · [빌드](RELEASE_BUILD_REPORT.md) · [실기기](IPHONE_REAL_DEVICE_TEST_REPORT.md)

체크포인트에서 Flutter 기본 시험 240건과 합성 서버 실연결 5건을 통과했다. Android Emulator에서 음성 재생 중 6초간 위젯 빌드 호출을 3,168회에서 84회로 줄였고 Debug APK에서도 재현했다. 이후 실제 iPhone Profile에서 XCTest 시작 응답성 5회 평균 0.862초, 탭 전환·피드·검색, 후면 카메라의 합성 사진 게시와 실제 마이크의 짧은 합성 톤 녹음을 확인했다. 이전 실기기 시험의 합성 로그인·프로필 저장·잠금 중 스트리밍 증거도 보존한다. [Profile 계측](APP_PERFORMANCE_OPTIMIZATION_REPORT.md) · [실기기 범위](IPHONE_REAL_DEVICE_TEST_REPORT.md)

검증한 앱과 SDK·의존성 캐시를 보존하고 설치 압축본, 패키징 사본과 완료된 합성 시험 슬롯을 정리했다. Mac 프로젝트는 최초 31.565 GB에서 최종 28.803 GB로 줄었다. [디스크 보고](DEV17_DISK_USAGE_REPORT.md)

중간 체크포인트는 DEV-17 전용 브랜치와 `main` 대상 Draft PR로 관리한다. iPhone 핵심 회귀와 최종 변경의 자동 검사 증거를 확보한 뒤 리뷰와 병합 조건을 확인한다. [체크포인트와 재개 절차](FINAL_RELEASE_READINESS_REPORT.md)

코드 통합 재개에서 Flutter 241건, 두 합성 계정의 실제 iPhone 프로필 격리, 5탭과 포그라운드 복귀를 확인했다. 사진 촬영은 기존 실제 기기 증거를 유지하고 카메라 오류 표시만 모의 시험으로 검증했다. 재사용 가이드는 현재 코드의 모듈 경계와 새 프로젝트에서 검증할 항목을 기록한다. 후속 30분 안정성·남은 iOS 실기기와 Android 실기기는 각 플랫폼 출시 전 범위에 유지한다. [검증 체크포인트](DEV17_RESUME_CHECKPOINT.md) · [Flutter 재사용](FLUTTER_REUSE_GUIDE.md)
