# 출시 후보 점검

DEV-00에서 배포 및 스토어 등록을 수행하지 않는다. 아래는 DEV-16/17에서 증거를 확보할 출시 게이트다.

- [ ] 앱 명칭·공식 계정/초상/음원·사진/카드·스토어 미리보기 및 배포 지역 권한이 기록되어 있다.
- [ ] 일본어 iOS/Android 디바이스에서 설치/업그레이드/저장/삭제와 다섯 탭 접근성·증대 글꼴·Safe Area·상태 전환을 확인했다.
- [ ] 앱 내 UGC 약관 동의, 필터링, 신고 및 처리, 차단, 지원 연락처가 작동한다. 심사용 테스트 회원/절차를 별도 자격으로 제공한다.
- [ ] 앱 내와 외부 계정 삭제 요청 URL·접수/검증·연계 데이터 소거·보유 기간 공개가 확인되었다.
- [ ] Mac Xcode에서 `flutter build ios --simulator`, `flutter build ios --no-codesign` 및 실제 장치 서명/설치를 검사한다. 무료 개발 테스트와 스토어 배포 자격을 분리한다.
- [ ] APNs signing key·entitlement·권한 거부·재로그인·토큰 갱신, 딥링크 검증 파일, 화면 전환을 실제 iPhone과 Android에서 확인한다.
- [ ] iOS/Android에서 AAC 96/128, 잠금 화면/이어폰/통화/백그라운드/다운로드/네트워크 만료·재시작을 확인한다. 마이크·사진 권한 설명과 앱의 배터리/메모리 사용을 측정한다.
- [ ] 개인정보 보존·연령 등급·스토어 Data Safety/Privacy Details·앱 개인정보 정책·라이선스를 승인했다.
- [ ] MFA·권한/감사 로그·시크릿 방어·R2 비용 한도·예산 차단·서비스 비상 제한·D1/R2 백업 복원을 훈련했다.
- [ ] RC 테스트 결과와 모든 요구사항의 상태를 검토했다. iOS/Google Play 가입비/계약은 서버 모델에서 제외하며 별도 승인 필요. 실제 서비스 공개/운영 배포는 이 저장소 초기 요청 범위 밖이다.

[Flutter iOS 설정](https://docs.flutter.dev/platform-integration/ios/setup) · [Apple 개발자 계정](https://developer.apple.com/help/account/basics/about-your-developer-account) · [Google Play 등록](https://support.google.com/googleplay/android-developer/answer/6112435) · [보안 정책](SECURITY_POLICY.md)

## DEV-01 이후 유지할 항목

- [ ] 출시 빌드에서 `DEV_PREVIEW`를 기본 비활성 상태로 두고 카탈로그·합성 콘텐츠 경로 비노출을 실제 기기에서 확인한다.
- [ ] VoiceOver·TalkBack의 일본어 읽기 순서, 200% 시스템 글꼴, 회전, 실제 키보드와 뷰 인셋을 확인한다.
- [ ] 실제 기기 프레임 시간·메모리·배터리를 네트워크와 재생 기능 추가 후 측정한다.

## DEV-02 이후 추가 기기 확인

- [ ] iOS 시뮬레이터 및 실기기에서 일반 화면 뒤로 스와이프, 작성 종료 확인, 전체 화면 닫기, 회전과 시스템 Safe Area를 검사한다. Android 실기기에서도 시스템 및 예측 뒤로가기, 실제 키보드와 탐색 스택을 확인한다.
- [ ] VoiceOver·TalkBack으로 탭 배지·선택·헤더·접근 제한·오류 복구의 자연스러운 읽기와 포커스 순서를 확인한다.
- [ ] 운영 Universal Links/App Links의 서명·도메인 검증, 실제 콜드/웜 전달, 재로그인, 계정 변경 및 권한 철회 후 재검증을 검사한다.
- [ ] 실제 운영 인증으로 교체된 릴리스에서 개발용 기능의 비활성 상태를 확인한다. 대표 기기에서 연속 탭 변경의 메모리·프레임 시간·배터리를 측정한다. [내비게이션 안내](NAVIGATION_GUIDE.md)

## DEV-03 이후 서버·네트워크 검증

- [ ] 승인된 별도 Cloudflare/Firebase 환경, 시크릿 최소 권한, R2 청구 조건과 공급자 관측·차단을 테스트한다.
- [ ] DEV-15의 운영 크기 데이터로 Time Travel·외부 백업·삭제 일지 재적용·미디어 대사를 훈련한다.
- [ ] Worker 운영 CPU와 D1·R2 실제 사용량, 계정 공유 및 분석 지연을 확인해 비용 여유를 조정한다.
- [ ] 출시 APK 및 iOS 구성에서 HTTPS, 앱 링크, FCM/APNs와 실제 기기 동작을 검증한다. [서버 안내](BACKEND_GUIDE.md)

## DEV-04 이후 인증 출시 조건

- [ ] Firebase 운영 프로젝트/테스트 전용 프로젝트, 실제 이메일·토큰 키·프로젝트별 요금 및 승인 조건 확인.
- [ ] 스토어 로그인 정책, 연령·미성년자 이용 기준, 최종 약관과 커뮤니티 정책 승인.
- [ ] 두 플랫폼의 Keychain/Keystore, 백업/재설치, 오프라인과 생체·키보드, 실기기 로그인 및 실제 코드 만료 확인.
- [ ] 운영 Firebase 설정, 공식 계정 승인, 관리자 WebAuthn, 권한 철회와 삭제 상태의 실제 공급자 측 효과 검증. [인증 가이드](AUTHENTICATION_GUIDE.md)

## DEV-05 팬 게시판

- [ ] 운영 도메인 승인 후 Universal/App Links와 공유 경로 검사
- [ ] iOS 백업 제외와 실제 기기 키·강제 종료, Android 복구, 실제 스크롤 프레임과 배터리 확인
- [ ] 운영 신고·처리 보존 정책과 아티스트·콘텐츠 담당자 권한 승인


## DEV-06 사진 출시 보류 사항

- iOS 실기기와 Android API 24+에서 Photo Picker·제한 접근·카메라 거절·프로세스 재생성·권한 회수 후 복구를 확인한다.
- 8가지 방향, 회전 HEIC, 광색역, 밝고 어두운 원본, 사진 내부 일본어의 가독성, 셀룰러 끊김·회전·스크린리더 및 저사양 기기 메모리·발열을 확인한다.
- Cloudflare 운영 CPU·비용과 서명기·권리 검토는 별도 승인 후 검증한다. 공식 실제 사진, 앨범 관리·사진 댓글·컬렉션의 운영 동작은 담당 DEV에 연결한다.


## DEV-07 댓글과 반응

실제 기기의 키보드·카메라·회전·스크린리더와 배터리, 외부 App Links, 공급자 CPU 및 청구량을 출시 전에 확인한다. R03 승인과 운영용 스탬프 검수, 실제 푸시의 수신자 정책 재확인이 필요하다.

## DEV-08 출시 검증

운영 승인 후 D1 trigram·실제 CPU·저장량, 실제 기기의 검색·폴더/5탭 상태·키보드·큰 글꼴·배터리를 확인한다. 공개 폴더, 양방향 차단, 로그·백업 개인정보, iOS 복구에서의 검색 이력 키를 재확인한다. R04 실제 앨범 권리와 Universal/App Links는 별도로 승인한다.


## 남은 음성 출시 확인

- [ ] Android/iOS 실제 기기 헤더·seek·잠금 화면·화면 꺼짐·전화·Bluetooth·유선 분리 시험
- [ ] VoiceOver/TalkBack, 배터리·발열·메모리, 장애 및 상태 복구 측정
- [ ] 실제 권리, 공식 발행 계정 및 음성 소스 승인
- [ ] 운영 환경에서 합성 권리 차단 및 HTTPS 재생 검증
- [ ] 공급자 R2 요청 요금, Workers CPU, D1 및 공식 콘텐츠 저장 한도 확정


## DEV-10 추가 출시 확인

- [ ] Android/iOS 실제 저장 음원 랜덤 액세스, 화면 잠금, Bluetooth 및 인터럽트
- [ ] OS 공간과 Wi-Fi 전환, 백업·복원·재부팅, 네이티브 데이터 사용량과 열·배터리
- [ ] 운영 다운로드 권리와 Ed25519 신뢰키 배포·회수
- [ ] 운영 CPU 및 공급자 청구, 무료 한도 절전 테스트

## DEV-11 공식 발행

- [ ] 실제 Android/iOS의 마이크, 통화 및 Bluetooth, 녹음·인코더 구조 호환, 저장 여유와 배터리
- [ ] 승인된 콘텐츠, 다운로드 권리 설정, 운영자와 발행자 분리 및 운영 허용 URL 검토
- [ ] 무료 Workers의 큰 음원 검역 CPU 및 R2 청구, 장기 운영 배분 승인

## DEV-12 회원 혜택

실기기에서 세로/가로·회전 잠금, 보호 화면의 계정 전환 및 화면 캡처 위험을 확인한다. 실제 행사 인증·권리 등록 및 푸시 전달은 별도 작업이다.

## DEV-13 알림·지원·계정 삭제

실제 APNs/FCM 실기기 전달, 개발 인증과 자동 연결 배제, 일본어 법적 문서와 운영자 연락처, Google Play Data safety의 HTTPS 삭제 주소, 복구 저널 승인 및 Android/iOS 전체 검증을 출시 전에 확인한다.

## DEV-14 출시 확인

- 운영 환경의 전용 HTTPS Origin/RP, DNS·실제 Firebase/Cloudflare·FCM 승인 및 배포 권한을 검토한다.
- Windows Hello, 동기화 패스키와 물리 보안 키의 인증·복구를 확인한다.
- 실제 관리자·두 번째 승인자의 신원 인수, 실물 복구 수단, 감사·보존 정책 및 R01~R05를 승인한다.
- iOS 빌드와 양 플랫폼 기기, 공식 전달 및 저장·CPU·청구량, D1 Time Travel/R2 복구를 검증한다.


## DEV-15 이후 현장 검증

- [ ] 운영 CPU·청구·실제 저장량을 승인된 읽기 전용 공급자 지표와 맞춰 본다.
- [ ] 별도 승인된 백업 장소에서 최신 삭제·철회 흐름의 신뢰 지점과 운영 D1/R2 복원·릴리스 책임을 검증한다.
- [ ] 실제 iOS/Android에서 재생 시작·탐색·다운로드 일관성, 배터리·온도·메모리와 빌드 서명을 확인한다. [복구 목표](DISASTER_RECOVERY_GUIDE.md)


## DEV-16 이후 출시 판단

- [ ] [출시 차단 목록](RELEASE_BLOCKERS.md)의 기술·기기·운영 공급자·권리와 정책 조건을 확인한다.
- [ ] [Mac 인수인계](DEV17_MAC_HANDOVER.md)와 [기기 시험표](DEV17_DEVICE_TEST_MATRIX.md)의 실제 검증과 iOS/Android 배포용 서명을 확인한다.
- [ ] [최신 스토어 정책](STORE_COMPLIANCE_GUIDE.md)에 따라 SDK Privacy Report, Google Play Data safety, 실제 HTTPS 삭제 URL, 연령 등급, 심사 접근 계정과 운영 연락처를 승인 후 준비한다.


## DEV-17 플랫폼 증거

[기기 설치·권한·접근성](IPHONE_REAL_DEVICE_TEST_REPORT.md) · [배터리·장시간 시험](IPHONE_PERFORMANCE_REPORT.md) · [서명·빌드·CI](RELEASE_BUILD_REPORT.md)
