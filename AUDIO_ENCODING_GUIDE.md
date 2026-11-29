# 기기 인코딩과 구조 검역

Android는 OS 파일 선택기, MediaExtractor, Media3 Transformer 1.4.1의 AAC 인코더를 사용한다. iOS는 UIDocumentPicker, AVAudioFile과 OS AAC 인코더를 사용한다. MOV 영상과 다중 오디오 트랙, 크기·시간 제한을 벗어난 입력은 지원 범위에서 제외한다. Windows 검증에는 독자 생성 합성 AAC만 사용한다.

입력 파일을 읽을 때는 256MiB와 유형별 길이를 제한한다. RADIO 파일은 최대 90분이며 24분마다 자동 분할한다. 트랙은 순서를 변경하거나 이름을 바꿀 수 있다. 서버의 한 조각 상한은 25MiB·25분이다. 44.1/48kHz, 1/2ch, AAC-LC, M4A/MP4 구조를 확인한다. Android 변환은 48kHz 출력 속도를 설정하고, iOS의 가져오기는 44.1kHz 또는 48kHz 소스를 지원한다.

Workers는 파일을 변환하지 않는다. 한 트랙씩 전송하고, 예약 길이·SHA-256과 샘플 테이블의 위치·크기를 검사한다. 선행 메타데이터와 제한된 후행 메타데이터의 MP4를 검사한다. 구조 검역과 일반 미디어 재생기에서의 전체 디코딩은 서로 다른 검증이며, 운영 업로드는 승인·실기기 탑재 인코더·무료 CPU 검증까지 차단된 상태다. [Cloudflare 한도](https://developers.cloudflare.com/workers/platform/limits/) · [Android Media3](https://developer.android.com/media/media3/transformer/transformations) · [Apple 녹음](https://developer.apple.com/documentation/avfaudio/avaudiorecorder)

Windows FFmpeg 9.1에서 120초의 792Hz 합성 톤과 핑크 노이즈를 48kHz 모노 AAC-LC로 비교했다. 96kbps의 파일은 1,463,752바이트, 실제 스트림 96,011bps, 인코딩 2.584초였다. 128kbps는 1,943,214바이트, 127,970bps, 2.866초였다. 두 파일 모두 디코딩했으며 피크는 약 −15.2dBFS, RMS는 약 −21.0dBFS였다. 이 결과는 합성 신호의 파일·레벨 검사다. 실제 음성 청취 품질과 기기별 인코딩 시간은 실기기 검증 항목이다.
