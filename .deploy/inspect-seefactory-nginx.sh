#!/usr/bin/env bash
set -euo pipefail

echo "--- nginx vhost dir ---"
ls -la /www/server/panel/vhost/nginx

echo "--- seefactory files ---"
find /www/server/panel/vhost/nginx -maxdepth 3 -type f -name "*seefactory*" -print | sort

echo "--- main conf ---"
sed -n "1,240p" /www/server/panel/vhost/nginx/seefactory.xyz.conf 2>/dev/null || true

echo "--- extension conf ---"
if [ -d /www/server/panel/vhost/nginx/extension/seefactory.xyz ]; then
  find /www/server/panel/vhost/nginx/extension/seefactory.xyz -maxdepth 1 -type f -print -exec sed -n "1,180p" {} \;
fi
