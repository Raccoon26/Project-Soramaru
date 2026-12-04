# 스토어 계정 삭제 검토

Apple은 앱이 계정 생성을 지원하면 앱 안에서 삭제를 제공하도록 요구한다. S08을 기타 메뉴에서 열고 요청 접수와 접근 차단을 확인한다. [Apple 심사 지침](https://developer.apple.com/app-store/review/guidelines/) · [Apple 계정 삭제](https://developer.apple.com/jp/help/app-review/guideline-reference/5-1-1-account-deletion)

Google Play의 계정 삭제 정책에 맞춰 앱과 독립된 웹 요청 경로를 준비한다. 실제 앱 또는 개발자 이름과 접수 경로가 보이는 HTTPS 주소를 확정한 뒤 Data safety에 등록하고 직접 접근과 완료 결과를 재검증한다. [Google Play 계정 삭제](https://support.google.com/googleplay/android-developer/answer/13327111) · [사용자 데이터 정책](https://support.google.com/googleplay/android-developer/answer/10144311)

정식 정책의 법적 검토, 실제 URL, iOS/Android 실기기, 운영 인증 및 보호 자료 승인을 출시 조건으로 남긴다.


## DEV-16 재검토 · 2026-12-01 JST

| 심사 항목 | 코드와 대기 사항 |
|---|---|
| Apple UGC와 Google Play UGC | 약관, 텍스트 검사, 신고·차단, 운영 조치 경로가 있다. 실제 지원 연락처와 심사 계정은 운영 승인 뒤 준비한다. [Apple 지침](https://developer.apple.com/app-store/review/guidelines/) · [Google Play UGC](https://support.google.com/googleplay/android-developer/answer/9876937) |
| 계정 삭제 | 앱 내부와 로컬 독립 웹에서 재인증 후 삭제를 접수한다. 승인된 운영 HTTPS URL과 결과 확인은 제출 전 대기다. [Apple 삭제](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion) · [Google Play 삭제](https://support.google.com/googleplay/android-developer/answer/13327111) |
| SDK·개인정보·연령 | 타사 SDK 보호·정보 수집과 정책을 실제 빌드 및 운영 흐름과 대조한다. Xcode Privacy Report 및 SDK manifest, Play Data safety, 연령·심사 접근 조건은 실제 서명 후보에서 확인한다. [Apple Privacy Manifest](https://developer.apple.com/documentation/bundleresources/privacy-manifest-files) · [Google Play Data safety](https://support.google.com/googleplay/android-developer/answer/10787469) |
| 권한과 플랫폼 | Android 릴리스 테스트 APK는 API 36을 대상으로 하고 광범위 사진·미디어 권한을 요청하지 않는다. ARM64 ELF 16KB 이상 및 APK 압축 정렬을 확인했다. iOS에는 일본어 마이크·카메라·사진 설명과 오디오 모드가 있다. OS 권한 팝업과 실제 푸시·백그라운드는 실기기 시험에 남긴다. [Play 목표 API](https://support.google.com/googleplay/android-developer/answer/11926878) · [Android 사진 선택기](https://developer.android.com/training/data-storage/shared/photopicker) · [Android 16KB](https://developer.android.com/guide/practices/page-sizes) |
| 배포 | iOS 최소 배포 타깃과 App Store 제출용 SDK의 요건은 별도로 확인한다. 로컬 Android 릴리스는 디버그 키 사용 시험 산출물이다. [Apple 제출 요구사항](https://developer.apple.com/support/upcoming-requirements/) · [기기 시험](DEV17_DEVICE_TEST_MATRIX.md) |


## DEV-17 재검토 · 2026-12-02 JST

Apple은 Xcode 26 및 iOS 26 SDK 이상, iOS 앱 배포 대상 13 이상을 요구한다. 프로젝트는 iOS 15.0을 유지한다. UGC 신고·차단·지원, 앱 내부 삭제, SDK 개인정보·권한과 연령 등급은 최종 제출에서 대조한다. [Apple 제출 요구사항](https://developer.apple.com/support/upcoming-requirements/) · [심사 지침](https://developer.apple.com/app-store/review/guidelines/)

Google Play 신규 앱·업데이트의 목표 API 36은 2026-08-31부터다. 16KB, Data safety, 심사용 계정 및 외부 HTTPS 삭제를 점검한다. 2023-11-13 이후 생성된 개인 계정에는 테스터 12명 이상이 연속 14일 참가하는 비공개 테스트 조건이 적용된다. [목표 API](https://support.google.com/googleplay/android-developer/answer/11926878) · [테스트 트랙](https://support.google.com/googleplay/android-developer/answer/14151465)
