#!/usr/bin/env bash
# smoke test for docker compose stack (nginx + api); usage: scripts/smoke.sh [BASE_URL]
set -euo pipefail

BASE=${1:-http://localhost:8080}
DISCLAIMER="Educational demo. Not for clinical use."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
fails=0

pass() { echo "PASS $1"; }
fail() { echo "FAIL $1${2:+: $2}"; fails=$((fails + 1)); }

# json check: python expr over parsed body `d`, file as argv[1]
jcheck() { python3 -c "import json,sys; d=json.load(open(sys.argv[1])); sys.exit(0 if ($2) else 1)" "$1" 2>/dev/null; }

# curl -> body in $tmp/body, prints status code
req() { curl -sS -o "$tmp/body" -w '%{http_code}' "$@" || echo 000; }

# wait for api through nginx
ok=
for _ in $(seq 60); do
  if [ "$(req "$BASE/api/health" 2>/dev/null)" = 200 ]; then ok=1; break; fi
  sleep 1
done
[ -n "$ok" ] && pass "health 200" || { fail "health 200" "not ready after 60 s"; exit 1; }

code=$(req "$BASE/")
[ "$code" = 200 ] && grep -q 'id="root"' "$tmp/body" && pass "spa index" || fail "spa index" "status $code"

code=$(req "$BASE/api/model")
[ "$code" = 200 ] && jcheck "$tmp/body" "d['disclaimer'] == '$DISCLAIMER'" && pass "model json" || fail "model json" "status $code"

code=$(req "$BASE/api/samples")
if [ "$code" = 200 ] && python3 -c "import json,sys; s={x['id']: x for x in json.load(open(sys.argv[1]))}; json.dump(s['stable']['request'], open(sys.argv[2], 'w'))" "$tmp/body" "$tmp/stable.json" 2>/dev/null; then
  code=$(req -X POST -H 'Content-Type: application/json' --data-binary @"$tmp/stable.json" "$BASE/api/estimate")
  [ "$code" = 200 ] && jcheck "$tmp/body" 'd["current_regimen"]["auc24_ss"]' && pass "estimate stable auc" || fail "estimate stable auc" "status $code"
else
  fail "estimate stable auc" "samples status $code"
fi

# ~1.1 MB body, nginx client_max_body_size 1m
head -c 1153434 /dev/zero | tr '\0' 'a' > "$tmp/big"
code=$(req -X POST -H 'Content-Type: application/json' --data-binary @"$tmp/big" "$BASE/api/estimate")
[ "$code" = 413 ] && jcheck "$tmp/body" "d['disclaimer'] == '$DISCLAIMER'" && pass "413 json" || fail "413 json" "status $code"
code=$(req -X POST -H 'Content-Type: application/json' -H 'Transfer-Encoding: chunked' --data-binary @"$tmp/big" "$BASE/api/estimate")
[ "$code" = 413 ] && jcheck "$tmp/body" "d['disclaimer'] == '$DISCLAIMER'" && pass "413 chunked" || fail "413 chunked" "status $code"
# static route never reaches api: proves nginx cap itself (api has same cap and body)
code=$(req -X POST -H 'Content-Type: application/json' --data-binary @"$tmp/big" "$BASE/")
[ "$code" = 413 ] && jcheck "$tmp/body" "d['disclaimer'] == '$DISCLAIMER'" && pass "413 nginx" || fail "413 nginx" "status $code"

# burst of cheap 422s to trip nginx limit_req
mkdir "$tmp/burst"
seq 120 | xargs -P 20 -I{} curl -sS -o "$tmp/burst/{}" -w '{} %{http_code}\n' \
  -X POST -H 'Content-Type: application/json' -d '{}' "$BASE/api/estimate" > "$tmp/codes" || true
n429=$(grep -c ' 429$' "$tmp/codes" || true)
ok=
for i in $(awk '$2 == 429 {print $1}' "$tmp/codes"); do
  jcheck "$tmp/burst/$i" "d['disclaimer'] == '$DISCLAIMER'" && { ok=1; break; }
done
[ "$n429" -gt 0 ] && [ -n "$ok" ] && pass "429 json ($n429/120)" || fail "429 json" "$n429/120 got 429; codes: $(cut -d" " -f2 "$tmp/codes" | sort | uniq -c | tr -s ' \n' ' ')"

# limit is per location: health right after burst must not be throttled
codes=$(seq 60 | xargs -P 20 -I{} curl -sS -o /dev/null -w '%{http_code}\n' "$BASE/api/health" | sort | uniq -c | tr -s ' \n' ' ')
[ "$codes" = " 60 200 " ] && pass "health not throttled" || fail "health not throttled" "codes:$codes"

# security headers (REQ-063): nginx adds them to every response
hdr() { curl -sS -o /dev/null -D - "$1" | tr -d '\r' | tr 'A-Z' 'a-z'; }
h=$(hdr "$BASE/")
missing=
for want in "content-security-policy: default-src 'self'; script-src 'self';" "frame-ancestors 'none'" \
  "x-content-type-options: nosniff" "x-frame-options: deny" "referrer-policy: strict-origin-when-cross-origin" \
  "permissions-policy: camera=()"; do
  grep -qF "$want" <<< "$h" || missing="$missing [$want]"
done
[ -z "$missing" ] && pass "security headers on /" || fail "security headers on /" "missing$missing"
hdr "$BASE/reset-password?token=x" | grep -qF "referrer-policy: no-referrer" && pass "no-referrer on token page" \
  || fail "no-referrer on token page"

# accounts (REQ-055): generic signup, generic login failure, no-store; unique email per run (volume persists)
email="smoke-$(date +%s%N)@example.com"
# non-browser client: must send Origin itself (browsers add Origin / Sec-Fetch-Site)
auth() { req -X POST -H 'Content-Type: application/json' -H 'X-Requested-With: fetch' -H "Origin: $BASE" -D "$tmp/hdr" \
  -d "$2" "$BASE/api/auth/$1"; }
code=$(auth signup "{\"email\":\"$email\",\"password\":\"smoke test phrase quartz 81\"}")
cp "$tmp/body" "$tmp/signup1"
code2=$(auth signup "{\"email\":\"$email\",\"password\":\"smoke test phrase quartz 81\"}")
[ "$code" = 202 ] && [ "$code2" = 202 ] && cmp -s "$tmp/body" "$tmp/signup1" && jcheck "$tmp/body" "'message' in d" \
  && pass "signup 202 generic" || fail "signup 202 generic" "status $code/$code2"
code=$(auth login "{\"email\":\"$email\",\"password\":\"definitely the wrong one\"}")
[ "$code" = 401 ] && jcheck "$tmp/body" "d['detail'] == 'Incorrect email or password.'" \
  && grep -qi '^cache-control: no-store' "$tmp/hdr" && pass "login 401 generic, no-store" || fail "login 401 generic" "status $code"
code=$(req -X POST -H 'Content-Type: application/json' -H "Origin: $BASE" -d '{}' "$BASE/api/auth/login")
code2=$(req -X POST -H 'Content-Type: application/json' -H 'X-Requested-With: fetch' -d '{}' "$BASE/api/auth/login")
[ "$code" = 403 ] && [ "$code2" = 403 ] && pass "auth post without X-Requested-With or Origin 403" \
  || fail "auth post without X-Requested-With or Origin 403" "status $code/$code2"
code=$(auth login/ '{}')
[ "$code" = 404 ] && pass "trailing slash 404, no redirect" || fail "trailing slash 404, no redirect" "status $code"

# nginx auth zone: 5 r/min burst 10 per ip
seq 30 | xargs -P 10 -I{} curl -sS -o "$tmp/burst/a{}" -w '{} %{http_code}\n' -X POST -H 'Content-Type: application/json' \
  -H 'X-Requested-With: fetch' -H "Origin: $BASE" -d '{"email":"burst@example.com","password":"x"}' "$BASE/api/auth/login" \
  > "$tmp/acodes" || true
i=$(awk '$2 == 429 {print $1; exit}' "$tmp/acodes")
[ -n "$i" ] && jcheck "$tmp/burst/a$i" "d['disclaimer'] == '$DISCLAIMER'" && pass "auth 429 after burst" \
  || fail "auth 429 after burst" "codes: $(cut -d" " -f2 "$tmp/acodes" | sort | uniq -c | tr -s ' \n' ' ')"

[ "$fails" = 0 ] || { echo "$fails check(s) failed"; exit 1; }
