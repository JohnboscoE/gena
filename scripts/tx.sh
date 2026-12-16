#!/usr/bin/env bash
# Sign and send one gnokey transaction, on Onyx unless REMOTE and CHAINID say otherwise.
#   tx.sh <key name> <max gas> <addpkg|call|send> [flags...]
# Reads the key's password from $GENA_SECRETS/<key name>.pass.
# DRY=1 only simulates.
set -euo pipefail
key=$1 gas=$2 kind=$3; shift 3
GNOKEY=${GNOKEY:-$HOME/gena-lab/gnokey}
secrets=${GENA_SECRETS:-$HOME/.gena-secrets}
remote=${REMOTE:-https://rpc.onyx.testnets.gno.land:443}
sim=test; [ -n "${DRY:-}" ] && sim=only
"$GNOKEY" maketx "$kind" "$@" \
  -gas-wanted "$gas" -gas-fee "$((gas / 1000 + 1))ugnot" \
  -broadcast -simulate "$sim" -chainid "${CHAINID:-onyx-1}" -remote "$remote" \
  -insecure-password-stdin "$key" <<< "$(cat "$secrets/$key.pass")"
