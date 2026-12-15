#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
config_backup=$(mktemp)
ignore_backup=$(mktemp)
cp vercel.json "$config_backup"
cp .vercelignore "$ignore_backup"
restore() {
  cp "$config_backup" vercel.json
  cp "$ignore_backup" .vercelignore
}
trap restore EXIT
cp vercel.provider.json vercel.json
printf '\napi/index.ts\n' >> .vercelignore
vercel deploy --prod --yes
