#!/bin/bash
# Lint the realm and run its tests. Run inside WSL: bash check.sh [test name filter]
# Needs ~/gena-lab: gno v1.8.1, its examples, and GnoSwap copied into them.
HERE=$(cd "$(dirname "$0")" && pwd)
export GNOROOT=~/gena-lab/gno-1.8.1
GNO=~/gena-lab/gno
R=$GNOROOT/examples/gno.land/r/gena
rm -rf "$R/gena" "$R/tests"
cp -r "$HERE/gena" "$R/gena"
[ -d "$HERE/tests" ] && cp -r "$HERE/tests" "$R/tests"
cd "$GNOROOT/examples" || exit 1
$GNO lint ./gno.land/r/gena/gena || exit 1
echo "lint ok"
[ -d "$R/tests" ] && $GNO test -v ${1:+-run "$1"} ./gno.land/r/gena/tests/
