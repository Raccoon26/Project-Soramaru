# 보호된 음성 스트리밍

DEV-09는 인증된 Worker 중계를 선택했다. 인증 결과와 트랙 ID로 D1의 발행 상태, 게시 시각, 권리 유효기간, 확인된 공식 정체성, 차단, 승인된 저장 객체를 확인한다. Firebase ID 토큰과 앱 세션은 각각 Authorization 및 X-App-Session 헤더로 전달한다. 재생 권한 응답은 경로·트랙·콘텐츠·미디어 버전을 포함한다. 요청이 도착할 때마다 권한을 다시 평가한다.

| 요청 | 응답 |
|---|---|
| GET | 200, 전체 Content-Length, R2 본문 스트림 |
| HEAD | GET과 같은 표현 헤더, 본문 없음 |
| 단일 범위 | 206, Content-Range·부분 Content-Length, 폐구간·열린 끝·suffix |
| 형식 또는 만족 불가 범위 | 416, Content-Range: bytes */size |
| 다른 ETag의 If-Range | 200, 현재 객체 |
| 권한·세션 실패 | 공통 JSON 401/403/404 |
| 반복 요청·제한·저장 장애 | 공통 JSON 429/503 및 Retry-After |

성공 응답은 private, no-store, Accept-Ranges: bytes, nosniff, SHA-256 강한 ETag를 제공한다. 여러 범위를 한 요청에서 제공하지 않는다. R2는 Worker 응답으로 스트림을 연결하므로 핸들러가 음성 전체를 배열로 만들지 않는다. 연결이 끊기거나 헤더가 만료되면 로컬 세션 공급자가 새 헤더를 가져오고 남은 위치에서 새 요청을 연다.

직접 서명 모드는 DEV-09 운영 경로에서 발급량 0으로 유지한다. DEV-10/15에서 비교할 경우 전용 검증, 짧은 TTL, 수명 내 반복 GET과 철회 지연, R2 Class B, 공급자 지표 최신성, 비밀키 순환을 검토한다. 진행 중인 HTTP 스트림과 이미 버퍼된 음성은 서버 측 철회가 즉시 도달하기 어려운 범위다. 새 요청과 이어듣기 검사는 현재 권한을 요구한다. 재생 중 3분마다 권한을 갱신하고 차단·권리 철회를 발견하면 멈춘다. 공급자 카운터 및 CPU는 운영 승인 후 측정한다. [R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/).


## DEV-10 별도 권한

인증 다운로드는 별도 다운로드 접근·기능 플래그·예산을 적용한다. 기존 스트리밍과 R2 객체는 공유한다. If-Match로 미디어 버전을 확인하고 If-Range가 어긋난 본문을 이어붙이지 않는다. [다운로드 계약](AUDIO_DOWNLOAD_GUIDE.md).

## DEV-11 공식 발행

공식 신규 트랙은 기존 승인된 R2 객체의 바이트 Range API를 사용한다. 컨테이너 끝의 메타데이터는 플레이어가 별도 Range로 읽을 수 있다. [인코딩](AUDIO_ENCODING_GUIDE.md)
