# 테스트 보고

## 2026-11-24 DEV-00

| 검사 | 결과 | 근거 |
|---|---|---|
| 원본 이미지 | 통과 | JPEG 51/PNG 2 이미지 검증/디코드 및 화면별 분석. SHA-256 동일 파일 0. 근접 이미지 같은 화면 유형 대조. |
| 원본 영상 | 통과 | FFprobe 305.535초, FFmpeg H.264/AAC 전체 디코드와 프레임 추출 1,528개, 표본 및 전환 검토. |
| 원본 SHA-256 | 통과 | 시작 시 기록한 54건의 파일명·바이트·해시와 작업 후 동일. |
| 민감 참조 검사 | 통과 | 화면·메타데이터에서 확인한 유형만 정리. 개발/테스트 데이터는 합성. |
| Flutter 분석·위젯 | 통과 | Flutter 3.50.1/Dart 3.14, analyzer 0건, 일본어 시작 테스트 1건. |
| Flutter 번들 | 통과 | `flutter build bundle --no-pub`, `apps/mobile/build/flutter_assets/`. |
| Android ARM64 | 통과 | JDK 21 / SDK·대상 36, `flutter build apk --debug --no-pub --target-platform android-arm64`. `aapt dump badging`에서 min 24, 패키지/일본어 표시 및 arm64-v8a 확인. `apksigner verify` 성공. |
| iOS | 미검증 | Windows 환경에서 Xcode 빌드 불가. Mac 시뮬레이터, unsigned 빌드 및 실제 기기 확인이 남음. |
| API 분석·빌드 | 통과 | Node 24.19.0에서 ESLint, TypeScript, Cloudflare Vite 패키징. |
| API 자동 테스트 | 통과 | 3건. GET JSON/헤더, 오류·메서드 계약, localhost 실제 workerd HTTP 응답. |
| 요구사항·문서·Git | 로컬 확인 | `npm run check:repo`로 IDs·화면/권리 참조·19개 문서·원본 제외 경로를 검사. 범위/화면 추적과 §0–17 대조. |
| 보안 | 로컬 확인 | 미디어·환경 파일 스테이징 검사, Gitleaks 및 npm audit, Git에 원본/원본 해시 파일·개인정보 미포함 확인. 후속 보안 구현 및 스토어 심사는 별도 검증. |
| GitHub Actions | PR 기준 | GitHub PR에 연결된 Checks에서 커밋별 결과를 확인. |
| 기기 성능·배터리 | 미검증 | 앱 프리뷰의 기본 분석/빌드만 검증. 기기 및 장시간 작업은 DEV-16/17에서 측정. |

윈도우의 프로젝트 도구·캐시·결과는 E:에 배치했다. 호스트에 설치돼 있던 Git·Node.js·Python·JDK는 실행에 사용했다. 설치 과정에서 Flutter의 최신 Material API로 갱신했으며 `cf build`의 워크스페이스 감지 문제는 같은 Cloudflare 플러그인을 쓰는 Vite 직접 빌드로 해결했다. 운영 계정·인증·미디어·푸시·배포는 이 테스트 범위 밖이다.

## 2026-11-24 공개 전환·PR #1 병합 재검증

- PR 헤드 `57ffe10`에서 `npm run check:repo`, `npm run lint`, `npm test`(3건), `npm run build:api`, actionlint, `npm audit --audit-level=moderate`를 통과했다. npm audit 보고는 0건이다.
- Flutter 잠금 파일, 포맷, 분석, 일문 위젯 테스트 1건, ARM64 디버그 빌드, APK 서명을 Windows에서 재검증했다.
- 공개 브랜치·태그·PR Git 참조에서 도달하는 4개 커밋, 고유 blob 104개와 원본 SHA-256 54건을 검사했다. Gitleaks와 개인정보 패턴 점검에서 미해결 항목은 0건이다. 19개 고유 바이너리 blob은 Flutter SDK 기본 이미지와 일치했다. GitHub Actions 아티팩트와 GitHub 릴리스는 각각 0건이었다.
- 두 원격 CI 작업은 [PR #1 검사](https://github.com/Raccoon26/Project-Soramaru/actions/runs/45394581354)에서 성공했다. 활성 `main` 적용 규칙 및 레거시 보호는 없었다. 검증한 헤드 SHA를 지정해 병합했고 `0f5777b`가 로컬과 원격 `main`에 포함되었음을 확인했다.

## DEV-01 디자인 시스템

- Flutter 3.50.1/Dart: format 및 analyze, 테스트 29건을 검증했다. 기존 DEV-00 일본어 시작 테스트 1건과 DEV-01 Golden 2건이 포함된다. Golden은 OFL 글꼴의 일본어 부분집합과 SDK 아이콘을 고정해 사용한다. Linux와 Windows 렌더를 실제 비교하니 배치와 크기는 같았고 글자·아이콘의 래스터화 차이가 있었다(4.76%, 5.59%). 각 환경에서 별도 기준을 픽셀 단위로 비교하며, 최초 Linux 진단은 합성 캡처 2장만 사용했다.
- 320/390/430/768 논리 px × 100/130/200%의 12조합에서 대표 프리뷰 10개(120개 렌더)를 확인했다. 별도로 가로 회전, 양쪽 안전 여백, 입력·키보드 인셋, 뒤로가기/모달, 안내 배너 아래 기존 데이터 유지, 알림 및 선택 semantics를 검사했다. 목표 대비는 본문 4.5:1, 필수 경계 3:1이다.
- 로컬 캡처를 기존 참조와 대조하고 누락된 테스트 아이콘 폰트, 진하게 표시된 기본 구분선과 회전·키보드 검증의 스크롤 타이밍을 수정했다. 캡처는 `.local/dev-01-preview/`에 저장되며 운영체제별 합성 Golden 각 2장만 Git에 포함한다.
- API lint, 타입 검사, workerd를 포함한 테스트 3건, API 번들, actionlint, npm audit(0건), 요구사항 및 Git 경로 검사 통과. 비교 기준과 제품 기능의 구현 일정은 추적표를 참조한다.
- Windows Flutter 번들과 ARM64 디버그 APK 빌드 및 `apksigner verify`를 통과했다. APK는 `apps/mobile/build/app/outputs/flutter-apk/app-debug.apk`다.
- Flutter 프리뷰는 네트워크·미디어 디코딩·상태 카탈로그의 지속 애니메이션 없이 동작하도록 구성했다. 피드/알림은 지연 생성, 그림은 고정 도형 및 분리된 페인트 경계를 사용한다. 실제 기기 프레임 시간·배터리·VoiceOver·TalkBack·iOS 빌드는 미측정 또는 미검증이다.
- DEV-00 문서의 4커밋/104 blob은 PR #1 병합 전 원격 감사 범위다. 6커밋/112 blob은 DEV-00 문서 PR #2 병합 후 원격 범위다. 둘 다 도달 가능한 브랜치·태그·PR 기준이고 동일 blob은 중복 집계하지 않았다. DEV-01에서 원본 54건의 SHA-256을 다시 비교했다.

## DEV-02 내비게이션 및 통합 검사

| 검사 | 결과와 근거 |
|---|---|
| Windows Flutter | 잠금 파일 재현, 포맷, 분석 통과. 기존 29건과 신규 45건을 포함한 기본 테스트 74건. DEV-01 Windows Golden 2건은 기존 이미지로 비교했다. Linux는 CI에서 기존 Linux Golden으로 검사한다. |
| 화면과 이동 | 5개 루트·탭별 스택·재선택·스크롤, 작성 텍스트·태그·사진과 확인 대화상자, 헤더·시스템 뒤로 및 바텀 시트, 회원증·사진·플레이어 전체 화면, 콘텐츠·프로필 대표 경로를 테스트했다. 알림 8종의 이동·복귀 및 미읽음 수 유지를 확인했다. |
| 복원과 일본어 | 탭 간 왕복, 백그라운드 복귀, 프로세스 재생성, 계정 변경·만료, 텍스트 복원 제외. 화면 제목·숫자·개수, JST 자정·시간·상대 시간 형식을 검증했다. |
| 접근성 및 레이아웃 | 320/390/430/768dp × 100/130/200%에서 DEV-02 6종(72회)과 DEV-01 10종(120회)을 확인했다. 회전, Safe Area, 키보드 인셋, iOS 전환 유형·제스처 허용 조건, 감소 모션은 위젯 테스트로 검사했다. |
| 링크와 세션 | 허용 유형 9개, 콜드/웜, 로그인 후 복귀, 만료·취소, 없는/삭제/권한 없는 대상, 외부 URL·중복 query·길이·인코딩·공식 경로 차단을 검사했다. |
| Flutter 번들과 Android | Flutter 번들, ARM64 디버그 APK, APK 서명 v2 검증 통과. 패키지 `dev.soramaru.bootstrap`, minSdk 24, targetSdk 36. 두 프리뷰 플래그를 모두 켠 ARM64 릴리스 APK도 빌드해 AOT 페이로드에서 합성 로그인·공식 화면·개발 딥링크의 대표 문자열이 빠지고 대기 화면 문자열이 들어 있음을 확인했다. 연결된 Android 기기가 없어 APK 실행은 미검증이다. |
| API 및 저장소 | ESLint·TypeScript 검사, API 테스트 3건, API 번들, actionlint, `check:repo` 통과. 기존 요구사항 125개, 참조 이미지 기록 53개, 문서 20개. |
| 공개 안전 검사 | 원본 54개 SHA-256 일치. 원격이 광고한 브랜치·태그·PR의 도달 이력과 로컬 이력에서 비밀·개인정보 패턴·보호된 참조 파일을 검사했다. npm audit 0건, Flutter 잠금 파일의 Pub 호스팅 패키지 35개 OSV 조회 0건. |
| CI와 보호 | [DEV-02 PR과 Checks](https://github.com/Raccoon26/Project-Soramaru/pulls?q=is%3Apr+head%3Adev%2Fdev-02-navigation)와 [main 실행 기록](https://github.com/Raccoon26/Project-Soramaru/actions/workflows/ci.yml?query=branch%3Amain)에서 원격 증거를 확인한다. |
| 기기 성능·플랫폼 | 피드·알림 지연 렌더와 탭별 지연 진입, 컨트롤러 해제, 세션 세대마다 리스너/라우터 폐기, 전환 중 중복 열기 억제를 코드와 회귀 테스트로 확인했다. 프레임 시간·메모리·배터리, iOS 빌드·실제 제스처, VoiceOver·TalkBack은 미측정 또는 미검증이다. |

회귀 검사에서 웜 링크의 로그인 대기 대상 만료 시 로그인 화면에 남는 문제와 알림 복귀 뒤 대상 탭에 상세가 남는 문제를 발견했다. 세션 전환 처리와 스택 기록 순서를 고쳤으며 동일 목적지가 이미 열린 경우도 테스트했다. 작성 캡처에서 테스트 글꼴에 없던 한자는 DEV-02 전용 OFL 부분집합에 추가했다. 기존 Golden 파일은 유지했다.

`apps/mobile`에서 `dart format --output=none --set-exit-if-changed lib test`, `flutter analyze --no-pub`, `flutter test --no-pub`, `flutter build bundle --no-pub`, `flutter build apk --debug --no-pub --target-platform android-arm64`를 실행한다. `flutter test --no-pub test/navigation_layout_test.dart --dart-define=CAPTURE_DEV02=true`는 585×1230 PNG 12장을 로컬 `.local/dev-02-preview/`에 쓴다. Windows 프로젝트 SDK·캐시·빌드·캡처는 E:를 사용한다. 실제 운영 리소스 생성과 배포 없이 확인했다. [OSV 일괄 조회](https://google.github.io/osv.dev/post-v1-querybatch/)

## DEV-03 로컬 서버 및 통합 검사

| 검사 | 결과와 근거 |
|---|---|
| DEV-00~02 회귀 | 변경 전 Flutter 74건, API 3건을 재현했다. Flutter Golden 기준 및 58경로·5탭·9종 링크를 유지했다. |
| HTTP 및 격리 | Vite/workerd는 빈 Test의 liveness 200·준비 503, 마이그레이션된 Local의 준비 200, 기본 서버의 합성 자격 401을 확인했다. Staging/Production 선택을 차단했다. |
| D1 | 로컬 바인딩에서 SQL 4버전, 35개 테이블. 초기 설치, v1→v4 업그레이드, 반복·경합 적용, 잘못된 SQL 롤백과 재시도 및 체크섬 드리프트를 검사했다. |
| 인덱스·데이터 | 실제 D1에서 피드·작성자·공개시간·댓글·알림·작업 인덱스 EXPLAIN, 읽기 메타, 동시 시각 커서·권한·FK·중복 반응·배지·상태 제약을 검증했다. |
| 비용·레이트 | 모든 비용 항목, UTC 일·월, 70/80/90/95/98%, 플래그, 지표 지연, 헤더 조작 및 동시 다중 요청을 비교했다. 독립 서비스 객체가 공유 로컬 D1에서 한도를 넘지 않았다. 비용 모형은 4 MAU와 9 패턴을 비교한다. |
| R2 및 작업 | 서로 다른 로컬 비공개·격리 버킷에서 용량 경합, 미승인/다른 회원 접근, Range, 해시, 부분 실패 복구와 고아 삭제를 검사했다. 작업 재시도·최대 횟수·임대 만료와 Outbox의 동시 중복 및 원자 롤백을 확인했다. |
| 백업 | AES-GCM·SHA-256, 별도 D1 복원, 스키마/데이터 비교, 손상·낡은 삭제 일지 거절 및 삭제 재적용. |
| 모바일 | DEV-03 API 테스트 8건 추가, 기존 74건 포함 Windows Flutter 82건. API 매핑·시간 제한·재시도·오래된 응답·개발 연결 화면을 검사했다. Flutter 포맷·분석·번들과 ARM64 디버그 APK·서명을 확인했다. 개발 플래그를 지정한 ARM64 릴리스의 매니페스트와 AOT에서 평문·개발 환경 격리도 확인했다. |
| API/저장소 | TypeScript, ESLint, 로컬 테스트 26건(기존 3건, 신규 23건), Vite 번들·check:repo·actionlint 및 잠금 의존성 점검. 공개 Git·스테이징과 원본 54개 SHA-256을 확인한다. |
| 실제 운영·기기 | Cloudflare 운영 CPU·청구량, iOS 빌드, Android/iOS 실기기 및 기기 성능은 미검증이다. 로컬 D1 메타와 모형은 공급자 청구를 직접 측정하지 않는다. |

기존 Miniflare v5가 v4 개별 저장 경로 옵션을 사용하지 않아 초기 Vite와 CLI가 서로 다른 DB를 읽었다. 공유 `v3` 경로를 사용하도록 수정하고 준비 검사를 CI에 추가했다. Node의 타입 제거 모드와 호환되는 TypeScript 문법으로 교정했다. Android 네트워크 XML 선언 앞 공백으로 디버그 패키징이 실패해 선언을 첫 줄로 옮겼다. 백업 복원에서 동일 장부를 서로 다른 SQL 공백으로 비교하던 문제를 공용 정의와 정규화로 수정했다. 파일 용량 검사는 회원별 집계 행을 써서 오래된 예약 전체를 읽지 않도록 조정했다.

재현은 [서버 가이드](BACKEND_GUIDE.md)와 `npm run lint && npm test`, `npm run db:migrate && npm run smoke:api && npm run build:api`, 모바일의 `flutter test --no-pub`를 사용한다. [DEV-03 PR 및 CI](https://github.com/Raccoon26/Project-Soramaru/pulls?q=is%3Apr+head%3Adev%2Fdev-03-backend-infrastructure)

## DEV-04 회원 인증과 세션

| 검사 | 결과와 근거 |
|---|---|
| DEV-00~03 회귀 | 변경 전 Flutter 82건·API 26건을 재현했다. Windows 최종 기본 실행은 Flutter 99건(신규 17), API 33건(신규 7)이다. 기존 Golden, 5탭, 화면 경로 58개, 링크 9종을 유지했다. |
| 실제 로컬 인증 | `npm run test:membership`가 공식 Firebase Auth Emulator와 workerd·D1에서 통과했다. 합성 이메일 가입·로그인·오류, OOB 발급·잘못된 코드·재사용, 동시 최초 가입, 정책·프로필 수정 충돌, 세션 갱신·기기 철회, 비밀번호 재설정 뒤 기존 세션 거부를 검증했다. Flutter Dart 게이트웨이도 같은 로컬 서비스를 호출해 가입에서 로그아웃까지 통과했다. |
| 인증 경계 | 로컬 RSA 서명, 서명 오류, unsigned, kid/키 회전, 프로젝트·시간·이메일 상태, 공급자 disabled/validSince, 회원 및 기기 소유권, 공식 권한과 관리자 추가 인증을 시험했다. 기본 빌드 진입에는 Emulator 바인딩이 없다. |
| D1/복구 | 실제 D1에서 빈 설치, v4 보존 업그레이드, 반복 실행·체크섬 및 실패 복구를 검증했다. 6개 마이그레이션과 장부 포함 38개 테이블이다. 합성 백업의 별도 복원·삭제 일지 재적용 시험도 통과했다. |
| 비용 | 동일 로컬 조회 12회의 D1 읽기 행은 1,276→391, 쓰기 행은 112→31이다. 쿼리별 집계 인덱스 변경 추정은 48→12다. 세션 최근 이용 기록은 조회 중 쓰지 않는다. 공유 승인과 철회는 D1을 통한다. 70·80·90·95·98% 가드 및 12개 기능 플래그를 유지했다. |
| 일본어 UI | 가입 레이아웃을 320·390·430·768dp × 100·130·200%에서 검사했다. 이메일 키보드·자동완성·인셋, 로그인 후 딥링크 복귀, 서버 재시도·로컬 자격 복원 및 해제를 확인했다. 합성 화면 PNG 5개는 무시된 `.local/dev-04-preview/`에 둔다. |
| 앱 빌드와 APK | Windows Flutter 번들과 ARM64 대상 디버그 APK를 생성했다. APK는 `apps/mobile/build/app/outputs/flutter-apk/app-debug.apk`이며 `apksigner verify`에서 v2 서명을 확인했다. 개발 플래그를 켜고 만든 ARM64 릴리스의 매니페스트는 평문·백업을 차단한다. 디버그에 있는 개발 인증·딥링크·코드·설치 표지의 다섯 대표 문자열이 릴리스 AOT에 없음을 확인했다. |
| 저장소·의존성 | TypeScript·ESLint·API 빌드, actionlint, 요구사항 125개와 문서 28개 검사 통과. 프로젝트 npm 잠금 파일은 취약점 보고 0건이며 Pub 호스팅 잠금 의존성 65개는 OSV 보고 0건이다. 별도 Firebase CLI 15.37.0의 npm 의존성 감사에는 중간 심각도 항목 14개가 있다. CLI는 테스트 및 loopback Auth 전용으로 두고 운영 패키지에는 포함하지 않는다. |
| 공개 범위 | 원본 54개의 SHA-256이 로컬 기록과 일치했다. 공개 Git의 브랜치·태그·PR 이력 및 DEV-04 후보의 보호 미디어·개인정보·시크릿 패턴을 검사했다. 기존 CI 이미지 두 개는 저장소의 독자 생성 Linux Golden과 해시가 같다. |
| 후속 확인 | Emulator의 OOB 저장소에서 코드의 시간 경과 만료를 재현할 수 없어 앱의 만료 응답 처리까지 확인했다. 실제 운영 프로젝트·이메일·Cloudflare CPU와 비용, iOS 설치, Android/iOS 실기기 보호 저장소와 접근성·배터리는 미검증이다. |

테스트에서 Workerd가 거부하는 Fetch redirect 옵션을 수정했다. 일반 프로필 쓰기와 세션 철회를 같은 제한으로 계산하던 문제는 철회 전용 제한으로 해결했다. Flutter 통합 시험의 HTTP 모의 응답을 전용 루프백 연결로 분리해 실제 Firebase와 D1을 사용하도록 교정했다. 철회 이력이 많을 때 활성 기기가 목록에서 사라지던 경계 사례를 고쳐 현재 기기와 나머지 활성 기기를 먼저 표시한다.

재현은 [에뮬레이터 가이드](FIREBASE_EMULATOR_GUIDE.md), [비용 통제](COST_CONTROL_GUIDE.md), [DEV-04 PR 및 CI](https://github.com/Raccoon26/Project-Soramaru/pulls?q=is%3Apr+head%3Adev%2Fdev-04-membership-auth)에서 확인한다.

## DEV-05 팬 게시판

| 검사 | 결과와 근거 |
|---|---|
| 기준 회귀 | 시작 시 DEV-04 Flutter 99건, API 33건을 재실행했다. 신규 Flutter 16건으로 전체 115건, 신규 API 5건으로 전체 38건이다. 기존 Golden, 5개 탭, 58개 화면 경로와 9종 링크를 유지했다. |
| 일본어 UI | 320·390·430·768dp × 100·130·200%에서 폼과 키보드 인셋을 점검했다. 320dp/200%에서 장문 10,000자를 입력했다. 기존 로컬 F01/F03 두 참조는 1284×2637px이며 흰 영역과 행 구분을 비교했다. 합성 PNG는 `.local/dev-05-preview/`에 저장한다. |
| 데이터와 HTTP | Unicode 16 공통 말뭉치와 9,999/10,000/10,001 경계, 태그 10/11개, 정규화 중복, 조건부 수정·삭제 경합, 멱등 재전송을 실제 D1에서 확인한다. 워크로드는 2,200개 게시물, 커서 및 최신순 인덱스를 사용한다. |
| 통합 | Firebase Auth Emulator·workerd·D1에서 일반 합성 회원 2명으로 작성·인용·신고·차단·삭제를 실행했다. D1 시험은 합성 공식 아티스트와 고정 공지·일반 구분을 검증한다. 계정 변경, 버전 충돌, 철회 응답은 이전 통합과 함께 검사했다. Flutter는 실제 로컬 서비스에 연결해 가입·인증, 9,999자·10,000자 작성과 10,001자 거부, 목록 조회를 검증했다. |
| 로컬 초안 | 실제 Drift SQLite v1→v2 업그레이드와 재열기, AES-GCM 암호문, 계정 분리, 일반 로그아웃 유지와 확정 만료 시 삭제를 검사한다. 작성 화면의 600ms 디바운스는 마지막 완료 저장 이후 강제 종료 손실 여지가 있다. |
| 성능·비용 | 동일 목록 조회 12회에서 읽기 27,559→1,159행 및 쓰기 31행. DEV-04 보호 상태 조회 391/31행과 별도로 집계했다. 100/500/1,000/5,000 MAU와 7가지 부하 추정은 비용 문서에 둔다. |
| 공급망 | 프로젝트 npm 감사와 Pub 잠금 항목 74개의 OSV 조회는 각각 보고 0건. 독립 개발 도구 `firebase-tools@15.37.0` 감사는 중간 등급 항목 14개다. 실제 권고 4건이 아래 간접 의존성을 통해 전파된다. |
| 빌드 | Flutter 번들과 ARM64 대상 Android 디버그 APK, APK Signature Scheme v2를 검증했다. 개발 플래그를 켠 릴리스에서 평문과 백업 금지 및 개발 인증·초안 경로의 대표 문자열 여섯 개 비포함을 확인했다. |
| 후속 | Windows 환경의 iOS 빌드, 실제 기기 백업·보안 저장소, 물리 기기 프레임·배터리, 운영 CPU와 공급자 청구량, 실제 공유 링크는 미검증이다. |

Firebase CLI 실행 범위는 로컬 및 CI의 demo 프로젝트 Auth 서비스다. 현재 npm 최신 상위 버전은 15.37.0이며 npm의 제안은 13.11.2로 되돌리는 호환성 변경이다. 의존성 강제 치환은 적용하지 않았다. 도구는 loopback, 합성 입력만 사용하며 Worker와 앱 번들에 포함되지 않는다. 다음 Firebase CLI 릴리스 또는 DEV-06에서 업스트림 변경과 에뮬레이터 E2E를 다시 확인한다.

| 권고 | 설치된 간접 의존성과 영향 조건 |
|---|---|
| [GHSA-8988-4f7v-96qf](https://github.com/advisories/GHSA-8988-4f7v-96qf) | @opentelemetry/core 1.30.1 및 Pub/Sub 경로. 외부 W3C Baggage를 파싱하는 환경의 메모리 과다 할당. |
| [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4) | glob 10.5.0 및 archiver·exegesis·rimraf 경로. 취소 이후 파일 탐색이 이어지는 조건. |
| [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) | minimatch 9.0.9의 glob 경로. 신뢰할 수 없는 glob 입력의 자원 사용량 증가. |
| [GHSA-w5hq-g745-h8pq](https://github.com/advisories/GHSA-w5hq-g745-h8pq) | uuid 9.0.1 및 gaxios 계열. 버퍼를 받는 일부 버전 생성 호출의 경계 처리. |

실제 D1 시험으로 혼합 SQL 바인딩과 신고 서브쿼리 바인딩 문제를 수정했다. workerd가 본문 없는 PUT을 빈 스트림으로 전달하는 경우를 허용하고 실제 바이트가 있는 요청은 거부한다. 조회에는 최신순 인덱스를 지정했다. 조건부 갱신이 0행일 때 멱등성 성공과 부수 기록이 남지 않도록 전체 배치를 종료한다. [운영 범위](OPERATION_GUIDE.md) · [Firebase CLI 릴리스](https://github.com/firebase/firebase-tools/releases/tag/v15.37.0)


## DEV-06 사진과 공식 갤러리

| 항목 | 결과와 범위 |
|---|---|
| Flutter | 134건 중 신규 19건. 기존 Golden과 내비게이션·회원·게시판 회귀, 320/390/430/768dp × 100/130/200%, 암호화 사진 초안, 첨부 상한·순서, 뷰어 확대 상태, 갤러리와 프로필 화면. |
| API | 43건 중 신규 5건. 실제 로컬 D1 v7→v8과 빈 DB, 기존 데이터 및 장부, 썸네일 인덱스, 격리·승인·상태·취소·수명주기와 실제 R2 바이트. |
| 로컬 통합 | `npm run test:membership`는 실제 Firebase Auth Emulator·workerd·D1·R2, 일반 회원 두 명과 합성 공식 앨범에서 업로드, 타 회원 열람, 차단 및 삭제 후 거부를 통과했다. opt-in Flutter Gateway 시험에서 1,920×1,440px JPEG·썸네일의 실제 업로드·검역·게시물 연결·바이트 재열람도 통과했다. |
| 검역·개인정보 | JPEG 세그먼트, MIME·스트림 길이·SHA·해상도·디코딩, 후행·절단·EXIF GPS, 허용된 Range, 권한 철회·격리·소유자·부모 문맥, 누락 객체 역대사를 검증했다. 이미지 픽셀의 개인정보 및 네이티브 HEIC 처리는 출시에 앞서 확인한다. |
| 비용과 복원 | DEV-05 목록 12회 읽기 1,159행·쓰기 31행 유지. 별도 혼합 사진 경로 읽기 4,124행·쓰기 317행, R2 PUT 9회, GET 6회, HEAD 4회, 무료 DELETE 5회. 검사 도구 호출을 포함하는 로컬 수치다. v8 암호화 논리 백업을 별도 로컬 DB로 복원해 데이터와 스키마를 비교했다. |
| 요구사항·권리 | 125개 ID, 53개 화면 참조, 총 원본 54개 SHA-256 일치. 앱과 서버 로그는 경로나 비밀을 노출하지 않도록 시험했다. 로컬 생성 미디어·백업·원본은 Git에서 제외한다. |
| 의존성 | npm 루트 감사 0건, Pub OSV 94개 조회 0건. Firebase CLI 15.37.0은 현재 호환 수정 릴리스가 확인되지 않았다. CLI 감사의 중간 14개 항목은 glob, minimatch, uuid, @opentelemetry/core 등 개발 의존성 경로다. 로컬/CI loopback 합성 데이터만 사용하고 앱·Worker 번들에서 제외한다. |
| Android 빌드 | Flutter 번들과 ARM64 debug APK를 생성했다. SDK 36, 최저 API 24, APK Signature Scheme v2 서명 검증 통과. 의도적으로 개발 플래그를 넘긴 ARM64 release 빌드에서 양성 대조 7개 개발 문자열이 제거됐고 평문 HTTP 및 백업 설정은 꺼져 있었다. |
| Android CI | 공식 Maven Central HTTP 429 로그에만 15초·30초 백오프를 적용한다. 테스트, 서명 및 다른 Gradle 오류는 해당 재시도 대상에서 제외된다. |
| 남은 검증 | iOS 빌드, 실제 카메라·HEIC 및 제한 사진 접근·OS 저장소, 실기기 프레임·메모리·배터리, 운영 Cloudflare CPU·청구, 실제 R2 직접 서명 인프라와 권리 승인. |

API 재현은 `npm run lint`, `npm test`, `npm run test:membership`, `npm run db:migrate`, `npm run smoke:api`, `npm run build:api`, `npm run check:repo`를 사용한다. Flutter에서 `dart format --output=none --set-exit-if-changed lib test`, `flutter analyze --no-pub`, `flutter test --no-pub`, `flutter build bundle --no-pub`와 Android ARM64 APK 빌드를 실행한다. 로컬 통합은 수동 Emulator와 Worker를 켠 뒤 `flutter test --no-pub --dart-define=DEV04_LIVE=true test/membership_test.dart --plain-name 'Dart gateway connects to the real local emulators'`를 실행한다. 대표 프리뷰는 `DEV06_PREVIEW=true`로 로컬 `.local/dev-06-preview/`에 기록한다.

Firebase CLI의 직접 도구 릴리스와 간접 알림을 분리했다. 감사 알림의 직접 대상은 전부 간접 설치된 @opentelemetry/core <2.8.0, glob 9.0.0~14.0.1, minimatch 7.0.0~11.0.0, uuid <11.1.1이다. 나머지 10개는 해당 패키지에 도달하는 상위 의존성 경로 항목이다. 이 검사는 운영 서비스에서의 악용 가능 여부를 확정하지 않는다. 벤더 수정 또는 호환 릴리스 출시에 맞춰 재검토한다. 이미지 관련 잠금 의존성은 Flutter image_picker BSD-3-Clause, image MIT, jpeg-js BSD-3-Clause다. jpeg-js 0.4.4는 2022 릴리스이며 검역의 해상도·메모리 상한과 재검토 항목을 유지한다. 네이티브 변환은 OS ImageDecoder/ImageIO를 사용하며 외부 사진 서비스에 전송하지 않는다. [glob](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4) · [minimatch](https://github.com/advisories/GHSA-g3hv-75wg-m249) · [uuid](https://github.com/advisories/GHSA-w5hq-g745-h8pq) · [OpenTelemetry](https://github.com/advisories/GHSA-8988-4f7v-96qf)


## DEV-07 댓글과 반응

| 항목 | 결과와 범위 |
|---|---|
| Flutter | 기존 134건과 신규 15건. 댓글·답글, 스탬프 선택과 명시적 전송, 좋아요 합치기와 실패 복구, 320/390/430/768dp × 100/130/200%, 기존 Golden 및 내비게이션 회귀. |
| API | 기존 43건과 신규 4건. 빈 v9·v8 업그레이드, 신고 보존, 댓글·스탬프·권리·커서·동시 수정, 원댓글 자리 표시, 좋아요·Outbox·최근 활동, 댓글 사진의 실제 R2 및 삭제 재적용. |
| 실제 로컬 통합 | 세 일반 합성 회원의 Firebase Auth Emulator·workerd·D1·R2 통합을 확인했다. 사진 게시물, 댓글, 사진 답글, 게시물 및 댓글 좋아요, 취소, 수정, 신고·차단 및 사설 사진 접근 제한을 포함한다. 별도 Flutter 실제 연결은 JPEG 및 댓글 사진·답글·좋아요를 검증했다. |
| D1 | 2,300댓글의 SQL 21행 페이지에서 4,600→21 입력 행을 비교했다. 인증·레이트·가시성·응답 집계를 포함하는 20행 API 페이지는 읽기 248행·쓰기 13행이었다. 게시 목록 12회의 읽기는 1,159→1,411행이고 쓰기는 31행이다. 이 수치는 로컬 시험이다. |
| 비용 | [반응 및 비용 모델](REACTION_GUIDE.md)에 네 MAU 규모, 여덟 시나리오, 1~60개월 및 R2·D1·Outbox 추정을 기록했다. Workers 및 Firebase 운영 리소스 추가 비용은 0엔이다. |
| 의존성 | npm 루트 0건, Pub OSV 94개 조회 0건. Firebase CLI 15.37.0 개발 의존성 중간 14개 항목에 호환 수정 릴리스가 확인되지 않았다. 해당 CLI는 합성·loopback·CI 운영에 한정하며 앱 또는 Worker 번들에는 포함하지 않는다. 신규 런타임 패키지 또는 원본 스탬프 자산은 추가하지 않았다. |
| Android | Flutter 번들 및 ARM64 디버그 APK 빌드, APK Signature Scheme v2 확인. ARM64 릴리스에서 개발 전용 문자열 양성 대조 7개가 제거됐고 평문 HTTP와 백업이 비활성 상태다. |
| 보호·회귀 | 125개 추적 ID와 원본 54개 SHA-256, 공개 이력과 보호된 참조 경로, Gitleaks를 검사한다. 저장소의 Maven Central 429 처리와 12개 기능 플래그를 보존한다. |
| 대상 외 검증 | iOS 빌드 및 실제 Android·iOS의 권한·HEIC·배터리·스크린리더, 운영 CPU·청구·FCM/APNs 및 R03 권리 승인. |

재현은 `npm run lint`, `npm test`, `npm run test:membership`, `npm run db:migrate`, `npm run smoke:api`, `npm run build:api`, `npm run check:repo`다. Flutter는 `dart format --output=none --set-exit-if-changed lib test`, `flutter analyze --no-pub`, `flutter test --no-pub`를 실행한다. `DEV04_LIVE=true`로 별도 Flutter Gateway 시험을 실행하며 `DEV07_PREVIEW=true`는 합성 프리뷰 4개를 로컬 경로에 저장한다.

수정한 문제는 Firebase 인증기의 Windows 콜드 스타트 준비 시간, 이메일 정규화, workerd의 빈 PUT 본문 처리, 모바일 경로 허용 목록, 실제 댓글 링크의 부모 확인과 회귀 호환이다.

## DEV-08 검증

| 검사 | 결과 |
|---|---|
| 기존 기준 | 변경 전 Flutter 149건, API 47건 재통과 |
| Flutter | 164건 통과. 15건이 신규이며 320/390/430/768dp와 100/130/200% 조합, 일본어 검색, 이력 암호화·격리 및 기존 Golden을 포함한다. 별도로 DEV08_LOCAL 1건에서 실제 Firebase Auth, Workers, D1과 R2의 사진 쓰기·승인·열람 및 검색·즐겨찾기를 검증했다. |
| D1 및 API | 전체 55건 통과(신규 8건). 로컬 빈 설치와 v9→v11, 앞선 마이그레이션 체크섬, 56개 논리 테이블, FTS 그림자 8개. v11 복원 시 두 FTS를 재구축하고 복원 후 삭제된 게시물을 검색에서 제외한다. |
| 회원 시나리오 | 합성 회원 3명과 합성 공식 앨범으로 사진·태그 게시, 일본어 검색, 즐겨찾기 동시 등록, 합집합, 사진과 게시물 저장·이동, 공개 권한, 앨범 인용·관련 글·공개 컬렉터, 양방향 차단·해제, 원본 삭제, 재첨부 차단을 확인했다. 100건 최근 제한과 원본 권리 철회를 별도 회귀 시험했다. |
| 검색·보존 | 2,000/10,000/50,000 합성 문서의 prefix·FTS5·자체 n-gram 비교, 읽기/쓰기·파일 크기·P50/P95 기록. 전역 숨김·차단·삭제 경계, 완료 Outbox와 활성 작업 분리, 검색 중단과 차단 해제 확인. |
| 로컬 빌드 | API 린트·타입·빌드, Flutter format/analyze, Flutter 번들, Android ARM64 디버그 APK v2 서명 및 ARM64 출시 AOT 확인. 개발 플래그를 켠 릴리스에서 디버그 양성 4개 표지의 미포함, 평문 HTTP 및 백업 차단을 확인했다. |
| 공개 검사 | check:repo로 125개 ID와 화면 연결 확인. 원본 54개 SHA-256, 원본 제외 규칙, 공개 Git 이력, Gitleaks 및 actionlint를 확인했다. |
| 의존성 | 저장소 npm 전체 및 운영 0건, Pub OSV 95개 패키지 0건. MIT unorm_dart 0.3.2를 고정했다. Firebase CLI 15.37.0 개발 전용의 중간 등급 14개는 남아 있다. |
| 검증 범위 | 운영 D1의 FTS 권한·CPU·실제 청구, iOS 빌드·실기기·권리 승인은 출시 단계에 남긴다. 운영 자원과 추가 서버 비용은 발생하지 않았다. |

현재 앨범의 권리 상태 대신 다른 앨범 상태가 영향을 줄 수 있던 최근 조회의 SQL 별칭을 수정했다. D1 식 트리 한도에 걸린 컬렉션 가시성은 계정별 검증 CTE로 나눴다. 빈 PUT의 로컬 스트림 처리, 외래키 연쇄 삭제의 행 수, 첫 사진 출처의 동시 시각 처리도 확인했다. 원본이 분리된 뒤 저장 참조의 FK 때문에 미디어 정리가 멈추는 경계에 실제 R2 회귀 시험을 추가했다.

로컬 대표 화면 7장은 .local/dev-08-preview에 보관한다. 디버그 APK는 apps/mobile/build/app/outputs/flutter-apk/app-debug.apk에서 확인한다. [검색 측정](SEARCH_GUIDE.md) · [보존](DATA_RETENTION_GUIDE.md)


## 2026-11-28 DEV-09

| 검사 | 결과와 재현 |
|---|---|
| API·D1·R2 | `npm test` 60건(신규 5)을 확인했다. v11에서 v12로 적용한 뒤 이전 11개 체크섬은 일치했다. D1은 일반·가상 오브젝트 기준 56→60개 테이블이다. 12개 혼합 음성 요청의 로컬 D1은 읽기 618행, 쓰기 36행이었다. |
| 실제 로컬 연동 | `npm run test:membership`에서 Firebase Auth Emulator, 실제 Workers·D1·R2의 VOICE/RADIO, 206 본문, FFmpeg 15초 지점에서 3초 디코드와 최근 조회를 확인했다. Flutter Dart 전송은 `flutter test test/discovery_local_test.dart --dart-define=DEV08_LOCAL=true --dart-define=DEV09_AUDIO_LOCAL=true` 별도 1건으로 검증했다. |
| 파일 권한 및 복구 | HEAD 및 GET, 단일 구간, suffix, If-Range, 416, 차단·권리 취소·정체성 비활성·기능 제한, 미참조 음원 저장 공간 회수, 연결된 객체 보존, 암호화 D1 복원 후 FTS 재생성과 삭제 저널을 확인했다. |
| Flutter 회귀·화면 | 179건 통과(신규 15), 별도 실연결 1건은 일반 스위트에서 건너뛴다. 320/390/430/768dp × 100/130/200%에서 목록·상세·미니·전체 화면의 합성 UI, Golden 회귀와 계정별 위치 복원을 검증했다. 캡처 옵션은 CAPTURE_DEV09다. |
| 빌드·설정 | API 타입·ESLint·Vite 빌드와 로컬 readiness, Flutter format/analyze/bundle 및 Android ARM64 디버그 APK 빌드·서명을 확인했다. 강제 개발 플래그를 사용해 만든 릴리스 APK의 release 평문 HTTP 금지와 AOT 개발 연결 표식 부재를 확인했다. |
| 실기기와 네이티브 | Windows에는 사용 가능한 Android 하이퍼바이저가 없고 E:의 소프트웨어 에뮬레이터가 두 번 모두 adb offline 상태였다. 네이티브 엔진 재생, Android 미디어 알림, 잠금 화면, Bluetooth, 통화, 배터리·발열, iOS 빌드·기기는 후속 검증이다. FFmpeg 실디코드, Flutter 위젯과 제품 엔진 검증은 서로 다른 증거다. |
| 보안·권리 | 원본 54개 SHA-256 일치. 공개로 도달 가능한 Git 이력의 보호된 미디어·개인정보·인증 정보 검사를 통과했다. npm 루트 0건, Pub 잠금 패키지 111개의 OSV 0건. Firebase CLI 15.37.0은 개발 그래프 중간 등급 14건을 유지한다. |
| 비용 | 운영 리소스 생성·결제 없이 추가 서버 운영비 0엔. 로컬 합성 데이터·사용량 추정은 실제 공급자 CPU나 청구 측정값과 구분한다. [음성 비용](AUDIO_COST_MODEL.md). |

해결한 문제에는 Node 타입 제거 모드와 호환되지 않는 parameter property, 공유 최근 조회의 유형 라우팅, AV 파일 승인 뒤 격리 복사 공간의 미회수, 음성 참조와 일반 고아 삭제 경쟁, 글꼴 테마 전환 및 필터 대비가 포함된다. GitHub 검증은 [DEV-09 PR 및 검사](https://github.com/Raccoon26/Project-Soramaru/pulls?q=is%3Apr+head%3Adev%2Fdev-09-audio-playback)와 [main CI](https://github.com/Raccoon26/Project-Soramaru/actions?query=branch%3Amain)에 연결한다.


Firebase CLI의 직접 패키지 항목은 firebase-tools다. 간접 항목은 @google-cloud/pubsub, @opentelemetry/core, archiver, archiver-utils, exegesis, gaxios, gcp-metadata, glob, google-gax, minimatch, rimraf, uuid 및 zip-stream이다. 검사 시 공개 최신 CLI도 15.37.0이었다. 에뮬레이터는 개발·CI loopback 합성 데이터로만 사용하고 운영 의존성 그래프에서 제외한다. CLI 완화와 수정 버전 검토는 후속 플랫폼 작업에서 반복한다.


AndroidX Media3 1.4.1의 주요 Maven 아티팩트 7개는 OSV 조회에서 보고된 advisory가 없었다. 플러그인 문서와 잠금 패키지로 버전·MIT/Apache-2.0 라이선스를 확인했다. 최신 OS 디코더, 네이티브 동작과 서드파티 검증의 범위는 출시 전 다시 확인한다.

## DEV-10 다운로드·플레이리스트 검증

| 범위 | 로컬 증거 |
|---|---|
| 실제 Firebase·Workers·D1·R2 | 합성 회원의 인증, Ed25519 권리 검증, R2 Range의 206, 수정 가능한 비공개 플레이리스트와 타 회원 접근 거부를 확인했다. 기존 서비스 통합도 함께 재실행했다. |
| 실제 Flutter 연동 | 합성 회원 A로 로그인해 732,556바이트인 60초 트랙의 첫 암호화 청크 이후 연결을 닫았다. 206 재개에서 262,144바이트를 다시 받지 않았다. 두 실제 R2 트랙을 플레이리스트에 추가한 뒤 Flutter 컨트롤러를 재생성해 네트워크 실패 조건에서 복원했다. 로컬 복호화 구간을 FFmpeg로 순차 디코딩하고, 60초 트랙의 15초 탐색을 10회 확인했다. 온라인 갱신, 로그아웃 때 파일과 사용량 제거, 합성 회원 B의 격리를 검증했다. |
| Flutter 및 Drift | 일반 Flutter 시험 195건 통과, 별도 실행되는 실연결 항목 2건은 일반 실행에서 건너뛴다. AES-GCM 태그 변조, 청크 재개와 해시, 설치·시각·서명 검증, Drift v5→v6 위치 정보 보존을 검사한다. C06·C07은 320/390/430/768dp와 100/130/200% 조합, 기존 Golden을 실행했다. |
| API·D1·백업 | API 63건 통과(신규 3건). 새 D1 및 기존 체크섬 재실행, 실패 롤백, v12→v13 음원 보존을 검증했다. 이력 장부와 가상 테이블을 포함한 62개 논리 테이블 중 플레이리스트용 두 개가 신규다. 합성 데이터 암호화 백업을 별도 로컬 D1에 열어 스키마·행 내용 비교와 삭제 저널을 확인했다. |
| 저장 및 요청 사용량 | R2 사본을 늘리지 않는다. 성공한 예시에서 권리 갱신 묶음은 D1 137 읽기·7 쓰기였고, 이어진 206은 35 읽기·0 쓰기였다. 다운로드 뒤 로컬 반복 디코딩은 온라인 음성 본문 요청 0건이다. [모델](AUDIO_COST_MODEL.md) |
| 공개 기록과 의존성 | 기존 공개 브랜치·태그·PR 이력에서 보호 자료와 비밀이 발견되지 않았다. 참조 54개 SHA-256 일치, 전체 125개 요구사항 추적 확인, npm 프로젝트 0건 및 Pub 잠금 항목 111개 OSV 결과 0건. 기존 개발 전용 Firebase CLI 15.37.0의 중간 등급 14건은 남아 있다. `crypto` 3.0.8은 기존 잠금에 포함됐던 BSD-3-Clause 패키지다. |
| 빌드·출시 정책 | Flutter 번들 및 ARM64 디버그 APK(165,141,492바이트), APK Signature Scheme v2, ARM64 릴리스 빌드 성공. 릴리스의 백업과 기본 평문 HTTP는 꺼져 있고, 앱 내부 디코더용 127.0.0.1 한 주소의 예외를 확인했다. 디버그 바이너리의 개발 인증 표지 5개는 릴리스 AOT에 없었다. |
| 출시 전 검증 | Windows에서 Android 실기기는 감지되지 않았고 가속 드라이버가 없는 소프트웨어 AVD는 adb offline 상태였다. iOS 빌드와 두 플랫폼의 네이티브 출력, 잠금 화면·이어폰·실제 네트워크 전환·기기 재부팅·배터리와 운영 CPU·청구량, 실제 콘텐츠 권리 승인을 출시 조건으로 유지한다. |

재현에 `npm run lint`, `npm test`, `npm run test:membership`, `npm run build:api`, `npm run check:repo`를 사용한다. 별도 Flutter 실제 연동은 [로컬 시작 절차](AUDIO_DOWNLOAD_GUIDE.md)를 따른다. `CAPTURE_DEV10=true`로 합성 프리뷰를 `.local/dev-10-preview/`에 기록하며, `SORAMARU_PREVIEW_JP_FONT`로 로컬 전체 일본어 글꼴을 지정할 수 있다.

중단 중 로컬 재생 연결을 닫을 때 비동기 예외가 발생하던 문제를 고쳤다. 용량 승인 단계는 기존 대기열의 미수신 파일을 함께 계산하고 동시 요청을 순차 처리한다. Android 출시 Lint가 요구하는 `includeSubdomains=false`를 네트워크 정책에 명시했고, iOS 평문 예외는 앱 내부 디코더가 사용하는 `127.0.0.1`을 지정했다. [Apple ATS](https://developer.apple.com/documentation/bundleresources/information-property-list/nsapptransportsecurity/nsallowslocalnetworking) · [Android 네트워크 설정](https://developer.android.com/privacy-and-security/security-config).

PR CI 첫 시도에서는 공식 Maven Central의 HTTP 429로 Android 빌드가 실패했다. 기존 호스트 제한 재시도와 FFmpeg 설치를 유지한다. 별도 시도에서 변조 시험이 임의 암호문 바이트와 고정값의 우연한 일치 또는 파일 덧붙임 위치에 의존한다는 점을 확인했다. 비트 반전과 후행 바이트 검사를 각각 결정적으로 수행하도록 수정했다.


동일한 ARM64 디버그 옵션과 클린 소스로 비교한 APK 크기는 DEV-08 105,097,126바이트, DEV-09 109,142,306바이트다. 4,045,180바이트(3.85%) 증가했다. 기존 작업 디렉터리의 증분 APK에는 빌드 갱신 공간이 남아 클린 비교에서 제외했다. PR 최초 API 작업은 러너에 FFmpeg 실행 파일이 없어 테스트 시작 전에 종료됐다. CI는 Ubuntu 공식 패키지로 FFmpeg를 설치한다.


FFmpeg 6.1의 seek 디코드 종료 타임스탬프는 2.984초, Windows의 FFmpeg 9.1은 3.000초였다. 요청은 3초를 유지하며 종료 상태와 48kHz AAC 1프레임 이내의 시간 오차를 필수 검증한다.

## DEV-11 공식 발행

| 범위 | 로컬 증거 |
|---|---|
| API·D1·R2 | `npm test` 64건. 새 D1과 v13→v14 보존, 69개 논리 테이블, 스키마 v14 암호화 백업 및 복원. 합성 공식 계정의 Private R2 예약·격리·검역·릴레이·해제와 음원 권리 철회를 확인했다. |
| 발행 안전 | 공식 정체성·계정·승인 범위, 권한 없는 계정·관리자·타인 미디어 거절, JST 중복 날짜, 동시 수정 및 멱등성, Cron 지연에도 시각에 따른 공개, Outbox 단일 전역 발행 이벤트, 링크 전체 주소 승인과 철회를 확인했다. 공개 읽기와 크론은 별도 경로다. |
| 로컬 Firebase | 인증 이메일 확인부터 공식 권한, AAC 업로드·검역과 발행·철회까지 Firebase Auth Emulator, Workers, D1, R2로 실행했다. `npm run test:membership` 재현 경로는 로컬 에뮬레이터를 사용한다. |
| Flutter·화면 | 기본 Flutter 211건에 공식 발행 화면·JST·암호화와 재녹음 확정 전 이전 파일 보존 등 신규 16건을 포함한다. 화면 폭 320/390/430/768dp와 글꼴 100/130/200%, 기존 Golden을 확인했다. 별도 실연결 3건에서 새 스튜디오의 암호화 초안→R2→일반 회원 다운로드→철회, DEV-08/09 검색·미디어 및 DEV-10 이어받기를 각각 실행했다. 합성 프리뷰는 `CAPTURE_DEV11=true` 검증으로 `.local/dev-11-preview/`에만 저장한다. |
| 빌드·출시 정책 | API 타입·ESLint·Vite 빌드와 로컬 readiness, Flutter format/analyze/bundle 및 ARM64 디버그 APK(109,608,728바이트) v2 서명을 확인했다. 개발 플래그를 모두 켠 ARM64 릴리스에서도 공식 스튜디오·합성 인증 AOT 표지 5개가 제외됐다. 평문 허용은 내부 재생용 `127.0.0.1` 주소에 한정하고 백업은 껐다. |
| 사용량 | 로컬 한 건에서 초안 생성 D1 146읽기/17쓰기, 예약 234/24, 본문 전송 275/18, 검역 278/18, 공개 195/42, 철회 166/17을 기록했다. 공개 작업에서 회원별 알림 행을 생성하지 않는다. 기본 1,000 MAU 모델은 일일 쓰기 75,885행으로 추정한다. [공식 저장량 모델](OFFICIAL_STORAGE_BUDGET_GUIDE.md) |
| 의존성 | npm 프로젝트 및 운영 0건, 잠금 Pub 111개와 AndroidX Media3 1.4.1 아티팩트 9개 OSV 결과 0건. Apache-2.0 Media3 Transformer는 기존 Media3와 같은 버전이다. 개발 전용 최신 Firebase CLI 15.37.0 중간 등급 14건은 유지된다. 기존 DEV-09 표의 구성과 같은 검출 내역이며 loopback 및 합성 데이터 경계를 유지한다. |
| 공개 기록 | 전체 125개 ID와 66개 문서·53개 스크린샷 항목 및 원본 54개 해시를 확인했다. 공개 이력의 파일, 원본 해시, 개인정보 표지 및 Gitleaks 검사에서 발견된 문제가 없었다. |
| 기기·출시 | Windows에서 Android 가속 드라이버 부재를 확인했다. 소프트웨어 AVD도 ADB 온라인 상태에 도달하지 못했다. 마이크·AAC 인코더·터치·전화·Bluetooth·잠금·배터리와 iOS 빌드, 운영 CPU·청구, 공식 계정 및 실제 권리는 후속 출시 검증이다. 로컬에서 실제 녹음 목소리를 쓰지 않았다. |

변경 중 확인한 D1 표현식 깊이 초과는 컬렉션의 후보 조회를 나누고 쓰기별 원자적 가시성 조건을 유지해 수정했다. Android는 Media3 1.4.1이 제공하는 인코더 팩토리에서 비트레이트를 설정한다. 앱 세션 종료 중 파일 가져오기를 닫고 내보내기 임시 파일을 정리한다. Flutter 실연결에서 멤버십 전송 계층의 새 경로 누락과 합성 D1 역할 부여의 매개변수 하나를 바로잡았다. 합성 계정 주입은 `.local` 검증 및 고유 합성 프로필에 제한된다. [로컬 절차](OFFICIAL_CONTENT_GUIDE.md) · [출시 조건](RELEASE_CHECKLIST.md)

## DEV-12 회원 혜택 시험

| 범위 | 확인한 증거 |
|---|---|
| D1·Drift | API 66건(신규 2건). D1 빈 설치와 v14→v15의 14개 체크섬 보존, 6개 신규 논리 테이블과 기존 복원 회귀를 확인했다. Drift는 스키마 v7을 유지하고 기존 마이그레이션을 다시 검증했다. |
| 로컬 실연결 | `DEV12_LOCAL=true`에서 실제 Firebase 에뮬레이터, Flutter 전송, Workers, D1과 R2를 연결했다. 세 일반 계정과 합성 공식 계정으로 가입·회원증 API, 환영 발급 중복, 승인 JPEG, 장착 배지의 게시물·댓글 표시, 타인 카드와 이미지 접근 거부, 철회를 실행했다. |
| 일정과 마감 | 서버 시계의 JST 자정 경계, 평년 2월 말일, 생일 동의·조회, 현재 템플릿과 발급자 권리, 중복 스케줄 및 카드·배지 이벤트를 로컬 D1에서 검사했다. 로컬 Vite의 예약 핸들러 진입점에서 정각과 15분 작업 호출의 성공을 확인했다. [Cloudflare 로컬 Cron 시험](https://developers.cloudflare.com/workers/configuration/cron-triggers/#test-cron-triggers-locally) |
| UI | Flutter 223건(신규 12건)과 별도 실연결 4건이 통과했다. 320/390/430/768dp와 100/130/200% 조합의 회원증·배지·메시지 카드, 기존 Golden을 확인했다. `CAPTURE_DEV12=true`로 만든 합성 프리뷰는 `.local/dev-12-preview/`에 보관한다. |
| 대량 | 100/500/1,000/5,000명에게 각 한 건의 공용 배지와 카드를 발급했다. 최대 50명/배치에서 중복·누락 0건, 첫 배치 반복 쓰기 0행, 수신자에 따른 신규 R2 객체 0개를 확인했다. 5,000명 쓰기 125,000행은 운영 일일 한도 때문에 분산한다. [측정과 추정](BENEFIT_COST_MODEL.md) |
| 빌드·출시 | Flutter 번들, ARM64 디버그 APK 109,644,216바이트와 APK v2 서명 및 ARM64 릴리스 빌드를 확인했다. 릴리스의 백업과 기본 평문 HTTP는 꺼져 있고 내부 음성 디코더용 loopback에만 예외가 있다. 합성 인증, 로컬 API 및 공식 제작 경로의 AOT 표지 7개가 릴리스에 포함되지 않았다. |
| 의존성·권리 | 기존 잠금의 npm 프로젝트·운영 의존성 및 Pub 111개에서 취약점 검사 결과 0건이다. Firebase CLI 15.37.0 개발 의존성의 중간 등급 14건을 재확인했다. 새 외부 라이브러리나 배포용 이미지 자산을 추가하지 않았다. 원본 54개 SHA-256과 125개 요구사항을 대조했다. |
| 후속 검증 | Windows에서 ADB 연결 기기가 없고 Android 가속 드라이버도 설치되지 않았다. 두 플랫폼의 실기기 성능·접근성·보관 정책, iOS 빌드, 공급자 운영 CPU·청구량 및 운영자와 권리자 승인은 출시 전 확인한다. |
| 수정 | 프로필 완료 발급 트리거가 동반 쓰기를 만들면 D1 `meta.changes`가 1을 넘었다. UPDATE `RETURNING`의 대상 행으로 성공을 확인했다. 빈 본문이 스트림으로 전달되는 Worker 요청도 보완 발급에 허용했다. DEV-11 재녹음 회귀 시험은 비동기 저장 중 버튼이 활성화될 때까지 기다리도록 조정했다. |

Firebase CLI 래퍼가 Windows에서 준비 제한 시간에 걸린 경우 기존 E:의 고정 CLI를 같은 데모 설정과 loopback으로 직접 기동해 검증했다. 실제 서비스 계정과 운영 리소스는 시험에 사용하지 않았다.

## DEV-13 알림·지원·삭제

| 범위 | 로컬 검증 |
|---|---|
| D1·R2 | 빈 설치와 v15→v17 업그레이드, 논리 테이블 83개, 기존 마이그레이션 보존을 확인했다. R2 승인 합성 객체를 계정 정리에서 제거했다. Drift v7의 기존 업그레이드와 계정별 정리는 유지한다. |
| 실제 서비스 연결 | 로컬 Firebase Auth Emulator, Workers 및 Flutter에서 가입→댓글 알림→전체 읽음→지원 접수→삭제 요청과 재로그인 차단을 실행했다. 외부 웹은 CSP와 Origin 차단, 이메일 확인, 상태 코드와 회원 인증 제거를 실제 로컬 경로에서 확인했다. |
| 알림·발송 | D1의 차단·현재 가시성, 워터마크 이후에 들어온 알림, 타인 접근 거부와 가짜 푸시 전달을 시험했다. FCM의 등록 해지, 잘못된 페이로드 및 Retry-After 분기를 합성 응답으로 확인했다. 실운영 FCM/APNs는 출시 검증이다. |
| 대량 | 100·500·1,000·5,000명 데이터셋에서 공용 알림 두 행과 두 계정의 동시 요청·삭제를 확인했다. 여러 대상의 대규모 실기기 전송과 대용량 R2 삭제는 운영 부하 검증에 남는다. [비용 모델](NOTIFICATION_COST_MODEL.md) |
| 화면 | 320·390·430·768dp에서 100·130·200%로 알림 설정·지원·삭제 화면을 재검증했다. 확대 배율에서 문의 선택 상자를 조정했다. 일본어 합성 캡처는 `.local/dev-13-preview`에만 보관한다. |
| Android | API/Flutter 빌드, ARM64 디버그 APK 165,416,186바이트와 v2 서명을 확인했다. ARM64 릴리스의 평문 기본값은 꺼져 있고 내부 음성 loopback만 예외다. 릴리스 AOT에서 개발 인증과 신규 보호 경로를 검색했다. Android 실기기 미연결 및 AVD 가속 드라이버 부재, iOS 빌드·실기기, 외부 운영 자격과 실제 청구·CPU는 출시 조건이다. |
| 보안·의존성 | npm 프로젝트·운영 0건과 Pub 잠금 118개에서 OSV 결과 0건이다. 개발 전용 Firebase CLI 15.37.0의 중간 등급 14건은 유지된다. FlutterFire는 승인된 프로젝트가 주입될 때만 초기화한다. |
| 회귀·공개 | API 69건(신규 3건), Flutter 236건(신규 13건), 별도 Flutter 실연결 5건, Firebase 통합과 외부 삭제 웹 시험이 통과했다. 125개 요구사항, 보호 원본 54개 SHA-256, 공개 이력 및 스테이징의 개인정보·보호 경로·Gitleaks를 확인했다. 음성 실연결은 기존 프로젝트 FFmpeg의 절대 경로를 지정해 실행했다. |

공용 알림의 기존 CHECK가 NULL 수신자를 거부하는 문제는 v17로 수정했다. 계정 삭제용 참조 쿼리는 로컬 D1의 복합 SELECT 제한을 피하도록 개별 EXISTS를 사용한다. 암호화 복원에서 이전 읽음 워터마크보다 신규 순번이 앞서지 않는 조건을 별도 시험했다.

재현에는 `npm run lint`, `npm test`, `npm run db:migrate`, `npm run check:repo`, `npm run smoke:api`, `npm run build:api`, `node tools/member-service-load.mjs`와 `flutter analyze`, `flutter test`를 사용한다. 별도 실연결은 기존 로컬 인증 프로세스를 시작한 후 `--dart-define=DEV13_LOCAL=true test/member_services_live_test.dart`로 실행한다.

## DEV-14 운영 콘솔 검증

### 로컬 검증 범위

- API 자동 시험 79건 중 운영자 신규 시험은 10건이다. 인증·복구·승인 분리와 회원 가시성을 정상 경로 및 거부 경로에서 확인했다.
- Windows Chromium에서 두 합성 운영자의 Firebase 로그인·WebAuthn 등록/서명·별도 쿠키·작업별 추가 인증을 실제 React/Workers에 연결했다. 독립적인 공식 역할 검토·수령·철회, 일반 회원과 스코프 거부, CSRF, 로그아웃 및 회원 게시물·댓글·신고·비표시를 같은 로컬 D1으로 검증했다.
- 실제 로컬 D1의 DEV-13 v17 데이터 보존, v19 및 논리 테이블 98개, 승인된 R2 JPEG 이미지와 스탬프 철회, 지원 답변·공용 공지, 레이트·비상 플래그와 회원 API, 감사 수정 거부, 최신 삭제와 권리 철회 적용 후 별도 DB 복원을 검사했다. 기존 Drift 스키마는 v7이다.
- 브라우저 너비 390, 768, 1280, 1366, 1920px를 검사했다. 화면은 E 드라이브 프로젝트 `.local/dev-14-preview/`에 있다. 실물 보안 키·Windows Hello, 실제 스크린리더 조합·iOS·스마트폰은 출시 단계에서 확인한다.
- Flutter 전체 236건과 Golden 회귀, 별도의 Firebase·회원 Workers·R2 실연결 5건을 각각 확인했다. 로컬 Firebase 서버 통합은 회원 가입/이메일, 회수 및 사진·댓글·탐색을 시험했다.
- `node tools/staff-load.mjs`에서 합성 회원 100/500/1,000/5,000의 D1 행량을 계측했다. [비용 모델](ADMIN_COST_MODEL.md)
- 루트 npm과 운영 npm 감사 0건, Pub 잠금 패키지 118개를 OSV에 대조해 0건이었다. 별도 Firebase CLI 15.37.0의 개발용 중간 항목 14개가 남았다. 사후 검토까지 Auth Emulator는 loopback과 합성 입력만 사용한다. React·React DOM 및 SimpleWebAuthn 직접 의존성의 MIT 선언을 확인했다. [Firebase CLI 변경 기록](https://firebase.google.com/support/release-notes/cli) · [OSV 배치 조회](https://google.github.io/osv.dev/post-v1-querybatch/)

### APK 분석

DEV-12 클린 디버그 APK는 109,644,216바이트, DEV-13 증분 빌드는 165,416,186바이트였다. 각각의 ZIP 압축 항목 합은 109,568,587바이트와 111,312,931바이트다. 후자에는 ZIP 항목 사이의 큰 간격 총 53,791,175바이트가 있었다. DEV-14에서 같은 큰 간격이 사라졌고 클린 디버그는 111,439,951바이트, 릴리스는 18,325,430바이트다. 두 APK의 v2 서명을 확인했고, 릴리스 AndroidManifest의 `usesCleartextTraffic`은 false다. DEV-12 릴리스 17,848,917바이트와 DEV-13 릴리스 18,325,430바이트의 차이는 476,513바이트다. 이번 단계에서 Flutter 또는 네이티브 의존성 잠금 파일은 변경되지 않았다.

### 재현 및 경계

`npm run lint`, `npm test`, `npm run check:repo`, `npm run build:api`, `npm run build:admin`으로 서버를 확인한다. 브라우저 시험은 [로컬 실행 안내](ADMIN_CONSOLE_GUIDE.md)의 새 합성 계정과 `SORAMARU_CHROME`을 설정한 상태에서 `npm run test:staff:browser`를 실행한다. GitHub CI에도 가상 패스키 시험을 연결했다. 실제 클라우드 청구, 공급자 CPU/오류율, FCM/APNs 및 D1 Time Travel은 운영 승인 이후 확인한다. 추가 서버 운영비는 0엔이다.

이전 시험 데이터가 쌓인 로컬 DB는 1,200행 제한으로 논리 백업을 중단했다. 별도 합성 시험 슬롯에 소량의 데이터와 역할을 생성해 AES-GCM 백업, 다른 DB에 복원, 체크섬·스키마·행 비교 및 검증 매니페스트 등록을 완료했다. 기존 DB는 보존했다.

브라우저 시험에서 변경한 이미지 업로드 플래그가 이전 중단 시 유지된 상태를 찾아 원래 값으로 되돌렸다. 현재 브라우저 시험은 변경 검증 후 초기 값을 복원한다. Windows Flutter 시험은 공유 네이티브 빌드 산출물의 잠금을 피하기 위해 기본 시험과 실연결 시험을 순차로 실행한다.


## DEV-15 확인 기록

- DB·미디어 복구 및 악성/오래된 저널 거부의 결과는 [복구 시험](DISASTER_RECOVERY_TEST_REPORT.md)에 기록한다.
- 100·500·1,000·5,000 MAU 합성 핸들러와 실제 로컬 바인딩의 비교는 [부하 시험](LOAD_TEST_REPORT.md)에 있다.
- 모바일 로그인 세대 보호와 표시 최적화는 [모바일 성능](MOBILE_PERFORMANCE_REPORT.md)에서 플랫폼 검증과 구분한다.
- D1 Free·R2·Firebase 공식 문서 및 계획 수치의 근거는 [통합 비용](INTEGRATED_COST_MODEL.md)에 있다.
- API 및 저장소는 84/84, 정규 Flutter는 237/237과 실연결 옵트인 5건을 별도 실행했다. Windows에서 최초 병렬 실행 중 Worker 대기 한 번이 30초를 넘었으며 같은 환경의 별도 실행과 전체 2프로세스 시험은 통과했다. Flutter의 기본 FFmpeg 경로가 없는 상황은 프로젝트 E:의 FFmpeg를 지정하여 실연결 전건을 재실행했다.
- TypeScript·ESLint·API/관리자 빌드, Flutter 포맷·분석·Golden·클린 번들/APK, Android v2 서명과 릴리스 인증 제어, Firebase 샌드박스, Chromium 가상 패스키, 동일 조건 부하와 복구를 확인했다.
- 원본 54개 SHA-256 일치, 125개 추적 ID, npm 0건, Pub 잠금 118개 OSV 0건이다. 개발 전용 Firebase CLI의 Critical은 수정했고 기존 중간 14건은 남았다. [공급망 검토](FIREBASE_EMULATOR_GUIDE.md)
- GitHub Linux Flutter 시험의 SQLite 자산 다운로드가 상류 릴리스 리다이렉트의 만료된 서명(HTTP 618)으로 중단됐다. CI 실행마다 동일 공식 릴리스 URL에 고유 쿼리를 붙여 새 리다이렉트를 요청한다. 고정 버전과 락파일, SQLite 빌드 훅의 SHA-256 검증은 유지한다. [SQLite 빌드 훅](https://pub.dev/documentation/sqlite3/latest/topics/hook-topic.html)
- 일부 Linux CI에서 Chromium이 DevTools 포트를 열기 전에 첫 시작 확인이 만료됐다. CI 브라우저에서 공유 메모리와 데스크톱 암호 저장소 의존을 줄이고, 로컬 DevTools 이벤트와 포트 파일 양쪽에서 준비 상태를 확인한다. 테스트 샌드박스와 WebAuthn 등록·서명 검증은 유지한다.


## DEV-16 확인 기록

- API 및 저장소 86건, Flutter 237건과 실연결 5건, Firebase Emulator와 Chromium 가상 패스키 통합을 실행했다. `npm run lint`, 로컬 D1 v20, workerd 스모크 및 API·관리자 빌드가 통과했다. [종합 통합 시험](FINAL_INTEGRATION_TEST_REPORT.md)
- 합성 100/500/1,000/5,000 부하 및 320,000행 대형 복구를 실행했다. 독립 R2 복원에서 적격 객체 4개와 제외 대상 3개를 확인했다. 공개 이력 검사와 원본 54개 해시 재검증을 수행했다.
- Android 로컬 디버그 APK, 릴리스 APK와 AAB에서 APK v2 테스트 서명, 목표 API 36 및 16KB 정렬을 확인했다. iOS는 plist 및 Xcode 소스 설정을 Windows에서 검토했다. 기기 설치·배터리·발열·오디오 세션의 실측은 [기기 시험표](DEV17_DEVICE_TEST_MATRIX.md)에 남긴다.
- npm 프로젝트와 운영 의존성, 잠금 Pub 118개에서 알려진 항목 0건이었다. Android Maven 배포 런타임 117개에서 중간 1건을 발견하고 Guava 33.7.2-android로 해결했으며 재조회는 0건이었다. Firebase CLI는 개발·CI 전용 중간 14건을 별도 기록한다. [보안 감사](SECURITY_AUDIT_REPORT.md)


## DEV-17 Mac 검증

Node 잠금 설치, ESLint/TypeScript, API·저장소 87건, API/관리자 빌드, Firebase 통합, D1 v20과 암호화 복원, Chromium WebAuthn이 통과했다. Mac Flutter 분석과 기본 시험 237건이 통과했다. OS별 Golden 2건은 Mac에서 건너뛰었고, 별도 실연결 5건은 모두 통과했다. 실연결 첫 시도에서 사진·음성 휘처가 없어 2건이 실패했다. 로컬 사진·음성 휘처를 생성하고 동일한 시험을 다시 실행해 확인했다. [합성 실행 안내](FIREBASE_EMULATOR_GUIDE.md) · [iOS·Android 빌드](RELEASE_BUILD_REPORT.md) · [iPhone](IPHONE_REAL_DEVICE_TEST_REPORT.md)

디스크 정리 뒤 FFmpeg 경로를 포함해 `npm test`를 재실행하여 87건을 재확인했다. Gradle 설치 압축을 정리한 뒤 `./gradlew --offline --version`이 성공했다. Chromium 실행 실패를 재현했을 때 해당 임시 프로필이 종료 후 남지 않았다. [디스크 보고](DEV17_DISK_USAGE_REPORT.md)

속도 수정 뒤 Dart 포맷·Flutter 분석, Flutter 기본 시험 239건과 별도 로컬 실연결 5건을 통과했다. 시뮬레이터 네이티브 AAC 96·128kbps 시험은 재실행에서 1건을 통과했다. 피드 새로고침과 구간 음원 연결 재사용의 새 회귀 시험 2건이 기본 시험에 포함됐다. [성능 보고](IPHONE_PERFORMANCE_REPORT.md) · [네이티브 시험](IOS_NATIVE_COMPATIBILITY_REPORT.md)

재생 위치·버퍼·드래그 갱신을 타임라인에 한정하는 회귀 시험을 추가했다. 최종 코드에서 Flutter 분석, 기본 시험 240건 및 Firebase·Worker·D1·R2 실연결 5건을 통과했다. 기본 시험에서 OS별 Golden 2건과 별도 플래그로 실행한 실연결 5건은 건너뛰었다. Android Emulator의 같은 합성 트랙에서 각 6초 동안 `Flutter.RebuiltWidgets`가 집계한 위젯 빌드가 3,168회에서 84회로 감소했다. [위젯 빌드 계측](IPHONE_PERFORMANCE_REPORT.md)

## DEV-17 실제 iPhone Profile 재개

API·저장소 87건과 Flutter 기본 240건을 재실행해 통과했다. macOS에서 OS Golden 2건 및 기본 실행에서 실연결 5건은 제외됐다. Profile 시험용 식별자와 합성 로그인 설정을 추가한 뒤 Flutter 분석을 재확인했다. 운영 npm 감사의 취약점 합계는 0건이다.

실제 iPhone에서 Profile 앱 설치와 무선 XCUITest 러너 실행을 확인했다. 최초 시험의 Flutter 입력칸 식별 문제와 Wi‑Fi 인증서 갱신 문제를 수정한 뒤 합성 로그인과 5개 탭 표시를 확인했다. Profile XCTest의 앱 시작 응답성, 탭 전환·복귀, 콜드 피드, 스크롤과 일본어 검색을 각 5회 반복했다. 기존 카메라 경로로 밝은 합성 사진을 찍어 게시했고 R2 데이터의 해시와 EXIF 제거를 확인했다. 합성 톤의 96/128kbps 마이크 녹음·일시정지·재개와 미리 듣기 시험 2건이 통과했다. 반복 음원 시작·탐색 및 장시간 RADIO 측정은 계속 확인한다. [성능 시험](APP_PERFORMANCE_OPTIMIZATION_REPORT.md) · [장치 시험](IPHONE_REAL_DEVICE_TEST_REPORT.md)

### 코드 통합용 영향 시험

| 상태 | 검증 |
|---|---|
| PASS | Flutter analyze 및 현재 기본 전체 시험 241건. macOS Golden 2건과 별도 실행되는 합성 서버 연동 5건은 이 실행에서 제외됐다. 신규 1건은 카메라 오류 코드 4개에 대응하는 UI 문구를 확인한다. |
| PASS | 실제 iPhone Profile에서 5탭 전환 25회와 포그라운드 복귀 5회. 두 합성 회원 로그인·로그아웃·재로그인과 기기 내 프로필 격리, 앱 재실행 뒤 세션 복구. |
| PASS | 실제 iPhone Profile에서 합성 VOICE의 화면 잠금 중 재생, 시스템 일시정지·재생과 잠금 해제 뒤 앱 복귀. 이 시험의 시스템 버튼은 사용자가 직접 조작했다. |
| PASS | 실제 iPhone Profile의 VOICE 시작·탐색·일시정지 5회 및 탭 전환 뒤 미니 플레이어에서 전체 재생으로 복귀. Android API 36 에뮬레이터의 새 ARM64 Debug APK 덮어 설치, 합성 로그인과 5탭. 최신 Mac iOS 비서명 빌드와 릴리스 자격 격리. |
| PASS | 실제 iPhone 탭 복귀 후 안정된 피드 위치 유지. 처음에는 드래그의 관성으로 이동 중인 좌표를 읽어 실패했다. 시간차를 둔 두 화면에서 좌표가 안정된 게시물을 기준으로 재시험했다. |
| PASS | 125개 요구사항과 공개 후보 파일에 대한 Gitleaks 검사. 기존 Android ARM64 릴리스 시험 APK의 API 36·v2·16KB, AAB 구조와 16KB, 양쪽 릴리스 AOT의 개발 중계 자격 분리 재확인. |
| REUSED PASS | API·저장소 87건, 합성 서버 실연결 5건과 관리자 Chromium WebAuthn. 이후 서버·관리자 소스, 락, 백업·복원 데이터 처리 계약에 변경이 없다. 최신 PR CI는 헤드가 갱신되면 별도로 확인한다. |
| REUSED PASS | 실제 카메라 촬영·첨부·업로드, 로컬 사진 처리·HEIC 등. 사진 선택기의 변경된 오류 문구만 모의 플러그인으로 재시험했다. 실제 iOS 권한 거부와 사진 접근은 출시 전 증거로 남긴다. |
| PENDING | Android 실기기는 Android 출시 전. iOS 미디어의 나머지 권한 조합, VoiceOver, 오프라인, 계정 삭제, 30분 배터리와 운영 푸시는 각 출시 검증에 남겨 둔다. |
