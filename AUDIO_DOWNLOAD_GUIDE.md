# 음성 다운로드

C04에서 트랙과 묶음의 권리 및 추가 바이트를 확인한다. C06의 플레이리스트에서도 같은 계정·트랙·버전의 기존 사본을 재사용한다. C07은 대기, 다운로드, 일시정지, 검증, 완료, 실패, 만료를 표시한다. 사용자가 요청할 때 다운로드하고, 한 번에 한 트랙을 전송한다. 앱이 백그라운드로 가면 진행 중인 전송을 닫고 검증된 부분을 유지한다.

- `POST /v1/audio/:trackId/download-grant`, `POST /v1/audio/download-rights/renew`는 최대 20개 권리와 파일 버전·SHA-256을 반환한다.
- `GET/HEAD /v1/audio/:trackId/download`는 Firebase 및 앱 세션, 승인·가시성·다운로드 권리를 재검증한다. 직접 R2 URL은 생성하지 않는다.
- 재개 시 인증된 로컬 청크 길이의 합을 Range 시작으로 보낸다. 요청에 강한 ETag로 If-Match와 If-Range를 적용한다. 206의 시작·끝·파일 전체 크기·실제 응답 길이·버전을 일치시킨다. 200 전체 응답이나 409·416을 기존 부분에 붙이지 않는다.
- 전체 파일 길이, 모든 AES-GCM 태그와 SHA-256 검증 뒤에만 완료로 표시한다. R2에는 승인된 동일 AAC 객체를 사용한다. [저장 보안](DOWNLOAD_SECURITY_GUIDE.md)

로컬에서 Firebase Auth Emulator 및 Workers를 실행하기 전에 `node tools/audio-fixtures.mjs download`를 실행하면 합성 VOICE에만 다운로드를 허용한다. Flutter 작업 폴더에서 `flutter test --dart-define=DEV10_LOCAL=true test/offline_audio_live_test.dart`로 Firebase 로그인부터 실제 R2 다운로드, 오프라인 복구와 FFmpeg 복호화 스트림 탐색을 검증한다. FFmpeg가 PATH에 없으면 `SORAMARU_FFMPEG`에 로컬 실행 파일을 지정한다.

## DEV-11 공식 발행

공식 신규 발행은 같은 mediaId로 원본을 덮어쓰지 않는다. 새 검역 트랙은 새 ID, 기존 트랙 순서 변경은 기존 ID를 유지한다. 권리 회수 시 서버가 갱신 요청을 거부한다.

## DEV-13 알림·지원·계정 삭제

S03은 C07과 같은 기존 다운로드 상태와 설정을 쓴다. 다른 저장소에 중복 설정을 만들지 않는다. 확정된 계정 삭제에서 앱의 다운로드와 계정 키를 정리한다.
