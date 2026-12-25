# 1시간봉·4시간봉·일봉 Order Block 및 iFVG 텔레그램 알림

Render Web Service의 Environment에 직접 입력하세요. 토큰을 GitHub에 올리지 마세요.

| 변수 | 값 |
|---|---|
| TELEGRAM_ALERTS_ENABLED | true |
| TELEGRAM_BOT_TOKEN | BotFather에서 발급한 새 봇 토큰 |
| TELEGRAM_CHAT_ID | 알림을 받을 chat.id |
| IFVG_ALERTS_ENABLED | 기본 true. false를 입력하면 iFVG 감시를 끕니다 |
| OB_ALERT_SYMBOLS | 기본값 BTCUSDT,ETHUSDT,SOLUSDT,ADAUSDT,NEARUSDT,005930.KS,066570.KS |
| OB_ALERT_POLL_SECONDS | 기본 60초, 최소 30초 |
| OB_ALERT_INTERVALS | 기본 1h,4h,1d (쉼표로 구분) |
| OB_ALERT_SWING_LENGTH | 기본 10 |
| OB_ALERT_MAX_ATR_MULT | 기본 3.5 |
| OB_ALERT_INVALIDATION | Wick 또는 Close, 기본 Wick |
| OB_ALERT_CLOSE_DELAY_SECONDS | 암호화폐 확정 대기, 기본 10초 |
| OB_ALERT_STOCK_DELAY_SECONDS | Yahoo 주식 지연 시세 확정 대기, 기본 1200초 |
| OB_ALERT_STATE_FILE | 기본 .runtime/ob-alert-state.json |

Save and deploy 후 /healthz의 telegramAlerts에서 enabled/configured,
lastCheck, lastSent, errors를 확인하세요. 이 응답에는 토큰·채팅 ID가 포함되지 않습니다.
이 프로그램은 시작 시 테스트 메시지나 과거 OB 목록을 전송하지 않습니다.

브라우저를 닫아도 서버가 1시간봉·4시간봉·일봉을 각각 감시합니다. 화면에서 선택한 종목과 관계없이
OB_ALERT_SYMBOLS의 모든 종목을 검사합니다. 빈 값이면 기본 7개 종목입니다.
알림 대상은 실제 생성된 원본 OB입니다. 기존 OB 병합·재표시를 새 OB로 취급하지 않습니다.
각 시간봉이 확정된 후 계산하며 상·하방 모두 알립니다. 메시지에는 발생한 시간봉을 표시합니다.
iFVG는 같은 주기로 확인하며, 마감된 봉에서 기존 FVG가 반전되어 새 상승 또는 하락 iFVG가 성립할 때만 알립니다.
일반 FVG 발생, iFVG 재진입·거절·무효화는 알림 대상에서 제외합니다.
iFVG는 종목과 시간봉별로 독립적인 발송 기록을 사용합니다.
주식은 지연 시세로 늦게 도착합니다. 일봉은 암호화폐 UTC 기준, 국내 주식 KST 정규장 기준입니다.
브라우저 팝업의 설정은 개인 화면용이고 서버 알림은 위 환경변수로 설정합니다.

종목과 시간봉을 처음 확인한 시점의 마지막 확정봉을 기준으로 잡고 그 이후 발생한 OB부터 전송합니다.
종목·시간봉·발생봉·방향별로 전송 기록을 저장하며, 실패한 전송은 다음 검사 때 재시도합니다.
기존 1시간봉 상태 파일은 자동으로 이어받으며 새로 추가된 4시간봉·일봉은 첫 검사에서 기준을 잡습니다.
Telegram 전송 성공 직후 프로세스가 종료되는 극히 짧은 구간에는 중복 가능성이 있습니다.
정확히 한 번 전송을 보장하는 구조는 아닙니다.

Render 무료 Web Service는 외부 요청이 없으면 절전되므로 상시 감시용으로 적합하지 않습니다.
상시 알림은 절전되지 않는 Web Service 인스턴스를 사용하세요.
재시작 후에도 기록을 유지하려면 영구 디스크를 연결하고
OB_ALERT_STATE_FILE=/var/data/ob-alert-state.json처럼 지정하세요.
기록이 사라지면 새 기준을 잡으므로 이전 메시지를 대량 재발송하지 않지만,
중단 중 발생했던 알림은 놓칠 수 있습니다. 단일 인스턴스로 실행하세요.

Yahoo 또는 Binance가 Render IP 요청을 제한하면 해당 종목의 오류가 기록됩니다.
알림 시스템이 켜져 있어도 시세 제공처 장애 동안은 알림이 지연되거나 누락될 수 있습니다.
이전에 공개한 봇 토큰은 폐기하고 새 토큰으로 설정하세요.

## GitHub Actions 전용 암호화폐 감시

CRT 저장소 Settings → Secrets and variables → Actions에 TELEGRAM_BOT_TOKEN 및 TELEGRAM_CHAT_ID를 등록합니다. Render의 환경 변수는 공유되지 않습니다. Actions → Crypto candle alerts에서 실행 기록을 확인합니다. 수동 실행도 실제 신호가 있으면 발송합니다.

매시 03분과 33분(UTC)에 BTC, ETH, SOL, ADA, NEAR를 검사합니다. ICT 5단계는 30분·1시간·4시간봉, 오더블록은 1시간·4시간·일봉입니다. 기존 iFVG 알림과 별개입니다. 최근 299개 마감봉을 사용합니다. 예약 실행은 지연되거나 생략될 수 있으며 마지막 검사 시각을 Actions 캐시로 유지합니다. 캐시 유실이나 전송 직후 중단 시 누락 또는 중복될 수 있습니다.

GitHub에서 수신을 확인한 후 동일한 대상의 Render 감시는 중복되지 않도록 조정하세요. CRT의 기존 모니터를 끄면 기존 주식 및 iFVG 알림에도 영향을 줍니다. 시크릿이나 텔레그램 전송 없이 검사하려면 node crypto-alerts.test.mjs를 사용합니다.
