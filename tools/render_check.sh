#!/bin/bash
# Renders a 3x3 head-split check grid: tools/render_check.sh out.png
cd "$(dirname "$0")/.."
export PLAYWRIGHT_BROWSERS_PATH=$PWD/../.pw-browsers
T=$(mktemp -d)
B="http://127.0.0.1:8099/?still=1&frames=20&bloom=0&noshadow=1&hideui=1&ty=2.0&dist=2.8"
V=("headonly&yaw=0&pitch=0.1" "headonly&yaw=3.14&pitch=0.1" "headonly&yaw=0.6&pitch=-0.9" "bodyonly&yaw=0.5&pitch=0.6" "bodyonly&yaw=3.4&pitch=0.6" "split&yaw=0&pitch=0.15&headyaw=38" "split&yaw=3.14&pitch=0.25&headyaw=38" "split&yaw=1.3&pitch=0.15&headyaw=-38" "split&yaw=-1.3&pitch=0.15&headyaw=38")
for i in 0 3 6; do for j in 0 1 2; do k=$((i+j)); node tools/shot.mjs "$B&debug=${V[$k]}" $T/$k.png 100 >/dev/null 2>&1 & done; wait; done
python3 -c "
import sys
from PIL import Image
ims=[Image.open(f'$T/{i}.png').crop((370,50,1070,750)).resize((400,400)) for i in range(9)]
o=Image.new('RGB',(1200,1200))
for i,im in enumerate(ims): o.paste(im,((i%3)*400,(i//3)*400))
o.save(sys.argv[1])" "$1"
rm -rf $T
