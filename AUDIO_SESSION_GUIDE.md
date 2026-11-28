# 오디오 세션과 앱 수명주기

Android는 mediaPlayback 포그라운드 서비스, WakeLock 권한, MediaSession 및 알림 채널을 구성한다. 잠금 화면 및 이어폰의 이전·이후·재생·일시정지는 동일 핸들러로 들어온다. iOS는 오디오 백그라운드 모드와 speech 세션을 사용한다. iOS에서 AVURLAsset의 헤더 전달은 just_audio의 네이티브 구현에 의존한다. 출시 전 iOS에서 HEAD, 최초 GET, seek, 네트워크 전환 모두에 두 인증 헤더가 남는지 검증한다. [audio_service](https://pub.dev/packages/audio_service) · [just_audio](https://pub.dev/packages/just_audio).

연결 해제는 자동으로 일시정지하고 스피커로 이어서 재생하지 않는다. 오디오 방해 시작 시 사용자가 이전에 재생한 경우에만 재개 후보가 된다. 사용자의 수동 일시정지·종료, 유형 불명, 계정 변경 및 권한 실패는 재개 후보를 취소한다. Bluetooth 및 통화 이벤트의 플랫폼별 전달과 실제 오디오 출력은 [출시 점검표](RELEASE_CHECKLIST.md)에서 관리한다.

Drift v5는 기존 초안 DB에 AES-GCM 위치 테이블을 추가한다. 키는 현재 계정에 속하며 HMAC으로 트랙 ID와 버전을 가린다. 최근 100개만 유지한다. 현재 계정 변경·세션 철회 시 메모리, OS 미디어 항목, 네이티브 소스가 정리된다. 확정된 철회·정지·삭제에는 기존 초안 키 삭제 정책을 적용한다. 일반 로그아웃에서는 같은 계정의 위치를 유지한다. 재생 체크포인트를 공급자나 서버에 보내지 않는다.

직접 토큰은 URL, 영구 캐시, 미디어 세션 항목이나 디스크에 넣지 않는다. 일반 프로필 및 인증 저장 방식은 기존 세션 정책을 따른다. 운영 재생 인증 및 release HTTPS는 별도 출시 승인 이후 활성화한다. Android 디버그 배포 파일은 로컬 개발 멤버십을 사용한다. 기기 미디어 동작의 검증 수준은 [테스트 보고](TEST_REPORT.md)에 기록한다.


## 버퍼와 의존성

Android는 Media3 1.4.1에서 8~30초, 1MiB를 네이티브 버퍼 목표로 사용한다. iOS는 24초 앞으로 읽기를 요청하며 실제 버퍼는 AVPlayer가 결정한다. 전체 음원을 Dart에 보관하지 않으며 별도 음원 파일 캐시·프록시·오프라인 저장을 활성화하지 않는다. 커버는 기존 계정별 사진 캐시를 사용한다. 실제 메모리와 끊김은 플랫폼 시험에서 확인한다.

세 Dart 플러그인은 MIT다. 안드로이드의 AndroidX Media3에는 Apache-2.0이 적용된다. DEV-09 검토에서 플러그인 지정 Media3를 강제 교체하지 않았다. FFmpeg는 합성 검증 도구다. 기존 Maven Central 429 재시도 정책을 유지하고 비공식 미러를 추가하지 않았다. [Media3 릴리스](https://developer.android.com/jetpack/androidx/releases/media3).
