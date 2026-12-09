# Pack a Meshy prop (scenery, signs, debris) as a small CJP1 file for the game.
#   python3 propbuild.py <in.glb> <out.cjp> <height m> [--tex 768] [--keep-origin]
# Simplifies nothing (generate at the right polycount); recentres on x/z, puts the lowest point at y=0, scales to the height,
# packs positions (float32), normals (int8), uvs (float32), indices (u16) and a JPEG colour texture.
import sys, io, json, struct, numpy as np
sys.path.insert(0, '.')
from glbio import read
from PIL import Image
inp, out, height = sys.argv[1], sys.argv[2], float(sys.argv[3])
tsz = int(sys.argv[sys.argv.index('--tex') + 1]) if '--tex' in sys.argv else 768
d = read(inp); P = d['pos'].astype(np.float64)
lo, hi = P.min(0), P.max(0)
# --long: height arg is the longest side instead; --centre: origin at the middle (loose debris that tumbles) not the base
s = height / ((hi - lo).max() if '--long' in sys.argv else (hi[1] - lo[1]))
P = (P - [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2 if '--centre' in sys.argv else lo[1], (lo[2] + hi[2]) / 2]) * s
N = np.clip(np.round(d['nrm'] * 127), -127, 127).astype(np.int8)
im = Image.open(io.BytesIO(d['tex'])).convert('RGB'); im = im.resize((tsz, tsz), Image.LANCZOS); b = io.BytesIO(); im.save(b, 'JPEG', quality=82); tex = b.getvalue()
idx = d['idx'].astype(np.uint16).reshape(-1)
blobs = [P.astype(np.float32).tobytes(), N.tobytes(), d['uv'].astype(np.float32).tobytes(), idx.tobytes(), tex]
H = {'v': 1, 'size': [float(x) for x in (P.max(0) - P.min(0))], 'blobs': [], 'tris': int(len(idx) // 3)}; off = 0; body = b''
for bl in blobs:
    pad = (-len(bl)) % 4; H['blobs'].append([off, len(bl)]); body += bl + b'\0' * pad; off += len(bl) + pad
hb = json.dumps(H).encode(); hb += b' ' * ((-len(hb)) % 4)
open(out, 'wb').write(b'CJP1' + struct.pack('<I', len(hb)) + hb + body)
print(out, 'tris', H['tris'], 'size', [round(x, 2) for x in H['size']], 'bytes', 8 + len(hb) + len(body))
