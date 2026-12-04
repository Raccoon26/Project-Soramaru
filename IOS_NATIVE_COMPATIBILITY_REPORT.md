# iOS 네이티브 호환성 보고

| 범위 | 구현과 증거 |
|---|---|
| 실행 진입 | `SceneDelegate`와 암시적 엔진 브리지에서 Flutter 플러그인을 등록한다. 기존 Swift Packages와 iOS 15.0 배포 대상을 사용한다. |
| 공식 도구 | iOS와 Android 모두 일반 네이티브 녹음·선택 채널을 등록한다. Dart 개발 인증과 합성 서버는 디버그에서만 활성화된다. 공식 발행은 기존 서버 역할·권리·검역을 거친다. |
| 녹음·변환 | AVAudioRecorder의 48kHz AAC, 일시정지·재개, HFP 입력과 AVAudioFile의 최대 90분 입력·24분 단위 분할을 사용한다. Mac AVFoundation 합성 입력에서 96/128kbps, 48kHz mono, AAC-LC를 확인했다. 24분 2초 입력을 약 8초에 분할했고 1,440초(23,384,496바이트)와 2초(94,176바이트) 두 클립이 Worker 구조 검사를 통과했다. 재생 가능한 iPhone 마이크와 Bluetooth 동작은 기기 시험에 남는다. |
| iOS 네이티브 테스트 실행 | `xcodebuild test -workspace Runner.xcworkspace -scheme Runner -destination id=<simulator> -parallel-testing-enabled NO -only-testing:RunnerTests`를 실행했다. 첫 시도는 Simulator 시험 채널이 끊겼다. 동일 Swift 패키지와 iPhone 17e Simulator를 재사용한 두 번째 시도에서 96·128kbps AAC 인코딩 및 출력 읽기 시험 1건을 통과했다. 원본 `xcresult` 두 건은 `.local/dev-17-preview/ios-native-tests/`에 있다. |
| 사진 | 사진 선택기·카메라와 ImageIO HEIF 정규화 경로가 있다. EXIF/GPS와 크기 확인은 기존 Flutter 및 R2 검역 시험에 연결된다. |
| 개인정보 | Runner manifest가 디스크 용량·파일 메타데이터 사용 사유를 표기한다. Info.plist에는 일본어 카메라·마이크·사진·개발 네트워크 문구, 백그라운드 오디오, Firebase Messaging 자동 초기화 비활성화가 있다. |

[기기 시험](IPHONE_REAL_DEVICE_TEST_REPORT.md) · [릴리스 산출물](RELEASE_BUILD_REPORT.md) · [Apple Required Reason API](https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api)
