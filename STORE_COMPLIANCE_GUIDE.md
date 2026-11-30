# 스토어 계정 삭제 검토

Apple은 앱이 계정 생성을 지원하면 앱 안에서 삭제를 제공하도록 요구한다. S08을 기타 메뉴에서 열고 요청 접수와 접근 차단을 확인한다. [Apple 심사 지침](https://developer.apple.com/app-store/review/guidelines/) · [Apple 계정 삭제](https://developer.apple.com/jp/help/app-review/guideline-reference/5-1-1-account-deletion)

Google Play의 계정 삭제 정책에 맞춰 앱과 독립된 웹 요청 경로를 준비한다. 실제 앱 또는 개발자 이름과 접수 경로가 보이는 HTTPS 주소를 확정한 뒤 Data safety에 등록하고 직접 접근과 완료 결과를 재검증한다. [Google Play 계정 삭제](https://support.google.com/googleplay/android-developer/answer/13327111) · [사용자 데이터 정책](https://support.google.com/googleplay/android-developer/answer/10144311)

정식 정책의 법적 검토, 실제 URL, iOS/Android 실기기, 운영 인증 및 보호 자료 승인을 출시 조건으로 남긴다.
