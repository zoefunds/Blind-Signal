#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
ignore_backup=$(mktemp)
config_backup=$(mktemp)
cp .vercelignore "$ignore_backup"
cp vercel.json "$config_backup"
restore() {
  cp "$ignore_backup" .vercelignore
  cp "$config_backup" vercel.json
  rm -f "$ignore_backup" "$config_backup"
}
trap restore EXIT
printf '\napi/index.ts\n' >> .vercelignore
cp vercel.provider.json vercel.json
npm exec --yes --package=vercel@69.4.0 -- vercel deploy --prod --yes --project blind-signal-provider
