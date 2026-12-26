# shared reader for the Car Concept file: world-space parts with their materials
import struct,json,io,numpy as np
from PIL import Image
import os; RAW=open(os.environ.get('CAR_GLB','/home/claude/carsrc/CarConcept.glb'),'rb').read(); _n=struct.unpack('<I',RAW[12:16])[0]; G=json.loads(RAW[20:20+_n]); BIN=RAW[28+_n:]
CT={5120:np.int8,5121:np.uint8,5122:np.int16,5123:np.uint16,5125:np.uint32,5126:np.float32}; NC={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4}
def acc(i):
    a=G['accessors'][i]; bv=G['bufferViews'][a['bufferView']]; t=CT[a['componentType']]; k=NC[a['type']]; o=bv.get('byteOffset',0)+a.get('byteOffset',0); st=bv.get('byteStride',0); sz=np.dtype(t).itemsize*k
    if st and st!=sz: r=np.stack([np.frombuffer(BIN,t,k,o+j*st) for j in range(a['count'])])
    else: r=np.frombuffer(BIN,t,a['count']*k,o).reshape(-1,k)
    if a.get('normalized'): r=r.astype(np.float32)/np.iinfo(t).max
    return r.copy()
def mat(n):
    if 'matrix' in n: return np.array(n['matrix']).reshape(4,4).T
    x,y,z,w=n.get('rotation',[0,0,0,1]); s=n.get('scale',[1,1,1]); t=n.get('translation',[0,0,0])
    R=np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]]); M=np.eye(4); M[:3,:3]=R*np.array(s); M[:3,3]=t; return M
def walk():
    out=[]
    def go(i,M,path):
        n=G['nodes'][i]; W=M@mat(n)
        if 'mesh' in n:
            for p in G['meshes'][n['mesh']]['primitives']:
                A=p['attributes']; P=acc(A['POSITION']); N=acc(A['NORMAL']); P=P@W[:3,:3].T+W[:3,3]; N=N@np.linalg.inv(W[:3,:3]); N/=np.linalg.norm(N,axis=1,keepdims=True)+1e-12
                I=acc(p['indices']).reshape(-1,3).astype(np.int64)
                if np.linalg.det(W[:3,:3])<0: I=I[:,::-1]
                out.append(dict(name=n.get('name') or 'Tire',path=path,mat=p['material'],P=P,N=N,I=I,uv0=acc(A['TEXCOORD_0']) if 'TEXCOORD_0' in A else None,uv1=acc(A['TEXCOORD_1']) if 'TEXCOORD_1' in A else None,origin=W[:3,3]))
        for c in n.get('children',[]): go(c,W,path+'/'+(n.get('name') or ''))
    for r in G['scenes'][0]['nodes']: go(r,np.eye(4),'')
    return out
def image(tex): im=G['images'][G['textures'][tex]['source']]; b=G['bufferViews'][im['bufferView']]; o=b.get('byteOffset',0); return Image.open(io.BytesIO(BIN[o:o+b['byteLength']]))
