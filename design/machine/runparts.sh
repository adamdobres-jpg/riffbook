r(){ v/bin/python -W ignore parts.py "$@" 2>&1 | grep -iE "^\w*Error|line [0-9]+" ; }
r part=face out=face-cream.png spp=64 w=1080
r part=disc out=reels-cream.png spp=64 w=1080
r part=pack out=pack.png spp=64 w=1080; r part=rotor out=rotor.png spp=48 w=1080
r part=plate out=plate-cream.png spp=32 w=1080; r part=key out=key-cream.png spp=64 w=276; r part=wood out=wood.png spp=64; r part=small out=small.png spp=96 w=270
for f in black silver; do r finish=$f part=face out=face-$f.png spp=64 w=1080; r finish=$f part=disc out=reels-$f.png spp=64 w=1080; r finish=$f part=plate out=plate-$f.png spp=32 w=1080; done; r finish=black part=key out=key-dark.png spp=64 w=276
echo done
