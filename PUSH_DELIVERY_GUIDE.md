# 푸시 전달

D1 Outbox 처리와 OS 발송 상태를 구분한다. 홀수 2분 주기의 로컬 Cron은 삭제를, 짝수 2분 주기는 알림 투영을 처리한다. 로컬 Vite의 `/cdn-cgi/local/scheduled?format=json&cron=...`에서 호출하며 배포 전 승인된 주기를 설정한다.

FCM HTTP v1 어댑터는 고정 주소, 서버 서비스 계정의 제한된 OAuth 범위, 단기 토큰과 만료 전 갱신을 사용한다. 자격이 없으면 발송하지 않는다. 일반 배달은 일본어 안내와 알림 ID만 담는다. 앱 내 알림 읽음은 발송 결과와 독립적이다. 공용 알림도 권한과 수신 설정을 확인하는 토큰별 제한 배치를 사용한다. Topic은 회원 전용 이벤트에 사용하지 않는다.

실제 발송 전 수신 권한과 설치 버전을 다시 본다. 전송은 동시 작업 수를 제한하고 최대 5회만 시도한다. 429는 Retry-After를 따르고, 5xx 및 타임아웃은 제한적으로 다시 시도한다. 잘못된 페이로드와 명시적으로 등록 해지된 토큰을 구분한다. OS가 이미 표시한 알림을 서버에서 회수할 수 없으며 중복 외부 전달도 남을 수 있다.

Android는 13 이상 알림 권한과 5개 채널을 사용한다. iOS는 승인된 배포 서명에서 Push Notifications capability와 APNs 자격을 연결해야 한다. 포그라운드는 알림함을 새로고침하고 배경·종료 상태는 앱 진입 시 서버에서 ID를 확인한다. FlutterFire의 자동 초기화와 Analytics를 비활성화한다. 플랫폼과 운영 FCM/APNs 연결은 출시 검증이다. [Firebase HTTP v1](https://firebase.google.com/docs/cloud-messaging/send/v1-api) · [Flutter 수신](https://firebase.google.com/docs/cloud-messaging/flutter/receive-messages)
