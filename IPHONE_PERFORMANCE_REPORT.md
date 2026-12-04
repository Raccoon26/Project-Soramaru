# iPhone 성능·전력 시험 보고

실제 시험 대상은 Wi-Fi로 연결된 iPhone 13 Pro Max(iOS 27.3)다. 합성 회원 화면에 진입한 시점의 Flutter Debug Dart 힙은 사용 183.22MiB, 할당 189.39MiB, 외부 메모리 0.07MiB였다. 앱 전체 메모리, 프로파일 빌드, CPU·배터리 지표는 추가 측정이 필요하다. Xcode Instruments에서 App Launch, Time Profiler, Allocations 및 Power Profiler 템플릿을 확인했다.

| 측정 | 조건과 기록할 값 |
|---|---|
| 시작과 상호작용 | 프로세스 없는 시작과 백그라운드 복귀를 각 5회 기록한다. 첫 화면 표시, 탭 전환, 긴 게시판·댓글, 검색, 확대 및 탐색은 같은 합성 입력으로 비교한다. |
| 오디오와 네트워크 | VOICE·RADIO 첫 재생, 반복 Range, 탐색, 다운로드와 오프라인 재생을 비교한다. 시작 지연, 전송 바이트, Range 요청 및 Worker의 로컬 D1/R2 작업량을 기록한다. |
| 메모리·CPU | Instruments의 앱 기동과 반복 작업을 캡처한다. 초기 안정 시점, 최고치, 30분 반복 후와 로그아웃 후의 메모리 및 CPU를 표기한다. |
| 전력·발열 | 밝기·음량·Wi-Fi를 고정한다. 가벼운 게시판 조회와 30분 이상 RADIO, 화면 잠금, 다운로드 및 녹음을 관찰한다. 시작·종료 잔량, 충전 상태, 발열 상태, 재생 중단을 기록한다. |

빌드 모드, 모델, OS, 측정 시점과 화면 상태를 로그에 함께 남긴다. USB 충전 중에는 배터리 잔량 감소를 구동 전력으로 환산하지 않는다. [기기 결과](IPHONE_REAL_DEVICE_TEST_REPORT.md) · [기존 비용 모델](INTEGRATED_COST_MODEL.md)

## 시뮬레이터 재현 및 최적화

무선 iPhone Debug 시험에서 `audio` 요청 1건이 `503`과 5,687ms를 기록했다. 같은 시험 환경의 `community` 및 `member-services` 요청에서도 1초 이상 걸린 사례가 있었다. Flutter CLI의 이전 무선 세션은 VM 검색 시간 초과 뒤 종료됐다. 사용자가 실기기 시험을 멈추고 시뮬레이터·에뮬레이터에서 우선 확인하기로 했다. 계측 데이터는 Flutter가 권장하는 실제 기기의 Profile 모드에서 추후 다시 수집한다. [Flutter 성능 프로파일링](https://docs.flutter.dev/perf/ui-performance)

Mac의 루프백에서 Firebase·Worker·D1·R2에 연결해 합성 회원으로 각 요청을 10회씩 실행했다. 응답 본문을 모두 수신하기까지 피드 중앙값/최대 22.6/69.2ms, 미확인 알림 14.5/23.5ms, 음성 목록 12.1/16.7ms, 재생 권한 확인 12.7/45.9ms, 1KiB Range 17.2/27.3ms였다. 원시 측정은 `.local/dev-17-preview/logs/latency-local-debug-loopback.json`에 있다.

앱을 다시 앞으로 가져오면 피드 기존 행을 유지한 채 한 번만 갱신하도록 수정했다. 실패하면 기존 행을 숨기고 재시도를 표시한다. 음원 구간 요청이 같은 HTTP 연결을 재사용하도록 했고, 세션 무효화 즉시 새 요청과 데이터 전달을 차단하는 경계를 검증했다. [피드 회귀 시험](apps/mobile/test/community_test.dart) · [음성 구간 시험](apps/mobile/test/offline_audio_test.dart)

수정본을 iPhone 17e 시뮬레이터의 iOS 27.2 Debug 모드에서 실행해 일본어 로그인 UI를 확인했다. `flutter run --trace-startup`에서 첫 프레임 래스터 처리는 피드·네트워크 수정본 1회 2.72초, 플레이어 수정까지 적용한 최종본 1회 7.06초였다. 최종 측정 시 Mac에서 Android 시험과 Flutter 회귀 검사가 함께 실행됐다. 초기화와 첫 프레임 제출은 각각 2.87초와 5.79초로 기록됐다. 실기기 Time Profiler는 앞선 디버그 세션 종료 뒤 대상으로 지정한 앱 프로세스를 찾지 못했다. 실기기 Profile, 배터리 및 발열 수치는 남았다. [시뮬레이터와 실기기 결과](CROSS_PLATFORM_DEVICE_TEST_REPORT.md)

## Android 플레이어 재빌드 계측

API 36 ARM64 에뮬레이터 Debug 모드에서 같은 60초 합성 트랙을 재생했다. Flutter Inspector의 `Flutter.RebuiltWidgets` 이벤트를 계측기 활성화 직후의 초기 프레임을 제외하고 6초씩 수집했다.

| 항목 | 수정 전 | 수정 후 |
|---|---:|---:|
| 측정 프레임 | 12 | 12 |
| 위젯 빌드 호출 합계 | 3,168 | 84 |
| 전체 플레이어 목록 | 12 | 0 |
| 표지 위젯 | 12 | 0 |
| 타임라인 슬라이더 | 12 | 12 |

위치와 버퍼 갱신을 타임라인과 미니 플레이어 진행 표시로 제한했다. 드래그 상태는 타임라인 안에 두고, 트랙이 바뀌면 초기화한다. 재생·일시정지·트랙 전환은 제어 영역에 반영한다. 자동 시험에서 위치를 10번 갱신하고 슬라이더를 조작할 때 플레이어 목록과 버튼이 재생성되지 않는 것을 확인했다. 업데이트로 설치한 최종 Debug APK에서도 6초간 12프레임과 위젯 빌드 84회를 재현했다. 원시 집계는 `.local/dev-17-preview/logs/android-rebuild-before.json`과 `android-rebuild-after.json`에 있다. [플레이어 회귀 시험](apps/mobile/test/audio_catalog_test.dart)

직전 Android Debug 성능 수정본에서 `adb shell am start -W`의 콜드 시작 성공 3회는 12.28초, 11.61초, 9.01초였다. 별도 1회는 12.28초에 도구가 대기를 종료했다. 백그라운드에서 같은 앱을 다시 연 1회는 3.06초였다. 최종 APK는 Mac에서 iOS와 Flutter 시험이 진행된 상태에서 콜드 시작 1회에 22.15초 걸렸다. 다른 빌드를 마친 뒤 에뮬레이터를 유지하고 앱 프로세스만 종료한 시작은 11.17초, 3.76초, 3.43초였다. `am start -W`의 액티비티 보고값이며 첫 입력 가능 시점과 프레임 시간은 별도 측정이 필요하다. 원시 기록은 `.local/dev-17-preview/logs/android-final-sequential-cold-start.log`에 있다.

## 실제 iPhone Profile 재개

iPhone 13 Pro Max(iOS 27.3)에 기존 개발 Bundle ID의 서명된 Profile 앱을 설치했다. 앱 프로세스가 다시 시작한 `XCTApplicationLaunchMetric(waitUntilResponsive: true)` 5회는 0.817·0.891·0.838·0.897·0.865초였다. 평균은 0.862초다. XCTest를 통한 탭 5회씩과 포그라운드 복귀 5회가 통과했다. 첫 Instruments App Launch 기록은 iOS 초기화 시작부터 최초 렌더링 종료까지 0.410초였다. Instruments의 CPU 샘플에 장치의 코어 수로 성립하지 않는 값이 있어 해당 CPU 비율은 폐기했다. [Profile 계측과 원시 증거](APP_PERFORMANCE_OPTIMIZATION_REPORT.md)
