# DEV-16 개인정보 감사

| 자료 | 수집·보호·수명 | 확인해야 할 운영 결정 |
|---|---|---|
| 로그인·기기 | Firebase 인증과 앱 세션 분리. D1은 UID·세션 해시·기기 별칭·최종 이용과 철회 상태를 관리한다. OS가 Firebase 로그인과 별도 앱 자격을 보호한다 | Firebase 운영 설정, 실제 기기 Keychain 및 Android 백업·재설치 감사 |
| 프로필·회원증 | 공개 별칭과 프로필 필드를 분리하고 본인만 회원증·가입일과 개인 카드를 조회한다. 생일은 선택한 월·일과 카드 동의만 사용한다 | 연령 및 미성년자 정책, 민감 UI 스위처/캡처 위험 검토 |
| 게시물·댓글·사진 | 본인·차단·가시성 검사, 승인 전 R2 비공개 격리, 메타데이터 제거, 인증 중계, 계정별 초안과 접근 제한 | 신고 증거의 보관 기간과 운영자 가시성 승인 |
| 검색·최근 열람·컬렉션 | 목록과 접근 정책을 적용하며 본인이 삭제할 수 있다. 폴더 공개 범위 변경을 다시 검사한다 | 운영 보존 주기 및 검색 기록의 정보 공개 검토 |
| 푸시·지원 | 잠금 화면에 민감 정보 대신 최소 요약 및 식별자. 기기 토큰 보호 저장과 만료 처리. 지원 내부 메모와 회원 답변 분리 | 실제 전송, 스토어 데이터 선언, 접수 운영자 및 보존 주기 |
| 오프라인 | 계정별 인증, 암호화 다운로드와 임대. 만료·권리 철회·계정 변경 시 재생 접근 제한 | 실제 기기의 재부팅·시계 변화·보안 저장소 및 파일 복원 검증 |
| 삭제·복구 | 앱과 로컬 외부 웹에서 재인증 후 접수. 즉시 접근 차단과 세션 철회, 제한된 삭제 배치, Firebase 제거와 최소 tombstone. 복원 시 최신 인증 저널 적용 | 실제 HTTPS 삭제 주소, 완료 통지, 담당자·권리 보류 해소, 백업 및 독립 저널 정책 |

필드·테이블별 세부 보존 대상은 [개인정보 인벤토리](PRIVACY_DATA_INVENTORY.md)와 [삭제 매트릭스](ACCOUNT_DELETION_MATRIX.md)에 있다. 권리 검토 중에도 Firebase 신원 정리를 수행한다. 공식 저작물·법정 보존 결정과 동시에 보존되는 자료는 최소 접근과 의무 기간을 별도 승인한다. 로컬 합성 데이터는 실제 계정의 동의 증거로 쓸 수 없다.

스토어 제출 전 운영자가 실제 데이터 흐름과 SDK 수집 항목을 확정하고 일본어 개인정보 정책, 계정 삭제 웹 및 스토어 서술을 일치시킨다. Apple 앱 내부 계정 삭제와 Google Play 앱·웹 삭제, 사용 범위 및 제3자 SDK 표기를 확인했다. [Apple 계정 삭제](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion) · [Google Play 계정 삭제](https://support.google.com/googleplay/android-developer/answer/13327111) · [Google Play Data safety](https://support.google.com/googleplay/android-developer/answer/10787469)


## DEV-17 iOS 설정

Runner의 Privacy Manifest가 파일 메타데이터와 저장 여유 검사 사유를 선언한다. 앱·SDK 개인정보 선언 및 최종 IPA 이전 설정은 [네이티브 보고](IOS_NATIVE_COMPATIBILITY_REPORT.md)와 [빌드 보고](RELEASE_BUILD_REPORT.md)에 기록한다. 실제 권한·Keychain·앱 스위처 검증은 [iPhone 시험](IPHONE_REAL_DEVICE_TEST_REPORT.md)에 연결한다.
