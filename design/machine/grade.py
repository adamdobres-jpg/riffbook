# Renders to web pictures: a touch of warmth and contrast, then webp.
from PIL import Image,ImageDraw,ImageFilter
import numpy as np,os,sys
O='/home/user/riffbook/web/art/'; os.makedirs(O,exist_ok=True)
def warm(i,cool=False):
    a=np.asarray(i.convert('RGBA')).astype(float)/255; r=a[...,:3]; l=r.mean(-1,keepdims=True); r=l+(r-l)*(1.1 if cool else 1.28); r=r*(np.array([1,1,1]) if cool else np.array([1.035,1.0,.945])); r=np.clip(r,0,1); r=np.clip(r+.2*r*(1-r),0,1); a[...,:3]=r; return Image.fromarray((a*255).round().astype('uint8'))
def solid(i): b=Image.new('RGBA',i.size,(12,11,10,255)); b.alpha_composite(i); return b.convert('RGB')
def save(i,n,q=86): i.save(O+n+'.webp',quality=q,method=6); print(n,i.size,os.path.getsize(O+n+'.webp')//1024,'KB')
for f in('cream','black','silver'):
    i=solid(warm(Image.open(f'parts/face-{f}.png'),f!='cream')); k=3
    S=2; m=Image.new('L',(i.width*S,i.height*S),0); d=ImageDraw.Draw(m)
    for x in(70,290): d.ellipse([(x-63.5)*k*S,(74-63.5)*k*S,(x+63.5)*k*S,(74+63.5)*k*S],fill=150)
    # Only the floor of the well, which the meter's frame overlaps.
    d.rounded_rectangle([131*k*S,6*k*S,229*k*S,80*k*S],8*k*S,fill=0); m=m.resize(i.size,Image.LANCZOS).filter(ImageFilter.GaussianBlur(3)); i=Image.composite(Image.new('RGB',i.size,(9,8,7)),i,m); save(i,'face-'+f)
    save(warm(Image.open(f'parts/reels-{f}.png')),'reels-'+f); save(solid(warm(Image.open(f'parts/plate-{f}.png'),f!='cream')).resize((720,330),Image.LANCZOS),'plate-'+f,80)
save(warm(Image.open('parts/pack.png')),'pack'); save(warm(Image.open('parts/key-cream.png')),'key-cream',90); save(warm(Image.open('parts/key-dark.png'),True),'key-dark',90)
r=warm(Image.open('parts/rotor.png')).crop((210-54,222-54,210+54,222+54)); a=np.asarray(r).copy(); yy,xx=np.mgrid[0:108,0:108]; a[np.hypot(xx-53.5,yy-53.5)<12.4,3]=0; save(Image.fromarray(a),'rotor',92)
save(solid(warm(Image.open('parts/wood.png'))),'wood',80); s=warm(Image.open('parts/small.png'))
for i,n in enumerate(('knob','lens')): c=s.crop((i*90,0,i*90+90,90)); b=c.getchannel('A').getbbox(); save(c.crop(b),n,92)
# A lit jewel is brighter than a picture can hold, and comes out pale. This gives it back the colour of its glass, hottest in the middle.
def amber(l):
    import numpy as np
    a=np.asarray(l).astype(float); h,w,_=a.shape; yy,xx=np.mgrid[0:h,0:w]; r=np.hypot(xx%h-h/2,yy-h/2); lum=a.mean(2)/255
    lo,hi=np.percentile(lum[r<56],(3,97)); t=np.clip((lum-lo)/(hi-lo),0,1)*.5+.5*np.clip(1-(r/62)**1.6,0,1)
    g=np.stack([np.interp(t,(0,.35,.7,1),c) for c in((176,240,255,255),(52,112,172,232),(4,14,48,150))],2); m=np.clip((67-r)/5,0,1)[...,None]
    return Image.fromarray(np.clip(g*m+a*(1-m),0,255).astype('uint8'))
# The tuner, and beside it the same with its lamps lit: only the two corners the light reaches.
for f in('cream','black','silver'):
    a,b=[solid(warm(Image.open(f'parts/{n}-{f}.png'),f!='cream')) for n in('tuner','tunerlit')]; save(a,'tuner-'+f)
    l=Image.new('RGB',(744,372)); l.paste(b.crop((0,528,372,900)),(0,0)); l.paste(b.crop((708,528,1080,900)),(372,0)); l=amber(l); save(l,'lamps-'+f)
save(warm(Image.open('parts/label.png')),'label',90)
