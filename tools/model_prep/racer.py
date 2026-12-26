"""racer.py CarConcept.glb out.cjm hd_prefix: turns the glTF 'Car Concept' (Eric Chadwick / Darmstadt Graphics Group, CC BY 4.0, from a CC0 model by Unity Fan)
into the game's breakable player car. Khronos and 3D Commerce logos are left out (the licence does not cover them)."""
import sys, os, io, json, struct, subprocess, numpy as np
import ccread as cc
from PIL import Image
OUT, HDP = sys.argv[1], sys.argv[2]; SX, SY, SZ, Z0 = 0.885, 1.055, 1.055, 0.2385
rng = np.random.default_rng(3); L = cc.walk(); AO = np.asarray(cc.image(2)).astype(np.float32) / 255
SKIP = {'License Plate', 'InteriorSteeringEmblem'}
# ---- the picture sheet: a graded strip per plain material (up the strip = more shade), plus real cells for tyre and brake disc. x, y, w, h in 0..1
lin = lambda v: np.where(np.asarray(v) <= 0.0031308, np.asarray(v) * 12.92, 1.055 * np.clip(v, 0, None) ** (1 / 2.4) - 0.055)
# name: linear colour, paint, gloss, metal, roughness
MAT = {0: ('mech', (.06, .06, .065), 0, 0, .7, .5), 2: ('black', (.012, .012, .013), 0, 0, 0, .7), 3: ('trim', (.016, .016, .018), 0, 0, 0, .5), 4: ('mat', (.01, .01, .011), 0, 0, 0, .9), 5: ('hard', (.33, .33, .34), 0, .3, .9, .35),
       6: ('red', (.27, .012, .008), 0, .15, 0, .45), 7: ('trim2', (.018, .018, .02), 0, 0, 0, .55), 8: ('dash', (.9, .35, .02), 0, 0, 0, .5), 10: ('dark', (.022, .023, .026), 0, 1, 0, .25), 11: ('paint', (.6, .6, .6), 1, 0, 0, .24), 12: ('amber', (.75, .26, .01), 0, 1, 0, .2),
       13: ('tail', (.85, .015, .01), 0, 1, 0, .2), 14: ('head', (.95, .97, 1.), 0, 1, 0, .1), 15: ('mirror', (.8, .82, .85), 0, 1, 1, .06), 16: ('caliper', (.6, .03, .01), 0, .8, .2, .3), 20: ('chrome', (.72, .73, .75), 0, .8, 1, .16), 21: ('rim', (.03, .031, .034), 0, .8, .3, .3), 28: ('trim3', (.016, .016, .018), 0, 0, 0, .5)}
S = 2048; col = np.zeros((S, S, 3), np.float32); msk = np.zeros((S, S, 3), np.float32); det = np.zeros((S, S, 3), np.float32); det[..., :2] = .5; det[..., 2] = .5
cell = {}
for k, (m, (nm, c, p, g, me, ro)) in enumerate(MAT.items()):
    x0, x1 = 16 + k * 56, 16 + k * 56 + 48; y0, y1 = 16, 720; v = np.linspace(0, 1, y1 - y0)[:, None, None]
    col[y0 - 12:y1 + 12, x0 - 4:x1 + 4] = np.array(c); col[y0:y1, x0:x1] = np.array(c) * (1 - .9 * v); msk[y0 - 12:y1 + 12, x0 - 4:x1 + 4] = (p, g, me); det[y0 - 12:y1 + 12, x0 - 4:x1 + 4, 2] = ro; cell[m] = (x0, y0, x1, y1)
# tyre wall: only the rings of the original relief are kept, averaged right round, which removes the lettering
n = np.asarray(cc.image(12).convert('RGB').resize((1024, 1024))).astype(np.float32) / 127.5 - 1; h = 1024; yy, xx = np.mgrid[0:h, 0:h] + .5; dx, dy = (xx - h / 2) / (h / 2), (yy - h / 2) / (h / 2); r = np.hypot(dx, dy); ux, uy = dx / (r + 1e-6), dy / (r + 1e-6); rad = n[..., 0] * ux - n[..., 1] * uy; b = np.clip((r * 400).astype(int), 0, 599)
mean = np.array([np.median(rad[b == k]) if (b == k).any() else 0 for k in range(600)]); q = mean[b]; TX, TY = 1000, 1000
rubber = .021 + .006 * (np.clip(np.abs(q) * 3, 0, 1)); col[TY:TY + h, TX:TX + h] = rubber[..., None]; det[TY:TY + h, TX:TX + h, 0] = .5 + .5 * q * ux; det[TY:TY + h, TX:TX + h, 1] = .5 - .5 * q * uy; det[TY:TY + h, TX:TX + h, 2] = .62; cell[18] = (TX, TY, TX + h, TY + h)
# tread: two repeats of the pattern, grooves darkened so it reads without the relief map too
t = np.asarray(cc.image(13).convert('RGB').resize((512, 256), Image.LANCZOS)).astype(np.float32) / 255; t = np.vstack([t, t]); flat = np.clip(1 - 2.2 * np.hypot(t[..., 0] - .5, t[..., 1] - .5), 0, 1); hx, hy = 1100, 60
col[hy:hy + 512, hx:hx + 512] = (.004 + .022 * flat)[..., None]; det[hy:hy + 512, hx:hx + 512, :2] = t[..., :2]; det[hy:hy + 512, hx:hx + 512, 2] = .75; cell[19] = (hx, hy, hx + 512, hy + 512)
# brake disc: brushed steel with drilled holes
dc = np.zeros((h // 2, 256)); yy, xx = np.mgrid[0:512, 0:256]; hole = ((xx % 32 - 16) ** 2 + ((yy + (xx // 32 % 2) * 16) % 32 - 16) ** 2) < 40; col[1100:1612, 60:316] = np.where(hole, .02, .38 + .06 * rng.random((512, 1)))[..., None]; msk[1100:1612, 60:316] = (0, .2, .95); det[1100:1612, 60:316, 2] = .34; cell[17] = (60, 1100, 316, 1612)
# rear lettering: brushed metal on gloss black
from PIL import ImageDraw, ImageFont
tw, th, tx0, ty0 = 960, 128, 1000, 680; ti = Image.new('L', (tw, th), 0); dr = ImageDraw.Draw(ti); fo = ImageFont.truetype(next(f for f in ('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf') if os.path.exists(f)), 78); word = 'RIVIERA'; ws = [dr.textlength(c, font=fo) for c in word]; gap = 46; xx0 = (tw - sum(ws) - gap * (len(word) - 1)) / 2
for c, w_ in zip(word, ws): dr.text((xx0, 20), c, 255, font=fo); xx0 += w_ + gap
ta = np.asarray(ti).astype(np.float32)[..., None] / 255; col[ty0:ty0 + th, tx0:tx0 + tw] = np.array(MAT[10][1]) * (1 - ta) + .7 * ta; msk[ty0:ty0 + th, tx0:tx0 + tw] = np.array([0, 1, 0]) * (1 - ta) + np.array([0, .7, 1]) * ta; det[ty0:ty0 + th, tx0:tx0 + tw, 2] = (.25 * (1 - ta) + .2 * ta)[..., 0]
def uvs(d):
    m = d['mat']; x0, y0, x1, y1 = cell[m]
    if m == 18: u = np.clip(d['uv0'], .002, .998); return np.stack([(x0 + u[:, 0] * (x1 - x0)) / S, (y0 + u[:, 1] * (y1 - y0)) / S], 1)
    if m == 17: u = d['uv0'] % 1.0001; return np.stack([(x0 + 2 + u[:, 0] * (x1 - x0 - 4)) / S, (y0 + 2 + u[:, 1] * (y1 - y0 - 4)) / S], 1)
    ao = np.zeros(len(d['P'])) if d['uv1'] is None or m in (10, 11, 12, 13, 14, 15) else 1 - AO[np.clip((d['uv1'][:, 1] % 1 * 2048).astype(int), 0, 2047), np.clip((d['uv1'][:, 0] % 1 * 2048).astype(int), 0, 2047)]
    return np.stack([np.full(len(ao), (x0 + x1) / 2 / S), (y0 + 2 + np.clip(ao * .9, 0, 1) * (y1 - y0 - 4)) / S], 1)
def tread(d): # each triangle is slid along so it lies inside the two repeats
    v = (d['uv0'][:, 1] + 1.5 / 4) * 4; I = d['I']; vi = v[I]; vi = vi - np.floor(vi.min(1, keepdims=True)); vi = np.minimum(vi, 1.99); x0, y0, x1, y1 = cell[19]; u = np.clip(d['uv0'][I, 0], .01, .99)
    d['P'] = d['P'][I].reshape(-1, 3); d['N'] = d['N'][I].reshape(-1, 3); d['uv'] = np.stack([(x0 + u * 512) / S, (y0 + vi / 2 * 512) / S], -1).reshape(-1, 2); d['I'] = np.arange(len(d['P'])).reshape(-1, 3)
ERR = lambda nm, m: .004 if 'Wipers' in nm else .0045 if nm.startswith('Interior') else .0022 if nm.startswith('Wheel') else .00022 if m in (10, 11) else .0012
def simp(P, I, err, lock=0):
    open('/tmp/s.in', 'wb').write(struct.pack('<II', len(P), I.size) + P.astype('<f4').tobytes() + I.astype('<u4').tobytes()); subprocess.run(['node', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'simpraw.mjs'), '/tmp/s.in', '/tmp/s.out', str(err), str(lock)], check=True); return np.fromfile('/tmp/s.out', '<u4').reshape(-1, 3).astype(np.int64)
def weld(P, N, U, I): # same place, same shading: one corner
    k = np.round(np.hstack([P * 2e4, N * 500, U * 4e4])).astype(np.int64); _, f, inv = np.unique(k, axis=0, return_index=True, return_inverse=True); I = inv.ravel()[I]; ok = (I[:, 0] != I[:, 1]) & (I[:, 1] != I[:, 2]) & (I[:, 0] != I[:, 2]); return P[f], N[f], U[f], I[ok]
def cut(P, N, U, I, a, v): # slice along the plane where coordinate a = v
    s = P[:, a] - v; s[np.abs(s) < 1e-5] = 0; T = s[I]; mix = (T.max(1) > 0) & (T.min(1) < 0); keep = [I[~mix]]; nP, nN, nU, base = [], [], [], len(P)
    for t in I[mix]:
        pos, neg = [], []
        for k in range(3):
            i, j = t[k], t[(k + 1) % 3]; si, sj = s[i], s[j]
            if si >= 0: pos.append(i)
            if si <= 0: neg.append(i)
            if si * sj < 0: f = si / (si - sj); nP.append(P[i] + (P[j] - P[i]) * f); q = N[i] + (N[j] - N[i]) * f; nN.append(q / np.linalg.norm(q)); nU.append(U[i] + (U[j] - U[i]) * f); pos.append(base); neg.append(base); base += 1
        for poly in (pos, neg):
            for k in range(1, len(poly) - 1): keep.append(np.array([[poly[0], poly[k], poly[k + 1]]]))
    if nP: P, N, U = np.vstack([P, nP]), np.vstack([N, nN]), np.vstack([U, nU])
    return P, N, U, np.vstack(keep)
groups = {}; wheels = {k: [] for k in ('FrontL', 'FrontR', 'RearL', 'RearR')}; hub = {}
def put(g, P, N, U, I): groups.setdefault(g, []).append((P, N, U, I))
for d in L:
    w = next((k for k in wheels if 'Wheel' + k in d['path'] + '/' + d['name']), None)
    if w and d['name'] == 'Tire': hub[w] = d['origin']
steer = {}
for d in L: # how far the front wheels were turned: the disc's flat side gives the axle
    for k in ('FrontL', 'FrontR'):
        if d['name'] == f'Wheel{k}BrakeDisc': q = d['P'] - d['P'].mean(0); a = np.linalg.svd(q, full_matrices=False)[2][2]; a = a * np.sign(a[0]); steer[k] = np.arctan2(a[2], a[0]); print(k, 'axle', a.round(3))
for d in L:
    nm, m = d['name'], d['mat']
    if nm in SKIP or m == 9: continue
    w = next((k for k in wheels if 'Wheel' + k in d['path'] + '/' + nm), None); P, N, I = d['P'], d['N'], d['I']
    if w:
        c = hub[w]; P = P - c
        if w in steer: a = steer[w]; R = np.array([[np.cos(a), 0, np.sin(a)], [0, 1, 0], [-np.sin(a), 0, np.cos(a)]]); P, N = P @ R.T, N @ R.T
        P = P + c; d['P'], d['N'] = P, N
    if m == 19: tread(d)
    elif m == 1: d['uv'] = np.zeros((len(P), 2)) + .01
    else: d['uv'] = uvs(d)
    P, N, U, I = weld(d['P'], d['N'], d['uv'], d['I'])
    sc = np.array([SX, SY, SZ]); P = (P - [0, 0, Z0]) * sc; N = N / sc; N /= np.linalg.norm(N, axis=1, keepdims=True)
    side = 'L' if 'DoorL' in nm else 'R' if 'DoorR' in nm else None
    if w and 'Pad' not in nm: wheels[w].append((P, N, U, simp(P, I, ERR(nm, m)) if m not in (18, 19) else I)); continue
    if m == 1: I = simp(P, I, .001); put(('door' + side + '_glass') if side else 'glass', P, N, U, I); continue
    if m == 14: put('head', P, N, U, I); continue
    if m == 13: put('tail', P, N, U, I); continue
    if side: put('mirror' + side if 'Mirror' in nm else 'door' + side, P, N, U, simp(P, I, ERR(nm, m), int(m in (10, 11)))); continue
    if nm in ('BodyHood', 'BodyHoodTopgrill', 'BodyPanelsColor2', 'BodyRearPanelsColor1', 'BodyHoodUnder'):
        BX, BZ, BF = .66, 2.0, .60
        cuts = [(0, BX), (0, -BX), (2, BZ), (1, BF), (2, 1.62)] if 'Hood' in nm else [(2, 1.62), (2, -2.0), (1, .52)] if nm == 'BodyPanelsColor2' else [(2, -2.0), (1, .52)]
        for a, v in cuts: P, N, U, I = cut(P, N, U, I, a, v); P, N, U, I = weld(P, N, U, I)
        C = P[I].mean(1); FN = N[I].mean(1); G = np.full(len(I), 'body', object)
        if nm == 'BodyRearPanelsColor1': # gloss panel across the back with a full-width light bar and lettering, laid on the bodywork so it follows the curve
            sw = lambda m, k: np.tile([(cell[m][0] + cell[m][2]) / 2 / S, (cell[m][1] + 6) / S], (k, 1))
            def band(x, y0_, y1_, lift, dest, m):
                p, n_, u, i = P.copy(), N.copy(), U.copy(), I.copy()
                for a, v in ((0, x), (0, -x), (1, y0_), (1, y1_)): p, n_, u, i = cut(p, n_, u, i, a, v)
                c = p[i].mean(1); i = i[(np.abs(c[:, 0]) < x) & (c[:, 1] > y0_) & (c[:, 1] < y1_) & (c[:, 2] < -1.75) & (n_[i].mean(1)[:, 2] < -.35)]
                uv = sw(m, len(p)) if m else np.stack([(tx0 + np.clip(.5 - p[:, 0] / x * .5, .002, .998) * tw) / S, (ty0 + np.clip((y1_ - p[:, 1]) / (y1_ - y0_), .01, .99) * th) / S], 1)
                put(dest, p + n_ * lift, n_, uv, i); print('band', dest, len(i))
            band(.80, .62, .86, .003, 'body', 10); band(.755, .79, .822, .008, 'tail', 13); band(.36, .665, .761, .006, 'body', None)
        if 'Hood' in nm: G[(np.abs(C[:, 0]) < BX) & (C[:, 2] < BZ) & (C[:, 1] > BF) & (FN[:, 1] > .15)] = 'bonnet'
        G[(C[:, 2] > 1.62) & (C[:, 1] < BF) & (G == 'body')] = 'bumpF'; G[(C[:, 2] < -2.0) & (C[:, 1] < .52)] = 'bumpR'
        for g in set(G): put(g, P, N, U, simp(P, I[G == g], .00025, 1))
        continue
    put('body', P, N, U, simp(P, I, ERR(nm, m), int(m in (10, 11))))
def join(ls):
    P, N, U, I, b = [], [], [], [], 0
    for p, n, u, i in ls: k, inv = np.unique(i.ravel(), return_inverse=True); P.append(p[k]); N.append(n[k]); U.append(u[k]); I.append(inv.reshape(-1, 3) + b); b += len(k)
    return np.vstack(P), np.vstack(N), np.vstack(U), np.vstack(I)
blobs = []
def add(a, t): blobs.append(np.ascontiguousarray(a, t).tobytes()); return len(blobs) - 1
def geo(P, N, U, I, off=(0, 0, 0)): big = len(P) > 65535; return dict(pos=add(P - np.array(off), np.float32), nrm=add(N, np.float32), nf=1, uv=add(U, np.float32), idx=add(I, np.uint32 if big else np.uint16), big=big, n=len(P))
dl = join(groups['doorL'])[0]; bn = join(groups['bonnet'])[0]; print('door', dl.min(0).round(2), dl.max(0).round(2), 'bonnet', bn.min(0).round(2), bn.max(0).round(2))
zf = float(np.quantile(dl[:, 2], .999)); piv = {'doorL': (.9, .6, zf), 'doorR': (-.9, .6, zf), 'bonnet': (0, float(bn[bn[:, 2] < bn[:, 2].min() + .05, 1].max()), float(bn[:, 2].min()))}; parts = []; tot = 0
KIND = dict(body='body', bonnet='panel', doorL='panel', doorR='panel', glass='glass', doorL_glass='glass', doorR_glass='glass', head='lamp', tail='lamp', bumpF='rigid', bumpR='rigid', mirrorL='rigid', mirrorR='rigid')
for g in sorted(groups):
    P, N, U, I = join(groups[g]); tot += len(I); own = g[:5] if g.endswith('_glass') else g if g in piv else None; off = piv.get(own, (0, 0, 0)); e = dict(name=g, kind=KIND[g], owner=own, pivot=list(off), geo=geo(P, N, U, I, off)); print(g, len(P), len(I), P.min(0).round(2), P.max(0).round(2))
    if g in ('doorL', 'doorR'): e.update(z0=float(P[:, 2].min()), y0=float(P[:, 1].min()), y1=.95)
    parts.append(e)
    if g == 'bonnet': # its underside, seen when it flies open
        parts.append(dict(name='bonnet_inner', kind='inner', owner=g, pivot=list(off), geo=geo(P - N * .012, -N, U, I[:, ::-1], off)))
W = []
for k, ls in wheels.items(): P, N, U, I = join(ls); tot += len(I); c = (hub[k] - [0, 0, Z0]) * [SX, SY, SZ]; print(k, len(P), len(I), c.round(3), (P - c).min(0).round(3), (P - c).max(0).round(3)); W.append(dict(x=float(c[0]), y=float(c[1]), z=float(c[2]), front='Front' in k, side=1 if k[-1] == 'L' else -1, geo=geo(P - c, N, U, I)))
im = lambda a, srgb: Image.fromarray((np.clip(lin(a) if srgb else a, 0, 1) * 255 + .5).astype(np.uint8)); C, M, D = im(col, 1), im(msk, 0), im(det, 0)
def jpg(i, n, q): b = io.BytesIO(); i.resize((n, n), Image.LANCZOS).save(b, 'JPEG', quality=q, subsampling=0); return add(np.frombuffer(b.getvalue(), np.uint8), np.uint8)
C.save(HDP + '_c.jpg', quality=90, subsampling=0); D.save(HDP + '_d.jpg', quality=90, subsampling=0)
H = dict(v=2, parts=parts, wheels=W, r=.384 * SY, refLum=float(lin(.6)), cab=dict(belt=.88, roof=1.2, zf0=1.45, zf1=-.1, zr0=-1.9, zr1=-.7, wb=.86, wt=.66), tex=jpg(C, 1024, 90), mask=jpg(M, 1024, 92)); offs, o = [], 0
for b in blobs: offs.append([o, len(b)]); o += (len(b) + 3) // 4 * 4
H['blobs'] = offs; js = json.dumps(H).encode(); js += b' ' * (-len(js) % 4)
with open(OUT, 'wb') as f:
    f.write(b'CJM2' + struct.pack('<I', len(js)) + js)
    for b in blobs: f.write(b + b'\0' * (-len(b) % 4))
print('triangles', tot, 'size', os.path.getsize(OUT) // 1024, 'KB')
