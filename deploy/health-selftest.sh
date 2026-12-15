#!/bin/sh
# Self-test for health-wait.sh. Runs anywhere with sh, node and curl; no daemon
# and no network outside the loopback interface.
#
#   sh deploy/health-selftest.sh
#
# The three situations the deploy meets: a proxy that needs a moment, a service
# that never gets there, and a password that is wrong.
set -eu

HERE=$(cd "$(dirname "$0")" && pwd)
W=$(mktemp -d "${TMPDIR:-/tmp}/health.XXXXXX")
trap 'rm -rf "$W"' EXIT
export RUNNER_TEMP="$W"

# A server whose answers are a script: each line of the plan is what to send for
# that request; the last line repeats forever.
cat > "$W/server.mjs" <<'SERVER'
import http from 'node:http';

const plan = process.argv[3].split(',');
const port = Number(process.argv[2]);
let seen = 0;

http.createServer((request, response) => {
  // Readiness probes must not consume an answer from the plan.
  if (request.url !== '/health') {
    response.writeHead(200, {'content-type': 'text/plain'}).end('ready');
    return;
  }

  const step = plan[Math.min(seen, plan.length - 1)];
  seen += 1;

  if (step === '401') {
    response.writeHead(401, {'content-type': 'text/html'}).end('<h1>Unauthorized</h1>');
    return;
  }

  if (step === '502') {
    response.writeHead(502, {'content-type': 'text/html'}).end('<h1>Bad Gateway</h1>');
    return;
  }

  response.writeHead(200, {'content-type': 'application/json'})
    .end(`{"status":"ok","version":"${step}","db":"ok"}`);
}).listen(port, '127.0.0.1', () => console.log('ready'));
SERVER

start_server() {
  port=$1
  plan=$2
  node "$W/server.mjs" "$port" "$plan" > "$W/server-$port.log" 2>&1 &
  echo $!
  # Wait for the port without spending an answer of the plan.
  until curl -sf -m 1 "http://127.0.0.1:$port/ready" > /dev/null 2>&1; do :; done
}

failures=0
check() {
  if [ "$2" = "$3" ]; then
    echo "  ok   $1"
  else
    echo "  FAIL $1: expected [$3], got [$2]"
    failures=$((failures + 1))
  fi
}

echo 'a proxy that needs two attempts ends up green'
pid=$(start_server 18101 '502,502,sha-abc1234')
set +e
out=$(CURL_AUTH='' sh "$HERE/health-wait.sh" 'http://127.0.0.1:18101/health' 'sha-abc1234' 10 0.1 2>&1)
rc=$?
set -e
kill "$pid" 2>/dev/null || true
check 'exit code' "$rc" 0
check 'attempts used' "$(printf '%s' "$out" | grep -c '^attempt ')" 3
check 'the version is named' "$(printf '%s' "$out" | grep -c 'serving sha-abc1234')" 1

echo 'a service that never serves the new version fails with its last answer'
pid=$(start_server 18102 'sha-old999')
set +e
sh "$HERE/health-wait.sh" 'http://127.0.0.1:18102/health' 'sha-abc1234' 3 0.1 > "$W/out2" 2>&1
rc=$?
set -e
kill "$pid" 2>/dev/null || true
check 'exit code' "$rc" 4
check 'says how many times it asked' "$(grep -c 'after 3 attempt' "$W/out2")" 1

echo 'a wrong password is not waited out'
pid=$(start_server 18103 '401')
set +e
sh "$HERE/health-wait.sh" 'http://127.0.0.1:18103/health' 'sha-abc1234' 5 0.1 > "$W/out3" 2>&1
rc=$?
set -e
kill "$pid" 2>/dev/null || true
check 'exit code' "$rc" 3
check 'asked once' "$(grep -c '^attempt ' "$W/out3")" 1

echo
if [ "$failures" -eq 0 ]; then
  echo 'health-wait: every case passes'
else
  echo "health-wait: $failures case(s) failed"
  exit 1
fi