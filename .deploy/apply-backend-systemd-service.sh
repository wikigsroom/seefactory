#!/usr/bin/env bash
set -euo pipefail

APP="/opt/seeFactoryMiniApp/backend"
UNIT="/etc/systemd/system/seefactory-backend.service"
NODE="/www/server/nodejs/v22.23.2/bin/node"

test -x "$NODE"
test -f "$APP/.env"
test -f "$APP/dist/src/server.js"

cat > "$UNIT" <<EOF
[Unit]
Description=seeFactory backend API
After=network-online.target mongod.service
Wants=network-online.target

[Service]
Type=simple
User=www
Group=www
WorkingDirectory=$APP
Environment=NODE_ENV=production
EnvironmentFile=$APP/.env
ExecStart=$NODE dist/src/server.js
Restart=always
RestartSec=3
TimeoutStopSec=20
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF

chown -R www:www "$APP"
chmod 600 "$APP/.env"

old_pid="$(ss -lntp 2>/dev/null | sed -n 's/.*:31087 .*pid=\([0-9][0-9]*\).*/\1/p' | head -n 1)"
if [ -n "$old_pid" ] && ! systemctl is-active --quiet seefactory-backend.service; then
  old_parent="$(ps -o ppid= -p "$old_pid" | tr -d ' ')"
  kill "$old_pid" 2>/dev/null || true
  if [ -n "$old_parent" ] && [ "$old_parent" != "1" ]; then
    kill "$old_parent" 2>/dev/null || true
  fi
  for _ in $(seq 1 20); do
    ss -lntp 2>/dev/null | grep -q ':31087 ' || break
    sleep 1
  done
fi

systemctl daemon-reload
systemctl enable --now seefactory-backend.service

for attempt in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:31087/api/v1/health >/dev/null 2>&1; then
    systemctl --no-pager --full status seefactory-backend.service | head -n 20
    exit 0
  fi
  if [ "$attempt" = "30" ]; then
    journalctl -u seefactory-backend.service -n 100 --no-pager
    exit 1
  fi
  sleep 1
done
