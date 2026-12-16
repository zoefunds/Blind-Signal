#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
ignore_backup=$(mktemp)
cp .vercelignore "$ignore_backup"
restore() {
  cp "$ignore_backup" .vercelignore
  rm -f "$ignore_backup"
}
trap restore EXIT
printf '\napi/index.ts\n' >> .vercelignore
vercel deploy --prod --yes --project blind-signal-provider --local-config vercel.provider.json
