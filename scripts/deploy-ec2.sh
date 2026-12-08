set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SSH_KEY="${GREENLEAF_EC2_KEY:-$HOME/Downloads/greenleaf-key.pem}"
EC2_HOST="${GREENLEAF_EC2_HOST:-ubuntu@3.107.246.30}"
REMOTE_DIR="${GREENLEAF_EC2_DIR:-/home/ubuntu/greenleaf}"
WEB_ROOT="${GREENLEAF_EC2_WEB_ROOT:-/var/www/greenleaf}"
PM2_APP="${GREENLEAF_EC2_PM2_APP:-greenleaf-api}"

if [ ! -f "$SSH_KEY" ]; then
  echo "Missing SSH key at: $SSH_KEY" >&2
  exit 1
fi

export COPYFILE_DISABLE=1

cd "$ROOT_DIR"
npm --prefix client run build

SSH_CMD="ssh -i \"$SSH_KEY\" -o StrictHostKeyChecking=accept-new"

ssh -i "$SSH_KEY" -o StrictHostKeyChecking=accept-new "$EC2_HOST" bash -s -- "$REMOTE_DIR" <<'ENDSSH'
set -euo pipefail
REMOTE_DIR="$1"
if [ -f "$REMOTE_DIR/server/.env" ]; then
  cp -p "$REMOTE_DIR/server/.env" "$HOME/.greenleaf-server.env.bak"
  chmod 600 "$HOME/.greenleaf-server.env.bak"
fi
if [ -f "$REMOTE_DIR/client/.env" ]; then
  cp -p "$REMOTE_DIR/client/.env" "$HOME/.greenleaf-client.env.bak"
  chmod 600 "$HOME/.greenleaf-client.env.bak"
fi
ENDSSH

rsync -az --delete \
  --filter='P node_modules/' \
  --filter='P .env' \
  --filter='P .env.*' \
  --filter='P uploads/' \
  --exclude='.git/' \
  --exclude='node_modules/' \
  --exclude='.env' \
  --exclude='.env.*' \
  --exclude='uploads/' \
  --exclude='.DS_Store' \
  --exclude='._*' \
  --exclude='client/dist/' \
  -e "$SSH_CMD" \
  "$ROOT_DIR/" "${EC2_HOST}:${REMOTE_DIR}/"

rsync -az --delete \
  --exclude='.DS_Store' \
  --exclude='._*' \
  -e "$SSH_CMD" \
  "$ROOT_DIR/client/dist/" "${EC2_HOST}:${REMOTE_DIR}/client/dist/"

ssh -i "$SSH_KEY" -o StrictHostKeyChecking=accept-new "$EC2_HOST" bash -s -- "$REMOTE_DIR" "$WEB_ROOT" "$PM2_APP" <<'ENDSSH'
set -euo pipefail
REMOTE_DIR="$1"
WEB_ROOT="$2"
PM2_APP="$3"

NODE_BIN="$(ls -d "$HOME"/.nvm/versions/node/*/bin 2>/dev/null | tail -n 1 || true)"
if [ -n "$NODE_BIN" ]; then
  export PATH="$NODE_BIN:$PATH"
fi

rm -f "$REMOTE_DIR"/._* "$REMOTE_DIR"/client/._* "$REMOTE_DIR"/server/._* 2>/dev/null || true

if [ ! -f "$REMOTE_DIR/server/.env" ] && [ -f "$HOME/.greenleaf-server.env.bak" ]; then
  cp -p "$HOME/.greenleaf-server.env.bak" "$REMOTE_DIR/server/.env"
  chmod 600 "$REMOTE_DIR/server/.env"
fi
if [ ! -f "$REMOTE_DIR/client/.env" ] && [ -f "$HOME/.greenleaf-client.env.bak" ]; then
  cp -p "$HOME/.greenleaf-client.env.bak" "$REMOTE_DIR/client/.env"
  chmod 600 "$REMOTE_DIR/client/.env"
fi

npm --prefix "$REMOTE_DIR/server" install --omit=dev --no-audit --no-fund

sudo mkdir -p "$WEB_ROOT"
sudo rsync -a --delete --exclude='._*' "$REMOTE_DIR/client/dist/" "$WEB_ROOT/"

if pm2 describe "$PM2_APP" >/dev/null 2>&1; then
  NODE_ENV=production pm2 restart "$PM2_APP" --update-env
else
  NODE_ENV=production pm2 start "$REMOTE_DIR/server/server.js" --name "$PM2_APP"
fi
pm2 save >/dev/null 2>&1 || true

HEALTHY=0
for i in $(seq 1 15); do
  if curl -fsS "http://127.0.0.1:5001/api/products?limit=1" >/dev/null 2>&1; then
    HEALTHY=1
    break
  fi
  sleep 1
done

pm2 status "$PM2_APP"
if [ "$HEALTHY" -ne 1 ]; then
  echo "Backend healthcheck failed on 127.0.0.1:5001" >&2
  exit 1
fi
ENDSSH

curl -fsSI "https://greenleaf-plantshop.duckdns.org/" | head -n 5
echo "Deploy complete: https://greenleaf-plantshop.duckdns.org"
