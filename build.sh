#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-only
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "Node.js is required for tests." >&2; exit 1; }
command -v python3 >/dev/null 2>&1 || { echo "Python 3 is required." >&2; exit 1; }

for file in "$ROOT"/chrome/content/*.js "$ROOT"/defaults/preferences/*.js "$ROOT"/tests/*.js; do
  node --check "$file"
done

python3 - "$ROOT" <<'PY'
import sys
import xml.etree.ElementTree as ET
from pathlib import Path
root = Path(sys.argv[1])
for rel in ("install.rdf", "chrome/content/overlay.xul", "chrome/content/log.xul"):
    ET.parse(str(root / rel))
    print("XML OK:", rel)
PY

count=0
for test in "$ROOT"/tests/*.js; do
  node "$test" "$ROOT"
  count=$((count + 1))
done
printf 'Passed %s regression tests.\n' "$count"
python3 "$ROOT/tools/build.py" --root "$ROOT"
