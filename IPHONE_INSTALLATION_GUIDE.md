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
