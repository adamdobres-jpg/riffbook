# The go that is thrown away: the song's own opening, a wrong note, and the tape winding back.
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

w=wave.open('mix.wav'); SR=w.getframerate(); C=w.getnchannels(); m=np.frombuffer(w.readframes(w.getnframes()),'<i2').reshape(-1,C)/32768; LEAD=5.1; TAP=3.75
o=np.zeros((int(LEAD*SR),C)); k=int(2.45*SR); a=m[:k].copy(); a[-int(.03*SR):]*=np.linspace(1,0,int(.03*SR))[:,None]; o[:k]+=a; lvl=np.abs(m[:k]).max()
def put(x,at,g): x=np.interp(np.arange(0,len(x),R/SR),np.arange(len(x)),x); i=int(at*SR); x=x[:len(o)-i]; o[i:i+len(x)]+=x[:,None]*g*lvl
for n,(q,d) in enumerate(((49,.0),(54,.012),(58,.02),(63,.03))): put(pluck(q,.75,.8),2.45+d,.42)
put(pluck(40,.12,.9),3.15,.5)
n=int(.03*R); put(rng.uniform(-1,1,n)*np.exp(-np.arange(n)/200),TAP,.5)
n=int(.75*R); t=np.arange(n)/R; f=300+1500*np.sin(np.pi*np.minimum(1,t/.75))**2; whirr=np.sin(2*np.pi*np.cumsum(f)/R)*.35+np.convolve(rng.uniform(-1,1,n),np.ones(9)/9,'same'); put(whirr*np.sin(np.pi*t/.75)**1.5,TAP+.12,.16)
full=np.clip(np.r_[o,m],-1,1); v=wave.open('full.wav','wb'); v.setnchannels(C); v.setsampwidth(2); v.setframerate(SR); v.writeframes((full*32767).astype('<i2').tobytes()); print(len(full)/SR)
