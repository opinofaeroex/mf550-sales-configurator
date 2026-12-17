#!/usr/bin/env bash
# Rebuild the six base display models from the AEROEX kit STEP files (not in this repository).
#   pipeline/build_bases.sh <folder with M05SIK-*.STEP> [out-dir]
# Writes assets/models/bases/<mounting>.glb (meshopt-compressed with gltfpack) and data/bases/<mounting>.json.
# Yaw: the unit's front is +Z. Offset Pedestal turned 90 deg so its column sits front-right under the unit, and the Side
# Mount's wall plate on the unit's left, as on aeroex.com (the tray's slot pattern is square: any quarter turn fits).
set -euo pipefail
SRC=${1:?folder with the M05SIK STEP files}; OUT=${2:-.}
TMP=$(mktemp -d); FIN=0.13,0.135,0.145          # grey powder coat, as aeroex.com (agreed with AEROEX)
GLTFPACK=${GLTFPACK:-gltfpack}
run() { local id=$1; shift; python3 -I pipeline/convert_base.py "$@" --finish $FIN --out "$TMP/$id.glb" --manifest "$OUT/data/bases/$id.json"
        "$GLTFPACK" -i "$TMP/$id.glb" -o "$OUT/assets/models/bases/$id.glb" -cc -kn; }
mkdir -p "$OUT/data/bases" "$OUT/assets/models/bases"
run standard        --kit "$SRC/M05SIK-0011-XC.STEP" --tray M05SUB-0041-XC
run pedestal        --kit "$SRC/M05SIK-0005-XG.STEP" --tray M05SUB-0052-XF
run offset-pedestal --kit "$SRC/M05SIK-0008-XA.STEP" --tray M05SUB-0008-XA --yaw 90
run side-mount      --kit "$SRC/M05SIK-0004-XF.STEP" --tray M05SUB-0054-XD
run floor-stand     --kit "$SRC/M05SIK-0026-XD.STEP" --stand-top M05SUP-0006-XD --top-kit "$SRC/M05SIK-0011-XC.STEP" --tray M05SUB-0041-XC
run machine-stand   --kit "$SRC/M05SIK-0163-XC.STEP" --stand-top M05SUB-0165-XB --top-kit "$SRC/M05SIK-0011-XC.STEP" --tray M05SUB-0041-XC
rm -rf "$TMP"
