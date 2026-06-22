#!/usr/bin/env bash
set -euo pipefail

ARCHIVE="${1:-/tmp/seefactory-dashboard-dist.tar.gz}"
SITE="/www/wwwroot/seefactory.xyz"
OPT_DIST="/opt/seeFactoryMiniApp/dashboard/dist"
STAGE="/tmp/seefactory-dashboard-stage"
BACKUP="/opt/seeFactoryMiniApp/backups/deploy-dashboard-$(date +%Y%m%d%H%M%S)"
VHOST_EXT="/www/server/panel/vhost/nginx/extension/seefactory.xyz"
SPA_CONF="$VHOST_EXT/seefactory-dashboard-spa.conf"

SITE_REAL="$(readlink -m "$SITE")"
OPT_REAL="$(readlink -m "$OPT_DIST")"
case "$SITE_REAL" in
  /www/wwwroot/seefactory.xyz) ;;
  *) echo "Refusing to deploy outside expected site path: $SITE_REAL" >&2; exit 1 ;;
esac
case "$OPT_REAL" in
  /opt/seeFactoryMiniApp/dashboard/dist) ;;
  *) echo "Refusing to deploy outside expected opt path: $OPT_REAL" >&2; exit 1 ;;
esac

test -f "$ARCHIVE"
rm -rf "$STAGE"
mkdir -p "$STAGE" "$SITE" "$(dirname "$OPT_DIST")" "$BACKUP" "$VHOST_EXT"
tar -xzf "$ARCHIVE" -C "$STAGE"
test -f "$STAGE/index.html"

cp -a "$SITE" "$BACKUP/wwwroot-seefactory.xyz"
if [ -d "$OPT_DIST" ]; then
  cp -a "$OPT_DIST" "$BACKUP/opt-dashboard-dist"
fi

find "$SITE" -mindepth 1 -maxdepth 1 ! -name ".user.ini" -exec rm -rf -- {} +
cp -a "$STAGE"/. "$SITE"/

rm -rf "$OPT_DIST"
mkdir -p "$OPT_DIST"
cp -a "$STAGE"/. "$OPT_DIST"/

cat > "$SPA_CONF" <<'NGINX'
# seeFactory Dashboard static SPA fallback managed by Codex.
location / {
    try_files $uri $uri/ /index.html;
}

location = /index.html {
    add_header Cache-Control "no-store, no-cache, must-revalidate, proxy-revalidate" always;
    add_header Pragma "no-cache" always;
    add_header Expires "0" always;
}
NGINX

if id www >/dev/null 2>&1; then
  find "$SITE" ! -name ".user.ini" -exec chown www:www {} +
fi
chown -R ubuntu:ubuntu /opt/seeFactoryMiniApp/dashboard || true

nginx -t
nginx -s reload || systemctl reload nginx

curl -sSI -H "Host: seefactory.xyz" http://127.0.0.1/ | head -n 12
grep -R "https://api.seefactory.xyz/api/v1" "$SITE" >/dev/null
if grep -R -E "127\\.0\\.0\\.1|localhost|43\\.165\\.167\\.179|10087/api/v1|31087/api/v1" "$SITE" >/dev/null; then
  echo "Forbidden local or origin API address found in deployed dashboard." >&2
  exit 1
fi

echo "Dashboard deployed to $SITE"
echo "Backup: $BACKUP"
