#!/usr/bin/env bash
# Start everything for the demo: n8n, a new tunnel, and point Telegram at it.
#   ./start.sh        start (rebuilds the workflow from workflow-src/ and deploys it)
#   ./start.sh keep   start but KEEP the workflow as it is in n8n (e.g. after editing in the editor)
#   ./start.sh stop   stop the tunnel and n8n
set -euo pipefail
cd "$(dirname "$0")"

if [ "${1:-}" = "stop" ]; then
  pkill -f 'cloudflared tunnel --url http://localhost:5678' || true
  docker compose stop
  echo "Stopped."
  exit 0
fi

# 1. Fresh tunnel (quick tunnels get a new URL each time)
pkill -f 'cloudflared tunnel --url http://localhost:5678' || true
sleep 1
setsid nohup cloudflared tunnel --url http://localhost:5678 > cloudflared.log 2>&1 < /dev/null &
HOST=""
for _ in $(seq 1 30); do
  sleep 2
  HOST=$(curl -s localhost:20241/quicktunnel | sed -n 's/.*"hostname":"\([^"]*\)".*/\1/p') || true  # not up yet
  [ -n "$HOST" ] && grep -q "Registered tunnel connection" cloudflared.log && break
done
[ -n "$HOST" ] || { echo "Tunnel did not start; see cloudflared.log"; exit 1; }
echo "Tunnel: https://$HOST"

# 2. Tell n8n its public URL and (re)start it
sed -i "s|^WEBHOOK_URL=.*|WEBHOOK_URL=https://$HOST/|" .env
docker compose up -d
echo "Waiting for n8n..."
for _ in $(seq 1 30); do sleep 2; curl -sf localhost:5678/healthz >/dev/null && break; done

# 3. Load the latest workflow (import + publish + restart), unless "keep"
if [ "${1:-}" = "keep" ]; then
  echo "Keeping the workflow as it is in n8n (no rebuild)."
else
  bash workflow-src/deploy.sh | tail -1
fi

# 4. Point the Telegram bot at the new tunnel
bash workflow-src/telegram-webhook.sh | sed 's/bot[0-9]*:[A-Za-z0-9_-]*/bot***/g'
echo
echo "Ready. Bot: t.me/PehlaGharRealtyBot   n8n: http://localhost:5678"
