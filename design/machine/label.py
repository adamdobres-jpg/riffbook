# The nameplates on the mixer: brushed aluminium with a bright edge and a rivet in each corner. 288 x 144, and the app keeps the corners whole.
import numpy as np
from PIL import Image,ImageDraw,ImageFilter
W,H,S=288,144,4; rng=np.random.default_rng(4)
def box(r,i): m=Image.new('L',(W*S,H*S),0); ImageDraw.Draw(m).rounded_rectangle([i*S,i*S,(W-i)*S-1,(H-i)*S-1],r*S,fill=255); return np.asarray(m.resize((W,H),Image.LANCZOS))/255.
y=np.linspace(0,1,H)[:,None]; x=np.linspace(0,1,W)[None]
base=np.interp(y,(0,.18,.5,.52,1),(226,238,206,190,170))+14*np.exp(-((x-.35)/.16)**2)
n=rng.normal(0,1,(H,W)); k=np.ones(61)/61; n=np.stack([np.convolve(np.pad(r,30,'wrap'),k,'valid') for r in n]); base+=n/n.std()*8
c=np.stack([base*.965,base*.99,base*1.02],2)
rim=box(15,1)-box(11,6); edge=np.clip(np.interp(y,(0,.5,1),(255,190,96)),0,255); c=c*(1-rim[...,None])+(edge*np.ones((1,W)))[...,None]*np.array([.97,.99,1.01])*rim[...,None]
cut=box(11,6)-box(10,8); c*=1-.38*cut[...,None]
im=Image.fromarray(np.clip(c,0,255).astype('uint8')).resize((W*S,H*S),Image.LANCZOS); d=ImageDraw.Draw(im)
for a in(20,W-20):
    for b in(20,H-20):
        for r,o,f in((8,1.6,(70,74,78)),(7,0,(150,155,160)),(5,-1,(214,219,223)),(2.4,-2,(255,255,255))): d.ellipse([(a+o*.6-r)*S,(b+o-r)*S,(a+o*.6+r)*S,(b+o+r)*S],fill=f)
im=im.resize((W,H),Image.LANCZOS).convert('RGBA'); im.putalpha(Image.fromarray((box(16,0)*255).astype('uint8'))); im.save('/home/user/riffbook/web/art/label.webp',quality=92)
