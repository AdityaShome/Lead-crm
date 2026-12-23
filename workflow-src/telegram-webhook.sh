#!/usr/bin/env bash
# Point the Telegram bot at the current tunnel (or a host given as the first argument).
# Usage: bash workflow-src/telegram-webhook.sh [my-app.up.railway.app]
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . ./.env; set +a
: "${TELEGRAM_BOT_TOKEN:?Put TELEGRAM_BOT_TOKEN in .env}"
# Optional argument: a fixed host (e.g. my-app.up.railway.app). Default: the local tunnel.
HOST="${1:-$(curl -s localhost:20241/quicktunnel | sed -n 's/.*"hostname":"\([^"]*\)".*/\1/p')}"
HOST="${HOST#https://}"; HOST="${HOST%%/*}"
[ -n "$HOST" ] || { echo "Tunnel is not running"; exit 1; }
curl -s "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/setWebhook" \
  --data-urlencode "url=https://${HOST}/webhook/chat" \
  --data-urlencode "secret_token=${TELEGRAM_SECRET}" \
  --data-urlencode 'allowed_updates=["message","edited_message"]' \
  --data-urlencode "drop_pending_updates=true"; echo
curl -s "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/getWebhookInfo" | sed 's/"ip_address":"[^"]*",//'; echo
