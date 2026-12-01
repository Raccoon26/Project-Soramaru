# 미디어 장기 저장

팬 사진 1,920px, 썸네일 400px, 프로필 512px 및 일반 사진 최대 800KB 처리 정책을 유지한다. AAC-LC 모노는 96 kbps 기본, 긴 RADIO의 128 kbps는 승인된 루트에서 허용한다. 장기 모델은 사진 260KB와 썸네일 35KB, 프로필 85KB, 갤러리 420KB, 음성 12,190/16,181B/s 계획값을 사용한다. 이미지·음성의 실제 사용량 및 메타데이터 검사 기준은 [파일 처리](IMAGE_PROCESSING_GUIDE.md)와 [음성 형식](AUDIO_FORMAT_GUIDE.md)에 있다.

총 활성 8GB, 팬 미디어 4GB, 공식 3GB 및 회원 50MiB를 유지한다. 하루 피크 사용량의 청구월 평균을 GB-month로 다루고 월말 바이트와 구분한다. 검역 사본, 부분 업로드, 보존 중인 객체, 백업 사본이 모두 용량에 기여한다. 운영 전 증가 속도와 남은 허용 일수를 확인한다. 격리 상태에서 업로드가 끝났어도 공개 전에 검사와 권리 상태가 필요하다.

공식 콘텐츠의 분류별 표본을 [통합 모델](INTEGRATED_COST_MODEL.md)에 둔다. 보관 일정 조정, 향후 발행 용량 예약, 승인을 받은 독립 오프라인 사본을 검토한다. 정상 게시·권리 승인 콘텐츠 자동 삭제는 금지한다. R2 Infrequent Access는 Standard 무료 구간 대상과 다르며 최소 보관 기간 및 검색 요금을 비교해야 한다. [R2 요금](https://developers.cloudflare.com/r2/pricing/) · [R2 수명 주기](https://developers.cloudflare.com/r2/buckets/object-lifecycles/)
