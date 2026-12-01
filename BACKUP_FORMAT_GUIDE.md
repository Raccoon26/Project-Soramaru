# 합성 백업 포맷 v2

각 SQLite 논리 테이블을 고정된 rowid 오름차순, 최대 512행 또는 512KiB의 페이지로 읽는다. v20 마이그레이션 장부와 테이블 목록, SQLite 시퀀스, 생성 시각, 일관성 지점, 저널 체크포인트, 청크 크기·번호·종료 커서·SHA-256을 매니페스트에 둔다. v2는 읽기 전용 트랜잭션과 체크포인트된 로컬 파일의 전후 해시를 요구한다. 재개하려면 같은 파일 해시·스냅샷 시각·저널 체크포인트가 필요하다.

보관 위치는 Windows 계정 및 ACL로 접근을 한정한 E:의 `.local`이다. AES-256-GCM 청크당 무작위 96비트 nonce, 보관 ID로 파생한 데이터 및 독립 매니페스트 키, 포맷·보관 ID·테이블·순서·크기 AAD를 사용한다. 누락·순서·변조·혼합은 매니페스트와 청크 검사에서 실패한다. 압축 없는 최대 512KiB 청크 외에는 행 데이터를 메모리에 누적하지 않는다. 매니페스트 16MiB·청크 30,000개 상한은 손상 입력에 대한 구현 경계다. 같은 경로의 동시 작성은 잠금 파일로 막는다. JVM·Workers에서 실행하는 코드가 아니라 Node 24의 SQLite에 의존한다.

| 명령 | 사용법 |
|---|---|
| create | `node tools/chunk-backup.mjs create <동결 SQLite> <새 백업 디렉터리> <기준 head JSON> <스냅샷 epoch ms>` |
| verify | `node tools/chunk-backup.mjs verify <백업 디렉터리>` |
| register | `node tools/chunk-backup.mjs register <백업 디렉터리> <합성 recovery 담당자 UUID>` |
| journal | `node tools/chunk-backup.mjs journal <신뢰 최신 합성 SQLite> <백업 디렉터리> <새 journal 파일> <독립 head 위치>` |
| restore-approved | `node tools/chunk-backup.mjs restore-approved <백업 디렉터리> <승인 케이스 UUID> <새 SQLite 경로> <journal 파일> <head 파일>` |

프로세스 환경의 `SORAMARU_BACKUP_KEY`와 `SORAMARU_JOURNAL_KEY`에 독립적인 로컬 키를 주입한다. 별도 합성 테스트 저장 영역 UUID는 `SORAMARU_BACKUP_TEST_SLOT`에 준다. 키를 명령행, 브라우저, 파일 로그에 적지 않는다. 운영자 등록 및 복구는 DEV-14의 검증 매니페스트와 2인 승인 흐름을 유지한다. 갑작스런 종료로 `writer.lock`이 남으면 동일 호스트에서 해당 PID와 실행 중인 작업을 확인한 뒤 구체적인 단일 잠금 파일을 정리한다. 청크는 재개 시 검증된다.

모든 로컬 writer를 종료하고 SQLite WAL 체크포인트를 완료한 뒤 기준 시각을 확정한다. 새 합성 훈련의 기준 head에는 `sequence` 0과 0을 64개 반복한 `hash`를 사용한다. 계속되는 저널에는 마지막으로 신뢰한 `sequence`와 `hash`를 사용한다. 최신 독립 head는 해당 복구 실행 5분 이내까지 완전한 제한 이력이 있음을 확인할 수 있어야 한다.

R2는 별도 파일·매니페스트로 원본 SHA, 버전, MIME, 크기, 유효한 부모 참조를 식별한다. 암호화 사본은 짝이 되는 DB 매니페스트 다이제스트를 요구한다. v1은 작은 v19/v20 합성 DB의 기존 검증에만 유지한다. v19 복원본은 검증 이후 v20 인덱스 마이그레이션을 적용한다. [재난 복구](DISASTER_RECOVERY_GUIDE.md)

DEV-16 복원기는 게시물·댓글·콘텐츠의 현재 숨김 상태를 별도 저널 이벤트로 수집하고 재적용한다. 이 이벤트가 포함된 저널을 복원할 때는 해당 이벤트를 인식하는 DEV-16 이후 복원기를 사용한다.
