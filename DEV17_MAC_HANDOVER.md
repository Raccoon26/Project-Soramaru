# DEV-17 Mac 인수인계

인계 기준은 [프로젝트 상태](PROJECT_STATUS.md)에 기록된 DEV-16 결과다. 이 문서는 DEV-17의 실행 기록을 대신하지 않는다.

1. 승인된 Mac 작업 폴더를 사용한다. `git clone https://github.com/Raccoon26/Project-Soramaru.git`, `git fetch origin main`, `git status --short`, `git rev-parse HEAD origin/main`을 실행하고 승인된 기준 SHA를 비교한다. DEV-17 전용 브랜치를 해당 SHA에서 만든다.
2. Flutter 3.50.1, 잠금 설치용 Node 24.19.0, Java JDK 21, FFmpeg를 준비한다. 사용할 macOS 버전에서 지원하는 Xcode와 iOS Simulator를 선택한다. 기존 Mac의 공용 Xcode 선택을 변경해야 하면 사용자의 지시에 따르고 필요한 경우 명령에 `DEVELOPER_DIR`만 적용한다. [Flutter iOS 설치](https://docs.flutter.dev/platform-integration/ios/setup) · [Xcode 호환표](https://developer.apple.com/xcode/system-requirements)
3. Mac의 프로젝트 전용 위치에 `PUB_CACHE`, Gradle·Android·Firebase 로컬 데이터를 둔다. 프로젝트의 iOS 설정에는 Flutter 변수와 Swift 패키지 연결을 쓴다. Mac에서 실제 플러그인 링크가 무엇으로 해석되는지 빌드 로그에서 확인한다. [소스](apps/mobile/ios/Runner.xcodeproj/project.pbxproj)
4. 저장소 루트에서 `npm ci --ignore-scripts --no-audit --no-fund`, `npm run check:repo`, `npm run db:migrate`를 실행한다. [Firebase 안내](FIREBASE_EMULATOR_GUIDE.md)에 따라 인증 에뮬레이터와 Worker를 별도 터미널에서 시작한다. DB·R2 테스트는 로컬로 유지한다.
5. 다음을 `apps/mobile`에서 순서대로 실행한다.

```sh
flutter doctor -v
flutter --suppress-analytics pub get --enforce-lockfile
dart format --output=none --set-exit-if-changed lib test
flutter analyze --no-pub
flutter test --no-pub
flutter build ios --simulator --no-pub
flutter build ios --no-codesign --no-pub
```

6. 요청한 실기기의 서명 및 개발자 모드를 확인한다. Simulator나 비서명 빌드는 유료 Apple Developer Program 없이 실행할 수 있다. 무료 Xcode Personal Team의 개인 기기 테스트에는 프로비저닝 제한이 있다. APNs, TestFlight, 배포용 인증서 및 실제 스토어 제출은 승인 후 유료 프로그램과 운영 자격으로 검증한다. [Apple 개발자 계정](https://developer.apple.com/help/account/basics/about-your-developer-account)
7. iOS 설정의 마이크·카메라·사진 설명, iOS 15 최소 설정과 백그라운드 오디오, 로컬 오프라인 프록시의 ATS 예외, 릴리스의 합성 인증 차단을 실제 빌드에서 확인한다. 실기기 연결은 승인된 로컬 시험용 HTTPS를 우선하고 개발 네트워크와 출시 네트워크를 분리한다.
8. macOS에서 운영체제 글리프가 달라지는 Golden 실패가 있으면 현 화면과 기존 요구사항을 조사한다. 공통 코드 변경 후 Android와 iOS 시험을 모두 다시 실행한다. [기기 시험표](DEV17_DEVICE_TEST_MATRIX.md)

원본 54개, 개인 경로, 서명 자격·에뮬레이터 키와 캡처는 공개 저장소와 CI 아티팩트에서 제외한다.


## 2026-12-02 JST Mac 인수 기록

arm64 MacBook Air, macOS 27.0, RAM 8GB, Xcode 27.2 및 iOS 27.2 SDK를 확인했다. Flutter 3.50.1/Dart 3.14.0, Node 24.19.0/npm 11.17.0, Temurin 21.0.13.1, FFmpeg·FFprobe 6.0, Firebase CLI 15.37.0은 `.local/sdk/` 또는 `.local/dev-17-tools/`에 설치했다. Pub·npm·Gradle은 `.local/pub-cache/`, `.local/npm-cache/`, `.local/gradle/`을 사용한다. Firebase·D1/R2·암호화 백업은 `.local/firebase/`, `.local/backend/`와 하위 `backups/`, 합성 미디어·검증 로그·프리뷰는 `.local/dev-17-preview/`, 빌드 원본은 `apps/mobile/build/`에 있다. Xcode·CoreSimulator 캐시와 Apple 서명 Keychain 및 프로비저닝은 OS가 관리한다.

설치 SDK와 핵심 캐시를 기존 경로에서 재사용한다. 용량 측정, 선별 정리, 보존본과 재현 기준은 [디스크 보고](DEV17_DISK_USAGE_REPORT.md)에 있다.
