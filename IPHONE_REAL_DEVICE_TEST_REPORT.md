# iPhone 실기기 시험 보고

Xcode 27.2 CoreDevice에서 iPhone 17e와 iPhone 18 Pro는 `simulated`로 표시됐다. USB에서 실제 기기를 감지하지 못한 뒤 사용자가 Device Hub에서 무선 페어링을 완료했다. `physical`, `localNetwork`, `connected`로 확인한 실제 기기는 iPhone 13 Pro Max(iOS 27.3)다. Developer Mode와 Developer Disk Image 지원 서비스가 활성화됐고 Xcode의 네트워크 실행 대상에서 사용 가능하다. Keychain의 Apple Development 인증서는 유효하다.

사용자는 체감 지연을 보고했고 이후 시험은 시뮬레이터·에뮬레이터에서 먼저 진행하자고 요청했다. DEV-17의 실기기 기능·전력 검증 상태는 아래까지 확보했다. [성능 보고](IPHONE_PERFORMANCE_REPORT.md)

| 시험 | 실기기 증거 |
|---|---|
| 기기 인식, 개발용 서명 준비 | iPhone 13 Pro Max(iOS 27.3)의 무선 페어링, Developer Mode 및 개발 인증서 확인. 이 기기를 포함한 유효기간 7일의 개발용 프로비저닝 발급 확인 |
| 최초 설치·실행·재실행·동일 Bundle ID 업데이트 | CoreDevice 설치와 개발 프로파일 신뢰 승인 뒤 실행이 성공했다. 무선 심벌 전송이 한 번 끊겨 기존 빌드로 재시도했다. 초기 앱에서 사용자가 개발 접속 설정 오류 화면을 확인했다. 테스트 인증서를 PEM으로 전달하도록 수정한 앱을 재서명해 동일 Bundle ID로 업데이트했다. 인증된 Dart VM 위젯 트리와 사용자 화면에서 일본어 로그인·신규등록을 확인했다. 합성 세션이나 초안을 저장한 뒤 업데이트 보존을 확인하는 시험은 남았다. |
| Firebase 가입·이메일 확인·정책·프로필·세션·복구 | 사전 이메일 확인 합성 계정으로 실기기 로그인 성공. 동일 합성 계정의 Firebase Auth 조회와 D1에서 활성 상태, 약관 3건, 프로필 설정, 활성 세션 1건을 확인했다. 실기기 가입·이메일 코드·복구·철회는 남았다. |
| 5탭·58경로·9딥링크·일본어·Safe Area·회전·VoiceOver | 일본어 로그인·프로필과 하단 5개 탭 표시를 사용자가 확인했다. 58개 경로와 9종 딥링크의 실기기 전수, 회전·VoiceOver는 남았다. |
| 합성 사진 선택·카메라·HEIC·권한 거절·복구 | iPhone 피드의 기존 합성 사진이 Worker·R2에서 HTTP 200으로 전달됐다. 카메라 촬영, 새 사진 게시와 OS 권한 변경은 이어서 확인한다. |
| 마이크·AAC·임포트와 24분 분할·예약 발행 | 기록 대기 |
| 스트리밍·잠금 화면·백그라운드·Bluetooth·통화·인터럽트 | 사용자가 60초 합성 VOICE 트랙 재생과 10초 화면 잠금 중 연속 재생을 확인했다. Worker·R2의 `206 Partial Content` 응답 2건을 확인했다. 음성 경로에서 `503` 1건 뒤 `200`과 `206`이 관찰됐다. Bluetooth·통화·앱 전환 및 장시간 연속 재생은 남았다. |
| 암호화 다운로드·비행기 모드·재시작·권리 갱신과 철회 | 기록 대기 |
| 최근 재인증·계정 삭제 및 로컬/서버 데이터 정리 | 기록 대기 |
| 알림 권한·딥링크·OS 설정 이동 | 기록 대기. 운영 FCM/APNs는 승인과 자격 대기 |

계정은 `example.invalid` 또는 `soramaru.invalid` 합성 계정으로 준비한다. 실제 계정의 자격 또는 콘텐츠는 시험에 사용하지 않는다. 잠금, 통화, Bluetooth, VoiceOver 및 실제 마이크는 조작 후 관찰 증거를 남긴다. [시험표](DEV17_DEVICE_TEST_MATRIX.md) · [계정 삭제](ACCOUNT_DELETION_MATRIX.md)
