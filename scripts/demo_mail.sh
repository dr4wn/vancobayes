#!/usr/bin/env bash
# print the latest demo mails (verification / reset links) from the compose outbox volume
# usage: scripts/demo_mail.sh [N]   (default 3, newest last)
set -euo pipefail
cd "$(dirname "$0")/.."
docker compose exec -T api python - "${1:-3}" <<'EOF'
import json, pathlib, sys
files = sorted(pathlib.Path("/data/outbox").glob("*.json"))[-int(sys.argv[1]):]
if not files:
    print("no mail yet (sign up first)")
for f in files:
    m = json.loads(f.read_text())
    links = [w for w in m["text"].split() if "token=" in w]
    print(f"{m['sent_at']}  {m['to']}  {m['subject']}")
    for link in links:
        print(f"  {link}")
EOF
