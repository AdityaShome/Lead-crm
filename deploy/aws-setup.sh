#!/usr/bin/env bash
# One-time setup on a fresh Ubuntu EC2 server (run as the default "ubuntu" user, from the project folder):
#   bash deploy/aws-setup.sh
# Installs Docker, cloudflared, Node.js + sqlite3 (for deploy.sh), adds swap,
# starts the bot on every boot, and restarts the tunnel automatically if it drops.
set -euo pipefail
cd "$(dirname "$0")/.."
APP="$(pwd)"
ME="$(whoami)"

echo "== 1. Packages"
sudo apt-get update -qq
sudo apt-get install -y -qq curl ca-certificates sqlite3 nodejs >/dev/null

echo "== 2. Docker"
if ! command -v docker >/dev/null; then
  curl -fsSL https://get.docker.com | sudo sh >/dev/null
fi
sudo usermod -aG docker "$ME"

echo "== 3. cloudflared"
if ! command -v cloudflared >/dev/null; then
  ARCH=$(dpkg --print-architecture)   # amd64 (t3) or arm64 (t4g)
  curl -fsSL -o /tmp/cloudflared.deb \
    "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${ARCH}.deb"
  sudo dpkg -i /tmp/cloudflared.deb >/dev/null
fi

echo "== 4. Swap (2 GB) so n8n fits on a small server"
if ! swapon --show | grep -q /swapfile; then
  sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
  sudo mkswap /swapfile >/dev/null && sudo swapon /swapfile
  echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

echo "== 5. n8n data owned by the container's user (uid 1000)"
mkdir -p n8n_data exports
sudo chown -R 1000:1000 n8n_data
chmod +x start.sh workflow-src/*.sh

echo "== 6. Start on boot (systemd)"
sudo tee /etc/systemd/system/lead-crm.service >/dev/null <<EOF
[Unit]
Description=Lead CRM chatbot (n8n + tunnel + Telegram webhook)
After=docker.service network-online.target
Wants=network-online.target
Requires=docker.service

[Service]
Type=oneshot
RemainAfterExit=yes
User=$ME
WorkingDirectory=$APP
ExecStart=$APP/start.sh keep
ExecStop=$APP/start.sh stop
TimeoutStartSec=300

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable lead-crm.service >/dev/null

echo "== 7. Watchdog: every 5 min, restart the tunnel if the bot is unreachable"
chmod +x "$APP/deploy/watchdog.sh"
( crontab -l 2>/dev/null | grep -v 'deploy/watchdog.sh'; echo "*/5 * * * * $APP/deploy/watchdog.sh" ) | crontab -

echo
echo "Setup done. Log out and back in once (for the docker group), then run:"
echo "  sudo systemctl start lead-crm    # start now (also starts on every boot)"
echo "  journalctl -u lead-crm -n 30     # see the start log"
