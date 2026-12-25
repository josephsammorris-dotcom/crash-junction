"""Photo surfaces for the Riviera (all CC0, polyhaven.com): NN_c.jpg colour with contact shading, NN_d.jpg normal (red, green) and roughness (blue); 2k and 1k sets"""
import json,subprocess,os,sys
import numpy as np
from PIL import Image
N=['asphalt_04','grey_plaster_03','clay_roof_tiles_02','sandstone_blocks_05','rock_face_03','withered_grass','rock_tile_floor','aerial_grass_rock']
OUT='/home/claude/crash-junction/public/models/photo/'; os.makedirs(OUT,exist_ok=True); D=json.load(open('/tmp/ph.json'))
def get(url,f):
    if not os.path.exists(f): subprocess.run(['curl','-s','-f','-m','120','-o',f,url],check=True)
    return Image.open(f)
for i,n in enumerate(N):
    J=json.loads(subprocess.run(['curl','-s','-m','40',f'https://api.polyhaven.com/files/{n}'],capture_output=True).stdout)
    k={'c':['Diffuse','diffuse'],'n':['nor_gl'],'r':['Rough','rough'],'a':['AO','ao']}; im={}
    for q,names in k.items():
        for x in names:
            if x in J: im[q]=get(J[x]['2k']['jpg']['url'],f'{n}_{q}.jpg'); break
    c=np.asarray(im['c'].convert('RGB').resize((2048,2048))).astype(np.float32)
    if 'a' in im: a=np.asarray(im['a'].convert('L').resize((2048,2048))).astype(np.float32)/255; c*=(0.45+0.55*a)[...,None]
    d=np.asarray(im['n'].convert('RGB').resize((2048,2048))).copy(); d[...,2]=np.asarray(im['r'].convert('L').resize((2048,2048)))
    C=Image.fromarray(c.clip(0,255).astype(np.uint8)); E=Image.fromarray(d); L=(np.asarray(C)/255.)**2.2
    for s,ex,q in ((2048,'2k',86),(1024,'1k',86)): C.resize((s,s),Image.LANCZOS).save(f'{OUT}{ex}_{i}_c.jpg',quality=q,subsampling=0 if s==1024 else 2); E.resize((s,s),Image.LANCZOS).save(f'{OUT}{ex}_{i}_d.jpg',quality=q,subsampling=0)
    print(i,n,D[n].get('dimensions'),'mean linear',[round(float(x),3) for x in L.reshape(-1,3).mean(0)],[os.path.getsize(f'{OUT}{e}_{i}_{t}.jpg')//1024 for e in('2k','1k') for t in 'cd'])
