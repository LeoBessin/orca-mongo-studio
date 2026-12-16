#!/usr/bin/env bash
# Screenshots of the panel, as Orca draws it, into .orca/shots/panel/ (git-ignored).
#   dev/shots.sh          the tree
#   dev/shots.sh --shell  the tree, and the Shell tab with a find's results (see below)
#   dev/shots.sh NAME     the panel as it is now, after opening a view by hand: NAME.png
#
# The panel is an HTML panel, which `orca plugin shot` captures but doesn't drive: it refuses
# --act and --scenario, which drive components panels. So the script drives only what the worker
# can push to an open panel (a Shell run's results, as /dev-plugin does); other views are opened
# by hand, then shot by name. --theme too applies only while Orca's window is hidden or minimized
# (never on niri): set the theme in Orca's settings and run it once per theme.
#
# Needs the dev folder loaded (`orca plugin dev load .`). --shell runs shell code: a read-only
# `db.orders.find()` on the saved connection named "Local dev (rs0)", so it is asked for by name,
# and refused unless that connection is localhost:27017 and the port is the seeded
# mongo-studio-dev container's (another project's MongoDB may hold it).
set -euo pipefail
cd "$(dirname "$0")/.."
orca() { node dev/orca.mjs "$@"; }
KEY=local.mongo-studio
WIDTH=${WIDTH:-420}
OUT=.orca/shots/panel
mkdir -p "$OUT"

shot() { # name
  orca plugin shot "$KEY" --width "$WIDTH" --out "$OUT/$1.png" --json |
    node -e 'const r=JSON.parse(require("fs").readFileSync(0,"utf8"));const x=r.result??r;console.log(JSON.stringify({shot:process.argv[1],ok:r.ok,theme:x.theme,settled:x.settled,errors:x.errors,error:r.error?.message}))' "$1"
}

SHELL_SHOT=0
if [ "${1:-}" = --shell ]; then
  SHELL_SHOT=1
elif [ $# -gt 0 ]; then
  shot "$1"
  exit
fi

request() { # method json: the worker's answer
  orca plugin dev request . "$1" --data "$2" --json | node -e 'const r=JSON.parse(require("fs").readFileSync(0,"utf8"));if(!r.ok){console.error(r.error?.message);process.exit(1)}process.stdout.write(JSON.stringify(r.result.result))'
}

orca plugin open "$KEY" >/dev/null
shot tree
[ "$SHELL_SHOT" = 1 ] || exit 0

HOLDER=$(docker ps --filter publish=27017 --format '{{.Names}}' 2>/dev/null || true)
if [ "$HOLDER" != mongo-studio-dev ]; then
  echo "Port 27017 is held by '${HOLDER:-nothing}', not mongo-studio-dev: the Shell shot is skipped." >&2
  exit 1
fi
# The worker posts a run's results to the panels open when it finishes.
# Only a connection to this machine's port 27017 (its subtitle is then the bare host, no SSH).
CONN=$(request connections.state '{}' | node -e 'const s=JSON.parse(require("fs").readFileSync(0,"utf8"));const c=s.connections.find((c)=>c.name==="Local dev (rs0)"&&["localhost","127.0.0.1"].includes(c.subtitle));if(!c)process.exit(1);process.stdout.write(c.id)') ||
  { echo 'No saved connection named "Local dev (rs0)" to localhost:27017: the Shell shot is skipped.' >&2; exit 1; }
RUN=$(request shell.run "{\"connectionId\":\"$CONN\",\"db\":\"shop\",\"code\":\"db.orders.find().limit(20)\",\"line\":1,\"column\":1}" | node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(0,"utf8")).runId)')
DONE=0
for _ in $(seq 50); do
  if request shell.poll "{\"runId\":\"$RUN\",\"after\":0}" | node -e 'process.exit(JSON.parse(require("fs").readFileSync(0,"utf8")).done?0:1)'; then
    DONE=1
    break
  fi
  sleep 0.2
done
if [ "$DONE" != 1 ]; then
  echo "The run $RUN did not finish within 10 seconds: the Shell shot is skipped." >&2
  exit 1
fi
shot shell
