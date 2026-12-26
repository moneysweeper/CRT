# 국내 주식 Order Block 알림

서버가 삼성전자(005930.KS)와 LG전자(066570.KS)의 1시간봉, 4시간봉, 일봉에서 새로 확정된 상승·하락 OB만 발송합니다.
기존 OB_ALERT_SYMBOLS, OB_ALERT_INTERVALS, IFVG_ALERTS_ENABLED 값과 화면 설정은 발송 범위에 영향을 주지 않습니다.
GitHub Actions는 수동 테스트만 실행합니다.

Render 서비스 환경변수에 TELEGRAM_ALERTS_ENABLED=true, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID를 설정합니다.
토큰은 저장소에 올리지 마세요. 배포 후 /healthz의 telegramAlerts에서 enabled, configured, lastCheck, lastSent, errors를 확인합니다.

기본 검사 주기는 60초(OB_ALERT_POLL_SECONDS), Yahoo 지연 시세 대기는 봉 마감 후 1200초(OB_ALERT_STOCK_DELAY_SECONDS)입니다.
OB_ALERT_SWING_LENGTH 기본값은 10, OB_ALERT_MAX_ATR_MULT는 3.5, OB_ALERT_INVALIDATION은 Wick입니다.
첫 검사에서는 과거 신호를 보내지 않습니다. 실패 시 다음 검사에서 재시도합니다.
OB_ALERT_STATE_FILE 기본값은 .runtime/ob-alert-state.json입니다. 파일이 사라지면 첫 검사부터 다시 시작합니다.
