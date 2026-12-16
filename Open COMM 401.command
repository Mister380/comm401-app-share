#!/bin/bash
# Double-click: starts the app's local saver (this Mac only) and opens the app. Progress goes to progress/progress.json.
cd "$(dirname "$0")" || exit 1
PY=/usr/bin/python3; "$PY" -c 1 2>/dev/null || PY=/opt/homebrew/bin/python3
URL="$("$PY" tools/serve.py --start)" || { echo "The app did not start. See README.md, \"If it does not start\"."; exit 1; }
${C401_OPEN:-open} "$URL"
echo "COMM 401 is open at $URL"
echo "You can close this window. The app keeps saving."
