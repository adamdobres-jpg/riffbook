import numpy as np, subprocess, json, re, wave
R=44100; BPM=92; B=60/BPM; BAR=4*B; W='/home/user/riffbook/web/'
def load(f): return np.frombuffer(subprocess.run(['ffmpeg','-v','error','-i',f,'-ac','1','-ar',str(R),'-f','f32le','-'],capture_output=True).stdout,np.float32).copy()
bars=12; N=int((bars*BAR+2.6)*R); rng=np.random.default_rng(4)
def track(): return np.zeros(N)
def add(t,x,at,g=1):
    i=int(at*R); x=x[:max(0,N-i)]; t[i:i+len(x)]+=x*g
def pluck(m,dur,bright=.5):
    f=440*2**((m-69)/12); L=int(round(R/f)); real=R/(L+.5); n=int(dur*R*f/real)+8
    noise=rng.uniform(-1,1,L); k=np.ones(4)/4; noise=np.convolve(np.r_[noise,noise],k,'same')[:L]*(1-bright)+noise*bright
    pk=max(1,int(L*.17)); buf=list(noise-np.roll(noise,pk)); y=np.zeros(n); d=.9965 if m<55 else .995; prev=0
    for i in range(n): v=buf[i%L]; buf[i%L]=d*(.5*v+.5*prev); prev=v; y[i]=v
    y=np.interp(np.arange(0,n-1,f/real),np.arange(n),y); n=len(y)
    y*=np.minimum(1,np.arange(n)/(R*.002))*np.minimum(1,(n-np.arange(n))/(R*.06)); return y/np.max(np.abs(y))
from functools import lru_cache
pl=lru_cache(None)(pluck)
CH={'G':[43,47,50,55,59,67],'Em':[40,47,52,55,59,64],'C':[48,52,55,60,64],'D':[50,57,62,66]}
prog=['G','Em','C','D']; prog=[prog[i//1%4] for i in range(bars)]
g=track(); pat=[(0,1,0),(1,.55,0),(1.5,.5,1),(2.5,.6,1),(3,.75,0),(3.5,.5,1)]
for b,c in enumerate(prog):
    for beat,v,up in pat:
        notes=CH[c][::-1] if up else CH[c]
        if up: notes=notes[:4]
        for k,m in enumerate(notes): add(g,pl(m,1.7),b*BAR+beat*B+k*.013+rng.uniform(0,.004),v*(.5 if m<48 else .38)*rng.uniform(.85,1))
add(g,sum(pl(m,2.6)*.4 for m in CH['G']),bars*BAR)
# soft body tone
k=np.exp(-np.arange(400)/9.); g=g*.55+np.convolve(g,k/k.sum(),'full')[:N]*.7
bass=track(); RT={'G':31,'Em':28,'C':36,'D':38}
def bs(m):
    m0=m-m%2; x=load(f'{W}sounds/hollow/{m0}-1.mp3'); r=2**((m-m0)/12); return np.interp(np.arange(0,len(x)-1,r),np.arange(len(x)),x)
bs=lru_cache(None)(bs)
def bnote(m,at,d,v):
    x=bs(m)[:int(d*R)].copy(); f=int(.05*R); x[-f:]*=np.linspace(1,0,f); add(bass,x,at,v)
for b,c in enumerate(prog):
    if b<2: continue
    r=RT[c]; bnote(r,b*BAR,B*1.4,.9); bnote(r,b*BAR+1.5*B,B*.9,.7); bnote(r+7,b*BAR+2.5*B,B*.9,.7); bnote(r+12 if c=='Em' else r,b*BAR+3.5*B,B*.45,.6)
bnote(31,bars*BAR,2.4,.9)
kit=load(W+'sounds/drums-2/kit.mp3'); KIT=json.loads(re.search(r'KIT = (\{.*?\});',open(W+'grooves.js').read()).group(1))
st=np.argmax(np.abs(kit[:int(.8*R)])>np.max(np.abs(kit[:int(.8*R)]))*.08)/R-.002
dr=track(); cnt=[0]
def hit(p,at,l,v=1):
    L=KIT[p]; a=L[min(len(L)-1,int(l*len(L)))]; s,d=a[cnt[0]%len(a)]; cnt[0]+=1; i=int((s+st)*R); add(dr,kit[i:i+int(d*R)],at,v)
for b in range(2,bars):
    t=b*BAR
    for q in range(8): hit('hat',t+q*B/2+rng.uniform(0,.006),.7 if q%2==0 else .35,.55)
    for q in (0,2.5): hit('kick',t+q*B,.7)
    if b%2: hit('kick',t+1.5*B,.4,.7)
    for q in (1,3): hit('snare',t+q*B,.6,.8)
    if b%4==3:
        for q,l in((3.25,.4),(3.5,.6),(3.75,.8)): hit('snare',t+q*B,l,.7)
    if b in(4,8): hit('crash',t,.5,.5)
hit('kick',bars*BAR,.8); hit('crash',bars*BAR,.6,.6)
pn=track()
def pnote(m,at,d,v):
    f=440*2**((m-69)/12); n=int(d*R); t=np.arange(n)/R; y=sum(np.sin(2*np.pi*f*h*t*(1+.0004*h*h))*np.exp(-t*(1.2+h*.9))/h**1.25 for h in range(1,9)); y*=np.minimum(1,t/.004)*np.minimum(1,(d-t)/.08); add(pn,y/np.max(np.abs(y)),at,v)
mel=[(0,74,1),(1,71,.5),(1.5,74,1),(2.5,79,1.5), (4,78,.5),(4.5,76,1.5),(6,71,1.8), (8,72,1),(9,76,.5),(9.5,79,1),(10.5,76,1.5), (12,74,1),(13,78,.5),(13.5,81,2.2)]
for rep in (1,2):
    for b,m,d in mel: pnote(m,(rep*4*4+b)*B,d*B+.35,.5); pnote(m-12,(rep*4*4+b)*B,d*B+.3,.18)
for m in(67,71,74,79): pnote(m,bars*BAR,2.5,.3)
def norm(x,p): return x/np.max(np.abs(x))*p
S={'Guitar':norm(g,.7),'Bass':norm(bass,.75),'Drums':norm(dr,.9),'Piano':norm(pn,.6)}
def save(f,x):
    w=wave.open(f,'wb'); w.setnchannels(x.ndim if x.ndim>1 else 1); w.setsampwidth(2); w.setframerate(R); w.writeframes((np.clip(x.T if x.ndim>1 else x,-1,1)*32767).astype('<i2').tobytes()); w.close()
for n,x in S.items(): save(n+'.wav',x)
def verb(x,seed):
    r=np.random.default_rng(seed); n=int(1.3*R); h=r.normal(size=n)*np.exp(-np.arange(n)/R*5); h=np.convolve(h,np.ones(6)/6,'same'); h/=np.sqrt(np.sum(h**2)); M=1<<(N+n).bit_length()
    return np.fft.irfft(np.fft.rfft(x,M)*np.fft.rfft(h,M),M)[:N]
send=S['Guitar']*.16+S['Drums']*.06+S['Piano']*.3
mix=np.array([S['Guitar']*.62+S['Bass']*.62+S['Drums']*.6+S['Piano']*.3+verb(send,1)*.5, S['Guitar']*.5+S['Bass']*.62+S['Drums']*.56+S['Piano']*.44+verb(send,2)*.5])
mix=np.tanh(mix*1.25); mix=mix/np.max(np.abs(mix))*.9; n=int(.5*R); mix[:,-n:]*=np.linspace(1,0,n); save('mix.wav',mix)
print('sec',N/R,'bar',BAR)
