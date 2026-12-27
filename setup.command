#!/bin/zsh
set -eu
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:$PATH"
uv sync --frozen
cd frontend
npm ci --no-audit --no-fund
npm run build
cd ..
.venv/bin/python -m backend.macapp
echo "Open WorkBench.app to start. You can keep it in the Dock."
