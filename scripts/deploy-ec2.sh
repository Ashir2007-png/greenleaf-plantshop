#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SSH_KEY="${GREENLEAF_EC2_KEY:-$HOME/Downloads/greenleaf-key.pem}"
EC2_HOST="${GREENLEAF_EC2_HOST:-ubuntu@3.107.246.30}"
release_id="${GREENLEAF_RELEASE_ID:-manual-$(date -u +%Y%m%d%H%M%S)}"
[[ "$release_id" =~ ^[a-z0-9-]{8,80}$ ]]
test -r "$SSH_KEY"
cd "$ROOT_DIR"
if [ "${1:-}" != "--prebuilt" ]; then
  npm --prefix client run build
fi
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/payload/server" "$work/payload/web"
rsync -a --exclude='.env' --exclude='.env.*' --exclude='node_modules/' --exclude='test/' --exclude='uploads/' --exclude='._*' --exclude='.DS_Store' server/ "$work/payload/server/"
rsync -a --exclude='._*' --exclude='.DS_Store' client/dist/ "$work/payload/web/"
COPYFILE_DISABLE=1 tar -czf "$work/release.tgz" -C "$work/payload" server web
if command -v sha256sum >/dev/null; then
  checksum="$(sha256sum "$work/release.tgz" | awk '{print $1}')"
else
  checksum="$(shasum -a 256 "$work/release.tgz" | awk '{print $1}')"
fi

ssh_options=(-i "$SSH_KEY" -o BatchMode=yes -o StrictHostKeyChecking=yes -o HostKeyAlias=greenleaf-production -o "UserKnownHostsFile=$ROOT_DIR/scripts/ec2-known-hosts")
ssh "${ssh_options[@]}" "$EC2_HOST" "umask 077; mkdir -p \"\$HOME/greenleaf-releases\"; mkdir \"\$HOME/greenleaf-releases/$release_id\""
scp "${ssh_options[@]}" "$work/release.tgz" "$EC2_HOST:greenleaf-releases/$release_id/release.tgz"
ssh "${ssh_options[@]}" "$EC2_HOST" bash -s -- "$release_id" "$checksum" < scripts/release-ec2.sh
