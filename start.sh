#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js v22.5+ (or v24+) is required. Install with: brew install node"
  exit 1
fi

NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [ "$NODE_MAJOR" -lt 22 ]; then
  echo "Error: Node.js $(node -v) detected. ModelMesh requires Node.js v22.5+ (recommended: v24+) for built-in SQLite."
  echo "Upgrade with: brew install node  (or: fnm install 24 && fnm use 24)"
  exit 1
fi

if [ ! -d "node_modules" ] || [ ! -d "node_modules/@vitejs/plugin-react" ]; then
  echo "Installing dependencies..."
  npm install
fi

if [ ! -d "dist" ]; then
  echo "Building frontend..."
  npm run build
fi

PORT="${PORT:-4321}"
URL="http://127.0.0.1:${PORT}"

echo "Starting ModelMesh at ${URL} ..."
if command -v open >/dev/null 2>&1; then
  (sleep 1.5 && open "$URL" 2>/dev/null || true) &
elif command -v xdg-open >/dev/null 2>&1; then
  (sleep 1.5 && xdg-open "$URL" 2>/dev/null || true) &
fi

exec npm start
