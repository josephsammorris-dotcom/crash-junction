/* ------------------------------------------------------------------ traffic drawn in batches */
// An undamaged vehicle is one of a handful of kinds, so each kind is drawn once with a list of positions, paint colours, wheel angles and brake lights
// (about 6 draws a kind however many are on the road, instead of 10 to 40 for every single vehicle). A vehicle gets its own, breakable set of parts the
// moment something hits it. Further off, a lighter copy of the same model is used.
const FLEET = new Map(), FLEET_MAX = 96, FLEET_NEAR2 = PHONE ? 26 * 26 : 70 * 70, _fm = new THREE.Matrix4(), _fm2 = new THREE.Matrix4(), _fc = new THREE.Color();
const intact = (v) => v.state === 'driven' && v.sev < 0.001 && !v.fire && !v.burnt && !v.parts.touched;
function cjOf(inner) { let r = null; inner.traverse((o) => { if (!r && o.isMesh && o.material.userData && o.material.userData.cj) r = o.material.userData.cj; }); return r; }
function fleetMat(src, kind) {
  const own = src.userCompile(), m = src.clone(), k0 = src.customProgramCacheKey(); if (kind === 'tail') m.emissiveIntensity = 1;
  m.onBeforeCompile = (sh, r) => {
    if (own) own.call(src, sh, r);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n attribute vec3 iPaint, iAnim; attribute vec4 aWh; varying vec3 vPaint; varying float vBrake; vec3 wh_rot(vec3 p){ if (aWh.w < 0.5) return p; float a = iAnim.x, c = cos(a), s = sin(a); p = vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z); if (aWh.w > 1.5) { c = cos(iAnim.y); s = sin(iAnim.y); p = vec3(c * p.x + s * p.z, p.y, c * p.z - s * p.x); } return p; }')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n objectNormal = wh_rot(objectNormal);').replace('#include <begin_vertex>', '#include <begin_vertex>\n vPaint = iPaint; vBrake = iAnim.z; if (aWh.w > 0.5) transformed = wh_rot(transformed - aWh.xyz) + aWh.xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('uniform vec3 uPaint;', 'varying vec3 vPaint;').replace(/uPaint \*/g, 'vPaint *');
    if (kind === 'tail') sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n varying float vBrake;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance *= vBrake;');
  };
  m.customProgramCacheKey = () => 'fleet-' + kind + k0; return m;
}
// Collapse every corner that falls in the same small cell facing the same way: at a distance the difference is under a pixel
function lighter(src, cell) {
  const P = src.p, N = src.n, W = src.w, map = new Map(), re = new Int32Array(P.length / 3), out = { p: [], n: [], u: [], c: [], w: [], i: [] };
  for (let i = 0; i < re.length; i++) {
    const nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2], ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz), f = ax > ay && ax > az ? (nx > 0 ? 0 : 1) : ay > az ? (ny > 0 ? 2 : 3) : nz > 0 ? 4 : 5;
    const k = `${Math.round(P[i * 3] / cell)},${Math.round(P[i * 3 + 1] / cell)},${Math.round(P[i * 3 + 2] / cell)},${f},${W[i * 4 + 3]}`; let j = map.get(k);
    if (j === undefined) { j = out.p.length / 3; map.set(k, j); out.p.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); out.n.push(nx, ny, nz); out.u.push(src.u[i * 2], src.u[i * 2 + 1]); out.c.push(src.c[i * 3], src.c[i * 3 + 1], src.c[i * 3 + 2]); out.w.push(W[i * 4], W[i * 4 + 1], W[i * 4 + 2], W[i * 4 + 3]); }
    re[i] = j;
  }
  for (let t = 0; t < src.i.length; t += 3) { const a = re[src.i[t]], b = re[src.i[t + 1]], c = re[src.i[t + 2]]; if (a !== b && b !== c && a !== c) out.i.push(a, b, c); } return out;
}
function fleetKind(key, built) {
  const { inner, parts } = built, near = new Map(), hid = []; for (const o of parts.detailRef || []) if (!o.userData.off && !o.visible) { o.visible = true; hid.push(o); }
  const wheelOf = new Map(); for (const w of parts.wheels) w.mesh.traverse((o) => wheelOf.set(o, w));
  const small = new Set(parts.detailRef || []), v = new THREE.Vector3(), nm = new THREE.Matrix3();
  const walk = (o, M) => {
    if (!o.visible) return; const w = wheelOf.get(o), still = w && (o === w.mesh || o === w.spin); if (!still) o.updateMatrix(); // wheels are gathered unturned
    const L = o === inner ? M : still ? M.clone().multiply(_fm.makeTranslation(o.position.x, o.position.y, o.position.z)) : M.clone().multiply(o.matrix);
    if (o.isMesh) {
      const mt = o.material, kind = mt.userData && mt.userData.cj ? 'paint' : mt === parts.tailMat ? 'tail' : 'm' + mt.uuid; let B = near.get(kind); if (!B) near.set(kind, B = { mat: mt, order: o.renderOrder, cast: false, p: [], n: [], u: [], c: [], w: [], i: [], big: 0 });
      const g = o.geometry, A = g.attributes, base = B.p.length / 3, flip = L.determinant() < 0; nm.getNormalMatrix(L); if (o.castShadow) B.cast = true; if (!small.has(o)) B.big++;
      let wx = 0, wy = 0, wz = 0, wf = 0; if (w) { const m = w.mesh.position; wx = m.x; wy = m.y; wz = m.z; wf = w.front ? 2 : 1; }
      for (let i = 0; i < A.position.count; i++) { v.fromBufferAttribute(A.position, i).applyMatrix4(L); B.p.push(v.x, v.y, v.z); v.fromBufferAttribute(A.normal, i).applyMatrix3(nm).normalize(); B.n.push(v.x, v.y, v.z); B.u.push(A.uv ? A.uv.getX(i) : 0, A.uv ? A.uv.getY(i) : 0); if (A.color) B.c.push(A.color.getX(i), A.color.getY(i), A.color.getZ(i)); else B.c.push(1, 1, 1); B.w.push(wx, wy, wz, wf); }
      const ix = g.index, n = ix ? ix.count : A.position.count, at = (k) => base + (ix ? ix.getX(k) : k); for (let k = 0; k < n; k += 3) { if (flip) B.i.push(at(k), at(k + 2), at(k + 1)); else B.i.push(at(k), at(k + 1), at(k + 2)); }
    }
    for (const c of o.children) walk(c, L);
  };
  walk(inner, new THREE.Matrix4()); for (const o of hid) o.visible = false;
  const set = (far) => {
    const S = { n: 0, m: new THREE.InstancedBufferAttribute(new Float32Array(FLEET_MAX * 16), 16), paint: new THREE.InstancedBufferAttribute(new Float32Array(FLEET_MAX * 3), 3), anim: new THREE.InstancedBufferAttribute(new Float32Array(FLEET_MAX * 3), 3), meshes: [] }; for (const a of [S.m, S.paint, S.anim]) a.setUsage(THREE.DynamicDrawUsage);
    for (const [kind, B0] of near) {
      if (far && !B0.big) continue; const B = far ? lighter(B0, PHONE ? 0.15 : 0.085) : B0; if (!B.i.length) continue; const g = new THREE.BufferGeometry(), f = (n, a, s) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, s)); f('position', B.p, 3); f('normal', B.n, 3); f('uv', B.u, 2); f('color', B.c, 3); f('aWh', B.w, 4); g.setIndex(B.i);
      g.setAttribute('iPaint', S.paint); g.setAttribute('iAnim', S.anim); SHARED_GEO.add(g);
      const im = new THREE.InstancedMesh(g, B0.fm || (B0.fm = fleetMat(B0.mat, kind)), FLEET_MAX); im.instanceMatrix = S.m; im.frustumCulled = false; im.castShadow = B0.cast && !far && !PHONE; im.receiveShadow = true; im.renderOrder = B0.order; im.count = 0; im.visible = false; scene.add(im); S.meshes.push(im); mirrorHide.push(im);
    }
    return S;
  };
  const K = { near: set(false), far: set(true), shade: PHONE ? shadeSet(near) : null }; FLEET.set(key, K); return K;
}
// On phones every vehicle, whole or smashed, throws its shadow from one light outline of its kind: a pile-up used to redraw each broken panel a second time just for that
const shadeMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, shadowSide: THREE.BackSide });
function shadeSet(near) {
  const src = { p: [], n: [], u: [], c: [], w: [], i: [] }; for (const B of near.values()) if (B.cast) { const base = src.p.length / 3; for (const k of ['p', 'n', 'u', 'c']) for (const x of B[k]) src[k].push(x); for (let i = 0; i < B.w.length; i++) src.w.push(0); for (const x of B.i) src.i.push(base + x); }
  const L = lighter(src, 0.17), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(L.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(L.n, 3)); g.setIndex(L.i); SHARED_GEO.add(g);
  const S = { n: 0, m: new THREE.InstancedBufferAttribute(new Float32Array(FLEET_MAX * 16), 16) }, im = S.mesh = new THREE.InstancedMesh(g, shadeMat, FLEET_MAX); S.m.setUsage(THREE.DynamicDrawUsage); im.instanceMatrix = S.m; im.frustumCulled = false; im.castShadow = true; im.count = 0; im.visible = false; scene.add(im); mirrorHide.push(im); return S;
}
function shadeAdd(built, t, d2) {
  if (d2 > 5000) return; const cj = built.parts.cj, K = FLEET.get(cj ? t : 'p' + (t.label || '') + built.group.uuid), S = K && K.shade; if (!S || S.n >= FLEET_MAX) return;
  const g = built.group; _fm.compose(g.position, g.quaternion, g.scale); built.inner.updateMatrix(); _fm.multiply(built.inner.matrix).toArray(S.m.array, S.n++ * 16);
}
function fleetAdd(built, t, d2, brake) {
  const P = built.parts, cj = P.cj === undefined ? (P.cj = cjOf(built.inner)) : P.cj, key = cj ? t : 'p' + (t.label || '') + built.group.uuid; let K = FLEET.get(key);
  if (!K) { if (!cj) return false; K = fleetKind(key, built); }
  const S = d2 < FLEET_NEAR2 ? K.near : K.far; if (S.n >= FLEET_MAX) return false; const g = built.group, i = S.n++;
  _fm.compose(g.position, g.quaternion, g.scale); built.inner.updateMatrix(); _fm.multiply(built.inner.matrix).toArray(S.m.array, i * 16); const c = cj.paint; S.paint.array[i * 3] = c.r; S.paint.array[i * 3 + 1] = c.g; S.paint.array[i * 3 + 2] = c.b;
  const w = P.wheels[0]; let st = 0; for (const q of P.wheels) if (q.front) { st = q.mesh.rotation.y; break; } S.anim.array[i * 3] = w ? w.spin.rotation.x % 6.2831853 : 0; S.anim.array[i * 3 + 1] = st; S.anim.array[i * 3 + 2] = brake; return true;
}
function quietShadow(v) { const cj = v.parts.cj, K = FLEET.get(cj ? v.t : 'p' + (v.t.label || '') + v.group.uuid); if (!K || !K.shade) return; v.noCast = true; v.inner.traverse((o) => { if (o.isMesh && !(v.wreck && o.parent === v.wreck)) o.castShadow = false; }); }
function fleetSync(cx, cz) {
  for (const K of FLEET.values()) { K.near.n = K.far.n = 0; if (K.shade) K.shade.n = 0; }
  const put = (built, t, can) => { const g = built.group, dx = g.position.x - cx, dz = g.position.z - cz, d2 = dx * dx + dz * dz, on = d2 < CULL_D2, b = on && can && fleetAdd(built, t, d2, built.parts.tailMat ? built.parts.tailMat.emissiveIntensity : 0); g.visible = on && !b; g.matrixWorldAutoUpdate = g.visible; if (PHONE && on && (b || (built.noCast && !built.hulk))) shadeAdd(built, t, d2); return on; };
  for (const v of vehicles) if (v.state !== 'gone') { if (PHONE && !v.noCast && !intact(v) && !(v.wreck && !v.wreck.userData.fade)) quietShadow(v); v.hulk = !!v.wreck; v.shown = put(v, v.t, intact(v)); }
  const gh = (q) => { const t = q.t || TYPES[q.type]; put(q.built, t, true); if (q.built.trailer) put(q.built.trailer, t.trailer, true); }; for (const q of ghostsIn.values()) gh(q); for (const q of ghostsOut) gh(q);
  for (const K of FLEET.values()) if (K.shade) { const S = K.shade, m = S.mesh; m.count = S.n; m.visible = S.n > 0; if (S.n) { S.m.clearUpdateRanges(); S.m.addUpdateRange(0, S.n * 16); S.m.needsUpdate = true; } }
  for (const K of FLEET.values()) for (const S of [K.near, K.far]) { for (const m of S.meshes) { m.count = S.n; m.visible = S.n > 0; } if (S.n) for (const [a, s] of [[S.m, 16], [S.paint, 3], [S.anim, 3]]) { a.clearUpdateRanges(); a.addUpdateRange(0, S.n * s); a.needsUpdate = true; } }
}
// Vehicles that leave the road undamaged are kept and sent round again (resprayed if need be): building one from scratch mid-drive costs a visible hitch
const YARD = new Map(); let yardN = 0;
const yardKey = (type, t, colour) => (type === 'car' || type === 'pickup' || MODELS.hauler_tractor ? t.label : t.label + colour);
function park(built) { const Y = built && built.group.userData.yard; if (!Y || yardN > 150 || built.parts.touched) return false; const L = YARD.get(Y.key) || YARD.set(Y.key, []).get(Y.key); for (const b of [built, built.trailer]) if (b) { scene.remove(b.group); b.group.visible = false; if (b.parts.tailMat) b.parts.tailMat.emissiveIntensity = TAIL_DIM; } L.push(Y.built); yardN++; return true; }
function unpark(type, t, colour) {
  const L = YARD.get(yardKey(type, t, colour)); if (!L || !L.length) return null; const b = L.pop(); yardN--; const Y = b.group.userData.yard; scene.add(b.group); if (b.trailer) scene.add(b.trailer.group);
  if (Y.colour !== colour) { respray(b, colour); b.shardMat.color.set(type === 'bus' ? '#f0a400' : colour); if (b.trailer) respray(b.trailer, trailerColour(colour, type)); Y.colour = colour; }
  return b;
}
function respray(b, colour) { const old = b.parts.cj || cjOf(b.inner); if (!old) return; const nm = modelMat(old.M, colour); b.inner.traverse((o) => { if (o.isMesh && o.material.userData && o.material.userData.cj) o.material = nm; }); b.parts.cj = nm.userData.cj; }
async function stockYard() { // a few spares of everything, built while the loading screen is still up
  const want = [...CAR_T.map((t) => ['car', t, 11]), ['pickup', null, 12], ['van', null, 11], ['bus', null, 7], ['lorry', null, 9], ['tanker', null, 8]]; let n = 0;
  for (const [type, t, k] of want) for (let i = 0; i < k; i++) { YARD.fresh = true; const b = buildVehicle(type, '#8a1f1f', false, t); YARD.fresh = false; park(b); if (++n % 4 === 0) await loadStage('Building traffic…'); }
}
