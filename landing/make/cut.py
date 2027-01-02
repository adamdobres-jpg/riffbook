import json,bisect,subprocess,sys
from multiprocessing import Pool
from PIL import Image,ImageDraw
BAR=240/92; FPS=30; LEAD=5.1; TAP=3.75; END=33.9+LEAD
tap=json.load(open('tap.json'))
sc=[('A',0,2,'A'),('B',2,4,'B'),('C',4,5,'C'),('E',5,7,'C'),('D',7,11.5,'D')]
I=lambda f:Image.open(f).convert('RGBA')
BG={k:I(f'bg-{k}.png') for k in 'ABCDFG'}; CAP={k:I(f'cap-{k}.png') for k in 'ABCDFG'}; PH=I('phone.png'); FIN=I('end.png')
data={}
for n,*_ in sc:
    d=json.load(open(n+'.json')); data[n]=([f[1] for f in d['frames']],[f[0] for f in d['frames']],d['log'])
def wall(n,T):
    ts,_,log=data[n]
    if n=='A': return tap['tap']+(T+LEAD-TAP)*1000
    i=bisect.bisect([l[1] for l in log],T); i=min(max(i,1),len(log)-1); (w0,a0),(w1,a1)=log[i-1],log[i]
    return w0+(T-a0)*1000 if a1==a0 else w0+(w1-w0)*(T-a0)/(a1-a0)
def frame(i):
    T=i/FPS-LEAD
    for n,a,b,k in sc:
        if T<b*BAR:
            ts,fs,_=data[n]; j=max(0,bisect.bisect(ts,wall(n,T)+30)-1); im=BG[k].copy()
            first=min(s[1] for s in sc if s[3]==k)*BAR
            if T<0: k,first=('F',-LEAD) if T<TAP+.15-LEAD else ('G',TAP+.15-LEAD)
            e=min(1,(T-first)/.35); e=1-(1-e)**3
            s=Image.open(fs[j]).convert('RGB').resize((640,1385),Image.LANCZOS); im.paste(s,(220,362)); im.alpha_composite(PH)
            if n=='A' and abs(T+LEAD-TAP)<.5:
                u=(T+LEAD-TAP+.5); g=max(0,min(1,u*4,(1-u)*3)); r=int(70-34*min(1,u*2)); o=Image.new('RGBA',im.size,(0,0,0,0)); x,y=220+tap['x']/390*640,362+tap['y']/844*1385; d=ImageDraw.Draw(o); d.ellipse([x-r,y-r,x+r,y+r],fill=(238,123,44,int(120*g)),outline=(255,255,255,int(235*g)),width=6); im.alpha_composite(o)
            c=CAP[k]; im.alpha_composite(c,(0,0)) if e>=1 else im.paste(c,(0,int(-70*(1-e))),Image.eval(c.getchannel('A'),lambda v:int(v*e)))
            return im.convert('RGB').tobytes()
    return FIN.convert('RGB').tobytes()
if __name__=='__main__':
    n=int(END*FPS); out='/home/user/riffbook/web/welcome/songreel-promo.mp4'
    f=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s','1080x1920','-r',str(FPS),'-i','-','-i','full.wav','-c:v','libx264','-preset','medium','-crf','25','-pix_fmt','yuv420p','-c:a','aac','-b:a','160k','-shortest','-movflags','+faststart',out],stdin=subprocess.PIPE)
    with Pool(6) as p:
        for x in p.imap(frame,range(n),4): f.stdin.write(x)
    f.stdin.close(); f.wait()
    Image.frombytes('RGB',(1080,1920),frame(int((9+LEAD)*FPS))).resize((720,1280)).save('/home/user/riffbook/web/welcome/poster.jpg',quality=84)
    W=Image.new('RGB',(216*9,384))
    for i,t in enumerate((1,3.7,4.4,7.5,13,18,23,29,37)): W.paste(Image.frombytes('RGB',(1080,1920),frame(int(t*FPS))).resize((216,384)),(i*216,0))
    W.save('vid.png')
    for name,(s,q) in {'record':('B',.8),'mixer':('C',.8),'eq':('E',.45),'chart':('D',.62)}.items():
        fr=data[s][1]; Image.open(fr[int(len(fr)*q)]).resize((624,1350),Image.LANCZOS).save(f'/home/user/riffbook/web/welcome/{name}.jpg',quality=86)
