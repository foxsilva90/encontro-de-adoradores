#!/bin/bash
# Confere se a live está PÚBLICA no canal (o vigia só enxerga o envio da VPS).
# Chamado pelo youtube-stream-watchdog.sh a cada minuto; consulta o YouTube de
# 5 em 5 minutos. Sai com 1 só depois de MAX_MISSES consultas seguidas sem live.
# Resposta estranha do YouTube (erro, captcha) não conta como "fora do ar".

LIVE_URL="${LIVE_URL:-https://www.youtube.com/@radioencontrodeadoradores/live}"
LIVE_STATE="${LIVE_STATE:-/var/lib/youtube-stream-watchdog/live-state}"
CHECK_INTERVAL_SECONDS="${CHECK_INTERVAL_SECONDS:-290}"
MAX_MISSES=3

live_status() {
  local page
  page=$(curl -fsSL -m 20 -A "Mozilla/5.0" -H "Accept-Language: pt-BR" \
    -b "SOCS=CAI" "$LIVE_URL" 2>/dev/null) || { echo unknown; return; }
  if grep -q '"videoPrimaryInfoRenderer"' <<< "$page"; then
    grep -q '"isLive":true' <<< "$page" && echo live || echo offline
  elif grep -q '"channelMetadataRenderer"' <<< "$page"; then
    echo offline
  else
    echo unknown
  fi
}

mkdir -p "$(dirname "$LIVE_STATE")"
[ -f "$LIVE_STATE" ] && read -r misses last_check < "$LIVE_STATE"
misses=${misses:-0}
last_check=${last_check:-0}
now=$(date +%s)

if [ $((now - last_check)) -ge "$CHECK_INTERVAL_SECONDS" ]; then
  case "$(live_status)" in
    live) misses=0 ;;
    offline)
      misses=$((misses + 1))
      logger -t yt-watchdog "live nao aparece no canal ($misses/$MAX_MISSES)" ;;
    *) logger -t yt-watchdog "nao deu pra conferir a live no YouTube" ;;
  esac
  echo "$misses $now" > "$LIVE_STATE"
fi

[ "$misses" -lt "$MAX_MISSES" ]
