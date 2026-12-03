# DEV-17 출시 빌드 보고

대상은 기준 `cb05259feb8b0942cc8561a6ff2509085df42cb8`에서 시작한 `dev/dev-17-platform-release-validation`이다. SDK와 테스트 로그는 프로젝트 `.local/` 및 앱 빌드 디렉터리에 둔다.

| 산출물 또는 검사 | 관찰된 상태 |
|---|---|
| iOS Simulator 앱 | iPhone 17e iOS 27.2에 최종 Debug 빌드를 설치해 일본어 로그인 화면을 확인했다. 이전 시뮬레이터 합성 로그인은 약관 화면까지 검증했다. [시작 계측](IPHONE_PERFORMANCE_REPORT.md) |
| iOS Info.plist·권한·Privacy Manifest | iOS 15.0, SDK 27.2, 루프백 ATS, 잠금 재생용 `audio`, Firebase Messaging·Analytics 자동 수집 비활성 및 명세 파일 20개를 확인했다. |
| iOS 비서명 Release 앱 | 최종 소스로 다시 빌드했다. `.local/dev-17-preview/ios-unsigned/Runner.app`의 arm64 실행 파일에 StudioAudio 채널이 포함됐다. Dart AOT에서 개발 중계 헤더와 합성 Auth 키 문자열은 검출되지 않았다. |
| iPhone 개발 서명 앱 | `.local/dev-17-preview/ios-development/Runner.app`. 7일 개발용 프로비저닝과 서명을 검사했다. iPhone 13 Pro Max에서 같은 Bundle ID로 업데이트하고 합성 회원 로그인과 잠금 중 음성 재생을 검증했다. 이 서명본은 후속 플레이어 재빌드 최적화 이전에 검증했다. [iPhone 보고](IPHONE_REAL_DEVICE_TEST_REPORT.md) |
| Android ARM64 디버그 APK | `.local/dev-17-preview/android/app-debug-arm64.apk` · 111,233,191바이트. `arm64-v8a`만 포함한다. API 36 Emulator 업데이트 설치와 기존 세션 복구, 합성 피드 및 음원 재생이 성공했다. |
| Android ARM64 릴리스 시험 APK | `.local/dev-17-preview/android/app-release-test-arm64.apk` · 18,069,926바이트. 최소 API 24, 대상 API 36이다. Dart AOT에서 개발 중계 헤더와 합성 Auth 키 문자열은 검출되지 않았다. |
| Android 앱 번들 | `.local/dev-17-preview/android/app-release.aab` · 52,212,143바이트. 배포 대상 ABI `arm64-v8a`, `armeabi-v7a`, `x86_64`를 포함하며 `bundletool validate`와 `jarsigner -verify`를 통과했다. |
| Android APK v2, APK/ELF 16KB, AAB 구성 | 두 APK의 v2 서명을 확인했다. 릴리스 APK에 `zipalign -P 16 -c -v 4`를 적용했다. 릴리스 APK의 ARM64 공유 라이브러리 5개와 AAB의 3개 ABI에 포함된 공유 라이브러리 15개는 ELF LOAD 정렬이 16KB 이상이며 AAB 페이지 구성은 `PAGE_ALIGNMENT_16K`다. Gradle의 릴리스 런타임 Guava는 `33.7.2-android`다. |

Mac의 ARM64 릴리스 시험 APK는 `flutter build apk --release --split-per-abi --target-platform android-arm64 --no-pub`, 디버그 APK는 구성만 `--debug`로 바꿔 빌드했다. 번들은 `flutter build appbundle --release --no-pub`로 만들었다. 최종 소스로 재빌드한 릴리스 APK와 AAB가 기존 검증본과 바이트 단위로 같았다. 합성 회원 플로우와 재빌드 계측은 Debug에서 검증했으며, 릴리스의 `main.dart`는 승인된 운영 설정을 적용하기 전 기본 프리뷰 화면으로 시작한다.

검증한 산출물만 `.local/dev-17-preview/`에 모아 보관한다. Android 릴리스 시험 서명은 로컬 개발용이다. 실제 배포 서명, 운영 앱 식별자 및 Archive/IPA 발급은 별도 작업이다. [iOS 가이드](IOS_BUILD_GUIDE.md) · [Android 16KB](https://developer.android.com/guide/practices/page-sizes)

공개 저장소의 무료 macOS 표준 러너에 비서명 빌드 확인을 추가했다. `macos-26` ARM64와 Xcode 26.6을 사용하고 비밀이나 아티팩트 업로드를 요구하지 않는다. PR과 실행 결과는 후속 검증에 남는다. [러너 이미지](https://github.com/actions/runner-images/blob/main/images/macos/macos-26-arm64-Readme.md) · [요금 정책](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
