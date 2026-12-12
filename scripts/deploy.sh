#!/usr/bin/env bash
# Deploy the realm under the key's own address:
#   deploy.sh <key name> [version, for example v2]
# DRY=1 only simulates. A path can only be used once, so later deploys need a version.
set -euo pipefail
key=$1 version=${2:-}
here=$(cd "$(dirname "$0")" && pwd)
GNOKEY=${GNOKEY:-$HOME/gena-lab/gnokey}
addr=$("$GNOKEY" list | sed -n "s/.* $key .*addr: \(g1[a-z0-9]*\).*/\1/p")
path="gno.land/r/$addr/gena${version:+/$version}"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
cp "$here"/../realm/gena/*.gno "$here"/../realm/gena/gnomod.toml "$tmp"
sed -i 's/\r$//' "$tmp"/*
sed -i "s|^module = .*|module = \"$path\"|" "$tmp/gnomod.toml"
echo "deploying $path"
bash "$here/tx.sh" "$key" "${GAS:-100000000}" addpkg -pkgpath "$path" -pkgdir "$tmp" -max-deposit "${DEPOSIT:-10000000}ugnot"
