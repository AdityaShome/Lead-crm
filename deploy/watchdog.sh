#!/usr/bin/env bash
# Run by cron every 5 min (installed by aws-setup.sh).
# If n8n can't be reached through the public tunnel, restart the tunnel (keeping the workflow).
cd "$(dirname "$0")/.."
HOST=$(curl -s localhost:20241/quicktunnel | sed -n 's/.*"hostname":"\([^"]*\)".*/\1/p')
if [ -z "$HOST" ] || ! curl -sf -m 15 -o /dev/null "https://$HOST/healthz"; then
  echo "$(date -u +%FT%TZ) tunnel down, restarting" >> deploy/watchdog.log
  ./start.sh keep >> deploy/watchdog.log 2>&1
fi
