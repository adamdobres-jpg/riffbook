# The tuner's card, 320 x 158, at 8 dots to the unit. It is drawn in the page's own measurements.
import math,numpy as np
from PIL import Image,ImageDraw,ImageFont
K=8; S=2; Q=K*S; im=Image.new('RGB',(320*Q,158*Q),(246,226,172)); d=ImageDraw.Draw(im); ink=(38,28,18); WIDE=.72; R=158
F=lambda s,f:ImageFont.truetype(f,int(s*Q))
P=lambda v,r:((160+math.cos(v/50*WIDE-math.pi/2)*r)*Q,(202+math.sin(v/50*WIDE-math.pi/2)*r)*Q)
def band(a,b,r0,r1,c): d.polygon([P(a+(b-a)*i/80,r0) for i in range(81)]+[P(b-(b-a)*i/80,r1) for i in range(81)],fill=c)
band(-3.6,3.6,R+1,R+13,(233,160,84)); band(-50.3,50.3,R-.9,R+.9,ink); band(-50,50,R-6.2,R-5.6,ink)
for v in range(-50,51):
    big=v%10==0; mid=v%5==0; w=3.2 if v==0 else 1.9 if big else 1.1 if mid else .6; d.line([P(v,R),P(v,R+(13 if big else 8 if mid else 5))],fill=ink,width=int(w*Q))
    if v and v%20==0: d.text(P(v,R+22),str(abs(v)),fill=ink,font=F(13,'jost650.ttf'),anchor='mm')
d.text((160*Q,97*Q),'Songreel',fill=(72,48,27),font=F(21,'shrik.ttf'),anchor='mm')
d.text((27*Q,140*Q),'♭' if 0 else 'FLAT',fill=ink,font=F(8.5,'jost650.ttf'),anchor='lm'); d.text((293*Q,140*Q),'SHARP',fill=ink,font=F(8.5,'jost650.ttf'),anchor='rm')
im=im.resize((320*K,158*K),Image.LANCZOS); a=np.asarray(im).astype(float); h,w,_=a.shape; yy,xx=np.mgrid[0:h,0:w]; q=np.clip(np.hypot((xx/w-.5)*1.25,(yy/h-1.05)*.9),0,1.1)[...,None]
a*=(1.06-.62*q**1.7)*np.array([1,.90,.66]); Image.fromarray(np.clip(a,0,255).astype('uint8')).save('tunercard.png')
