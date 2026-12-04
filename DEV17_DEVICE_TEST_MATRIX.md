# DEV-17 실기기 시험표

DEV-16에서 이 표의 실기기 항목은 미실행이다. 모델과 OS, 테스트 빌드 SHA, 글자 크기, 네트워크, 결과·재현 근거를 기록한다. 합성 전용 계정과 자산을 사용한다.

| 시험 | Android | iPhone/iPad | 합격 기준 |
|---|---|---|---|
| 빌드·설치·저장 | 최소 SDK 근처와 API 36 기기. APK, AAB 내부 검증 및 릴리스 키 | Simulator, 무서명, 선택된 실기기의 개발 서명 | 합성 자격의 릴리스 접근 차단, 설치·업데이트·복구의 키 혼용 없음 |
| 접근성 및 일본어 | TalkBack, 큰 글꼴, 디스플레이 확대·동작 축소 | VoiceOver, Dynamic Type, 동작 줄이기, iPad 분할 화면 | 320/390/430/768 폭과 100/130/200%에서 필수 조작·오류·포커스 보존 |
| 내비게이션 및 인증 | 실제 App Links와 시스템 뒤로 | Universal Links와 제스처 뒤로 | 5탭 독립 상태, 9종 링크, 보호 URL 재인증·철회 후 안전 복귀 |
| 사진·첨부 권한 | 사진 선택기·카메라, 프로세스 회수 후 결과 | PHPicker 제한 접근·권한 변경, HEIC/카메라 | 거절·취소·저장 여유 부족 처리, EXIF 제거·회전 품질, 계정 격리 |
| 녹음·인코딩 | Media3/Microphone, Bluetooth·통화·저장 부족 | AVFoundation/AVAudioSession, Bluetooth·통화·저장 부족 | 원본 손실 없이 보존·취소, 96/128kbps와 검사·발행, 예약 시각 일치 |
| 음성·오프라인 | 잠금 화면·미디어 알림, 이어폰·차량 제어·OEM 백그라운드 | Control Center·잠금 화면, 인터럽트·Bluetooth, 앱 강제 종료 | Range 탐색·이어서·재부팅, 72시간 상한·권리 회수, 자격과 캐시 격리 |
| 알림 | 허용·거절, 종료 복귀, FCM 운영 자격 승인 후 | APNs와 FCM, foreground/background/terminated 승인 후 | 민감 내용 없이 표시, 수신자만 읽음, 권리 철회 후 링크 차단 |
| 속도·저장·전력 | 개발 프로파일, 30분 재생 및 업로드 병행 | Instruments, 30분 재생 및 업로드 병행 | 성능·메모리 최고치·발열·배터리와 재접속 지표 기록, 누수·재생 중단 없음 |
| 개인정보·스토어 | Data safety, APK 권한, 기기 변경·백업 복원 및 외부 HTTPS 삭제 | Privacy Report, 앱 내부 삭제, 캡처·앱 스위처와 Keychain | 삭제·세션 철회·재설치 시 남은 자격과 데이터가 다른 계정에 노출되지 않음 |
| 관리자 | Chrome과 실제 FIDO2 키 또는 승인된 동기화 패스키 | Safari와 실제 패스키, 별도 운영 호스트 승인 후 | HTTPS Origin/RP 일치, 두 사람 승인, 키 철회 및 복구 증거 |


## DEV-17 실행 결과

| 검증 환경 | 관찰한 범위 | 보류 중인 검증 |
|---|---|---|
| iPhone 13 Pro Max · iOS 27.3 · Profile | 개발 서명·실행, 합성 회원 세션, 하단 5탭, 반복 검색 및 스크롤, 카메라 촬영·게시물 업로드·EXIF 제거, 합성 톤 녹음·일시정지·재개·미리 듣기·초안에 추가 | 사진 선택기·HEIC·권한 전환, 오프라인·계정 삭제·알림·접근성, Bluetooth와 인터럽트, 세부 성능과 장시간 전력 |
| Android API 36 에뮬레이터 | 설치·업데이트, 합성 피드와 음성, Android용 APK·AAB 검증 | Android 실기기 `PENDING — BEFORE ANDROID RELEASE`. 실제 권한, 배터리 및 접근성 포함 |
| 운영 서비스 | 사용자 승인 전으로 대기 | 실제 자격, 스토어·도메인, R01~R05 권리 승인 |

[iPhone 시험](IPHONE_REAL_DEVICE_TEST_REPORT.md) · [플랫폼 시험](CROSS_PLATFORM_DEVICE_TEST_REPORT.md) · [기기 성능 및 전력](IPHONE_PERFORMANCE_REPORT.md)

코드 통합의 iPhone 핵심 검증은 합성 회원 두 계정 격리, 5탭 전환과 포그라운드 복귀, 스크롤 위치 유지, VOICE 탐색·일시정지, 미니/전체 플레이어, 잠금과 시스템 제어까지 통과했다. 전체 실기기의 보류 항목과 각 플랫폼 출시 조건은 표에 남는다.
