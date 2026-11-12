#!/bin/sh
# Starts an autonomous /team session: `npm run team` or `sh .claude/scripts/team.sh` from a terminal.
# npm puts node_modules/.bin first on PATH, where a run can plant a program, so the script calls
# /bin/sh by path, runs can't edit the root package.json, and PATH is cleaned below before any use.
set -eu
cd "$(dirname "$0")/../.."
repo=$(pwd -P)

# Keep only absolute PATH entries outside the repo and outside any node_modules: the hooks run
# outside the sandbox and find bun, node, git and docker through this PATH.
clean=""
old_ifs=$IFS
IFS=:
for dir in $PATH; do
  case "$dir" in
    "" | [!/]* | */node_modules | */node_modules/* | "$repo" | "$repo"/*) ;;
    *) clean="${clean:+$clean:}$dir" ;;
  esac
done
IFS=$old_ifs
PATH=$clean
export PATH
if [ "${1:-}" = "--print-path" ]; then
  echo "$PATH"
  exit 0
fi

node .claude/scripts/preflight.ts
node .claude/scripts/sync-autonomous.ts
if [ ! -f .claude/autonomous.json ]; then
  echo "team: .claude/autonomous.json isn't on this branch. Merge the team setup into main first." >&2
  exit 1
fi
exec claude --settings .claude/autonomous.json --permission-mode auto
