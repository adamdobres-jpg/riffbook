r(){ v/bin/python -W ignore parts.py part=tuner w=1080 spp=48 "$@" 2>&1 | grep -E "^\w*Error|line [0-9]"; }
for f in cream black silver; do r finish=$f out=tuner-$f.png; r finish=$f lit=1 out=tunerlit-$f.png; done
