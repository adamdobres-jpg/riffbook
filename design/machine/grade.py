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
