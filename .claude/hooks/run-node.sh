#!/bin/sh
# Runs a dependency-free Node.js hook if Node is available; otherwise does nothing.
# The scoring machine's Node.js version is not fixed, so a missing or too-old Node must never
# break the agent session. Exit code 2 from the hook (block the tool call) is passed through.
# Usage: run-node.sh <hook-file.mjs>
HOOK_DIR=${0%/*}
HOOK="$HOOK_DIR/$1"

if ! command -v node >/dev/null 2>&1; then
  echo "skill-compass hook skipped: Node.js not found (needs Node.js 18+)." >&2
  exit 0
fi

MAJOR=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
if [ "$MAJOR" -lt 18 ] 2>/dev/null; then
  echo "skill-compass hook skipped: Node.js $MAJOR is too old (needs 18+)." >&2
  exit 0
fi

node "$HOOK"
STATUS=$?
if [ "$STATUS" -eq 2 ]; then
  exit 2
fi
exit 0
