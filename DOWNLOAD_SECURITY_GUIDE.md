# 다운로드 저장 보안

원본 AAC를 수신하면서 256KiB 청크로 AES-256-GCM 인증 암호화한다. 각 청크는 난수 nonce와 16바이트 태그를 사용한다. AAD는 계정·트랙·버전·파일 해시·길이·청크 순서를 묶는다. 부분 파일에는 완전한 암호화 청크만 이어붙이고 비정상 종료의 잔여 바이트는 마지막 완전 프레임에서 자른다. 읽을 때도 범위를 포함하는 청크만 메모리에 올린다.

설치 ID와 계정 루트 키는 OS Keychain 또는 Keystore로 보호한다. 메타데이터 키와 음성 키를 목적별로 파생하고 초안 키와 분리한다. Drift v6에는 암호화 메타데이터만 기록한다. 음성 파일과 DB는 앱 전용·백업 제외 위치에 둔다. 정상 로그아웃·세션 철회·정지·삭제 시 파일·키·로컬 HTTP 서버를 정리한다. DEV-09 이어듣기 정책은 별도다.

릴리스에서 원격 평문 HTTP, 운영 Firebase 자동 연결 및 합성 인증을 금지한다. Android는 127.0.0.1 전용 예외를 적용한다. [Android Network Security Configuration](https://developer.android.com/privacy-and-security/security-config)
