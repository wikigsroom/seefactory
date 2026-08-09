#!/usr/bin/env bash
set -euo pipefail

ARCHIVE="${1:-/tmp/seefactory-backend-code.tar.gz}"
APP="/opt/seeFactoryMiniApp/backend"
STAGE="/tmp/seefactory-backend-stage"
BACKUP="/opt/seeFactoryMiniApp/backups/deploy-backend-$(date +%Y%m%d%H%M%S)"
ENV_KEEP="/tmp/seefactory-backend.env.keep"
NODE_MODULES_KEEP="/tmp/seefactory-backend-node_modules.keep"

APP_REAL="$(readlink -m "$APP")"
case "$APP_REAL" in
  /opt/seeFactoryMiniApp/backend) ;;
  *) echo "Refusing to deploy outside expected backend path: $APP_REAL" >&2; exit 1 ;;
esac

test -f "$ARCHIVE"
rm -rf "$STAGE" "$ENV_KEEP" "$NODE_MODULES_KEEP"
mkdir -p "$STAGE" "$APP" "$BACKUP"
tar -xzf "$ARCHIVE" -C "$STAGE"
test -f "$STAGE/package.json"
test -f "$STAGE/src/server.ts"

cp -a "$APP" "$BACKUP/backend"

if [ -f "$APP/.env" ]; then
  cp -a "$APP/.env" "$ENV_KEEP"
fi
if [ -d "$APP/node_modules" ]; then
  mv "$APP/node_modules" "$NODE_MODULES_KEEP"
fi

find "$APP" -mindepth 1 -maxdepth 1 ! -name ".env" ! -name "node_modules" -exec rm -rf -- {} +
cp -a "$STAGE"/. "$APP"/

if [ -f "$ENV_KEEP" ]; then
  mv "$ENV_KEEP" "$APP/.env"
fi
if [ -d "$NODE_MODULES_KEEP" ]; then
  mv "$NODE_MODULES_KEEP" "$APP/node_modules"
fi

chown -R ubuntu:ubuntu "$APP" || true

if id ubuntu >/dev/null 2>&1; then
  su - ubuntu -c "cd '$APP' && if command -v pnpm >/dev/null 2>&1; then if [ ! -d node_modules ]; then pnpm install --frozen-lockfile; fi; pnpm build; else if [ ! -d node_modules ]; then npm install; fi; npm run build; fi"
else
  cd "$APP"
  if command -v pnpm >/dev/null 2>&1; then
    if [ ! -d node_modules ]; then pnpm install --frozen-lockfile; fi
    pnpm build
  else
    if [ ! -d node_modules ]; then npm install; fi
    npm run build
  fi
fi

if systemctl cat seefactory-backend.service >/dev/null 2>&1; then
  chown -R www:www "$APP"
  chmod 600 "$APP/.env"
  systemctl restart seefactory-backend.service
elif id ubuntu >/dev/null 2>&1 && su - ubuntu -c "pm2 describe seefactory-backend" >/dev/null 2>&1; then
  su - ubuntu -c "cd '$APP' && pm2 restart seefactory-backend --update-env"
  su - ubuntu -c "pm2 save" || true
elif pm2 describe seefactory-backend >/dev/null 2>&1; then
  pm2 restart seefactory-backend --update-env
  pm2 save || true
else
  echo "No managed seefactory-backend service was found. Run apply-backend-systemd-service.sh first." >&2
  exit 1
fi

for attempt in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:31087/api/v1/health >/dev/null 2>&1; then
    break
  fi
  if [ "$attempt" = "30" ]; then
    echo "Backend health check failed after restart." >&2
    exit 1
  fi
  sleep 1
done

curl -fsS "http://127.0.0.1:31087/api/v1/components?pageSize=1" >/dev/null

echo "Backend deployed to $APP"
echo "Backup: $BACKUP"
