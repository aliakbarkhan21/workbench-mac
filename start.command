#!/bin/zsh
set -eu
cd "${0:A:h}"
if [[ ! -x .venv/bin/python ]]; then
  echo "Run setup.command first."
  exit 1
fi
[[ -d WorkBench.app ]] || .venv/bin/python -m backend.macapp
open WorkBench.app
echo "WorkBench runs in the background. You can close this window."
