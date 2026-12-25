"""Full-size surface maps for the vehicles, from the original Meshy files: <name>_c.jpg colour, <name>_d.jpg detail (red, green: surface relief; blue: roughness).
   python3 -I hdmaps.py <folder of .glb files> [estate.glb]"""
import sys, glob, os, io, json, struct
import numpy as np
from PIL import Image
OUT = '/home/claude/crash-junction/public/models/hd/'
NAMES = {'Vintage_Green_Pickup': 'pickup', 'Golden_Route': 'bus', 'Red_Highway_Hauler': 'hauler', 'Silver_Tanker_Rig': 'tanker', 'Carbon_Cream_Racer': 'player', 'White_Box_Truck': 'boxtruck', 'Vintage_Ivory_Coupe': 'coupe', 'Silver_Retro_Coupe': 'fastback'}
def maps(f):
    d = open(f, 'rb').read(); n = struct.unpack('<I', d[12:16])[0]; J = json.loads(d[20:20 + n]); bo = 28 + n
    def im(t):
        if not t: return None
        bv = J['bufferViews'][J['images'][J['textures'][t['index']]['source']]['bufferView']]; return Image.open(io.BytesIO(d[bo + bv.get('byteOffset', 0):][:bv['byteLength']])).convert('RGB')
    m = J['materials'][0]; p = m['pbrMetallicRoughness']; return im(p.get('baseColorTexture')), im(m.get('normalTexture')), im(p.get('metallicRoughnessTexture'))
jobs = [(f, next(v for k, v in NAMES.items() if k in f)) for f in glob.glob(sys.argv[1] + '/*.glb')] + [(f, 'estate') for f in sys.argv[2:]]
for f, name in jobs:
    c, nm, mr = maps(f); c.save(OUT + name + '_c.jpg', quality=88, subsampling=0, optimize=False)
    if nm: a = np.asarray(nm).copy(); a[..., 2] = np.asarray(mr)[..., 1]; Image.fromarray(a).save(OUT + name + '_d.jpg', quality=86, subsampling=0)
    print(name, c.size, [os.path.getsize(OUT + name + s) // 1024 for s in ('_c.jpg', '_d.jpg') if os.path.exists(OUT + name + s)])
