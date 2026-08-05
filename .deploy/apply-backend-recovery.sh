#!/usr/bin/env bash
set -euo pipefail

ARCHIVE="${1:-/tmp/seefactory-backend-recovery.tgz}"
APP="/opt/seeFactoryMiniApp/backend"
STORAGE="/opt/seeFactoryMiniApp/storage"
STAGE="/tmp/seefactory-backend-recovery-stage"
BACKUP="/opt/seeFactoryMiniApp/backups/backend-recovery-$(date +%Y%m%d%H%M%S)"
NODE_VERSION="v22.23.2"
PNPM="/www/server/nodejs/${NODE_VERSION}/bin/pnpm"

APP_REAL="$(readlink -m "$APP")"
case "$APP_REAL" in
  /opt/seeFactoryMiniApp/backend) ;;
  *) echo "Refusing to deploy outside expected backend path: $APP_REAL" >&2; exit 1 ;;
esac

test -f "$ARCHIVE"
test -x "$PNPM"
rm -rf "$STAGE"
mkdir -p "$STAGE" "$APP" "$BACKUP" "$STORAGE"
tar -xzf "$ARCHIVE" -C "$STAGE"
test -f "$STAGE/package.json"
test -f "$STAGE/src/server.ts"
test -f "$STAGE/.recovery/base.env"
test -f "$STAGE/.recovery/merge-env-files.py"

cp -a "$APP" "$BACKUP/backend"
find "$APP" -mindepth 1 -maxdepth 1 -exec rm -rf -- {} +
cp -a "$STAGE"/. "$APP"/

python3 "$APP/.recovery/merge-env-files.py" \
  --output "$APP/.env" \
  "$APP/.recovery/base.env" \
  "$APP/.recovery/platform.env" \
  "$APP/.recovery/alipay.env"
rm -rf "$APP/.recovery"

cd "$APP"
"$PNPM" install --frozen-lockfile --ignore-scripts
"$PNPM" build
chown -R www:www "$APP" "$STORAGE"
chmod 600 "$APP/.env"

echo "Backend code and environment restored to $APP"
echo "Backup: $BACKUP"
