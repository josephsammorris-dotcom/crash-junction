"""view.py raw out.jpg f1,f2,..: colour preview of simulated frames"""
import sys,struct,numpy as np
from PIL import Image
b=open(sys.argv[1],'rb').read(); w,h,n=struct.unpack('3i',b[:12]); a=np.frombuffer(b[12:],np.float32).reshape(n,h,w,3)
def ramp(E):
    x=np.clip(E,0,None)[...,None]; return x**1.3*np.array([5.,1.25,.12])+x**2.4*np.array([3.,2.6,.7])
T=[]
for f in map(int,sys.argv[3].split(',')):
    t=a[f]; bg=np.linspace(.22,.3,h)[:,None,None]*np.ones((h,w,3))*np.array([.8,.9,1.1]); c=bg*(1-t[...,1:2])+t[...,1:2]*(.012+.10*t[...,2:3]); c=c+ramp(t[...,0]*float(sys.argv[4])); c=c*(1+c/16)/(1+c); T.append((np.clip(c,0,1)**(1/2.2)*255).astype(np.uint8))
print(w,h,n,'E max/mean',a[...,0].max(),a[...,0].mean(),'A',a[...,1].max()); Image.fromarray(np.hstack(T)).save(sys.argv[2],quality=93)
