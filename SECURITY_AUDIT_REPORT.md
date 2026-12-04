# DEV-16 보안 감사

| 경계 | 검토한 동작 | 확인 근거 |
|---|---|---|
| 인증과 세션 | Firebase 서명·프로젝트·유효 시각, 에뮬레이터 분리, 세션 해시와 소유권, 최신 약관, 초기 등록 경쟁, 비밀번호 재설정, 계정 정지·삭제 | [JWT 도구](services/api/src/firebase.ts) · [회원 연동](services/api/test/firebase-integration.mjs) · [인증 구현](services/api/src/membership-api.ts) |
| 객체 접근 | 차단·삭제·숨김·비공개 폴더, 인용, 첨부 부모, 알림 딥링크, 신고 본문, 회원증, 카드 | [공통 가시성](services/api/src/visibility.ts) · [상호작용](services/api/src/interactions.ts) · [사진 권한](services/api/src/photo-access.ts) · [알림](services/api/src/notifications.ts) |
| 비공개 사진·음성 | 예약 소유권, SHA·MIME 및 구조 검사, 승인 전 격리, 단일 Range, 미디어 접근과 다운로드 권리 분리 | [사진 검사](services/api/src/photo-format.ts) · [음성 검사](services/api/src/audio-format.ts) · [오프라인 권리](services/api/src/offline-rights.ts) |
| 운영자와 발행자 | Firebase 신원과 WebAuthn, 세션 쿠키, 허용 Origin, 각 작업의 범위, 단계 인증, 독립 승인, 권리 철회와 사칭 금지 | [운영 인증](apps/admin/server/auth.ts) · [공식 권한](services/api/src/official-authorization.ts) · [운영 테스트](services/api/test/staff.test.mjs) |
| 입력과 공개 표면 | JSON·경로·method·단일 Range 상한, 바인딩된 D1 SQL, 커서 서명, 외부 지원 폼 CSP, 선택적 로그 메타데이터, 계정·네트워크·작업별 제한 | [HTTP](services/api/src/http.ts) · [커서](services/api/src/paging.ts) · [요청 제한](services/api/src/rate.ts) · [권한 표](API_AUTHORIZATION_MATRIX.md) |
| 복구 | 별도 격리 D1/R2, 암호화·무결성·독립 검증 헤드, 삭제/숨김/권리 변경 재적용, 세션 초기화 | [저널](tools/recovery-journal.mjs) · [통합 복구 시험](tests/chunk-backup.test.mjs) |

실증한 네 수정의 재현 조건과 검증은 [오류 보고](BUG_FIX_REPORT.md)에 있다. 오프라인 권리는 최대 72시간이고 절대 세션·콘텐츠 만료보다 길게 발급되지 않는다. 오프라인 상태에서 발생한 원격 권리 변경은 재접속하거나 기존 임대가 만료될 때 적용된다. 회원 미디어 전달은 현재 인증 중계를 사용하며 직접 R2 서명 활성화는 별도 조건이다. 운영 담당자 보안 키·APNs·실 HTTPS·공급자 비용과 한도는 [출시 차단 목록](RELEASE_BLOCKERS.md)에 있다.


## 공급망 및 공개 이력

- npm 운영과 전체 패키지 0건, Pub 잠금 118개 0건, 보정 뒤 Android Maven 런타임 117개 0건이다. 조회 당시 공개된 취약점과 일치하는 항목을 집계했다. Guava는 라이선스가 같은 Android 변형으로 제한적으로 갱신했다. [공식 Guava 공지](https://github.com/google/guava/security/advisories/GHSA-xxph-c9ww-hj94)
- Firebase CLI 15.37.0의 중간 14건은 로컬 loopback·CI 합성 전용이다. 운영 번들과 브라우저 런타임에서 제외한다. 인증 에뮬레이터의 잠금 구성과 제한은 [Firebase 안내](FIREBASE_EMULATOR_GUIDE.md)를 따른다.
- 출시 APK의 AOT에서 디버그 양성 표식을 대조했다. 릴리스 네트워크 설정의 평문 예외는 기기 내부 오디오 프록시 127.0.0.1로 한정한다. 테스트 서명, 실제 배포 키, 운영 환경의 인증서와 비밀값은 별개다.
- 공개 기준 이력은 브랜치·태그·PR 참조 35개에서 도달한 46개 커밋·1,201개 blob을 조사했다. 원본 54개가 기록과 일치했고 허용된 합성 및 기본 바이너리만 확인했다. Gitleaks에는 일치 항목이 없었다.


## DEV-17 공개 이력과 사설 HTTPS

코드 통합 재개에서 로컬 후보의 변경·미추적 파일만 레드액션을 적용한 Gitleaks로 검사했다. Git의 참조 원본 경로 추적은 0건이다. 실제 기기 ID, 서명, 원시 결과, 합성 계정 파일과 개발 중계 자격은 무시된 로컬 경로에 보관한다. 작업 시점의 원본 자료 자체 해시 확인과 최신 PR 헤드 CI는 별도로 기록한다.

공개 광고 참조 37개와 병합 포함 48커밋 Gitleaks 검사에서 비밀과 보호 원본 경로를 찾지 못했다. npm 0건, 개발 전용 Firebase CLI 15.37.0 중간 14건, Pub 잠금의 OSV 0건이다. 사설 TLS 중계는 앱 전용 인증서 및 접속 키를 검사한 후 회원·Firebase 합성 API만 전달한다. [설치 가이드](IPHONE_INSTALLATION_GUIDE.md)
