#!/usr/bin/env bash
set -euo pipefail
binary=${1:?Expected server binary}
archive=${2:?Expected output archive}
test -x "$binary"
cmp LICENSE dist/LICENSE.txt
cmp NOTICE dist/NOTICE.txt
test -s dist/index.html
test -s data/world.json
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
mkdir "$dir/data"
install -m 755 "$binary" "$dir/rekindlemud"
cp data/world.json "$dir/data/"
cp LICENSE NOTICE "$dir/"
cp -R dist "$dir/"
python3 deploy/notices.py "${3:-}" > "$dir/dist/server-licenses.txt"
export COPYFILE_DISABLE=1
tar -C "$dir" -czf "$archive" rekindlemud dist data LICENSE NOTICE
