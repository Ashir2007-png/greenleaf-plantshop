#!/usr/bin/env bash
set -euo pipefail

release_id="$1"
expected_sha="$2"
site="https://greenleaf-plantshop.duckdns.org"
resolve="greenleaf-plantshop.duckdns.org:443:127.0.0.1"
[[ "$release_id" =~ ^[a-z0-9-]{8,80}$ && "$expected_sha" =~ ^[a-f0-9]{64}$ ]]

export NVM_DIR="$HOME/.nvm"
set +u
. "$NVM_DIR/nvm.sh"
set -u
root="$HOME/greenleaf-releases"
release="$root/$release_id"
web="/var/www/greenleaf-releases/$release_id"
gate="$release/scheduler.enabled"
exec 9>"$root/.release.lock"
flock -n 9
test ! -e "$release/server"
test ! -e "$web"

configs=()
for site_name in greenleaf greenleaf-domain; do
  config="$(readlink -f "/etc/nginx/sites-enabled/$site_name")"
  test "$config" = "/etc/nginx/sites-available/$site_name"
  configs+=("$config")
done
current_port="$(sudo -n grep -hE '^ *proxy_pass http://127\.0\.0\.1:500[12];' "${configs[@]}" |
  sed -E 's/.*:(500[12]);.*/\1/' | sort -u)"
[[ "$current_port" = 5001 || "$current_port" = 5002 ]]
active_web="$(sudo -n grep -hE '^ *root /var/www/(greenleaf|greenleaf-releases/[a-z0-9-]+);' "${configs[@]}" |
  awk '{sub(/;$/, "", $2); print $2}' | sort -u)"
[[ "$active_web" =~ ^/var/www/(greenleaf|greenleaf-releases/[a-z0-9-]+)$ ]]
test -r "$active_web/index.html"
next_port=$((10003 - current_port))
old_app="greenleaf-api-$current_port"
if ! pm2 pid "$old_app" | grep -qE '^[1-9][0-9]*$'; then
  old_app=greenleaf-api
fi
old_pid="$(pm2 pid "$old_app")"
[[ "$old_pid" =~ ^[1-9][0-9]*$ ]]
old_dir="$(readlink -f "/proc/$old_pid/cwd")"
test -r "$old_dir/.env"
new_app="greenleaf-api-$next_port"
if pm2 pid "$new_app" | grep -qE '^[1-9][0-9]*$'; then
  echo "The inactive port has a live PM2 process" >&2
  exit 1
fi
if pm2 describe "$new_app" >/dev/null 2>&1; then pm2 delete "$new_app"; fi
test "$(awk '/^MemAvailable:/{print $2}' /proc/meminfo)" -ge 256000

cd "$release"
printf '%s  %s\n' "$expected_sha" "$release/release.tgz" | sha256sum -c -
tar -xzf release.tgz --no-same-owner
test -r server/server.js
test -r web/index.html
npm --prefix server ci --omit=dev --no-audit --no-fund
install -m 600 "$old_dir/.env" server/.env
if [ -d "$old_dir/uploads" ]; then ln -s "$(readlink -f "$old_dir/uploads")" server/uploads; fi
(
  cd server
  node <<'JS'
const fs = require('node:fs');
const assert = require('node:assert/strict');
const dotenv = require('dotenv');
const config = dotenv.parse(fs.readFileSync('.env'));
assert.ok(config.RAZORPAY_KEY_ID?.startsWith('rzp_test_'), 'Expected Razorpay Test Mode');
for (const key of ['MONGO_URI', 'JWT_SECRET', 'GOOGLE_CLIENT_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET']) {
  assert.ok(config[key], 'Missing '+key);
}
const folder = '../web/assets';
assert.ok(fs.readdirSync(folder).filter(f=>f.endsWith('.js')).some(f=>fs.readFileSync(folder+'/'+f,'utf8').includes(config.GOOGLE_CLIENT_ID)), 'Frontend OAuth ID differs from the server');
JS
)
sudo -n install -d -m 755 "$web" "$web/assets"
sudo -n rsync -a "$active_web/assets/" "$web/assets/"
sudo -n rsync -a "$release/web/" "$web/"
if [ -L "$active_web" ]; then
  previous_web="$(readlink -f "$active_web")"
else
  previous_web="$active_web"
fi
mkdir -m 700 "$release/previous-nginx"
for config in "${configs[@]}"; do
  sudo -n cp -a "$config" "$release/previous-nginx/$(basename "$config")"
done
printf 'previous PM2 name %s\nprevious API cwd %s\nprevious port %s\nprevious web root %s\n' \
  "$old_app" "$old_dir" "$current_port" "$previous_web" > "$release/rollback.txt"

candidate_started=0
config_written=0
old_stopped=0
completed=0
cleanup() {
  local result=$?
  trap - EXIT HUP INT TERM
  if (( completed == 0 )); then
    set +e
    rm -f "$gate"
    if ((old_stopped)); then
      if pm2 describe "$old_app" >/dev/null 2>&1; then
        pm2 restart "$old_app"
      else
        NODE_ENV=production GREENLEAF_SLOT_PORT="$current_port" GREENLEAF_SCHEDULER_GATE="$(dirname "$old_dir")/scheduler.enabled" \
          pm2 start "$old_dir/server.js" --cwd "$old_dir" --name "$old_app" --kill-timeout 5000
      fi
      for attempt in {1..35}; do
        curl -fsS --max-time 2 -o /dev/null "http://127.0.0.1:$current_port/api/products?limit=1" && break
        sleep 1
      done
    fi
    if ((config_written)); then
      for config in "${configs[@]}"; do
        sudo -n cp -a "$release/previous-nginx/$(basename "$config")" "$config"
      done
      sudo -n nginx -t && sudo -n systemctl reload nginx
    fi
    if ((candidate_started)); then pm2 delete "$new_app"; fi
    pm2 save
    echo "Release was rolled back. Verify the previous origin health before retrying." >&2
  fi
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' HUP INT TERM

candidate_started=1
NODE_ENV=production GREENLEAF_RELEASE="$release_id" GREENLEAF_SLOT_PORT="$next_port" GREENLEAF_SCHEDULER_GATE="$gate" \
  pm2 start "$release/server/server.js" --cwd "$release/server" --name "$new_app" --kill-timeout 5000
ready=0
for attempt in {1..45}; do
  if curl -fsS --max-time 2 "http://127.0.0.1:$next_port/readyz" 2>/dev/null |
     node -e 'let b="";process.stdin.on("data",s=>b+=s);process.stdin.on("end",()=>{try{const r=JSON.parse(b);process.exit(r.ready && r.release===process.argv[1]?0:1);}catch{process.exit(1);}});' "$release_id"; then
    ready=1
    break
  fi
  sleep 1
done
test "$ready" = 1
curl -fsS --max-time 5 -o /dev/null "http://127.0.0.1:$next_port/api/products?limit=1"

config_written=1
sudo -n python3 - "$current_port" "$next_port" "$web" "${configs[@]}" <<'PY'
from pathlib import Path
import re
import sys
old, new, web, *paths = sys.argv[1:]
for config in map(Path, paths):
    content = config.read_text()
    content, ports = re.subn(r"(?m)^(\s*proxy_pass http://127\.0\.0\.1:)" + old + r"(;\s*)$", lambda m: m[1] + new + m[2], content)
    content, roots = re.subn(r"(?m)^(\s*root )/var/www/(?:greenleaf|greenleaf-releases/[a-z0-9-]+)(;\s*)$", lambda m: m[1] + web + m[2], content)
    if ports != 2 or roots != 1:
        raise SystemExit("Unexpected Nginx layout in " + config.name)
    config.write_text(content)
PY
sudo -n nginx -t
sudo -n systemctl reload nginx
frontend_verified=0
for attempt in {1..10}; do
  if curl -fsS --max-time 5 --resolve "$resolve" "$site/" | cmp -s - "$web/index.html"; then
    frontend_verified=1
    break
  fi
  sleep 1
done
test "$frontend_verified" = 1
curl -fsS --max-time 5 --resolve "$resolve" "$site/api/products?limit=1" -o /dev/null
curl -fsS --max-time 5 --resolve "$resolve" "$site/login" -o /dev/null
test "$(curl -sS --max-time 6 --resolve "$resolve" "$site/api/admin/dashboard" -o /dev/null -D "$release/admin-headers" -w '%{http_code}')" = 401
grep -qi '^cache-control:.*private.*no-store' "$release/admin-headers"

old_stopped=1
pm2 stop "$old_app"
touch "$gate"
pm2 delete "$old_app"
pm2 save
completed=1
trap - EXIT HUP INT TERM
printf 'Healthy release %s is serving on port %s. Rollback metadata is in %s.\n' "$release_id" "$next_port" "$release/rollback.txt"
