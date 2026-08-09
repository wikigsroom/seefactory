#!/usr/bin/env bash
set -euo pipefail

VHOST_ROOT="/www/server/panel/vhost/nginx"
STORAGE="/opt/seeFactoryMiniApp/storage"
STAMP="$(date +%Y%m%d%H%M%S)"
BACKUP="/www/backup/seefactory-media-delivery-$STAMP"
NGINX="/www/server/nginx/sbin/nginx"

test -x "$NGINX"
test -d "$STORAGE"
mkdir -p "$BACKUP"

for domain in seefactory-api.sidcloud.cn api.seefactory.xyz; do
  extension="$VHOST_ROOT/extension/$domain"
  config="$extension/seefactory-local-files.conf"
  test -d "$extension"
  if [ -f "$config" ]; then
    cp -a "$config" "$BACKUP/$domain.conf"
  fi
  cat > "$config" <<'NGINX'
location ^~ /api/v1/files/ {
    alias /opt/seeFactoryMiniApp/storage/;
    autoindex off;
    etag on;
    expires 4h;
    add_header Access-Control-Allow-Origin "*" always;
    add_header Cross-Origin-Resource-Policy "cross-origin" always;
}
NGINX
done

"$NGINX" -t
"$NGINX" -s reload

echo "seeFactory media delivery updated."
echo "Backup: $BACKUP"
