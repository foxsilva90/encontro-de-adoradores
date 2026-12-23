#!/bin/bash
# Testa youtube-live-check.sh com curl falso. Uso: bash scripts/tests/test_youtube_live_check.sh
SCRIPT="$(cd "$(dirname "$0")/.." && pwd)/youtube-live/youtube-live-check.sh"
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
printf '#!/bin/bash\necho x >> "%s/calls"\n[ -f "%s/page" ] || exit 22\ncat "%s/page"\n' "$T" "$T" "$T" > "$T/curl"
printf '#!/bin/bash\n' > "$T/logger"; chmod +x "$T/curl" "$T/logger"
fails=0
run() { PATH="$T:$PATH" LIVE_STATE="$T/state" CHECK_INTERVAL_SECONDS="${1:-0}" bash "$SCRIPT"; }
expect() { [ "$2" = "$3" ] && echo "ok: $1" || { echo "FALHOU: $1 ($2 != $3)"; fails=1; }; }
page() { echo "$1" > "$T/page"; }
LIVE='"videoPrimaryInfoRenderer" "isLive":true'; OFF='"channelMetadataRenderer"'

page "$LIVE"; run; expect "live no ar" $? 0
page "$OFF"; run; expect "1a falta nao alerta" $? 0
run; expect "2a falta nao alerta" $? 0
run; expect "3a falta alerta" $? 1
rm "$T/page"; run; expect "erro do YouTube mantem o alerta" $? 1
page "$LIVE"; run; expect "live voltou" $? 0
page "captcha"; run; run; run; run; expect "captcha nao alerta" $? 0
page '"videoPrimaryInfoRenderer"'; run; run; run; expect "video que nao e live alerta" $? 1
: > "$T/calls"; run 290; expect "respeita o intervalo" "$(wc -l < "$T/calls")" 0
exit $fails
