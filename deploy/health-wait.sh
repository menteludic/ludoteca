#!/bin/sh
# Waits until the public endpoint answers with the version that was just
# deployed.
#
# `docker compose up -d` returns once the container runs, and the deploy gate
# confirms the version from inside it. Neither of those says anything about the
# proxy in front: after the container is recreated its address is new, and
# nginx keeps the old one for a moment, so the first requests come back 502.
# Asking once turns that moment into a failed deploy and a red run for a
# service that is fine.
#
# Usage: health-wait.sh <url> <sha-...> [attempts] [seconds]
#
# Optional: CURL_AUTH=user:password when the environment sits behind basic auth.
# The body of the last attempt is left in $RUNNER_TEMP/body.json (or /tmp).
set -eu

URL=${1:?usage: health-wait.sh <url> <version> [attempts] [seconds]}
WANTED=${2:?usage: health-wait.sh <url> <version> [attempts] [seconds]}
ATTEMPTS=${3:-30}
SECONDS_BETWEEN=${4:-2}
BODY="${RUNNER_TEMP:-/tmp}/body.json"

attempt=0
code=000
while [ "$attempt" -lt "$ATTEMPTS" ]; do
  attempt=$((attempt + 1))
  if [ -n "${CURL_AUTH:-}" ]; then
    code=$(curl -sS -o "$BODY" -w '%{http_code}' -u "$CURL_AUTH" "$URL" 2>/dev/null) || code=000
  else
    code=$(curl -sS -o "$BODY" -w '%{http_code}' "$URL" 2>/dev/null) || code=000
  fi
  echo "attempt $attempt: http $code"

  if [ "$code" = "200" ] && grep -q "\"version\":\"$WANTED\"" "$BODY" 2>/dev/null; then
    echo "serving $WANTED after $attempt attempt(s)"
    exit 0
  fi

  # A missing credential is not something that fixes itself by waiting.
  case "$code" in
    401|403) echo "authentication failed: check the basic auth secret" >&2 ; exit 3 ;;
  esac

  [ "$attempt" -lt "$ATTEMPTS" ] && sleep "$SECONDS_BETWEEN"
done

echo "still not serving $WANTED after $ATTEMPTS attempt(s), last answer was http $code" >&2
cat "$BODY" 2>/dev/null >&2
echo >&2
exit 4