#!/usr/bin/env bash
# Rebuild the filter display models from the AEROEX filter STEP files (not in this repository).
#   pipeline/build_filters.sh <folder with MF05-F004-B / MF05-F005-C / MF05-F011-XD .STEP> <mf550-assembly assembly.json> [out-dir]
# Writes assets/models/filters/<id>.glb (meshopt-compressed with gltfpack) and data/filters/<id>.json.
#   hepa-99 = MF05-F005-C (ERP MF55-F005, 14.25 x 14.25 x 8 in): the unit CAD's own HEPA filter, placed on its 10 rivets
#   hepa-95 = MF05-F004-B (ERP MF55-F004, 14.25 x 14.25 x 4 in): gasket face on the same seat, pleats as the 99 %
#   carbon  = M05SAF-0218-XB with Canister-12in (v0.9; replaces MF05-F011-XD): pipeline/convert_carbon.py, its gasket on
#             the top face of each HEPA filter (seats from the two HEPA manifests, so it runs after them)
#             (the carbon STEP may sit in the same folder: CARBON_STEP=<path> to give another one)
set -euo pipefail
SRC=${1:?folder with the MF05 STEP files}; ASM=${2:?assembly.json of the Mist-Fit 550 CAD}; OUT=${3:-.}
TMP=$(mktemp -d); GLTFPACK=${GLTFPACK:-gltfpack}
mkdir -p "$OUT/data/filters" "$OUT/assets/models/filters"
run() { local id=$1; shift; python3 -I pipeline/convert_filter.py --assembly "$ASM" --out "$TMP/$id.glb" --manifest "$OUT/data/filters/$id.json" "$@"
        "$GLTFPACK" -i "$TMP/$id.glb" -o "$OUT/assets/models/filters/$id.glb" -cc -kn -km; }
run hepa-99 --step "$SRC/MF05-F005-C.STEP"  --place match
run hepa-95 --step "$SRC/MF05-F004-B.STEP"  --place seat --ridges-like "$OUT/data/filters/hepa-99.json"
CARBON_STEP=${CARBON_STEP:-"$SRC/M05SAF-0218-XB with Canister-12in.STEP"}
python3 -I pipeline/convert_carbon.py --step "$CARBON_STEP" --out "$TMP/carbon.glb" --manifest "$OUT/data/filters/carbon.json" \
  --hepa "$OUT/data/filters/hepa-95.json" "$OUT/data/filters/hepa-99.json"
"$GLTFPACK" -i "$TMP/carbon.glb" -o "$OUT/assets/models/filters/carbon.glb" -cc -kn -km -ke -vn 14   # 14-bit normals: round canisters
rm -rf "$TMP"
