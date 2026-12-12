#!/usr/bin/env bash
# Downloads what the local chain and the contract tests need into ~/gena-lab:
# gno v1.8.1, its source tree, and the GnoSwap contracts. About 160 MB.
# Runs on Linux, macOS and Windows (inside WSL). Safe to run again.
set -euo pipefail
LAB=${LAB:-$HOME/gena-lab}
GNO=v1.8.1
GNOSWAP=bd08145540bb59f0904dcecb54ee0282410b58f9 # the version Gena was tested against

os=$(uname -s | tr '[:upper:]' '[:lower:]')
case $(uname -m) in
  x86_64) arch=amd64 ;;
  arm64 | aarch64) arch=arm64 ;;
  *) echo "no gno build for $(uname -m)"; exit 1 ;;
esac
get() { # get <url> <file>, only leaving complete downloads behind
  [ -f "$2" ] && return
  echo "downloading ${1##*/}"
  curl -fL --retry 8 --connect-timeout 20 -sS -o "$2.part" "$1"
  mv "$2.part" "$2"
}

mkdir -p "$LAB"
cd "$LAB"
for tool in gno gnokey gnodev; do
  get "https://github.com/gnolang/gno/releases/download/$GNO/${tool}_${os}_$arch" "$tool"
  chmod +x "$tool"
done

tree=$LAB/gno-${GNO#v}
if [ ! -d "$tree" ]; then
  get "https://codeload.github.com/gnolang/gno/tar.gz/refs/tags/$GNO" gno.tar.gz
  echo "unpacking gno"
  rm -rf unpack && mkdir unpack
  tar xzf gno.tar.gz -C unpack
  mv "unpack/gno-${GNO#v}" "$tree"
  rmdir unpack
fi

if [ ! -f "$tree/.gnoswap-$GNOSWAP" ]; then
  get "https://codeload.github.com/gnoswap-labs/gnoswap/tar.gz/$GNOSWAP" gnoswap.tar.gz
  echo "copying the GnoSwap contracts"
  rm -rf unpack && mkdir unpack
  tar xzf gnoswap.tar.gz -C unpack
  # Each package goes where its own module path says.
  find "unpack/gnoswap-$GNOSWAP/contract" -name gnomod.toml -not -path "*/scenario/*" | while read -r mod; do
    path=$(sed -n 's/^module *= *"\(.*\)"/\1/p' "$mod" | head -1)
    mkdir -p "$tree/examples/$path"
    cp -R "$(dirname "$mod")/." "$tree/examples/$path/"
  done
  rm -rf unpack
  touch "$tree/.gnoswap-$GNOSWAP"
fi
echo "ready in $LAB"
