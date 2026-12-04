# DEV-17 출시 준비도

코드 통합, 플랫폼별 출시 검증과 운영 승인을 각각 판정한다. PR #19에는 iPhone 핵심 검증과 변경 범위의 CI·보호 조건을 적용한다. 나머지 iOS 실기기와 Android 실기기는 각 플랫폼 출시 조건에 유지한다. [코드 통합 재개](DEV17_RESUME_CHECKPOINT.md) · [재사용 모듈](FLUTTER_REUSE_GUIDE.md)

실제 iPhone 핵심 회귀는 시작·복귀, 합성 계정·프로필·세션 격리, 5탭·스크롤 유지, VOICE·미니/전체 플레이어 및 시스템 잠금 제어까지 통과했다. 이 문서의 전체 iPhone·Android 검증과 운영 준비 상태는 아래 항목을 따로 적용한다.

| 판정 | 현황 |
|---|---|
| DEV-17 LOCAL COMPLETE | 대기. Mac 인수와 iOS·Android 로컬 빌드, Flutter 240건, 합성 서버 실연결 5건, API·저장소 87건을 확인했다. 중간 체크포인트의 원격 CI는 Draft PR에 기록한다. |
| IPHONE DEVICE VALIDATION COMPLETE | 대기. 실제 iPhone 개발 서명·설치·실행, 합성 로그인·약관·프로필, 5개 탭, 잠금 중 음성, Profile 시작 및 UI 반복, 카메라 촬영·게시와 합성 톤 녹음을 확인했다. 오프라인·계정 삭제·알림·접근성, 미디어 권한 전환과 CPU·메모리·장시간 전력은 검증 중이다. |
| ANDROID DEVICE VALIDATION COMPLETE | 대기. ADB에서 실기기를 감지하지 못했다. |
| PRODUCTION READY | 대기. R01~R05, 법적 문서 및 운영자 확정, HTTPS·실제 공급자·APNs/FCM·배포 서명·요금 검증이 필요하다. |

DEV-16 기준 125개 요구사항을 유지한다. DEV-17에 확보된 증거는 해당 행에 연결하고 실기기와 운영 상태는 확인한 경우에만 갱신한다. 합성 로컬 환경의 추가 서버 운영비는 0엔이다. [요구사항 감사](FINAL_REQUIREMENTS_AUDIT.md) · [출시 차단](RELEASE_BLOCKERS.md) · [운영 검증](PRODUCTION_ACTIVATION_GUIDE.md)

## 중간 체크포인트와 재개 절차

기준 커밋은 `cb05259feb8b0942cc8561a6ff2509085df42cb8`이고 작업 브랜치는 `dev/dev-17-platform-release-validation`이다. `main` 대상 Draft PR의 헤드가 체크포인트다. `check:repo`, API와 관리자 웹, Flutter·Android 빌드, 비서명 iOS CI 결과를 PR에서 확인한다. 실기기 검증이 끝나고 필수 CI·리뷰·브랜치 보호 조건을 확인할 때까지 Draft와 전체 COMPLETE 보류 상태를 유지한다. [프로젝트 상태](PROJECT_STATUS.md)

| 재개 대상 | 남은 시험 및 기록 |
|---|---|
| 실제 iPhone 회원 기능 | 재개 지시 후 최신 개발 서명 앱의 같은 Bundle ID 업데이트와 세션·초안 보존, 실제 가입·메일 확인·복구·철회, 사진 선택·촬영·HEIC·권한 거부와 복구, 마이크 녹음·AAC·RADIO 분할, 암호화 다운로드·비행기 모드·철회, 알림 설정·딥링크·계정 삭제를 합성 입력으로 확인한다. |
| 실제 iPhone 미디어·접근성·성능 | 기존 잠금 중 음성 재생 증거를 보존한다. 앱 전환, Bluetooth와 통화 인터럽트, VoiceOver·회전·확대, Profile 시작·CPU·메모리, 배터리·발열과 30분 안정성을 따로 측정한다. |
| 실제 Android | 연결 가능한 기기에서 설치·업데이트와 주요 회원·미디어 기능, 알림·TalkBack·전력 검증을 기록한다. API 36 에뮬레이터 증거를 함께 참고한다. |
| 개발 환경과 증거 | Mac에서 기존 체크아웃, SDK와 Flutter·Gradle·npm·SPM 캐시를 재사용한다. `.local/dev-17-preview/`의 합성 시험 기록, 빌드, 체크섬과 로컬 서명 앱을 보존한다. 서명 프로파일의 유효기간을 재개 시 확인한다. `.local/` 및 개인 서명 자격은 Git과 CI에서 제외한다. |
| 운영 | 권리 승인, 운영자·정책, 운영 공급자와 스토어용 서명·푸시 검증은 별도 승인 대기다. 운영 서버 활성화와 앱스토어 제출을 보류한다. |

[기기 시험표](DEV17_DEVICE_TEST_MATRIX.md) · [iPhone 설치](IPHONE_INSTALLATION_GUIDE.md) · [검증 산출물](RELEASE_BUILD_REPORT.md) · [디스크 보고](DEV17_DISK_USAGE_REPORT.md)
