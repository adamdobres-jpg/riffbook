import math
from PIL import Image,ImageDraw,ImageFont
# The meter's card, 82 x 58, at 16 dots to the unit.
K=16; im=Image.new('RGB',(82*K,58*K),(246,226,172)); d=ImageDraw.Draw(im)
def F(s,w=600,f='jost.ttf'):
    t=ImageFont.truetype(f,int(s*K)); 
    try: t.set_variation_by_axes([w])
    except Exception: pass
    return t
cx,cy,r=41,70,50; at=lambda p:-math.pi/2+(p-.5)*1.34; acr=lambda v:min(1.04,10**(v/20)*.708)
P=lambda a,q:((cx+math.cos(a)*q)*K,(cy+math.sin(a)*q)*K); ink=(34,27,19); red=(178,28,20)
def arc(r,a,b,w,c): d.line([P(a+(b-a)*i/120,r) for i in range(121)],fill=c,width=int(w*K),joint='curve')
arc(r,at(0),at(.708),.7,ink); d.polygon([P(at(.708)+(at(1)-at(.708))*i/60,r-.3) for i in range(61)]+[P(at(1)-(at(1)-at(.708))*i/60,r+2.4) for i in range(61)],fill=red)
for v in(-20,-10,-7,-5,-3,-2,-1,0,1,2,3):
    a=at(acr(v)); c=red if v>=0 else ink; big=v in(-20,-10,-5,-3,0,3); d.line([P(a,r),P(a,r+(4.2 if big else 2.8))],fill=c,width=int(.8*K))
    if big: d.text(P(a,r+7.8),str(abs(v)),fill=c,font=F(6),anchor='mm')
arc(r-4,at(0),at(.708),.4,ink)
for i in range(0,101,20): a=at(i/100*.708); d.line([P(a,r-4),P(a,r-6)],fill=ink,width=int(.5*K))
d.text((41*K,40*K),'VU',fill=ink,font=F(10,700),anchor='mm'); 
# The lamp is behind the bottom of the card, so it is brightest there.
import numpy as np
a=np.asarray(im).astype(float); h,w,_=a.shape; yy,xx=np.mgrid[0:h,0:w]; q=np.clip(np.hypot((xx/w-.5)*1.15,(yy/h-1.05)*.95),0,1.1)[...,None]
a*=(1.06-.62*q**1.7)*np.array([1,.90,.66])+(1-q)*np.array([.0,.0,-.04]); Image.fromarray(np.clip(a,0,255).astype('uint8')).save('card.png')
# A strip of digits for the counter: each cell 13 x 19.
im=Image.new('RGB',(13*24,19*24*11),(14,14,14)); d=ImageDraw.Draw(im); K=24
for i in range(11): d.text((6.5*K,(i*19+9.5)*K),str(i%10),fill=(240,234,220),font=F(15,600),anchor='mm')
im.save('digits.png')
