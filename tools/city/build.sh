#!/bin/bash
# Compile tools/city/city.map -> assets/maps/city.bsp (+ city.lit colour lightmaps).
#   qbsp: brushes -> BSP2 geometry + collision hulls
#   light: baked sun + sky light, lamps, bounce, ambient occlusion (dirt), coloured .lit
# (vis is skipped: the city is open and the game draws everything anyway)
set -e
cd "$(dirname "$0")"
T=${ERICW:-../../../tools/quake-tools/ericw-tools}
export LD_LIBRARY_PATH="$T:$LD_LIBRARY_PATH"
[ "$1" = "--gen" ] && python3 -I gen_city.py
"$T/qbsp" -bsp2 city.map city.bsp
"$T/light" -extra4 -lit -bounce city.bsp
mkdir -p ../../assets/maps
cp city.bsp city.lit ../../assets/maps/
ls -la ../../assets/maps/
