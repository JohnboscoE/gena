#!/usr/bin/env bash
# Run a local chain with GnoSwap and Gena on it. RPC on 26657, gnoweb on 8888.
# Run scripts/setup.sh once first. Then `npm run local` in agent/ plays a full cycle on it.
# ACCOUNTS="g1... g1..." gives those addresses test GNOT.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
LAB=${LAB:-$HOME/gena-lab}
export GNOROOT=$LAB/gno-1.8.1
[ -x "$LAB/gnodev" ] && [ -d "$GNOROOT/examples/gno.land/r/gnoswap/staker" ] || { echo "run scripts/setup.sh first"; exit 1; }
path=${GENA_PATH:-gno.land/r/g1xhl4w693p20cz5mxdlx76mks2vvf74wpd02k25/gena}
dst=$GNOROOT/examples/$path
rm -rf "$dst"; mkdir -p "$dst"
cp "$here"/../realm/gena/*.gno "$dst"
sed "s|^module = .*|module = \"$path\"|" "$here/../realm/gena/gnomod.toml" > "$dst/gnomod.toml"

g=gno.land/r/gnoswap
paths=$g/rbac/v1,$g/access/v1,$g/common/v1,$g/protocol_fee/v1,$g/pool/v1,$g/position/v1,$g/router/v1,$g/staker/v1
paths=$paths,gno.land/r/gnoland/wugnot,$path
args=(local -root "$GNOROOT" -chain-id "${CHAIN_ID:-dev}" -empty-blocks -empty-blocks-interval 2
  -no-watch -node-rpc-listener 0.0.0.0:26657 -web-listener 0.0.0.0:8888 -paths "$paths")
for a in ${ACCOUNTS:-}; do args+=(-add-account "$a=1000000000000ugnot"); done

log=$(mktemp)
cd "$(mktemp -d)"
trap 'kill "${node:-}" 2>/dev/null || true; rm -f "$log"' EXIT
trap 'exit 130' INT TERM

# gnodev can load the GnoSwap packages in the wrong order, which leaves one of
# them broken. Starting again is the only cure.
for try in 1 2 3 4 5 6; do
  echo "starting the chain, try $try (about 30 seconds)"
  "$LAB/gnodev" "${args[@]}" > "$log" 2>&1 < /dev/null &
  node=$!
  until grep -q "node is ready" "$log"; do
    kill -0 "$node" 2>/dev/null || { tail -20 "$log"; exit 1; }
    sleep 1
  done
  if ! grep -q "unable to deliver tx" "$log"; then
    echo "ready: RPC http://localhost:26657, gnoweb http://localhost:8888/${path#gno.land}. Ctrl+C stops it."
    wait "$node"
    exit
  fi
  kill "$node"; wait "$node" 2>/dev/null || true
done
echo "the GnoSwap packages did not load, see below"; tail -20 "$log"; exit 1
