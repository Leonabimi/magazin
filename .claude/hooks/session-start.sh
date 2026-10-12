#!/bin/bash
# session-start.sh — Claude Code cloud sessions: make lint, typecheck and both
# test suites runnable before the agent starts, so it doesn't spend turns (and
# tokens) installing things. Local sessions skip it.
#  - the backend runs .ts files directly and needs Node >= 24; an older system
#    Node gets a Node 24 in ~/.cache/node24, put first on PATH for the session
#    (not fatal when nodejs.org can't be reached: the app side still works)
#  - dependencies with `npm install`, not `npm ci`, so the container cache is reused
set -euo pipefail

if [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then
  exit 0
fi

cd "${CLAUDE_PROJECT_DIR:-$(dirname "$0")/../..}"

major=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
if [ "$major" -lt 24 ]; then
  dir="$HOME/.cache/node24"
  arch=$(uname -m | sed 's/x86_64/x64/; s/aarch64/arm64/')
  if [ ! -x "$dir/bin/node" ]; then
    {
      version=$(curl -fsSL https://nodejs.org/dist/index.json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).find(r=>r.version.startsWith("v24.")).version))') &&
      mkdir -p "$dir" &&
      curl -fsSL "https://nodejs.org/dist/$version/node-$version-linux-$arch.tar.xz" | tar -xJ -C "$dir" --strip-components=1
    } || { echo "session-start: could not fetch Node 24; backend tests need it" >&2; rm -rf "$dir"; }
  fi
  if [ -x "$dir/bin/node" ]; then
    export PATH="$dir/bin:$PATH"
    if [ -n "${CLAUDE_ENV_FILE:-}" ]; then
      echo "export PATH=\"$dir/bin:\$PATH\"" >> "$CLAUDE_ENV_FILE"
    fi
  fi
fi

npm install --no-audit --no-fund --loglevel=error
(cd backend && npm install --no-audit --no-fund --loglevel=error)
echo "session-start: node $(node -v), app and backend dependencies installed"
