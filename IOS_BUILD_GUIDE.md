# iOS 빌드 가이드

DEV-17 기준은 Apple Silicon, Flutter 3.50.1과 Dart 3.14.0, Xcode 27.2 및 iOS 27.2 SDK다. 저장소의 최소 배포 대상은 iOS 15.0이다. Flutter가 생성한 Swift Package Manager 프로젝트를 사용한다. Firebase iOS SDK 13 계열도 iOS 15.0을 지원한다. [Xcode 지원표](https://developer.apple.com/xcode/system-requirements) · [Firebase iOS 릴리스 노트](https://firebase.google.com/support/release-notes/ios)

프로젝트 루트에서 현재 셸에만 SDK와 캐시를 지정한다.

```sh
repo_root=$(git rev-parse --show-toplevel)
export PATH="$repo_root/.local/sdk/flutter-source/bin:$PATH"
export PUB_CACHE="$repo_root/.local/pub-cache"
export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer
cd "$repo_root/apps/mobile"
flutter --version
flutter doctor -v
flutter --suppress-analytics pub get --enforce-lockfile
dart format --output=none --set-exit-if-changed lib test
flutter analyze --no-pub
flutter test --no-pub
flutter build ios --simulator --no-pub --dart-define=DEV_MEMBERSHIP=true
flutter build ios --no-codesign --no-pub
```

Simulator와 Developer Tools에서 OS 주소와 설치 대상이 다른 것을 확인한다. Simulator에서는 `127.0.0.1`로 Mac의 합성 서버에 접속하고 `xcrun simctl install booted build/ios/iphonesimulator/Runner.app`과 `xcrun simctl launch booted dev.soramaru.bootstrap`으로 실행한다. 로컬 Debug에서 별도 Bundle ID를 설정한 경우 실제 산출물 Info.plist의 `CFBundleIdentifier`를 사용한다. 릴리스 산출물의 `MinimumOSVersion`, ATS, 권한 문구, `UIBackgroundModes`, Firebase 자동 초기화 설정, 앱과 SDK의 `PrivacyInfo.xcprivacy`를 검사한다. 서명·설치 절차와 실제 산출물은 아래 문서를 참조한다.

Xcode 27에서는 Xcode › Open Developer Tool › Device Hub에서 Simulator 화면을 열 수 있다. `DEV_MEMBERSHIP=true`로 실행한 앱에서 합성 회원 로그인·약관·프로필과 5개 탭을 확인한다. Dart 실연결 명령 및 자료 준비는 [Firebase 합성 환경 가이드](FIREBASE_EMULATOR_GUIDE.md)를 따른다. [Device Hub](https://developer.apple.com/documentation/xcode/managing-your-simulated-and-physical-devices-in-device-hub)

- [iPhone 설치](IPHONE_INSTALLATION_GUIDE.md)
- [릴리스 빌드 보고](RELEASE_BUILD_REPORT.md)
