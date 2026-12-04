#!/usr/bin/env python3
"""Rebuild Krobarr's game model with the steel face (tools/krobarr/mask.py), using the settings in
tools/krobarr/mask_params.json. Called by the viewer's Bake button (via tools/serve.py) or by hand:
  python3 tools/krobarr/bake.py
The raw model is read from ~/Documents/3D Models/krobarr.glb; its unpacked copy lives in tools/krobarr/work/."""
import os, subprocess, sys, glob

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
RAW = os.path.expanduser('~/Documents/3D Models/krobarr.glb')
WORK = os.path.join(HERE, 'work')

def run(*cmd):
    r = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True)
    if r.returncode: raise RuntimeError(f"{' '.join(cmd[:3])} failed:\n{r.stderr[-1500:]}")
    return r.stdout

def bake():
    # retired: Krobarr is now the white AntiLunar unit (raw ~/Documents/3D Models/voidkrobarr.glb, prepped straight
    # with tools/prep_enemy.mjs). This rebuilt the OLD model with its steel face and would overwrite the new one.
    raise RuntimeError('the old Krobarr face bake is retired (Krobarr is the white production unit now)')
    os.makedirs(WORK, exist_ok=True)
    if not os.path.exists(os.path.join(WORK, 'pos.f32')):
        run('node', 'tools/krobarr/rawio.mjs', 'dump', RAW, WORK)
    for f in glob.glob(os.path.join(WORK, '*.out.*')) + glob.glob(os.path.join(WORK, 'shell.*')) + glob.glob(os.path.join(WORK, 'face.*')) + glob.glob(os.path.join(WORK, 'lens.*')) + glob.glob(os.path.join(WORK, 'jaw.*')):
        os.remove(f)
    out = run(sys.executable, '-I', 'tools/krobarr/mask.py', WORK)
    if os.path.exists(os.path.join(WORK, 'shell.pos.f32')) or 'press: on' in out:
        # the head itself changes: rebuild from the raw model
        run('node', 'tools/krobarr/rawio.mjs', 'apply', RAW, WORK, os.path.join(WORK, 'krobarr_face.glb'))
        out += run('node', 'tools/prep_enemy.mjs', os.path.join(WORK, 'krobarr_face.glb'), 'assets/enemies/krobarr.glb', '160000', '2048')
    else:
        # just the mask: the original game model, untouched, with the face (and lens) on top
        out += run('node', 'tools/krobarr/rawio.mjs', 'overlay', os.path.join(HERE, 'krobarr.orig.glb'), WORK, 'assets/enemies/krobarr.glb')
    # the viewer's flatten-brush strokes, replayed on the finished model
    if os.path.exists(os.path.join(HERE, 'sculpt.json')):
        out += run('node', 'tools/krobarr/sculpt.mjs', 'assets/enemies/krobarr.glb', os.path.join(HERE, 'sculpt.json'))
    # last: the one cut on him, the smallest touching area between each arm and leg (read by the rig)
    out += run(sys.executable, '-I', 'tools/krobarr/armcut.py')
    return out

if __name__ == '__main__':
    print(bake())
