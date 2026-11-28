#!/usr/bin/env bash
# ORQ-69 (D-41) gate: every route handler / tRPC router that takes a password, OTP or
# passcode in an input schema must import the login-throttle module, so no new
# password-checking endpoint can ship without brute-force protection.
# Exit 1 on any miss. Run from anywhere: bash scripts/check-auth-route-inventory.sh
set -euo pipefail
cd "$(dirname "$0")/.."

SRC="apps/web/src"
FIELD_RE='(password|otp|passcode)[A-Za-z_]*[[:space:]]*:[[:space:]]*z\.'

# Admin sets a password and never verifies one (nothing to brute-force), or first-run setup.
ALLOWLIST=(
  "apps/web/src/server/routers/users.ts"
  "apps/web/src/server/routers/setup.ts"
)

is_allowed() {
  local f="$1" a
  for a in "${ALLOWLIST[@]}"; do [[ "$f" == "$a" ]] && return 0; done
  return 1
}

fail=0
checked=0
while IFS= read -r f; do
  [[ "$f" == *.test.ts ]] && continue
  grep -qiE "$FIELD_RE" "$f" || continue
  checked=$((checked + 1))
  if is_allowed "$f"; then
    echo "allow  $f"
    continue
  fi
  if grep -qE "from ['\"][^'\"]*login-throttle/" "$f"; then
    echo "ok     $f"
  else
    echo "FAIL   $f takes a password/otp/passcode input but does not import login-throttle" >&2
    fail=1
  fi
done < <(find "$SRC" \( -name route.ts -o -path "$SRC/server/routers/*.ts" \) -type f | sort)

echo "auth-route-inventory: $checked file(s) with a password/otp/passcode input checked"
exit "$fail"
