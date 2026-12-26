"""pack.py raw out.jpg emax: 64 frames into an 8x8 sheet. red = glow (square root), green = how solid, blue = how lit the smoke is. Loops get their last frames melted into the first."""
import sys,struct,numpy as np
from PIL import Image
b=open(sys.argv[1],'rb').read(); w,h,n=struct.unpack('3i',b[:12]); a=np.frombuffer(b[12:],np.float32).reshape(n,h,w,3).copy(); em=float(sys.argv[3])
if n>64:
    k=n-64
    for i in range(k): f=(i+.5)/k; f=f*f*(3-2*f); a[i]=a[64+i]*(1-f)+a[i]*f
a=a[:64]; x=np.minimum(np.arange(w)+.5,w-np.arange(w)-.5)/w; y=(np.arange(h)+.5)/h; sm=lambda v:np.clip(v,0,1)**2*(3-2*np.clip(v,0,1))
e=sm(x[None,:]/.10)*sm(y[:,None]/.22)*sm((1-y)[:,None]/.015); a[...,0]*=e; a[...,1]*=e
out=np.zeros((h*8,w*8,3),np.uint8)
for i in range(64):
    t=a[i]; out[(i//8)*h:(i//8+1)*h,(i%8)*w:(i%8+1)*w]=np.stack([np.sqrt(np.clip(t[...,0]/em,0,1)),np.clip(t[...,1],0,1),np.clip(t[...,2],0,1)*np.minimum(1,t[...,1]*20)],-1)*255+.5
Image.fromarray(out).save(sys.argv[2],quality=88,subsampling=0)
