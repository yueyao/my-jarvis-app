#!/usr/bin/env bash
set -euo pipefail

# Scan committed changes (including subsequently deleted lines) and the staged AI patch.
base=$(git rev-parse --verify --end-of-options "${1:-HEAD}^{commit}")
flags=(--redact=100 --verbose --no-banner --ignore-gitleaks-allow)
gitleaks git "${flags[@]}" --log-opts="$base..HEAD" .
gitleaks git "${flags[@]}" --pre-commit --staged .
