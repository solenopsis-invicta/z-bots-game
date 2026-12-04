# gehenna — Quetoo deathmatch map

- **Map:** "Gehenna" by Steve "Jester" Veihl & Panjoo, made for Quetoo — **CC BY 3.0**
  (LICENSE-map-CC-BY-3.0.txt, original readme in gehenna-readme.txt).
- **Textures & sky:** Quetoo game data, https://github.com/jdolan/quetoo-data — **CC BY-SA 4.0**
  (LICENSE-quetoo-data-CC-BY-SA-4.0.md). Sets used: q4power, evil, gehenna, trak5, padbase,
  prototype, common. Any modified versions of these textures must stay CC BY-SA 4.0.
- **Changes made for this game** (tools/gehenna/build.py):
  - compiled from Quetoo's source .map to a Quake 2 BSP with baked lighting (ericw-tools);
    Quetoo light entities translated; the map sealed with an outer caulk shell
  - `quake2/brlava` replaced by our own procedural lava (`textures/gehenna_x/lava.png`, made for
    this game) plus red lights over it; `quake2/grate1` replaced by Quetoo's `prototype/grid`;
    missing `q4power/wires1_d` stood in by `q4power/glue1`
  - sky: Quetoo's `gehenna` cube cross split into six faces (env/)
- Quetoo's own "quake2" and "quake3" texture sets are **not** used.
