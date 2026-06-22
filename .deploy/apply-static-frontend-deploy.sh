#!/usr/bin/env bash
set -euo pipefail

DOMAIN="${1:?domain is required}"
ARCHIVE="${2:?archive is required}"
SITE="/www/wwwroot/$DOMAIN"
STAGE="/tmp/seefactory-static-stage-$DOMAIN"
BACKUP="/opt/seeFactoryMiniApp/backups/deploy-static-$DOMAIN-$(date +%Y%m%d%H%M%S)"

case "$DOMAIN" in
  app.seefactory.xyz|tma.seefactory.xyz) ;;
  *) echo "Refusing unexpected static frontend domain: $DOMAIN" >&2; exit 1 ;;
esac

SITE_REAL="$(readlink -m "$SITE")"
case "$SITE_REAL" in
  /www/wwwroot/app.seefactory.xyz|/www/wwwroot/tma.seefactory.xyz) ;;
  *) echo "Refusing to deploy outside expected site path: $SITE_REAL" >&2; exit 1 ;;
esac

test -f "$ARCHIVE"
rm -rf "$STAGE"
mkdir -p "$STAGE" "$SITE" "$BACKUP"
tar -xzf "$ARCHIVE" -C "$STAGE"
test -f "$STAGE/index.html"

cp -a "$SITE" "$BACKUP/wwwroot-$DOMAIN"
find "$SITE" -mindepth 1 -maxdepth 1 ! -name ".user.ini" -exec rm -rf -- {} +
cp -a "$STAGE"/. "$SITE"/

if id www >/dev/null 2>&1; then
  find "$SITE" ! -name ".user.ini" -exec chown www:www {} +
fi

grep -R "https://api.seefactory.xyz/api/v1" "$SITE" >/dev/null
if grep -R -E "127\\.0\\.0\\.1|localhost|43\\.165\\.167\\.179|10087/api/v1|31087/api/v1" "$SITE" >/dev/null; then
  echo "Forbidden local or origin API address found in deployed frontend." >&2
  exit 1
fi

if [ "$DOMAIN" = "app.seefactory.xyz" ]; then
  if grep -R -E "telegram-web-app\\.js|telegram\\.org/js|telegram-web|-app\\.js\\?62|seeFactoryTgLaunchParams|__SEEFACTORY_TG_LAUNCH_PARAMS__|tgLaunch=" "$SITE" >/dev/null; then
    echo "Telegram Mini App runtime marker found in app H5 deployment." >&2
    exit 1
  fi
fi

if [ "$DOMAIN" = "tma.seefactory.xyz" ]; then
  grep -R "seeFactoryTgLaunchParams" "$SITE/index.html" >/dev/null
  grep -R "#/pages/index/index?tgLaunch=" "$SITE/index.html" >/dev/null
fi

nginx -t
nginx -s reload || systemctl reload nginx

curl -sSI -H "Host: $DOMAIN" http://127.0.0.1/ | head -n 12
echo "Static frontend deployed to $SITE"
echo "Backup: $BACKUP"
