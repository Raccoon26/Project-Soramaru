# 운영 검증과 활성화 계획

운영 책임자와 권리자가 R01~R05, 일본어 법적 문서와 연락처, 비용 범위, 테스트 계획 및 운영/출시 작업을 승인하면 이 순서로 착수한다.

1. 검증 격리 대상과 종료 조건을 확정한다. 회원 및 관리자 Workers 호스트, 실제 HTTPS와 WebAuthn RP, D1과 비공개 R2, Firebase 및 APNs는 승인된 전용 프로젝트와 자격으로 구성한다. 운영 인증 검증·기밀 배포와 키 로테이션을 적용하고 로컬 합성 인증 자격이 거부되는지 확인한다.
2. 비공개 합성 계정으로 인증, 권한·독립 승인·지원·삭제와 외부 HTTPS 삭제, R2 미디어 검역·비공개 Range·권리 철회를 시험한다. 실제 FCM/APNs의 권한, 토큰 교체, 포그라운드·백그라운드·종료 전달과 잠금 화면 표기를 시험한다.
3. 실제 Workers 요청과 CPU, D1 읽기·쓰기·저장량, R2 Class A/B·저장량을 공급자 대시보드와 앱 시나리오에서 같은 기간에 대사한다. 기존 D1 100/500/1,000/5,000 MAU 일반일 쓰기는 각각 4,848/16,672/31,505/149,903행의 로컬 모델이다. 활성 미디어 예산은 팬 4GB, 공식 3GB, 운영 여유 1GB다. 70/80/90/95/98% 단계별 감축·차단, 지표 만료와 복귀를 검증한다. 월 0엔 우선, 월 300엔 범위도 별도 승인한다. [비용 모델](INTEGRATED_COST_MODEL.md) · [Workers 한도](https://developers.cloudflare.com/workers/platform/limits/) · [D1 요율](https://developers.cloudflare.com/d1/platform/pricing/) · [R2 요율](https://developers.cloudflare.com/r2/pricing/)
4. D1 Time Travel과 독립 암호화 백업을 격리 대상으로 복원한다. 최신 삭제·숨김·권리 철회 저널을 재적용하고 원본 크기·SHA·대상 격리를 대사한다. 실제 검증 기록에는 처리 시간, 손실 구간, 독립 승인과 복원 후 접근 결과를 남긴다. [재난 복구](DISASTER_RECOVERY_GUIDE.md)
5. 승인된 앱 ID·정식 서명·표시 자산과 Privacy/Data safety, 심사 계정, 연령 등급, 지원 및 계정 삭제 링크를 확인한다. TestFlight와 스토어 제출은 각각 승인 후 진행한다. [스토어 심사](STORE_COMPLIANCE_GUIDE.md) · [권리 상태](RIGHTS_STATUS.md)
