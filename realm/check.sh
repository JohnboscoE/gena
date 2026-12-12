#!/usr/bin/env bash
# Lint the realm and run its tests. Run inside WSL: bash check.sh [test name filter]
# Needs scripts/setup.sh to have run once.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
LAB=${LAB:-$HOME/gena-lab}
export GNOROOT=$LAB/gno-1.8.1
[ -d "$GNOROOT/examples/gno.land/r/gnoswap/staker" ] || { echo "run scripts/setup.sh first"; exit 1; }
dst=$GNOROOT/examples/gno.land/r/gena
rm -rf "$dst/gena" "$dst/tests"
mkdir -p "$dst"
cp -R "$here/gena" "$here/tests" "$dst/"
cd "$GNOROOT/examples"
"$LAB/gno" lint ./gno.land/r/gena/gena
echo "lint ok"
"$LAB/gno" test -v ${1:+-run "$1"} ./gno.land/r/gena/tests/
