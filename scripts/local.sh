#!/usr/bin/env bash
# Run a local chain with GnoSwap and Gena on it. RPC on 26657, gnoweb on 8888.
# Needs gno v1.8.1 with the GnoSwap packages copied into its examples (see README).
# Then use `npm run tool` in agent/ to create a pool, mint a position and deposit it.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
LAB=${LAB:-$HOME/gena-lab}
export GNOROOT=$LAB/gno-1.8.1
path=${GENA_PATH:-gno.land/r/g1xhl4w693p20cz5mxdlx76mks2vvf74wpd02k25/gena}
dst=$GNOROOT/examples/$path
rm -rf "$dst"; mkdir -p "$dst"
cp "$here"/../realm/gena/*.gno "$here"/../realm/gena/gnomod.toml "$dst"
sed -i "s|^module = .*|module = \"$path\"|" "$dst/gnomod.toml"

g=gno.land/r/gnoswap
paths=$g/rbac/v1,$g/access/v1,$g/common/v1,$g/protocol_fee/v1,$g/pool/v1,$g/position/v1,$g/router/v1,$g/staker/v1
paths=$paths,gno.land/r/gnoland/wugnot,$path
accounts=()
for a in ${ACCOUNTS:-}; do accounts+=(-add-account "$a=1000000000000ugnot"); done
cd "$(mktemp -d)"
exec "$LAB/gnodev" local -root "$GNOROOT" -chain-id "${CHAIN_ID:-dev}" -empty-blocks -empty-blocks-interval 2 \
  -no-watch -node-rpc-listener 0.0.0.0:26657 -web-listener 0.0.0.0:8888 -paths "$paths" "${accounts[@]}"
