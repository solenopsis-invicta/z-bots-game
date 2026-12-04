#!/bin/sh
# Rebuild Zerot's game model from the raw sculpt (~1.2M tris -> 160k, 2048 textures).
cd "$(dirname "$0")/../.." && node tools/prep_enemy.mjs "$HOME/Documents/3D Models/zerott.glb" assets/enemies/zerot.glb 160000 2048
