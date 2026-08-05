#!/usr/bin/env bash
set -euo pipefail

ARCHIVE="${1:?recovery archive is required}"
STAGE="/tmp/seefactory-site-recovery-stage"
STAMP="$(date +%Y%m%d%H%M%S)"
BACKUP="/www/backup/seefactory-site-recovery-$STAMP"
PANEL_PYTHON="/www/server/panel/pyenv/bin/python"
VHOST_ROOT="/www/server/panel/vhost/nginx"

test -f "$ARCHIVE"
test -x "$PANEL_PYTHON"
test -x "/www/server/nginx/sbin/nginx"

rm -rf "$STAGE"
mkdir -p "$STAGE" "$BACKUP"
tar -xzf "$ARCHIVE" -C "$STAGE"

for required in \
  "$STAGE/restore-baota-sites.py" \
  "$STAGE/issue-baota-site-certificates.py" \
  "$STAGE/dashboard/index.html" \
  "$STAGE/admin/index.html" \
  "$STAGE/app/index.html" \
  "$STAGE/tma/index.html"; do
  test -f "$required"
done

cp -a "$VHOST_ROOT" "$BACKUP/nginx-vhosts"
cp -a /www/server/panel/data/default.db "$BACKUP/default.db"
for domain in \
  seefactory.xyz \
  admin.seefactory.xyz \
  app.seefactory.xyz \
  tma.seefactory.xyz \
  api.seefactory.xyz \
  seefactory-api.sidcloud.cn; do
  if [ -d "/www/wwwroot/$domain" ]; then
    cp -a "/www/wwwroot/$domain" "$BACKUP/wwwroot-$domain"
  fi
done

"$PANEL_PYTHON" "$STAGE/restore-baota-sites.py"

deploy_static() {
  local domain="$1"
  local source="$2"
  local target="/www/wwwroot/$domain"

  mkdir -p "$target"
  find "$target" -mindepth 1 -maxdepth 1 ! -name ".user.ini" -exec rm -rf -- {} +
  cp -a "$source"/. "$target"/
  find "$target" ! -name ".user.ini" -exec chown www:www {} +

  local extension="$VHOST_ROOT/extension/$domain"
  mkdir -p "$extension"
  cat > "$extension/seefactory-spa.conf" <<'NGINX'
location / {
    try_files $uri $uri/ /index.html;
}

location = /index.html {
    add_header Cache-Control "no-store, no-cache, must-revalidate, proxy-revalidate" always;
    add_header Pragma "no-cache" always;
    add_header Expires "0" always;
}
NGINX
}

deploy_api_proxy() {
  local domain="$1"
  local target="/www/wwwroot/$domain"
  local extension="$VHOST_ROOT/extension/$domain"

  mkdir -p "$target/.well-known/acme-challenge" "$extension"
  find "$target" ! -name ".user.ini" -exec chown www:www {} +
  cat > "$extension/seefactory-api-proxy.conf" <<NGINX
location ^~ /.well-known/acme-challenge/ {
    root $target;
    default_type text/plain;
}

location ^~ /api/v1/files/ {
    proxy_pass http://127.0.0.1:31087;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
    proxy_connect_timeout 15s;
    proxy_send_timeout 300s;
    proxy_read_timeout 300s;
    proxy_buffering off;
}

location / {
    proxy_pass http://127.0.0.1:31087;
    proxy_http_version 1.1;
    proxy_set_header Host \$host;
    proxy_set_header X-Real-IP \$remote_addr;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
    proxy_set_header Upgrade \$http_upgrade;
    proxy_set_header Connection \$connection_upgrade;
    proxy_connect_timeout 15s;
    proxy_send_timeout 300s;
    proxy_read_timeout 300s;
    proxy_buffering off;
    client_max_body_size 500m;
}
NGINX
}

deploy_static "seefactory.xyz" "$STAGE/dashboard"
deploy_static "admin.seefactory.xyz" "$STAGE/admin"
deploy_static "app.seefactory.xyz" "$STAGE/app"
deploy_static "tma.seefactory.xyz" "$STAGE/tma"
deploy_api_proxy "api.seefactory.xyz"
deploy_api_proxy "seefactory-api.sidcloud.cn"

/www/server/nginx/sbin/nginx -t
/www/server/nginx/sbin/nginx -s reload

echo "seeFactory Baota sites restored."
echo "Backup: $BACKUP"
