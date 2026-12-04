# DEV-17 코드 통합 재개 기록

2026-12-04 JST 기준. Mac의 기존 체크아웃, SDK, 캐시와 시험 증거를 사용한다. 브랜치는 `dev/dev-17-platform-release-validation`이다. 재개 당시 로컬과 원격 DEV HEAD는 `2304c1fce24143a4dafdad66566036065170b03f`였고 로컬과 원격 `main`은 `cb05259feb8b0942cc8561a6ff2509085df42cb8`였다. 기존 Draft PR #19의 체크포인트에서 API·저장소, Flutter·Android, 비서명 iOS CI 3개가 성공했다. [PR #19](https://github.com/Raccoon26/Project-Soramaru/pull/19)

## 마지막 검증과 변경 증거

| 상태 | 확인 지점 |
|---|---|
| REUSED PASS | iPhone 13 Pro Max(iOS 27.3)의 개발 서명 Profile 설치·합성 로그인·세션 복구·5탭·피드 검색·스크롤 반복. 첫 OS 프레임과 XCTest 시작 응답성 5개 표본은 성능 보고를 사용한다. |
| REUSED PASS | 기존 iOS 사진 선택 코드로 촬영한 합성 JPEG 1,440 × 1,920의 게시와 R2 해시 일치, EXIF 제거. 원본 카메라 경로 비교 이후 사진 처리·API·의존성에 영향 있는 변경이 없다. |
| REUSED PASS | 실제 iPhone 합성 톤의 녹음·일시정지·재개·미리 듣기, AAC 96/128kbps 데이터 디코딩. 이전 Flutter 기본 240건, 합성 연동 5건과 API/저장소 87건은 영향 판정에 사용할 기준이다. |
| PASS | 재개 빌드에서 실제 iPhone 5탭 전환 25회와 포그라운드 복귀 5회. Flutter 사진 권한 오류 문구 4개 분기의 모의 카메라 시험 1건 및 Flutter analyze. |
| PASS | iPhone Profile에서 합성 VOICE가 1분 트랙의 0:38로 변경됐고 0:53까지 진행했다. XCResult의 화면과 API Range 응답으로 대조했다. |
| PASS | 실제 iPhone의 두 합성 계정 로그인·로그아웃·재로그인, 재실행·포그라운드 복귀 후 같은 회원 식별과 두 계정의 프로필 격리. 상단 합성 피드의 게시를 확인했다. |
| PASS | 실제 iPhone Profile에서 잠금 중 VOICE 지속, iOS 시스템 버튼으로 일시정지·재생, 잠금 해제 후 앱 복귀를 사용자가 확인했다. |
| PASS | 오디오 전환 도중 Flutter 접근성 스냅샷이 비는 경우 앱 화면의 표시와 경과 시간을 읽도록 시험을 수정했다. 실제 iPhone에서 VOICE 시작·탐색·일시정지 5회와 탭 이동 중 미니 플레이어 유지·전체 플레이어 복귀가 통과했다. |
| PASS | 기존 Android API 36 AVD에서 바뀐 ARM64 Debug APK를 원래 키로 업데이트하고 합성 로그인과 5탭을 확인했다. Android 릴리스 파일의 16KB·개발 자격 격리와 최신 Mac 비서명 iOS 앱을 검증했다. |
| PASS | 실제 iPhone에서 콘텐츠 탭 이동 후 합성 피드의 같은 게시물이 같은 높이로 복원됐다. 첫 판정은 드래그 직후 이동 중인 좌표를 읽어 실패했다. 두 샘플에서 좌표가 안정된 것을 먼저 확인한 재시험이 통과했다. |
| FAILED | 중단 직전 RADIO 반복 시험에서 플레이어 접근성 요소를 찾지 못했다. 이전 실제 화면에는 합성 RADIO와 진행 중인 타임라인이 보였다. 해당 자동화와 30분 전력 시험은 iOS 출시 전 검증으로 이관한다. |
| RETEST REQUIRED | 최종 PR 헤드의 필수 CI와 병합 후 main CI를 확인한다. |
| PENDING | Android 실기기는 Android 출시 전. 나머지 iOS 권한·접근성·다운로드·삭제, 출시 서명·운영·실제 권리 승인도 별도 출시 조건이다. |

마지막 Profile 앱과 시험 러너는 `apps/mobile/build/ios/Profile-iphoneos/`에 있다. 미커밋 작업은 Profile 합성 인증·사설 HTTPS, Swift 마이크 인코딩, Flutter 화면 식별자·사진 오류 표시, UI 러너와 정적 보고서다. 변경 파일은 `git status --short --untracked-files=all`로 확인한다. 원시 증거는 무시된 `.local/dev-17-preview/iphone-performance/dev17-final/`와 `.local/dev-17-preview/logs/`에 있다. 5탭이 통과한 재개 빌드의 결과는 `resume-core-candidate.xcresult`에서 개별 시험으로 확인한다. [실기기 보고](IPHONE_REAL_DEVICE_TEST_REPORT.md) · [성능 계측](APP_PERFORMANCE_OPTIMIZATION_REPORT.md)

## 다음 시험 하나

다음 시험은 **PR #19의 새 헤드 CI**다. 승인된 후보를 기존 DEV-17 브랜치에 커밋하고 Push한 뒤 같은 SHA에서 시작한 pull_request 실행을 확인한다. 같은 헤드의 성공한 실행은 재실행할 필요가 없다.

```sh
head_sha=$(git rev-parse HEAD)
curl -fsSG https://api.github.com/repos/Raccoon26/Project-Soramaru/actions/runs \
  --data-urlencode "head_sha=$head_sha" --data-urlencode event=pull_request
```

통과 조건은 PR의 실제 최신 SHA에서 API·저장소, Flutter·Android, iOS 비서명 필수 작업이 모두 `success`인 것이다. 실제 리뷰·저장소 보호 조건과 미해결 필수 대화도 병합 직전에 확인한다. 변경 없는 iPhone 핵심 재시험은 필요하지 않다. [PR #19](https://github.com/Raccoon26/Project-Soramaru/pull/19)
