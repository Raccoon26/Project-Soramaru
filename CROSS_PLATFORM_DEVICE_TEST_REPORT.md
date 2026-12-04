# 플랫폼별 기기 시험 보고

| 대상 | 확인된 환경 | 실행 증거 |
|---|---|---|
| iOS Simulator | iPhone 17e Simulator · iOS 27.2 · Mac arm64 | 최종 Debug 빌드를 설치하고 일본어 로그인 화면을 확인했다. [출시 빌드 보고](RELEASE_BUILD_REPORT.md) |
| 실제 iPhone | iPhone 13 Pro Max · iOS 27.3 · 무선 페어링과 Developer Mode 확인 | [실기기 시험 보고](IPHONE_REAL_DEVICE_TEST_REPORT.md) |
| Android | compile/target API 36, 최소 API 24, ARM64 시험 빌드 | API 36 ARM64 Emulator에서 일본어 로그인, 로컬 Firebase 인증, 약관 3개, 프로필 저장과 하단 5개 탭을 확인했다. 최종 Debug APK 업데이트 후 기존 로그인 세션으로 합성 피드와 음원을 재생해 재빌드 계측을 재현했다. ADB에서 실제 Android 기기는 감지되지 않았다. [출시 빌드 보고](RELEASE_BUILD_REPORT.md) · [성능 보고](IPHONE_PERFORMANCE_REPORT.md) |
| 관리자 웹 | Mac Chromium · 합성 Firebase와 D1 · 별도 관리자 세션 | 가상 패스키 두 개, CSRF, 재인증, 독립 역할 검토, 신고·숨김, 지원·개인 공지·정지·감사·로그아웃 통과 |

Windows Hello, macOS Touch ID 및 Safari의 실제 플랫폼 패스키, 물리 보안 키는 별도 기기 증거가 필요하다. VoiceOver/TalkBack 결과와 Flutter Semantics·텍스트 확대 시험 결과를 각각 기록한다. [전체 시험표](DEV17_DEVICE_TEST_MATRIX.md)

DEV-17 재개 때 실제 iPhone의 iOS 27.3과 기존 무선 페어링을 다시 확인했다. 서명 Profile 앱과 XCUITest 러너가 실제 iPhone에서 실행됐다. Android는 ADB에 기존 API 36 Emulator만 나타났다. iPhone 시작을 계측하는 동안 프로젝트 Simulator와 Android Emulator를 종료했다. [실제 iPhone 성능](APP_PERFORMANCE_OPTIMIZATION_REPORT.md)

코드 통합은 Android 에뮬레이터·ARM64와 릴리스 APK/AAB의 요구사항을 유지한다. Android 실기기는 `PENDING — BEFORE ANDROID RELEASE`다. 기존 Android 및 iOS 산출물의 재사용 범위와 새 빌드 결과는 빌드 보고에 기록한다. [출시 빌드](RELEASE_BUILD_REPORT.md)

재개 시 같은 API 36 AVD에 최신 ARM64 Debug APK를 덮어 설치하고 합성 회원 로그인 및 하단 5개 탭의 식별자와 일본어 레이블을 확인했다. 최초 빌드의 서명 불일치는 기존 프로젝트 Debug 키를 사용해 해결했으며 에뮬레이터 앱 데이터를 유지했다. [시험 보고](TEST_REPORT.md)
