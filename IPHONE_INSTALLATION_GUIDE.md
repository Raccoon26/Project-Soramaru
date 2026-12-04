# iPhone 개인 개발 테스트 설치

1. iOS 27 이상이면 Mac과 iPhone을 같은 Wi-Fi에 연결하고 Xcode › Open Developer Tool › Device Hub에서 ＋ › Pair Nearby Device… › iPhone을 고른다. 기기의 PIN을 Mac에 입력하고 iPhone에서 「信頼」를 선택한다. USB를 사용하거나 iOS 27 미만이면 데이터 전송을 지원하는 케이블로 연결하고 같은 신뢰 절차를 따른다. [Apple Device Hub 페어링](https://developer.apple.com/documentation/xcode/managing-your-simulated-and-physical-devices-in-device-hub)
2. Xcode의 Settings › Accounts에서 본인의 Apple Account로 직접 로그인한다. 무료 자격이면 Personal Team에서 Manage Certificates › ＋ › Apple Development를 선택한다. Apple 계정 인증과 기기 코드는 해당 Apple 화면에서 입력한다. 인증서 체인이 빠졌으면 Keychain의 Apple Development 발급자가 WWDR G3인지 확인하고 Apple의 정식 G3 중간 인증서를 기본 신뢰 정책으로 추가한다. [Apple WWDR](https://developer.apple.com/help/account/certificates/wwdr-intermediate-certificates) · [Apple PKI](https://www.apple.com/certificateauthority/)
3. Device Hub의 Physical Devices 필터에서 iPhone을 선택한다. iPhone에서 設定 › プライバシーとセキュリティ › デベロッパモード를 켜고 재시동 뒤 「オンにする」를 승인한다. 첫 무선 페어링에서 이 메뉴는 Mac에서 검색을 시작한 뒤 나타날 수 있다. [Developer Mode](https://developer.apple.com/documentation/xcode/enabling-developer-mode-on-a-device)
4. `.local/ios-debug-signing.xcconfig`에 `DEVELOPMENT_TEAM`, `CODE_SIGN_STYLE = Automatic`, 개인 개발 시험에만 쓸 `SORAMARU_DEBUG_BUNDLE_IDENTIFIER`를 지정한다. `.local/`은 Git에서 제외한다. Xcode Debug 구성 또는 아래 Flutter 명령으로 팀과 기기를 적용한다. 테스트 이름은 `開発プレビュー`다.

```sh
flutter run --debug --no-pub -d <device> \
  --dart-define-from-file=../../.local/dev-17-preview/iphone-bridge/defines.json
```

iPhone의 Flutter Debug 앱은 Xcode의 Run 또는 `flutter run`에서 디버거를 연결해 실행한다. `flutter run`도 Mac의 Xcode 도구를 사용한다. 초기 무선 실행에서 Xcode가 Device Support 심벌을 복사할 수 있다. 서명한 앱의 프로세스를 시작했다는 CoreDevice 응답과 Flutter 첫 화면 표시를 각각 확인한다. iOS가 개발자 프로파일을 신뢰하라고 요청하면 iPhone의 設定 › 一般 › VPNとデバイス管理 › デベロッパApp에서 본인 계정의 프로파일을 확인한다. [Flutter iOS 설정](https://docs.flutter.dev/platform-integration/ios/setup) · [Flutter iOS 디버깅](https://docs.flutter.dev/platform-integration/ios/ios-debugging)

개발용 앱을 업데이트하거나 프로비저닝이 만료되면 같은 팀과 Debug Bundle ID로 다시 빌드하여 설치한다. 업데이트 검증에서는 기존 앱을 유지해 합성 초안 및 테스트 세션 보존을 확인한다. 제거 시험을 하려면 개발용 테스트 앱만 확인하고 해당 앱의 시험 자료 영향에 동의한 뒤 진행한다. Apple 안내상 무료 Personal Team은 App ID 10개, 기기 3대, 기기당 설치 앱 3개를 허용하며 프로비저닝은 발급 후 7일에 만료된다. 운영 APNs, TestFlight 및 정식 배포는 별도의 자격과 승인이 필요하다. [Personal Team 제한](https://developer.apple.com/help/account/basics/about-your-developer-account) · [지원 capability](https://developer.apple.com/help/account/reference/supported-capabilities-ios/)

## 합성 서버 연결

Mac에서 `npm run auth:emulator`와 `npm run auth:worker`를 시작한다. 관리자 웹은 `npm run dev:admin`으로 Mac 루프백에서 연다. [Firebase 환경](FIREBASE_EMULATOR_GUIDE.md)

iPhone 테스트는 승인된 사설 Wi-Fi에서 프로젝트 전용 HTTPS 중계를 사용한다. `.local/dev-17-preview/iphone-bridge/`에 Mac 인터페이스 IPv4가 들어간 `host.txt`, 임의 32바이트 hex의 `access-key.txt`, 같은 주소를 IP SAN으로 가진 단기 X.509 인증서 `server-cert.pem`과 `server-key.pem`을 생성한다. 권한은 소유자에 한정한다. `defines.json`에는 `DEV_MEMBERSHIP=true`, `DEV_IOS_DEVICE_HOST`, `DEV_IOS_DEVICE_KEY`, DER 인증서를 Base64 인코딩한 `DEV_IOS_DEVICE_CERT`를 넣는다. 저장소 루트의 `node tools/iphone-local-bridge.mjs`는 지정한 사설 인터페이스의 9443에서 이 파일을 사용한다. 접속 키가 있는 회원 API와 제한된 Firebase Auth REST 경로가 Mac의 loopback 서비스로 연결된다. HTTPS 인증서는 앱 프로세스에서 검증하며 iPhone의 시스템 신뢰 설정을 사용자가 바꿀 필요가 없다. 시험 후 중계를 종료한다.

앱은 설정에 들어 있는 단일 DER 인증서를 PEM으로 변환해 Dart TLS 컨텍스트에 넣고 테스트 인증서로 중계의 신원을 확인한다. `ローカルネットワーク` 권한 창이 나타나면 이 개발 앱의 접근을 허용한다. [고정 Dart SDK의 TLS 인증서 처리](https://github.com/dart-lang/sdk/blob/fa8c1270c374c1346931583a17c3b7f278d3822d/runtime/bin/security_context.cc#L2451)

## 실제 iPhone Profile 자동 시험

기존 합성 중계를 Mac에서 시작하고 로컬 define 파일에 `DEV_MEMBERSHIP=true`와 `DEV_MEMBERSHIP_PROFILE=true`를 모두 설정한다. 처음 준비하거나 Wi‑Fi 주소가 바뀌면 중계를 종료하고 `python3 tools/prepare-iphone-relay.py --interface en0`를 실행한다. 이 도구는 기기에 지정할 단기 신뢰 앵커와 IP SAN을 갱신한다. 중계를 다시 시작한 뒤 기존 개발 앱의 Bundle ID를 맞추는 서명 설정을 `.local/ios-debug-signing.xcconfig`에서 사용한다.

`phone_id`에 Xcode의 실제 iPhone 대상을 지정한다. SDK와 Pub 환경은 iOS 빌드 가이드와 동일하게 설정한다. `--config-only`로 Flutter 설정을 작성한 뒤 Xcode가 앱과 UI 시험 러너를 한 번 빌드한다.

```sh
repo_root=$(git rev-parse --show-toplevel)
cd "$repo_root/apps/mobile"
flutter build ios --profile --no-pub --config-only \
  --dart-define-from-file="$repo_root/.local/dev-17-preview/iphone-bridge/profile-defines.json"
xcode_work="$PWD/build/ios"
xcodebuild -workspace ios/Runner.xcworkspace -scheme RunnerProfileUI \
  -configuration Profile -destination "platform=iOS,id=$phone_id" \
  -derivedDataPath "$xcode_work" -clonedSourcePackagesDirPath "$xcode_work/SourcePackages" \
  -skipPackageUpdates -disableAutomaticPackageResolution -allowProvisioningUpdates \
  -parallel-testing-enabled NO BUILD_DIR="$xcode_work" build-for-testing
cd "$repo_root"
plan=$(find apps/mobile/build/ios/Build/Products -maxdepth 1 -name 'RunnerProfileUI_*arm64.xctestrun' -print -quit)
python3 tools/run-ios-profile-ui.py "$plan" --device "$phone_id" \
  --result .local/dev-17-preview/iphone-performance/profile-run.xcresult
```

앱에 활성 합성 세션이 없으면 `--credentials`에 정책 동의와 프로필 설정이 끝난 `example.invalid` 시험 계정 파일을 전달한다. 값은 권한을 제한한 임시 테스트 계획으로 전달하며 실행 뒤 삭제한다. 반복 시험에는 다른 결과 경로를 지정하고 `--only-testing RunnerUITests/MemberProfileUITests/testMemberSessionAndTabs`로 일부만 실행할 수 있다. 원시 결과와 스크린샷은 `.local/`에 보존한다. `soramaru.tab.*` 식별자로 화면 언어와 무관하게 탭을 찾는다. Android 자동화에서는 앱 내 Flutter 시험과 같은 접근성 식별자를 활용하고 OS 권한 창과 성능은 플랫폼별로 기록한다. [XCUIAutomation](https://developer.apple.com/documentation/XCUIAutomation) · [성능 기록](APP_PERFORMANCE_OPTIMIZATION_REPORT.md)

카메라 시험은 iPhone 후면에 합성 표적만 놓고 화면 공유를 끈 뒤 `--camera-ready`를 전달한다. 마이크는 주변 대화가 없는 환경에서 승인된 합성 톤 파일을 `--microphone-tone`에 지정하고 `--studio-credentials`에 합성 아티스트 계정을 전달한다. 두 옵션은 러너가 보존하는 화면 자료를 스크린샷으로 제한한다. `--capture-preview-dir`에 새 `.local/` 하위 폴더와 `--app-bundle`에 해당 개발용 Bundle ID를 주면 합성 시험의 96/128kbps 미리 듣기 파일을 보존할 수 있다.

합성 RADIO 반복 시험은 `--radio-endurance-seconds 1800 --only-testing RunnerUITests/MemberProfileUITests/testSyntheticRadioEndurance`로 실행한다. 30초를 지정해 경로와 기기 상태를 먼저 확인할 수 있다. 시험은 승인된 합성 트랙만 재생하며 실행 시간, 배터리 수준과 충전 상태, 온도 구간을 기록한다. 화면 잠금, 이어폰 분리 및 실제 통화는 별도 기기 관찰로 기록한다. [배터리 API](https://developer.apple.com/documentation/uikit/uidevice) · [XCUIDevice 버튼 지원](https://developer.apple.com/documentation/xcuiautomation/xcuidevice/button)

`--alternate-credentials`에 다른 합성 계정을 전달하면 `testCoreMemberSessionIsolation`이 두 회원의 로그인·로그아웃·재실행·프로필 격리를 비교한다. 플레이어에서는 XCUI 접근성 요소를 우선 사용한다. iOS의 앱 스냅샷에서 Flutter 접근성 트리가 비는 경우 앱 자체에서 캡처한 화면의 제목·상태·위치 표시를 Vision으로 확인한다.
