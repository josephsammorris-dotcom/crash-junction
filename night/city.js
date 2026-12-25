/* ------------------------------------------------------------------ the city: ground physics (same surfaces the crash simulation was tuned on) */
const wRng = rng(1846), CACTI = [], SHARED_LATER = [], CITYU = { uCityK: { value: 1 } }, CITYL = { uLampC: { value: new THREE.Color(1, 0.72, 0.46) } }; // CACTI: everything beside the road that can be snapped off (the original game's word for it)
function terrainH(x, z) { return groundY(x, z); }
{
  const plane = new CANNON.Body({ type: CANNON.Body.STATIC, mass: 0, shape: new CANNON.Plane(), material: M_GROUND });
  plane.quaternion.setFromEuler(-Math.PI / 2, 0, 0); world.addBody(plane); groundBodies.add(plane);
  const rampLen = Math.hypot(HILL_BOT_Z - HILL_TOP_Z, HILL_H), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), HILL_ANGLE), nrm = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
  addStatic(new CANNON.Box(new CANNON.Vec3(200, 1, rampLen / 2 + 0.3)), new THREE.Vector3(0, HILL_H / 2, (HILL_TOP_Z + HILL_BOT_Z) / 2).addScaledVector(nrm, -1), q);
  addStatic(new CANNON.Box(new CANNON.Vec3(200, 1, 30)), new THREE.Vector3(0, HILL_H - 1, HILL_TOP_Z - 30));
  addStatic(new CANNON.Box(new CANNON.Vec3(420, 1, 130)), new THREE.Vector3(-300, HILL_H - 1, HILL_TOP_Z - 130));
}
const TUNNEL = { x0: -640, x1: -302, h: 6.3, w: 11.7 }, RAIL_Z = -112, RAIL_Y = 17.5;
function sheltered(x, z) { return x < TUNNEL.x1 && Math.abs(z - ROUTE_Z) < TUNNEL.w + 0.5; }
// A point on the approach, s metres along it from the far west, lat metres to the right of the centreline (your side)
const RS_A = 640 - ROUTE_R, RS_ARC = Math.PI / 2 * ROUTE_R;
function routePt(s, lat = 0) {
  let x, z, dx, dz;
  if (s < RS_A) { x = -640 + s; z = ROUTE_Z; dx = 1; dz = 0; } else if (s < RS_A + RS_ARC) { const th = (s - RS_A) / ROUTE_R; x = -ROUTE_R + ROUTE_R * Math.sin(th); z = ROUTE_S2Z - ROUTE_R * Math.cos(th); dx = Math.cos(th); dz = Math.sin(th); } else { x = 0; z = ROUTE_S2Z + s - RS_A - RS_ARC; dx = 0; dz = 1; }
  return { x: x - dz * lat, z: z + dx * lat, dx, dz };
}
const RS_J = RS_A + RS_ARC - ROUTE_S2Z; // s at the junction
const inProbe = (o) => { o.layers.enable(LAY.PROBE); return o; };

/* ------------------------------------------------------------------ textures */
const asphaltMap = canvasTex(1024, 1024, (g, w, h) => {
  const img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / w, v = y / h, k = (y * w + x) * 4, n = tnoise(u, v, 6, 3) * 0.12 + tnoise(u, v, 40, 2) * 0.07, r = wRng(), t = 0.42 + n + (r < 0.07 ? (wRng() - 0.25) * 0.5 : (r - 0.5) * 0.1);
    img.data[k] = 255 * t * 0.97; img.data[k + 1] = 255 * t * 0.98; img.data[k + 2] = 255 * t; img.data[k + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  g.lineCap = 'round';
  for (let i = 0; i < 14; i++) { g.strokeStyle = 'rgba(8,8,10,0.55)'; let x = wRng() * w, y = wRng() * h; g.lineWidth = 0.7 + wRng(); g.beginPath(); g.moveTo(x, y); for (let s = 0; s < 14; s++) { x += (wRng() - 0.5) * 44; y += (wRng() - 0.5) * 44; g.lineTo(x, y); } g.stroke(); }
});
asphaltMap.anisotropy = 16;
const asphaltNormal = normalTex(512, (u, v) => tnoise(u, v, 64, 2) * 0.7 + tnoise(u, v, 24, 2) * 0.35, 1.7); asphaltNormal.anisotropy = 16;
const metalGrey = new THREE.MeshStandardMaterial({ color: '#4b4f55', metalness: 0.85, roughness: 0.38 });

/* ------------------------------------------------------------------ the street: tarmac, paint, puddles and rain ripples, all worked out per pixel */
const GROUND_FN = `
  varying vec3 vGW; ${NOISE_GLSL} ${MIRROR_GLSL}
  const float RH = ${ROAD_HALF.toFixed(2)}, RR = ${ROUTE_R.toFixed(1)}, S2Z = ${ROUTE_S2Z.toFixed(1)}, RZ = ${ROUTE_Z.toFixed(1)};
  float g_rough; vec3 g_tilt; float g_wet;
  vec2 routeC(vec2 p){ if (p.y >= S2Z) return vec2(-p.x, p.y); if (p.x <= -RR) return vec2(p.y - RZ, p.x + RR + S2Z - RR * 1.5708); vec2 q = p - vec2(-RR, S2Z); return vec2(RR - length(q), S2Z - atan(-q.y, q.x) * RR); }
  float ln(float x, float c, float w){ float f = fwidth(x) + 1e-4; return 1.0 - smoothstep(w - f * 0.5, w + f, abs(x - c)); }
  float bx(float x, float a, float b){ float f = fwidth(x) + 1e-4; return smoothstep(a - f, a + f * 0.3, x) * (1.0 - smoothstep(b - f * 0.3, b + f, x)); }
  vec2 ripples(vec2 p, float t){ vec2 s = vec2(0.0); for (int k = 0; k < 3; k++) { float fk = float(k); vec2 g = p * (1.7 + fk * 1.1) + fk * 17.3, id = floor(g), f = fract(g) - 0.5, h = nz_h2(id); float ph = fract(t * (0.9 + 0.5 * h.x) + h.y); if (nz_h(id + floor(t * (0.9 + 0.5 * h.x) + h.y)) > uRain * 0.9) continue; vec2 d = f - (h - 0.5) * 0.36; float r = length(d), e = r - ph * 0.42; s += d / max(r, 1e-3) * sin(e * 60.0) * smoothstep(0.085, 0.0, abs(e)) * (1.0 - ph); } return s; }`;
function groundMat(kind) {
  const m = new THREE.MeshStandardMaterial({ map: asphaltMap, normalMap: asphaltNormal, roughness: 0.4, metalness: 0, envMapIntensity: 1 });
  m.defines = { ...m.defines, WET_MIRROR: '' };
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n varying vec3 vGW;').replace('#include <uv_vertex>', '#include <uv_vertex>\n vGW = (modelMatrix * vec4(position, 1.0)).xyz;\n vMapUv = vGW.xz * 0.21; vNormalMapUv = vGW.xz * 0.55;');
    sh.fragmentShader = sh.fragmentShader.replace('void main() {', `uniform float uWT, uRain; ${GROUND_FN}\nvoid main() {`)
      .replace('#include <map_fragment>', `
      vec2 p = vGW.xz; float dist = length(vViewPosition), dry = step(p.x, ${TUNNEL.x1.toFixed(1)}) * step(abs(p.y - RZ), ${(TUNNEL.w + 0.5).toFixed(1)}), slope = step(${HILL_TOP_Z.toFixed(1)}, p.y) * step(p.y, ${HILL_BOT_Z.toFixed(1)});
      vec3 tx = texture2D(map, vMapUv).rgb, tx2 = texture2D(map, p.yx * 0.057 + 0.3).rgb; vec3 alb; float paint = 0.0, metal = 0.0;
      float big = nz_f(p * 0.11), gut = 0.0, trk = 0.0; vec2 tilt = vec2(0.0);
      ${kind === 'road' ? `
      vec2 rc = routeC(p); float aE = abs(p.y), aN = abs(rc.x);
      bool eRoad = aE < RH && aN > RH, box = aE <= RH && aN <= RH; float lat = eRoad ? p.y : rc.x, along = eRoad ? p.x : rc.y, al = abs(lat), ax = abs(along);
      float beyond = box ? 0.0 : ax - RH;                                                   // metres back from the junction
      for (int i = 0; i < 2; i++) { float c = ${LANE.toFixed(2)} + (i == 0 ? -0.78 : 0.78); trk += exp(-pow((al - c) / 0.3, 2.0)); }
      gut = smoothstep(7.0, 9.7, al);
      alb = tx * mix(0.55, 1.0, tx2.g * 1.6) * 0.4;
      alb *= 1.0 - 0.22 * trk;
      // repair patches and sealed trenches
      vec2 pc = p / vec2(13.0, 8.0), pi = floor(pc), pf = abs(fract(pc) - 0.5); float pon = step(0.86, nz_h(pi + 3.7)), pin = pon * step(pf.x, 0.1 + 0.2 * nz_h(pi + 1.3)) * step(pf.y, 0.12 + 0.2 * nz_h(pi + 8.1)); alb *= 1.0 - 0.35 * pin;
      // red bus lane along the cross street
      float bus = eRoad ? bx(al, 5.85, 9.35) * smoothstep(9.0, 11.0, beyond) : 0.0; bus *= smoothstep(0.25, 0.5, nz_f(p * 0.8) + 0.12); alb = mix(alb, vec3(0.21, 0.022, 0.016) * (0.6 + tx.g), bus * 0.85);
      // paint: double yellow, white edge lines, crosswalks, stop bars, and a yellow box across the junction
      float wear = smoothstep(0.24, 0.46, nz_f(p * 1.9) * 0.7 + nz_n(p * 9.0) * 0.3 + 0.1), seg = box ? 0.0 : smoothstep(5.0, 5.3, beyond);
      float yel = (ln(al, 0.17, 0.06)) * seg, whi = ln(al, 5.62, 0.07) * seg;
      float cw = box ? 0.0 : bx(beyond, 0.95, 4.0) * bx(abs(fract(lat * 0.86 + 0.5) - 0.5) * 2.0, -1.0, 0.5) * step(al, 9.3); whi = max(whi, cw);
      bool inbound = eRoad ? (along < 0.0 ? lat > 0.0 : lat < 0.0) : (along < 0.0 ? lat > 0.0 : lat < 0.0); if (inbound) whi = max(whi, box ? 0.0 : bx(beyond, 4.75, 5.2) * bx(al, 0.3, 5.6));
      if (box) { float dg = min(abs(fract((p.x + p.y) / 3.2 + 0.5) - 0.5), abs(fract((p.x - p.y) / 3.2 + 0.5) - 0.5)) * 3.2 * 0.7071; vec2 bp = abs(p); float ins = step(max(bp.x, bp.y), 8.6); yel = max(yel, ins * (1.0 - smoothstep(0.055, 0.075 + fwidth(p.x + p.y), dg)) * 0.85); yel = max(yel, max(ln(bp.x, 8.6, 0.07) * step(bp.y, 8.6), ln(bp.y, 8.6, 0.07) * step(bp.x, 8.6))); }
      yel *= wear; whi *= wear; alb = mix(alb, vec3(0.62, 0.36, 0.02), yel); alb = mix(alb, vec3(0.58, 0.58, 0.55), whi); paint = max(yel, whi);
      // manholes and gutter drains
      if (!box) { float mc = 31.0, mi = floor(along / mc); vec2 mh = vec2(al - 2.85 + 1.5 * step(0.5, nz_h(vec2(mi, 2.0))), (fract(along / mc) - 0.5) * mc); float mr = length(mh); metal = 1.0 - smoothstep(0.36, 0.38, mr); alb *= 1.0 - 0.6 * (1.0 - smoothstep(0.03, 0.06, abs(mr - 0.4)));
        alb = mix(alb, vec3(0.09) * (0.6 + 0.8 * step(0.5, fract(mh.x * 9.0)) * step(0.5, fract(mh.y * 9.0))), metal);
        vec2 dr = vec2(al - 9.4, (fract(along / 23.0) - 0.5) * 23.0); float dg = step(abs(dr.x), 0.22) * step(abs(dr.y), 0.4); alb = mix(alb, vec3(0.006) + 0.05 * step(0.45, fract(dr.y * 8.0)), dg); }
      // water: in the gutters, the wheel tracks and every low spot; it runs down the hill rather than standing there
      float low = big * 0.75 + nz_f(p * 0.5 + 4.0) * 0.25 + gut * 0.17 + trk * 0.035 - slope * 0.1 - paint * 0.03 - 0.02 * pin;` : `
      vec2 pv = p / 1.5; vec2 pf = abs(fract(pv) - 0.5); float jn = max(smoothstep(0.482 - fwidth(pv.x) * 0.5, 0.495, pf.x), smoothstep(0.482 - fwidth(pv.y) * 0.5, 0.495, pf.y)); float sl = nz_h(floor(pv));
      vec2 rc = routeC(p); float edge = min(abs(p.y) > 9.0 ? abs(p.y) : 99.0, abs(rc.x) > 9.0 ? abs(rc.x) : 99.0), kerb = 1.0 - smoothstep(10.12, 10.18, edge);
      alb = vec3(0.17, 0.165, 0.165) * (0.7 + 0.35 * sl) * (0.55 + tx.g * 0.8) * (1.0 - 0.6 * jn * (1.0 - kerb)); alb *= 0.75 + 0.4 * nz_f(p * 0.35); alb = mix(alb, vec3(0.24) * (0.6 + tx.g * 0.7), kerb);
      float gum = smoothstep(0.83, 0.86, nz_n(p * 6.5)); alb *= 1.0 - 0.35 * gum * (1.0 - smoothstep(12.0, 30.0, dist));
      float low = big * 0.7 + nz_f(p * 0.6 + 9.0) * 0.3 - slope * 0.12 - 0.05;`}
      low -= dry * 0.07; float pud = smoothstep(0.5, 0.585, low + uRain * 0.045), film = smoothstep(0.36, 0.55, low + uRain * 0.05);
      alb *= mix(0.72, 0.38, pud);
      g_rough = mix(mix(0.44, 0.24, film), 0.03, pud); g_rough = mix(g_rough, 0.2, paint * (1.0 - pud) * 0.7); g_rough = mix(g_rough, 0.26, metal); g_wet = pud;
      if (dist < 34.0) { float fd = 1.0 - smoothstep(16.0, 34.0, dist); tilt += ripples(p, uWT) * mix(0.035, 0.11, pud) * fd * step(0.02, uRain) * (1.0 - dry); }
      if (slope > 0.5) { float st = nz_n(vec2(p.x * 2.6, p.y * 0.5 - uWT * 2.6)) - nz_n(vec2(p.x * 2.6 + 0.25, p.y * 0.5 - uWT * 2.6)); tilt += vec2(st * 0.12, 0.0) * film; }
      tilt += (vec2(nz_n(p * 1.7 + uWT * 0.35), nz_n(p * 1.7 + 40.0 - uWT * 0.31)) - 0.5) * 0.012 * pud;
      g_tilt = vec3(tilt.x, 0.0, tilt.y);
      diffuseColor.rgb = alb;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = g_rough;')
      .replace('#include <normal_fragment_maps>', `{ vec3 tn = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0; float nk = mix(0.42, 0.0, g_wet) / (1.0 + dist * 0.06); vec3 wt = vec3(tn.x * nk, 0.0, -tn.y * nk) + g_tilt; normal = normalize(normal + mat3(viewMatrix) * wt); }`);
  };
  m.customProgramCacheKey = () => 'ground-' + kind;
  return m;
}
const roadMatN = groundMat('road'), walkMat = groundMat('walk');
function groundMesh(geo, mat) { const m = new THREE.Mesh(geo, mat); m.layers.set(LAY.GROUND); m.layers.enable(LAY.PROBE); m.receiveShadow = true; m.matrixAutoUpdate = false; scene.add(m); return m; }
{
  const quad = (z0, z1, y0, y1) => { const g = new THREE.BufferGeometry(), X = 760; g.setAttribute('position', new THREE.Float32BufferAttribute([-X, y0, z0, X, y0, z0, -X, y1, z1, X, y1, z1], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(8).fill(0), 2)); g.setIndex([0, 2, 1, 1, 2, 3]); g.computeVertexNormals(); groundMesh(g, roadMatN); };
  quad(HILL_BOT_Z, 760, 0, 0); quad(HILL_TOP_Z, HILL_BOT_Z, HILL_H, 0); quad(-900, HILL_TOP_Z, HILL_H, HILL_H);
  // raised pavements with real kerbs
  const K = ROAD_HALF + 0.12, F = 740, KH = 0.12;
  const slabM = (pts) => { // pts: [x, z] outline
    const sh = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z))), g = new THREE.ExtrudeGeometry(sh, { depth: KH, bevelEnabled: false, curveSegments: 1 });
    const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getY(i), t = p.getZ(i); p.setXYZ(i, x, groundY(x, z) + (t > KH / 2 ? KH : -0.02), z); }
    const n = g.attributes.normal; for (let i = 0; i < n.count; i++) { const a = n.getX(i), b = n.getY(i), c = n.getZ(i); if (Math.abs(c) > 0.5) n.setXYZ(i, 0, 1, 0); else n.setXYZ(i, a, 0, b); }
    const m = groundMesh(g, walkMat); m.material.side = THREE.DoubleSide; return m;
  };
  const corner = (sx, sz, far) => { const r = 3.6, o = []; for (let i = 0; i <= 8; i++) { const a = i / 8 * Math.PI / 2; o.push([sx * (K + r - r * Math.cos(a)), sz * (K + r - r * Math.sin(a))]); } return [...o, [sx * F, sz * K], [sx * F, sz * far], [sx * K, sz * far]]; };
  slabM(corner(1, 1, F)); slabM(corner(-1, 1, F)); slabM(corner(1, -1, -HILL_BOT_Z)); slabM(corner(-1, -1, -HILL_BOT_Z));
  for (const sx of [-1, 1]) slabM([[sx * K, HILL_BOT_Z], [sx * F, HILL_BOT_Z], [sx * F, HILL_TOP_Z], [sx * K, HILL_TOP_Z]]);
  const arc = (r) => { const o = []; for (let i = 0; i <= 24; i++) { const a = i / 24 * Math.PI / 2; o.push([-ROUTE_R + r * Math.cos(a), ROUTE_S2Z - r * Math.sin(a)]); } return o; };
  slabM([[K, HILL_TOP_Z], ...arc(ROUTE_R + K), [-F, ROUTE_Z - K], [-F, -880], [F, -880], [F, HILL_TOP_Z]]);
  slabM([[-K, HILL_TOP_Z], ...arc(ROUTE_R - K), [-F, ROUTE_Z + K], [-F, HILL_TOP_Z]]);
}

/* ------------------------------------------------------------------ facades: one material for every building, with real rooms behind the glass */
// style: 0 masonry, 1 ribbon windows, 2 curtain wall, 3 apartments; 8 roof, 9 plain trim, 10 glowing strip, 11 shopfront, 12 tunnel tiles
const facadeMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.6, metalness: 0, envMapIntensity: 1 });
facadeMat.onBeforeCompile = (sh) => {
  sh.uniforms.uCityK = CITYU.uCityK;
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n attribute vec4 aA; attribute vec3 aB; attribute vec2 aUV; varying vec4 vA; varying vec3 vB; varying vec2 vU; varying vec3 vFW, vFN;').replace('#include <uv_vertex>', '#include <uv_vertex>\n vA = aA; vB = aB; vU = aUV; vFW = (modelMatrix * vec4(position, 1.0)).xyz; vFN = normal;');
  sh.fragmentShader = sh.fragmentShader.replace('void main() {', `varying vec4 vA; varying vec3 vB; varying vec2 vU; varying vec3 vFW, vFN; uniform float uCityK, uWT; ${NOISE_GLSL}
    float f_rough, f_metal; vec3 f_emit;
    vec3 warmth(float h){ return h < 0.45 ? vec3(1.0, 0.63, 0.32) : h < 0.78 ? vec3(1.0, 0.82, 0.6) : h < 0.95 ? vec3(0.72, 0.87, 1.0) : vec3(0.45, 0.55, 1.0); }
    // look into a room through its window: fuv 0..1 in the pane, sz its size in metres, d the view ray (x along the wall, y up, z inwards)
    vec3 room(vec2 fuv, vec2 sz, vec3 d, float dp, float h, float shop){
      vec3 o = vec3(fuv * sz, 0.0); d.z = max(d.z, 0.04); vec3 iv = 1.0 / (d + sign(d) * 1e-4);
      float tx = d.x > 0.0 ? (sz.x - o.x) * iv.x : -o.x * iv.x, ty = d.y > 0.0 ? (sz.y - o.y) * iv.y : -o.y * iv.y, tz = dp * iv.z, t = min(tx, min(ty, tz)); vec3 q = o + d * t; float depth = q.z / dp;
      vec3 wall = (1.0 - 0.45 * shop) * mix(vec3(0.75, 0.68, 0.6), 0.45 + 0.5 * vec3(fract(h * 7.1), fract(h * 13.7), fract(h * 23.3)), 0.35 + 0.3 * shop), c;
      if (t == ty) { if (d.y > 0.0) { vec2 l = abs(fract(q.xz * vec2(0.55, 0.5)) - 0.5); c = vec3(0.7) + 5.0 * step(l.x, 0.28) * step(l.y, 0.12); } else c = mix(vec3(0.24, 0.15, 0.09), vec3(0.3), shop) * (0.8 + 0.4 * step(0.5, fract(q.z * 1.6))); }
      else if (t == tz) { c = wall; vec2 g = vec2(q.x * 1.4 + h * 9.0, q.y * (shop > 0.5 ? 1.9 : 0.9)), gi = floor(g), gf = fract(g); float k = nz_h(gi + h * 51.0);
        if (shop > 0.5) { c = mix(vec3(0.12, 0.1, 0.09), 0.25 + 0.9 * vec3(nz_h(gi * 3.1 + floor(gf.x * 5.0)), nz_h(gi * 5.7 + floor(gf.x * 5.0)), nz_h(gi * 7.3 + floor(gf.x * 5.0))), step(0.16, gf.y) * step(gf.y, 0.45 + 0.45 * nz_h(gi + floor(gf.x * 5.0)))); }
        else if (k > 0.55 && gf.x > 0.12 && gf.x < 0.88 && gf.y > 0.15 && gf.y < 0.8) c *= 0.35 + k * 0.4; if (q.y < 0.95 && nz_n(vec2(q.x * 1.3 + h * 40.0, 2.0)) > 0.45) c *= 0.22; if (shop > 0.5) { vec2 pq = vec2(fract(q.x * 0.45 + h * 5.0) - 0.5, q.y - 2.45); c += vec3(1.0, 0.8, 0.5) * 3.0 * smoothstep(0.16, 0.08, length(pq * vec2(2.2, 1.0))); } }
      else { c = wall * 0.72; if (q.y < 1.7 && fract(q.z * 0.7 + h * 3.0) > 0.5) c *= 0.4; }
      return c * (1.15 - 0.55 * depth) * (0.55 + 0.45 * q.y / sz.y);
    }
    void main() {`)
    .replace('#include <map_fragment>', `
      float st = vA.y, seed = vA.x; vec3 alb = vB; f_rough = 0.62; f_metal = 0.0; f_emit = vec3(0.0); float dist = length(vViewPosition);
      float grime = nz_f(vFW.xz * 0.6 + vFW.y * vec2(0.7, 0.3)), strk = nz_n(vec2(vU.x * 1.8 + seed * 3.0, vU.y * 0.13));
      if (st < 7.5) {
        vec2 cs = vec2(vA.z, vA.w), cell = vU / cs, id = floor(cell), f = fract(cell); float h = nz_h(id + seed * 17.0), hf = nz_h(vec2(id.y, seed * 31.0)), aaw = max(fwidth(cell.x), fwidth(cell.y));
        vec4 r = st < 0.5 ? vec4(0.24, 0.76, 0.2, 0.8) : st < 1.5 ? vec4(0.015, 0.985, 0.32, 0.88) : st < 2.5 ? vec4(0.03, 0.97, 0.035, 0.97) : vec4(0.1, 0.9, 0.14, 0.9);
        vec2 e = vec2(fwidth(cell.x), fwidth(cell.y)) * 0.75 + 0.002; float win = smoothstep(r.x - e.x, r.x + e.x, f.x) * smoothstep(r.y + e.x, r.y - e.x, f.x) * smoothstep(r.z - e.y, r.z + e.y, f.y) * smoothstep(r.w + e.y, r.w - e.y, f.y);
        float top = step(0.0, vU.y); win *= top;
        // who's still in: offices leave whole floors lit, flats light up one by one
        float occ = st > 0.5 && st < 2.5 ? (hf > 0.72 ? 0.85 : 0.16) : 0.36, on = step(h, occ * (0.75 + 0.5 * fract(seed * 5.3))), tone = st > 0.5 && st < 2.5 ? 0.5 + 0.45 * fract(seed * 9.7 + hf * 0.3) : nz_h(id + seed * 5.0);
        vec3 lamp = warmth(tone) * (0.4 + 0.9 * nz_h(id + 2.2)) * 1.5; if (tone > 0.95) lamp *= 0.6 + 0.4 * nz_n(vec2(uWT * 6.0, h * 90.0));
        vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), vFN)), vd = normalize(vFW - cameraPosition), td = vec3(dot(vd, T), vd.y, -dot(vd, vFN));
        vec2 wuv = clamp((f - r.xz) / (r.yw - r.xz), 0.0, 1.0); float nearK = 1.0 - smoothstep(110.0, 190.0, dist);
        vec3 inr = vec3(0.6); if (nearK > 0.0 && on > 0.5) { inr = mix(vec3(0.6), room(wuv, cs * (r.yw - r.xz), td, 4.6, h, 0.0), nearK); float cur = nz_h(id + 6.6); if (cur > 0.55) { float cv = (cur - 0.55) * 1.0; float cc = max(1.0 - smoothstep(cv, cv + 0.01, wuv.x), smoothstep(1.0 - cv - 0.01, 1.0 - cv, wuv.x)); inr = mix(inr, vec3(0.55, 0.45, 0.36) * (0.75 + 0.25 * sin(wuv.x * 90.0)), cc); } if (nz_h(id + 8.8) > 0.7) inr = mix(inr, vec3(0.7, 0.66, 0.6) * (0.85 + 0.15 * step(0.5, fract(wuv.y * 16.0))), step(0.45 + 0.4 * nz_h(id + 1.8), wuv.y)); }
        vec3 em = lamp * inr * on; float far = smoothstep(0.35, 0.9, aaw); em = mix(em, warmth(tone) * occ * 0.45, far); win = mix(win, (r.y - r.x) * (r.w - r.z), far);
        // the wall itself
        vec3 wl = vB * (0.62 + 0.5 * grime) * (0.8 + 0.3 * strk);
        if (st < 0.5 && dist < 60.0) { vec2 b = vec2(vU.x * 4.4, vU.y * 13.0); b.x += 0.5 * mod(floor(b.y), 2.0); vec2 bf = abs(fract(b) - 0.5); float mj = max(smoothstep(0.42, 0.48, bf.x), smoothstep(0.36, 0.46, bf.y)); float bk = 1.0 - smoothstep(25.0, 60.0, dist); wl *= mix(1.0, mix(0.8 + 0.4 * nz_h(floor(b)), 0.55, mj), bk); }
        if (st > 0.5 && st < 2.5) { float ml = st > 1.5 ? 1.0 : step(0.47, abs(fract(cell.x * 1.0) - 0.5)); wl = mix(wl, vec3(0.035, 0.038, 0.043), st > 1.5 ? 1.0 : 0.0); f_metal = st > 1.5 ? 0.7 : 0.0; f_rough = st > 1.5 ? 0.35 : 0.6; }
        float rim = 1.0 - smoothstep(0.0, 0.09, min(min(wuv.x, 1.0 - wuv.x) * cs.x * (r.y - r.x), min(wuv.y, 1.0 - wuv.y) * cs.y * (r.w - r.z))); // frame shadow
        float mull = st > 2.5 || st < 0.5 ? smoothstep(0.03, 0.02, abs(wuv.x - 0.5) * cs.x * 0.5) + smoothstep(0.03, 0.02, abs(wuv.y - 0.55) * cs.y * 0.5) * step(st, 0.5) : 0.0; mull = clamp(mull + rim * 0.8, 0.0, 1.0) * (1.0 - far);
        alb = mix(wl, vec3(0.008, 0.01, 0.013), win * (1.0 - mull)); f_rough = mix(f_rough, 0.05, win * (1.0 - mull)); f_metal = mix(f_metal, 0.0, win); f_emit = em * win * (1.0 - mull) * uCityK;
      } else if (st < 8.5) { alb = vB * (0.5 + 0.7 * grime); f_rough = 0.3 + 0.4 * grime; }
      else if (st < 9.5) { alb = vB * (0.6 + 0.55 * grime); f_rough = vA.z; f_metal = vA.w; }
      else if (st < 10.5) { alb = vec3(0.02); f_emit = vB * vA.z * (vA.w > 0.5 ? 0.35 + 0.65 * step(0.0, sin(uWT * vA.w + seed * 6.28)) : 1.0); }
      else if (st < 11.5) {
        vec2 cs = vec2(vA.z, 3.7); float ci = floor(vU.x / cs.x), h = nz_h(vec2(ci, seed * 13.0)); vec2 f = vec2(fract(vU.x / cs.x), vU.y / cs.y); vec2 w = vec2(min(f.x, 1.0 - f.x) * cs.x, min(vU.y - 0.35, cs.y - 0.25 - vU.y));
        float open = step(h, vA.w), gl = smoothstep(0.0, 0.03, min(w.x - 0.18, w.y)); float pn = abs(fract(f.x * 3.0) - 0.5) * cs.x / 3.0; gl *= smoothstep(0.02, 0.045, cs.x / 6.0 - pn) ;
        vec3 T = normalize(cross(vec3(0.0, 1.0, 0.0), vFN)), vd = normalize(vFW - cameraPosition), td = vec3(dot(vd, T), vd.y, -dot(vd, vFN));
        vec3 inr = room(clamp(f, 0.0, 1.0), cs, td, 6.5, h, 1.0), lm = mix(warmth(fract(h * 3.7) * 0.9), vec3(0.6 + 0.5 * fract(h * 5.0), 0.55 + 0.4 * fract(h * 11.0), 0.6 + 0.6 * fract(h * 17.0)), 0.35);
        float sh = step(0.5, fract(vU.y * 9.0)); vec3 shut = vec3(0.09, 0.095, 0.1) * (0.7 + 0.5 * sh) * (0.6 + 0.6 * grime);
        alb = mix(vB * (0.6 + 0.4 * grime), mix(shut, vec3(0.01), open), gl); f_rough = mix(0.5, mix(0.45, 0.04, open), gl); f_metal = gl * (1.0 - open) * 0.6; inr = pow(max(inr, 0.0), vec3(1.7)); f_emit = inr * lm * gl * open * 2.3 * uCityK;
      } else { vec2 b = vec2(vU.x * 3.3, vU.y * 6.6), bf = abs(fract(b) - 0.5); float jn = max(smoothstep(0.46, 0.49, bf.x), smoothstep(0.44, 0.48, bf.y)) * (1.0 - smoothstep(20.0, 60.0, dist)); alb = vB * (0.75 + 0.2 * nz_h(floor(b))) * (0.55 + 0.6 * grime) * (1.0 - 0.5 * jn) * mix(0.45, 1.0, smoothstep(0.0, 1.2, vU.y)); f_rough = 0.16 + 0.3 * grime; }
      diffuseColor.rgb = alb;`)
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = f_rough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = f_metal;')
    .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = f_emit;');
};
facadeMat.customProgramCacheKey = () => 'facade';
// Buildings are written straight into big shared buffers, one per stretch of street, so a whole block is a single draw
class Mass {
  constructor() { this.p = []; this.n = []; this.u = []; this.a = []; this.b = []; this.i = []; }
  quad(a, b, c, d, n, uv, A, B) { // corners anticlockwise seen from outside
    const k = this.p.length / 3; this.p.push(...a, ...b, ...c, ...d); for (let j = 0; j < 4; j++) { this.n.push(...n); this.a.push(...A); this.b.push(...B); } this.u.push(...uv); this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  // four walls and a lid; A = [seed, style, cell width, floor height]
  box(cx, cz, w, d, y0, y1, A, B, roof = [0.05, 0.05, 0.055], uy = 0) {
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2, fit = (L) => (A[1] < 7.5 ? [A[0], A[1], L / Math.max(1, Math.round(L / A[2])), A[3]] : A), h0 = uy, h1 = uy + y1 - y0;
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [0, h0, w, h0, w, h1, 0, h1], fit(w), B);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], [0, h0, w, h0, w, h1, 0, h1], fit(w), B);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], [0, h0, d, h0, d, h1, 0, h1], fit(d), B);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [0, h0, d, h0, d, h1, 0, h1], fit(d), B);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], [0, 0, w, 0, w, d, 0, d], A[1] < 7.5 ? [A[0], 8, 0, 0] : A, A[1] < 7.5 ? roof : B);
  }
  trim(cx, cy, cz, w, h, d, B, rough = 0.6, metal = 0) { this.box(cx, cz, w, d, cy - h / 2, cy + h / 2, [0, 9, rough, metal], B); this.quad([cx - w / 2, cy - h / 2, cz - d / 2], [cx + w / 2, cy - h / 2, cz - d / 2], [cx + w / 2, cy - h / 2, cz + d / 2], [cx - w / 2, cy - h / 2, cz + d / 2], [0, -1, 0], [0, 0, 1, 0, 1, 1, 0, 1], [0, 9, rough, metal], B); }
  glow(cx, cy, cz, w, h, d, B, k = 6, blink = 0, seed = 0) { this.box(cx, cz, w, d, cy - h / 2, cy + h / 2, [seed, 10, k, blink], B); this.quad([cx - w / 2, cy - h / 2, cz - d / 2], [cx + w / 2, cy - h / 2, cz - d / 2], [cx + w / 2, cy - h / 2, cz + d / 2], [cx - w / 2, cy - h / 2, cz + d / 2], [0, -1, 0], [0, 0, 1, 0, 1, 1, 0, 1], [seed, 10, k, blink], B); }
  mesh(shadow = false, probeIt = true) {
    if (!this.i.length) return null; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('aUV', new THREE.Float32BufferAttribute(this.u, 2)); g.setAttribute('aA', new THREE.Float32BufferAttribute(this.a, 4)); g.setAttribute('aB', new THREE.Float32BufferAttribute(this.b, 3)); g.setIndex(this.i);
    const m = new THREE.Mesh(g, facadeMat); m.castShadow = shadow; m.receiveShadow = true; m.matrixAutoUpdate = false; if (probeIt) inProbe(m); scene.add(m); return m;
  }
}

/* ------------------------------------------------------------------ neon, shop signs and screens */
const SIGNS = [ // [text, colour, second colour, face]
  ['NIGHT OWL', '#ff3d7f', '#38d6ff', 0], ['RAMEN 24H', '#ff5a2a', '#ffd34a', 1], ['HOTEL ORION', '#ff2f4e', '#ffe2b0', 0], ['LUCKY SEVENS', '#ffc23a', '#ff3d3d', 1], ['NOODLE BAR', '#33e0ff', '#ff4f9a', 0], ['PAWN & LOAN', '#ffe14a', '#ff5a2a', 1], ['PHARMACY', '#3dff9e', '#d8fff0', 2], ['CAFE NOIR', '#ffb25a', '#fff1d6', 0],
  ['ARCADE', '#b06bff', '#33e0ff', 1], ['LAUNDROMAT', '#7fd8ff', '#ffffff', 2], ['THE STATIC', '#ff3d7f', '#b06bff', 0], ['DINER', '#ff4a3a', '#5ad8ff', 1], ['TATTOO', '#ff2f4e', '#ffb25a', 0], ['PIZZA BY NIGHT', '#ff7a2a', '#7dff8a', 1], ['VINYL VAULT', '#ffd34a', '#ff4f9a', 0], ['OYSTERS', '#8fe8ff', '#ffffff', 2],
  ['BLUE NOTE HALL', '#4a7dff', '#ffd34a', 0], ['KARAOKE', '#ff4fd8', '#ffe14a', 1], ['MERCER ELECTRIC', '#d8f0ff', '#4aa8ff', 2], ['GRAND THEATRE', '#ffc86a', '#ff3d3d', 1], ['LIQUOR', '#ff5a2a', '#ffe14a', 1], ['24 HR PARKING', '#4aa8ff', '#ffffff', 2], ['VELVET ROOM', '#c04aff', '#ff4f9a', 0], ['DOWNTOWN MARKET', '#7dff8a', '#fff1d6', 2],
];
const signTexN = canvasTex(2048, 1024, (g, w, h) => {
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h); const cw = 512, ch = 128, face = ['italic 900 74px "Brush Script MT", "Segoe Script", Georgia, serif', '900 78px Impact, "Arial Narrow", sans-serif', '700 62px "Helvetica Neue", Arial, sans-serif'];
  SIGNS.forEach(([t, c1, c2, f], i) => {
    const x = (i % 4) * cw, y = Math.floor(i / 4) * ch; g.save(); g.beginPath(); g.rect(x, y, cw, ch); g.clip(); g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = face[f]; let s = Math.min(1, (cw - 70) / g.measureText(t).width);
    g.translate(x + cw / 2, y + ch / 2 + 3); g.save(); g.scale(s, s);
    if (f === 2) { g.fillStyle = c1; g.globalAlpha = 0.95; g.fillText(t, 0, 0); } else { g.lineJoin = 'round'; for (const [lw, a, bl] of [[13, 0.35, 22], [7, 0.75, 10]]) { g.globalAlpha = a; g.shadowColor = c1; g.shadowBlur = bl; g.strokeStyle = c1; g.lineWidth = lw; g.strokeText(t, 0, 0); } g.globalAlpha = 1; g.shadowBlur = 0; g.strokeStyle = '#fff'; g.lineWidth = 2.4; g.strokeText(t, 0, 0); }
    g.restore(); g.globalAlpha = 0.9; g.strokeStyle = c2; g.lineWidth = 5; g.shadowColor = c2; g.shadowBlur = 12; g.strokeRect(-cw / 2 + 13, -ch / 2 + 12, cw - 26, ch - 27); g.restore();
  });
});
signTexN.anisotropy = 16; signTexN.wrapS = signTexN.wrapT = THREE.ClampToEdgeWrapping;
const signMat = new THREE.MeshBasicMaterial({ map: signTexN, color: '#ffffff', side: THREE.DoubleSide });
signMat.onBeforeCompile = (sh) => {
  sh.uniforms.uCityK = CITYU.uCityK;
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n attribute float aF; varying float vF;').replace('#include <uv_vertex>', '#include <uv_vertex>\n vF = aF;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n varying float vF; uniform float uWT, uCityK;').replace('#include <map_fragment>', '#include <map_fragment>\n { float fl = vF > 0.86 ? step(0.18, fract(sin(floor(uWT * 13.0) * 12.98 + vF * 78.2) * 43758.5)) * 0.8 + 0.2 : 1.0; diffuseColor.rgb = (pow(diffuseColor.rgb, vec3(1.25)) * 6.5 + 0.008) * fl * uCityK; }');
};
signMat.customProgramCacheKey = () => 'sign';
class SignMass { constructor() { this.p = []; this.u = []; this.f = []; this.i = []; }
  add(cx, cy, cz, tx, tz, w, h, idx, vertical = false) { // centre, wall tangent, size
    const k = this.p.length / 3, u0 = (idx % 4) / 4, v1 = 1 - Math.floor(idx / 4) / 8, u1 = u0 + 0.25, v0 = v1 - 0.125, X = tx * w / 2, Z = tz * w / 2, H = h / 2;
    this.p.push(cx - X, cy - H, cz - Z, cx + X, cy - H, cz + Z, cx + X, cy + H, cz + Z, cx - X, cy + H, cz - Z); this.u.push(...(vertical ? [u1, v0, u1, v1, u0, v1, u0, v0] : [u0, v0, u1, v0, u1, v1, u0, v1])); const f = Math.random(); this.f.push(f, f, f, f); this.i.push(k, k + 1, k + 2, k, k + 2, k + 3); }
  mesh() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2)); g.setAttribute('aF', new THREE.Float32BufferAttribute(this.f, 1)); g.setIndex(this.i); const m = new THREE.Mesh(g, signMat); m.matrixAutoUpdate = false; inProbe(m); scene.add(m); return m; } }
// Giant screens: six invented adverts that wipe from one to the next, drawn as real LED pixels up close
const ADS = [
  { bg: ['#12002e', '#ff2f7e'], t: 'VOLTA', s: 'ENERGY THAT BITES', c: '#ffe14a' }, { bg: ['#001b33', '#00c2ff'], t: 'ORBIT 9', s: 'THE PHONE THAT LISTENS BACK', c: '#ffffff' }, { bg: ['#2b0500', '#ff5a1f'], t: 'EMBER GTR', s: 'BORN AFTER DARK', c: '#ffd9a0' },
  { bg: ['#04140c', '#1fd07a'], t: 'HALCYON', s: 'SLEEP LIKE THE CITY DOESN’T', c: '#e8fff2' }, { bg: ['#0b0b10', '#8a7dff'], t: 'NOCTURNE', s: 'A NEW FRAGRANCE', c: '#ffffff' }, { bg: ['#1a0f00', '#ffb52e'], t: 'CRASH JUNCTION', s: 'EVERY NIGHT · ONE HIT', c: '#1a0f00' },
];
const adTex = canvasTex(1536, 1024, (g, w, h) => ADS.forEach((A, i) => {
  const W = 768, H = 341, x = (i % 2) * W, y = Math.floor(i / 2) * H; g.save(); g.beginPath(); g.rect(x, y, W, H); g.clip(); g.translate(x, y); const gr = g.createLinearGradient(0, H, W, 0); gr.addColorStop(0, A.bg[0]); gr.addColorStop(1, A.bg[1]); g.fillStyle = gr; g.fillRect(0, 0, W, H);
  const r = rng(i * 91 + 7); g.globalAlpha = 0.2; for (let k = 0; k < 22; k++) { g.fillStyle = k % 2 ? A.bg[1] : '#fff'; g.beginPath(); if (i % 3 === 0) { const px = r() * W; g.moveTo(px, 0); g.lineTo(px + 60 * r(), 0); g.lineTo(px - 170, H); g.lineTo(px - 230 * r() - 60, H); } else if (i % 3 === 1) g.arc(W * 0.8, H * 0.5, 20 + k * 19, 0, 7); else g.rect(r() * W, r() * H, 20 + r() * 150, 4 + r() * 12); if (i % 3 === 1) { g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); } else g.fill(); }
  g.globalAlpha = 1; g.fillStyle = A.c; g.textBaseline = 'middle'; g.textAlign = 'left'; g.font = '900 132px Impact, "Arial Narrow", sans-serif'; const s = Math.min(1, (W - 90) / g.measureText(A.t).width); g.save(); g.translate(44, H * 0.43); g.scale(s, s); g.fillText(A.t, 0, 0); g.restore(); g.font = '600 30px "Helvetica Neue", Arial, sans-serif'; g.fillText(A.s, 48, H * 0.76); g.restore();
}));
adTex.anisotropy = 16;
const screenMat = new THREE.MeshBasicMaterial({ map: adTex, color: '#ffffff' });
screenMat.onBeforeCompile = (sh) => {
  sh.uniforms.uCityK = CITYU.uCityK;
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n attribute vec3 aS; varying vec3 vS;').replace('#include <uv_vertex>', '#include <uv_vertex>\n vS = aS;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n varying vec3 vS; uniform float uWT, uCityK; vec3 adv(sampler2D t, vec2 u, float i){ i = mod(i, 6.0); return textureGrad(t, (vec2(mod(i, 2.0), 2.0 - floor(i / 2.0)) + clamp(u, 0.004, 0.996)) * vec2(0.5, 0.33333), dFdx(u) * vec2(0.5, 0.333), dFdy(u) * vec2(0.5, 0.333)).rgb; }')
    .replace('#include <map_fragment>', `{ vec2 u = vMapUv; float T = uWT / 7.0 + vS.z, i = floor(T), f = fract(T), wp = smoothstep(0.0, 0.07, f), tear = step(0.985, fract(sin(floor(uWT * 9.0) + vS.z * 7.0) * 4375.5)) * step(0.4, fract(u.y * 7.0 + uWT)) * 0.03;
      vec2 z = (u - 0.5) * (1.0 - 0.06 * f) + 0.5; z.x += tear; vec3 a = adv(map, z, i - 1.0), b = adv(map, z, i); vec3 c = mix(a, b, step(u.x + 0.12 * sin(u.y * 9.0), wp * 1.3 - 0.15)); c += 0.14 * smoothstep(0.03, 0.0, abs(fract(u.x * 0.7 - uWT * 0.21) - u.y * 0.3)) * c;
      vec2 px = u * vS.xy * 9.0, pf = abs(fract(px) - 0.5); float fw = max(fwidth(px.x), fwidth(px.y)), led = mix(smoothstep(0.5, 0.22, length(pf)) * 1.75, 1.0, smoothstep(0.12, 0.34, fw)); diffuseColor.rgb = pow(c, vec3(1.15)) * led * 3.1 * uCityK; }`);
};
screenMat.customProgramCacheKey = () => 'screen';
const screens = [];
function addScreen(x, y, z, yaw, w, h, phase) {
  const g = new THREE.PlaneGeometry(w, h); g.setAttribute('aS', new THREE.Float32BufferAttribute(new Array(4).fill([w, h, phase]).flat(), 3)); const m = new THREE.Mesh(g, screenMat); m.position.set(x, y, z); m.rotation.y = yaw; inProbe(m); scene.add(m);
  const fr = new THREE.Mesh(new THREE.BoxGeometry(w + 0.8, h + 0.8, 0.7), new THREE.MeshStandardMaterial({ color: '#101114', metalness: 0.7, roughness: 0.4 })); fr.position.set(x - Math.sin(yaw) * 0.38, y, z - Math.cos(yaw) * 0.38); fr.rotation.y = yaw; scene.add(fr);
  const nx = Math.sin(yaw), nz = Math.cos(yaw), k = Math.sqrt(w * h);
  const l = [-0.25, 0.25].map((o) => addStaticLight({ x: x + nx * 3 + nz * w * o, y: y - h * 0.2, z: z + nz * 3 - nx * w * o, r: 1, g: 1, b: 1, rad: 14 + k * 1.9, size: k * 0.3, dx: nx * 0.8, dy: -0.6, dz: nz * 0.8, co: -0.2, ci: 0.6, vol: 0.12, pri: 0.35 }));
  screens.push({ l, phase, k: k * k * 1.3 });
}
const AD_COL = ADS.map((A) => new THREE.Color(A.bg[1]).lerp(new THREE.Color(A.bg[0]), 0.3).lerp(new THREE.Color(A.c), 0.18));

/* ------------------------------------------------------------------ laying out the blocks */
const lots = []; // footprints already taken: [x0, z0, x1, z1]
const free = (x0, z0, x1, z1, gap = 0) => !lots.some((l) => x0 < l[2] + gap && x1 > l[0] - gap && z0 < l[3] + gap && z1 > l[1] - gap);
function clearOfRoads(x0, z0, x1, z1, sb) {
  if (z0 < sb && z1 > -sb) return false;
  for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) if (i === 0 || j === 0 || i === 6 || j === 6) { const x = x0 + (x1 - x0) * i / 6, z = z0 + (z1 - z0) * j / 6; if (routeDist(x, z) < sb) return false; }
  if (x0 < 0 && x1 > 0 && z1 > ROUTE_S2Z) return false;
  return !(z0 < RAIL_Z + 7.5 && z1 > RAIL_Z - 7.5);
}
const MASONRY = [[0.20, 0.085, 0.06], [0.16, 0.11, 0.085], [0.24, 0.2, 0.16], [0.13, 0.12, 0.12], [0.26, 0.23, 0.2], [0.12, 0.065, 0.055]], CONCRETE = [[0.2, 0.2, 0.2], [0.14, 0.15, 0.17], [0.24, 0.23, 0.21]], GLOWCOL = [[0.2, 0.75, 1], [1, 0.25, 0.5], [1, 0.62, 0.25], [0.55, 0.35, 1], [0.35, 1, 0.75], [1, 1, 1]];
const beacons = [];
function building(M, r, cx, cz, w, d, H, near, signs) {
  const gx = [cx - w / 2, cx + w / 2], gz = [cz - d / 2, cz + d / 2], hs = [groundY(gx[0], gz[0]), groundY(gx[1], gz[1]), groundY(gx[0], gz[1]), groundY(gx[1], gz[0])], lo = Math.min(...hs), hi = Math.max(...hs), flat = hi - lo < 0.2;
  const y0 = lo - 0.2, kind = H > 60 ? (r() < 0.62 ? 2 : 1) : r() < 0.5 ? 0 : r() < 0.55 ? 3 : r() < 0.5 ? 1 : 2, seed = Math.floor(r() * 900) / 100 + 0.137;
  const col = kind === 0 || kind === 3 ? MASONRY[Math.floor(r() * MASONRY.length)] : CONCRETE[Math.floor(r() * CONCRETE.length)], fh = kind === 0 ? 3.5 : kind === 3 ? 3.2 : 3.9, cw = kind === 0 ? 2.1 + r() * 0.8 : kind === 3 ? 3.2 : kind === 1 ? 6 : 1.7 + r() * 0.7, A = [seed, kind, cw, fh];
  const gf = near ? hi + 5.2 : hi + 1, dark = col.map((c) => c * 0.45);
  // street level: shops where the ground is level, a stone base on the hill
  if (near) {
    M.box(cx, cz, w, d, y0, gf, flat ? [seed, 11, 5 + r() * 3, 0.78] : [0, 9, 0.35, 0], flat ? dark : col.map((c) => c * 0.6), undefined, 0);
    M.trim(cx, gf - 0.55, cz, w + 0.5, 0.9, d + 0.5, dark, 0.35, 0.3); M.trim(cx, gf + 0.12, cz, w + 0.8, 0.25, d + 0.8, col, 0.5);
    if (r() < 0.6) M.glow(cx, gf - 1.06, cz, w + 0.45, 0.07, d + 0.45, GLOWCOL[Math.floor(r() * GLOWCOL.length)], 5);
  } else M.box(cx, cz, w, d, y0, gf, [0, 9, 0.6, 0], dark);
  let y = gf, W = w, D = d, ox = 0, oz = 0; const tiers = H > 45 ? 2 + (r() < 0.5 ? 1 : 0) : H > 26 && r() < 0.5 ? 2 : 1; const glowC = GLOWCOL[Math.floor(r() * GLOWCOL.length)], lit = r() < (H > 45 ? 0.6 : 0.18);
  for (let t = 0; t < tiers; t++) {
    const top = t === tiers - 1 ? lo + H : gf + (H - (gf - lo)) * ((t + 1) / tiers) * (0.6 + r() * 0.35), n = Math.max(1, Math.round((top - y) / fh)), y1 = y + n * fh;
    M.box(cx + ox, cz + oz, W, D, y, y1, A, col); M.trim(cx + ox, y1 + 0.35, cz + oz, W + (kind === 0 ? 1.1 : 0.2), 0.75, D + (kind === 0 ? 1.1 : 0.2), kind === 2 ? [0.03, 0.03, 0.035] : col, 0.5);
    if (kind === 0 && near) { for (let k = 4; k < n; k += 5) M.trim(cx + ox, y + k * fh, cz + oz, W + 0.35, 0.28, D + 0.35, col, 0.55); }
    if ((kind === 1 || kind === 2) && r() < 0.45) { const fins = Math.round(W / 6); for (let k = 0; k <= fins; k++) for (const s of [-1, 1]) M.trim(cx + ox - W / 2 + W * k / fins, (y + y1) / 2, cz + oz + s * (D / 2 + 0.18), 0.28, y1 - y, 0.36, [0.05, 0.052, 0.06], 0.35, 0.8); }
    if (lit) M.glow(cx + ox, y1 + 0.78, cz + oz, W + 0.3, 0.14, D + 0.3, glowC, 7);
    y = y1 + 0.7; if (t < tiers - 1) { const k = 0.66 + r() * 0.2; ox += (r() - 0.5) * W * (1 - k) * 0.6; oz += (r() - 0.5) * D * (1 - k) * 0.6; W *= k; D *= k; }
  }
  const X = cx + ox, Z = cz + oz; // rooftops: plant, water tanks, masts
  for (let k = 0; k < 2 + r() * 3; k++) M.trim(X + (r() - 0.5) * W * 0.6, y + 0.7, Z + (r() - 0.5) * D * 0.6, 1.6 + r() * 3, 1.4 + r() * 1.6, 1.6 + r() * 3, [0.12, 0.125, 0.13], 0.5, 0.4);
  if (H < 40 && r() < 0.35) { const tx = X + (r() - 0.5) * W * 0.4, tz = Z + (r() - 0.5) * D * 0.4; for (const a of [-1, 1]) for (const b of [-1, 1]) M.trim(tx + a * 1.1, y + 1.3, tz + b * 1.1, 0.14, 2.7, 0.14, [0.06, 0.06, 0.06], 0.6, 0.6); M.trim(tx, y + 4.3, tz, 3, 3.4, 3, [0.11, 0.07, 0.045], 0.7); }
  if (H > 60) { const mh = 8 + r() * 22; M.trim(X, y + mh / 2, Z, 0.4, mh, 0.4, [0.1, 0.1, 0.1], 0.4, 0.8); M.glow(X, y + mh + 0.4, Z, 0.7, 0.7, 0.7, [1, 0.05, 0.03], 26, 2.2, r()); beacons.push([X, y + mh, Z]); }
  // signs on the faces that look onto a street
  if (near && signs) for (const [nx, nz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
    const fx = cx + nx * w / 2, fz = cz + nz * d / 2, face = nx ? d : w; let toRoad = Math.min(Math.abs(fz + nz * 10) < Math.abs(fz) && Math.abs(fz) < 40 ? Math.abs(fz) : 1e9, routeDist(fx + nx * 8, fz + nz * 8) < routeDist(fx, fz) ? routeDist(fx, fz) : 1e9); if (toRoad > 27) continue;
    const tx = nz, tz = -nx, gy = groundY(fx, fz);
    if (flat) { const n = Math.max(1, Math.floor(face / 9)); for (let k = 0; k < n; k++) { if (r() < 0.25) continue; const o = (k + 0.5) / n * face - face / 2, idx = Math.floor(r() * SIGNS.length), sw = Math.min(6.4, face / n * 0.8); signs.add(fx + tx * o + nx * 0.42, gf - 0.5, fz + tz * o + nz * 0.42, tx, tz, sw, sw / 4 * 0.95, idx); const c = new THREE.Color(SIGNS[idx][1]); addStaticLight({ x: fx + tx * o + nx * 1.6, y: gf - 0.9, z: fz + tz * o + nz * 1.6, r: c.r * 20 + 5, g: c.g * 20 + 4, b: c.b * 20 + 3, rad: 13, size: 1.3, vol: 0.12 }); }
      if (r() < 0.5) { const aw = [[0.25, 0.02, 0.03], [0.02, 0.1, 0.07], [0.03, 0.05, 0.16], [0.3, 0.2, 0.05]][Math.floor(r() * 4)], o = (r() - 0.5) * face * 0.5; M.trim(fx + tx * o + nx * 0.85, gf - 1.75, fz + tz * o + nz * 0.85, nx ? 1.5 : 5, 0.16, nx ? 5 : 1.5, aw, 0.7); } }
    if (r() < 0.62 && H > 14) { // a blade sign hanging out over the pavement
      const idx = Math.floor(r() * SIGNS.length), sh = 7 + r() * 3, sw = sh / 4, o = (r() < 0.5 ? -1 : 1) * face * (0.28 + r() * 0.15), sy = Math.max(gf, gy + 5) + 1.2 + sh / 2, px = fx + tx * o + nx * (sw / 2 + 0.5), pz = fz + tz * o + nz * (sw / 2 + 0.5); M.trim(px, sy, pz, nx ? sw + 0.2 : 0.22, sh + 0.2, nz ? sw + 0.2 : 0.22, [0.03, 0.03, 0.035], 0.4, 0.6);
      for (const s of [-1, 1]) signs.add(px + tx * s * 0.14, sy, pz + tz * s * 0.14, -nx * s, -nz * s, sw, sh, idx, true); const c = new THREE.Color(SIGNS[idx][1]); addStaticLight({ x: px, y: sy, z: pz, r: c.r * 75 + 6, g: c.g * 75 + 6, b: c.b * 75 + 6, rad: 21, size: 2, vol: 0.2, pri: 0.15 });
    }
  }
  // fire escapes on older blocks
  if (near && kind === 0 && r() < 0.7) for (const [nx, nz] of [[0, 1], [1, 0], [-1, 0], [0, -1]]) { const fx = cx + nx * (w / 2 + 0.6), fz = cz + nz * (d / 2 + 0.6); if (Math.min(Math.abs(fz), routeDist(fx, fz)) > 26) continue; const o = (r() - 0.5) * (nx ? d : w) * 0.4, ex = fx + (nz ? o : 0), ez = fz + (nx ? o : 0); for (let k = 0; k < Math.min(6, (H - 8) / fh); k++) { const yy = gf + 0.5 + k * fh; M.trim(ex, yy, ez, nx ? 1.1 : 3.4, 0.07, nx ? 3.4 : 1.1, [0.03, 0.03, 0.03], 0.5, 0.6); M.trim(ex + nx * 0.52, yy + 0.95, ez + nz * 0.52, nx ? 0.05 : 3.4, 0.05, nx ? 3.4 : 0.05, [0.03, 0.03, 0.03], 0.5, 0.6); M.trim(ex + nx * 0.52, yy + 0.5, ez + nz * 0.52, nx ? 0.04 : 3.4, 0.04, nx ? 3.4 : 0.04, [0.03, 0.03, 0.03], 0.5, 0.6); } }
}
const lampPosts = [];
{
  const r = rng(20260), signs = new SignMass(), chunks = new Map(), chunk = (x, z) => { const k = Math.floor((x + 1000) / 130) + ',' + Math.floor((z + 1000) / 130); if (!chunks.has(k)) chunks.set(k, new Mass()); return chunks.get(k); };
  const put = (cx, cz, w, d, H, near) => { lots.push([cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2]); building(chunk(cx, cz), r, cx, cz, w, d, H, near, signs);
    if (Math.abs(cx) < 110 && cz > -130 && cz < 130) { const h = 12, gy = groundY(cx, cz); addStatic(new CANNON.Box(new CANNON.Vec3(w / 2, h, d / 2)), new THREE.Vector3(cx, gy + h - 2, cz), null, M_WALL, false); } };
  const tryLot = (cx, cz, w, d, H, near, sb) => { if (!free(cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2, 0.02) || !clearOfRoads(cx - w / 2, cz - d / 2, cx + w / 2, cz + d / 2, sb)) return false; put(cx, cz, w, d, H, near); return true; };
  // the tower that straddles the avenue where you leave the tunnel, and the block that closes the view at the bend
  { const M = chunk(-360, ROUTE_Z); const cx = -361, w = 118, A = [3.31, 1, 6, 3.9]; M.box(cx, ROUTE_Z, w, 74, HILL_H + TUNNEL.h + 1.6, HILL_H + TUNNEL.h + 1.6 + 3.9 * 13, A, CONCRETE[1]); M.trim(cx, HILL_H + TUNNEL.h + 0.9, ROUTE_Z, w + 1.4, 1.5, 75.4, [0.1, 0.1, 0.11], 0.5); for (const s of [-1, 1]) M.glow(cx + s * (w / 2 + 0.85), HILL_H + TUNNEL.h + 0.12, ROUTE_Z, 0.16, 0.16, 75.6, [1, 0.55, 0.2], 8);
    for (const s of [-1, 1]) M.box(cx, ROUTE_Z + s * (TUNNEL.w + 12.7), w, 25, HILL_H - 0.5, HILL_H + TUNNEL.h + 0.4, [0, 9, 0.5, 0], [0.11, 0.11, 0.12]); lots.push([cx - w / 2 - 3, ROUTE_Z - 38, cx + w / 2 + 3, ROUTE_Z + 38]); }
  put(48, -372, 56, 66, 74, true); addScreen(19.4, HILL_H + 17, -352, -Math.PI / 2, 26, 15, 0.0);
  // first row: both sides of every street, packed tight
  const row = (pt, L0, L1, side, sb) => { let s = L0; while (s < L1) { const w = 15 + r() * 15, d = 18 + r() * 12, p = pt(s + w / 2, side * (sb + d / 2 + r() * 0.8)), ew = Math.abs(p.dx) > 0.5, H = r() < 0.2 ? 50 + r() * 45 : 16 + r() * 26; let ok = false; for (const k of [1, 0.75, 0.55]) if (tryLot(p.x, p.z, (ew ? w : d) * (ew ? k : 1), (ew ? d : w) * (ew ? 1 : k), H, true, sb - 0.4)) { ok = true; break; } s += ok ? w + (r() < 0.12 ? 5 : 0.4) : 4; } };
  const street = (x0, z0, dx, dz) => (s, lat) => ({ x: x0 + dx * s - dz * lat, z: z0 + dz * s + dx * lat, dx, dz });
  // four corners of the junction first, so the busiest view is composed: two towers with screens, a theatre and a hotel
  for (const [x, z, w, d, H] of [[-34, -36, 29, 26, 62], [35, -34.5, 31, 27, 34], [-35, 36, 31, 30, 40], [37, 38, 35, 34, 88]]) put(x, z, w, d, H, true);
  addScreen(19.4, 15.5, -34, -Math.PI / 2, 20, 11, 1.2); addScreen(-19.4, 17.5, 37, Math.PI / 2, 22, 12.5, 2.7); addScreen(38, 21, 20.9, Math.PI, 27, 15, 3.9); addScreen(-34, 15, -22.9, 0, 22, 11, 5.1); addScreen(19.3, 24, 40, -Math.PI / 2, 16, 22, 0.7);
  for (const sd of [-1, 1]) { row(street(52, 0, 1, 0), 0, 330, sd, 18.4); row(street(-52, 0, -1, 0), 0, 330, sd, 18.4); row(street(0, 55, 0, 1), 0, 330, sd, 18.4); row(routePt, RS_A - 225, RS_J - 52, sd, 17); }
  // behind them: the bulk of the city, rising away from the street
  for (let i = 0; i < 900; i++) { const a = r() * 6.283, q = 40 + Math.pow(r(), 0.7) * 330, x = Math.cos(a) * q * 1.15 - 40, z = Math.sin(a) * q * 1.15 - 110, w = 20 + r() * 20, d = 20 + r() * 20; tryLot(x, z, w, d, 34 + r() * r() * 150, false, 30); }
  for (let i = 0; i < 260; i++) { const a = r() * 6.283, q = 420 + r() * 480, x = Math.cos(a) * q - 60, z = Math.sin(a) * q - 120, w = 28 + r() * 34, d = 28 + r() * 34; tryLot(x, z, w, d, 50 + Math.pow(r(), 2.2) * 260, false, 24); }
  for (const M of chunks.values()) M.mesh(false);
  signs.mesh();

  /* ---------------- tunnel, parapets, lamps, the elevated railway */
  const T = new Mass(), S = new Mass(), ty = HILL_H;
  for (const s of [-1, 1]) { const z = ROUTE_Z + s * TUNNEL.w, L = TUNNEL.x1 - TUNNEL.x0; if (s > 0) T.quad([TUNNEL.x1, ty, z], [TUNNEL.x0, ty, z], [TUNNEL.x0, ty + TUNNEL.h, z], [TUNNEL.x1, ty + TUNNEL.h, z], [0, 0, -1], [0, 0, L, 0, L, TUNNEL.h, 0, TUNNEL.h], [1, 12, 0, 0], [0.42, 0.4, 0.34]); else T.quad([TUNNEL.x0, ty, z], [TUNNEL.x1, ty, z], [TUNNEL.x1, ty + TUNNEL.h, z], [TUNNEL.x0, ty + TUNNEL.h, z], [0, 0, 1], [0, 0, L, 0, L, TUNNEL.h, 0, TUNNEL.h], [1, 12, 0, 0], [0.42, 0.4, 0.34]); T.trim((TUNNEL.x0 + TUNNEL.x1) / 2, ty + 1.45, z - s * 0.06, L, 0.22, 0.1, [0.32, 0.05, 0.03], 0.35); T.trim((TUNNEL.x0 + TUNNEL.x1) / 2, ty + 5.2, z - s * 0.3, L, 0.34, 0.5, [0.05, 0.05, 0.055], 0.4, 0.7); }
  T.quad([TUNNEL.x0, ty + TUNNEL.h, ROUTE_Z - TUNNEL.w], [TUNNEL.x1, ty + TUNNEL.h, ROUTE_Z - TUNNEL.w], [TUNNEL.x1, ty + TUNNEL.h, ROUTE_Z + TUNNEL.w], [TUNNEL.x0, ty + TUNNEL.h, ROUTE_Z + TUNNEL.w], [0, -1, 0], [0, 0, 1, 0, 1, 1, 0, 1], [0, 9, 0.6, 0], [0.16, 0.15, 0.14]);
  for (let x = TUNNEL.x0 + 4, i = 0; x < TUNNEL.x1 - 2; x += 9, i++) { T.trim(x + 4.5, ty + TUNNEL.h - 0.25, ROUTE_Z, 0.5, 0.5, TUNNEL.w * 2, [0.07, 0.07, 0.075], 0.6); for (const s of [-1, 1]) { T.glow(x, ty + TUNNEL.h - 0.14, ROUTE_Z + s * 4.6, 3.4, 0.12, 0.34, [1, 0.62, 0.26], 11); addStaticLight({ x, y: ty + TUNNEL.h - 0.3, z: ROUTE_Z + s * 4.6, r: 118, g: 68, b: 25, rad: 18, size: 1.6, dx: 0, dy: -1, dz: 0, co: 0.02, ci: 0.6, vol: 0.12 }); } if (i % 4 === 0) for (const s of [-1, 1]) T.glow(x, ty + 2.6, ROUTE_Z + s * (TUNNEL.w - 0.06), 0.9, 0.42, 0.08, [0.1, 1, 0.45], 5); }
  // portal: hazard chevrons and a clearance bar over the way out
  { const x = TUNNEL.x1 + 1.2, y = ty + TUNNEL.h - 0.25; T.trim(x, y, ROUTE_Z, 0.5, 0.7, TUNNEL.w * 2 + 1, [0.05, 0.05, 0.05], 0.4, 0.5); for (let k = -11; k < 11; k += 1.6) T.glow(x, y, ROUTE_Z + k + 0.4, 0.56, 0.36, 0.7, [1, 0.62, 0.05], 5); }
  // parapet along the avenue: concrete, a steel rail, and amber markers that flick past
  for (let s = RS_A - (640 - ROUTE_R - (TUNNEL.x1 + 640)) + 2, k = 0; s < RS_J - 46; s += 3, k++) for (const sd of [-1, 1]) {
    const a = routePt(s, sd * 10.3), b = routePt(s + 3.02, sd * 10.3), y0 = groundY(a.x, a.z), y1 = groundY(b.x, b.z), nx = -a.dz * -sd, nz = a.dx * -sd, w = 0.16, col = [0.23, 0.225, 0.22];
    const wall = (oa, ob, h0, h1, n, C, A) => { const A0 = [a.x + nx * oa, y0 + h0, a.z + nz * oa], B0 = [b.x + nx * oa, y1 + h0, b.z + nz * oa], B1 = [b.x + nx * ob, y1 + h1, b.z + nz * ob], A1 = [a.x + nx * ob, y0 + h1, a.z + nz * ob]; S.quad(...(sd > 0 ? [B0, A0, A1, B1] : [A0, B0, B1, A1]), n, [0, 0, 3, 0, 3, h1 - h0, 0, h1 - h0], A, C); };
    wall(w * 1.7, w, 0, 0.32, [nx, 0.2, nz], col, [0, 9, 0.5, 0]); wall(w, w * 0.8, 0.32, 0.78, [nx, 0, nz], col, [0, 9, 0.5, 0]); { const n = [0, 1, 0], P = [[a, y0, 1], [b, y1, 1], [b, y1, -1], [a, y0, -1]].map(([q, y, e]) => [q.x + nx * w * 0.8 * e, y + 0.78, q.z + nz * w * 0.8 * e]); S.quad(...(sd > 0 ? [P[1], P[0], P[3], P[2]] : P), n, [0, 0, 1, 0, 1, 1, 0, 1], [0, 9, 0.5, 0], col); }
    wall(0.05, 0.05, 1.0, 1.1, [nx, 0, nz], [0.35, 0.36, 0.38], [0, 9, 0.25, 0.9]); if (k % 2 === 0) { S.trim(a.x, y0 + 0.9, a.z, 0.07, 0.3, 0.07, [0.3, 0.3, 0.32], 0.3, 0.9); S.glow(a.x + nx * 0.17, y0 + 0.6, a.z + nz * 0.17, 0.13, 0.13, 0.13, sd > 0 ? [1, 0.5, 0.06] : [1, 0.12, 0.05], 9); }
  }
  // elevated railway crossing the hill
  { const R = new Mass(), X = 420; R.trim(0, RAIL_Y - 0.5, RAIL_Z, X * 2, 1.0, 5.4, [0.055, 0.06, 0.065], 0.45, 0.7); for (const s of [-1, 1]) { R.trim(0, RAIL_Y + 0.55, RAIL_Z + s * 2.75, X * 2, 1.15, 0.16, [0.05, 0.055, 0.06], 0.45, 0.7); R.trim(0, RAIL_Y - 1.3, RAIL_Z + s * 2.1, X * 2, 0.7, 0.35, [0.05, 0.055, 0.06], 0.45, 0.7); }
    for (let x = 13.6; x < X; x += 24) for (const s of [-1, 1]) { const gy = groundY(s * x, RAIL_Z); for (const q of [-1, 1]) R.trim(s * x, (gy + RAIL_Y - 1) / 2, RAIL_Z + q * 1.9, 0.6, RAIL_Y - 1 - gy, 0.6, [0.05, 0.055, 0.06], 0.45, 0.7); R.trim(s * x, RAIL_Y - 1.9, RAIL_Z, 0.8, 0.7, 5.4, [0.05, 0.055, 0.06], 0.45, 0.7); }
    for (let x = -X + 10; x < X; x += 15) R.glow(x, RAIL_Y + 0.9, RAIL_Z - 2.66, 0.5, 0.1, 0.05, [0.5, 0.75, 1], 8); R.mesh(true); }
  // overhead gantry: the junction is ahead
  { const z = -226, G = S, y = HILL_H; for (const s of [-1, 1]) G.trim(s * 10.9, y + 3.6, z, 0.4, 7.2, 0.4, [0.16, 0.165, 0.17], 0.35, 0.8); G.trim(0, y + 7, z, 22.2, 0.35, 0.5, [0.16, 0.165, 0.17], 0.35, 0.8); G.trim(0, y + 6.2, z, 22.2, 0.2, 0.3, [0.16, 0.165, 0.17], 0.35, 0.8);
    const tex = canvasTex(1024, 320, (g, w, h) => { g.fillStyle = '#07573a'; g.fillRect(0, 0, w, h); g.strokeStyle = '#e9f5ee'; g.lineWidth = 9; g.strokeRect(16, 16, w - 32, h - 32); g.fillStyle = '#eef8f2'; g.font = '700 104px "Helvetica Neue", Arial, sans-serif'; g.textBaseline = 'middle'; g.fillText('Downtown', 60, 108); g.font = '700 78px "Helvetica Neue", Arial, sans-serif'; g.fillText('Junction 1', 60, 222); g.textAlign = 'right'; g.fillText('200 yd', w - 60, 222); });
    const sg = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 2.7), new THREE.MeshStandardMaterial({ map: tex, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.55, roughness: 0.4 })); sg.position.set(-4.7, y + 7.1, z - 0.32); sg.rotation.y = Math.PI; inProbe(sg); scene.add(sg); G.glow(-4.7, y + 5.5, z - 0.9, 8, 0.07, 0.12, [1, 0.93, 0.8], 8); }
  T.mesh(false); S.mesh(true);

  /* ---------------- street lamps: solid, breakable, and each one a real light */
  const spots = []; const lampAt = (p, lat) => spots.push([p.x, p.z, p.dx, p.dz, lat]);
  for (let s = RS_A - (640 - ROUTE_R - (TUNNEL.x1 + 640)) + 14, k = 0; s < RS_J - 20; s += 21, k++) { const sd = k % 2 ? 1 : -1; lampAt(routePt(s, sd * 11.2), sd); }
  for (const dir of [-1, 1]) for (let a = 21, k = 0; a < 330; a += 22, k++) { const sd = k % 2 ? 1 : -1; spots.push([dir * a, sd * 11.2, 1, 0, sd]); if (dir > 0) spots.push([-sd * 11.2, a, 0, 1, sd]); }
  const geos = [], tint = (g, e) => { const n = g.attributes.position.count; g.setAttribute('aE', new THREE.Float32BufferAttribute(new Float32Array(n).fill(e), 1)); g.deleteAttribute('uv'); const q = g.index ? g.toNonIndexed() : g; geos.push(q); };
  const cy = (r0, r1, h, x, y, z, rz = 0) => { const g = new THREE.CylinderGeometry(r0, r1, h, 10); g.rotateZ(rz); g.translate(x, y, z); return g; };
  tint(cy(0.07, 0.12, 8.2, 0, 4.1, 0), 0); tint(cy(0.17, 0.22, 0.9, 0, 0.45, 0), 0); tint(cy(0.045, 0.06, 2.6, 1.25, 8.35, 0, Math.PI / 2 - 0.12), 0); { const g = new THREE.BoxGeometry(1.0, 0.1, 0.34); g.translate(2.55, 8.52, 0); tint(g, 0); const e = new THREE.BoxGeometry(0.8, 0.03, 0.26); e.translate(2.55, 8.45, 0); tint(e, 1); }
  const lampGeo = BGU.mergeGeometries(geos); SHARED_LATER.push(lampGeo);
  const mk = (k) => { const m = new THREE.MeshStandardMaterial({ color: '#22252a', metalness: 0.75, roughness: 0.4 }); m.onBeforeCompile = (sh) => { sh.uniforms.uLampC = CITYL.uLampC; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n attribute float aE; varying float vE;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vE = aE;'); sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n varying float vE; uniform vec3 uLampC;').replace('#include <emissivemap_fragment>', `totalEmissiveRadiance += uLampC * vE * ${k.toFixed(1)};`); }; m.customProgramCacheKey = () => 'lamp' + k; return m; };
  const lampMat = mk(34), lampDead = mk(0), im = new THREE.InstancedMesh(lampGeo, lampMat, spots.length), d = new THREE.Object3D(); im.castShadow = true; im.receiveShadow = true;
  spots.forEach(([x, z, dx, dz, sd], i) => {
    const y = groundY(x, z) + 0.1, ix = dz * sd, iz = -dx * sd; d.position.set(x, y, z); d.rotation.set(0, Math.atan2(-iz, ix), 0); d.updateMatrix(); im.setMatrixAt(i, d.matrix); // arm points in over the road
    const l = addStaticLight({ x: x + ix * 2.55, y: y + 8.3, z: z + iz * 2.55, r: 1, g: 1, b: 1, rad: 27, size: 0.7, dx: ix * 0.12, dy: -0.99, dz: iz * 0.12, co: 0.12, ci: 0.82, vol: 0.26, pri: 0.1 }); l.lamp = i;
    const c = { x, z, r: 0.24, h: 8.4, s: 1, geo: lampGeo, mat: lampDead, im, i, m0: d.matrix.clone(), name: 'Street lamp', light: l, spark: 1 }; CACTI.push(c); lampPosts.push(c);
  });
  inProbe(im); im.frustumCulled = false; scene.add(im);

  /* ---------------- hydrants, bins, meters, bollards: all of it can be ploughed through */
  const small = (name, geo, mat, list, r, h, mass) => { const q = new THREE.InstancedMesh(geo, mat, list.length); q.castShadow = q.receiveShadow = true; SHARED_LATER.push(geo); list.forEach(([x, z, yaw], i) => { d.position.set(x, groundY(x, z) + 0.12, z); d.rotation.set(0, yaw, 0); d.updateMatrix(); q.setMatrixAt(i, d.matrix); CACTI.push({ x, z, r, h, s: 1, geo, mat, im: q, i, m0: d.matrix.clone(), name, small: 1, water: name === 'Hydrant' ? 1 : 0, mass }); }); scene.add(q); };
  const merge = (l) => BGU.mergeGeometries(l.map((g) => { g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g; }));
  const hyd = merge([cy(0.13, 0.15, 0.62, 0, 0.31, 0), cy(0.19, 0.19, 0.06, 0, 0.03, 0), cy(0.17, 0.17, 0.05, 0, 0.6, 0), cy(0.04, 0.14, 0.14, 0, 0.7, 0), cy(0.07, 0.07, 0.44, 0, 0.42, 0, Math.PI / 2)]), bin = merge([cy(0.3, 0.26, 0.95, 0, 0.48, 0), cy(0.33, 0.33, 0.07, 0, 0.97, 0), cy(0.15, 0.3, 0.12, 0, 1.06, 0)]), met = merge([cy(0.035, 0.045, 1.15, 0, 0.57, 0), (() => { const g = new RoundedBoxGeometry(0.2, 0.34, 0.15, 2, 0.05); g.translate(0, 1.3, 0); return g; })()]), box = merge([(() => { const g = new RoundedBoxGeometry(0.62, 1.05, 0.5, 2, 0.05); g.translate(0, 0.62, 0); return g; })(), cy(0.05, 0.05, 0.12, 0.2, 0.06, 0), cy(0.05, 0.05, 0.12, -0.2, 0.06, 0)]);
  const H = [], B = [], P = [], N = []; const wr = rng(77);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { H.push([sx * 15.5, sz * 10.9, 0], [sx * 10.9, sz * 41, 0]); B.push([sx * 14.6, sz * 14.4, 0]); for (let k = 0; k < 11; k++) { const a = 24 + k * 6.2 + wr(); P.push([sx * a, sz * 10.7, 0]); if (sz > 0) P.push([sx * 10.7, a, Math.PI / 2]); if (k % 3 === 0) { (wr() < 0.5 ? B : N).push([sx * (a + 3), sz * 12.2, wr() * 0.3]); if (sz > 0) (wr() < 0.5 ? B : N).push([sx * 12.2, a + 3, 1.57]); } } }
  small('Hydrant', hyd, new THREE.MeshPhysicalMaterial({ color: '#b01512', roughness: 0.35, clearcoat: 0.8, clearcoatRoughness: 0.15 }), H, 0.24, 0.8); small('Bin', bin, new THREE.MeshStandardMaterial({ color: '#1f2a26', roughness: 0.4, metalness: 0.6 }), B, 0.36, 1.1); small('Parking meter', met, new THREE.MeshStandardMaterial({ color: '#6d737a', roughness: 0.3, metalness: 0.85 }), P, 0.14, 1.45); small('News box', box, new THREE.MeshPhysicalMaterial({ color: '#c8a012', roughness: 0.4, clearcoat: 0.6 }), N, 0.42, 1.1);
}

/* ------------------------------------------------------------------ traffic signals: black mast arms, deep-hooded lamps, their colour spilling onto the wet road */
const signalHeads = [], masts = [];
const blackPlate = new THREE.MeshStandardMaterial({ color: '#0d0e10', roughness: 0.45, metalness: 0.3, side: THREE.DoubleSide });
const LENS = { R: new THREE.Color('#ff1a08'), A: new THREE.Color('#ff9a08'), G: new THREE.Color('#10ff8c') };
function signalHead(x, y, z, yaw, group) {
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = yaw; scene.add(g);
  g.add(new THREE.Mesh(new RoundedBoxGeometry(0.78, 1.55, 0.05, 2, 0.05), blackPlate)); const body = new THREE.Mesh(new RoundedBoxGeometry(0.42, 1.24, 0.28, 3, 0.06), blackPlate); body.position.z = 0.12; g.add(body); const bulbs = {};
  [['R', 0.4], ['A', 0], ['G', -0.4]].forEach(([k, yy]) => { const mat = new THREE.MeshStandardMaterial({ color: '#0a0a0a', emissive: LENS[k], emissiveIntensity: 0.05, roughness: 0.15 }); const lens = new THREE.Mesh(new THREE.CircleGeometry(0.15, 24), mat); lens.position.set(0, yy, 0.265); g.add(lens); const v = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.26, 18, 1, true, -Math.PI / 2, Math.PI), blackPlate); v.rotation.x = Math.PI / 2; v.position.set(0, yy + 0.01, 0.37); g.add(v); bulbs[k] = mat; });
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; inProbe(o); } }); signalHeads.push({ g, group, bulbs, l: addStaticLight({ x: x + Math.sin(yaw) * 0.9, y, z: z + Math.cos(yaw) * 0.9, rad: 17, size: 0.6, dx: Math.sin(yaw) * 0.9, dy: -0.42, dz: Math.cos(yaw) * 0.9, co: 0.0, ci: 0.8, vol: 0.35, pri: 0.2 }) });
}
function setSignals(t) {
  for (const h of signalHeads) { const st = lightState(h.group, t); if (st === h.st) continue; h.st = st; for (const k of ['R', 'A', 'G']) h.bulbs[k].emissiveIntensity = k === st ? 26 : 0.05; const c = LENS[st]; h.l.r = c.r * 34; h.l.g = c.g * 34; h.l.b = c.b * 34; }
}
{
  const C9 = ROAD_HALF + 2.8;
  for (const [px, pz, dx, dz, yaw, grp] of [[C9, C9, 0, -1, -Math.PI / 2, 'EW'], [-C9, -C9, 0, 1, Math.PI / 2, 'EW'], [C9, -C9, -1, 0, 0, 'NS'], [-C9, C9, 1, 0, Math.PI, 'NS']]) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.2, 7.4, 16), metalGrey); pole.position.set(px, 3.7, pz); const base = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.4, 0.5, 12), metalGrey); base.position.set(px, 0.3, pz); const len = ROAD_HALF + 4.6, arm = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, len, 12), metalGrey); if (dz) arm.rotation.x = Math.PI / 2; else arm.rotation.z = Math.PI / 2; arm.position.set(px + dx * len / 2, 7.05, pz + dz * len / 2); for (const o of [pole, base, arm]) { o.castShadow = true; inProbe(o); scene.add(o); }
    signalHead(px + dx * (C9 - LANE), 6.3, pz + dz * (C9 - LANE), yaw, grp); signalHead(px + dx * 0.5, 3.6, pz + dz * 0.5, yaw, grp);
    masts.push({ x: px, z: pz, dx, dz, len, o: [pole, base, arm, signalHeads.at(-1).g, signalHeads.at(-2).g] }); addStatic(new CANNON.Cylinder(0.22, 0.22, 7.2, 10), new THREE.Vector3(px, 3.6, pz), null, M_WALL, false);
  }
}

/* ------------------------------------------------------------------ the city in motion: lamps by look, screens, the train, steam, the searchlight */
const LAMP_LOOK = [[1.0, 0.72, 0.46, 720], [1.0, 0.5, 0.17, 900], [0.72, 0.87, 1.0, 760]];
function cityLook(i) { const [r, g, b, k] = LAMP_LOOK[i]; CITYL.uLampC.value.setRGB(r, g, b); for (const l of staticLights) if (l.lamp !== undefined) { l.r = r * k; l.g = g * k; l.b = b * k; } }
const train = (() => {
  const g = new THREE.Group(), M = new THREE.MeshPhysicalMaterial({ color: '#8f979e', metalness: 0.8, roughness: 0.28, clearcoat: 0.5 }), W = new THREE.MeshBasicMaterial({ color: new THREE.Color(5.2, 4.6, 3.6) }), D = new THREE.MeshStandardMaterial({ color: '#101215', roughness: 0.4 });
  for (let c = 0; c < 5; c++) { const x = -c * 17.6, b = new THREE.Mesh(new RoundedBoxGeometry(17, 3.1, 2.7, 3, 0.35), M); b.position.set(x, 1.95, 0); g.add(b); for (let k = -3; k <= 3; k++) for (const s of [-1, 1]) { const w = new THREE.Mesh(new THREE.PlaneGeometry(k % 3 === 0 ? 1.1 : 1.75, k % 3 === 0 ? 1.9 : 1.05), W); w.position.set(x + k * 2.25, k % 3 === 0 ? 1.95 : 2.3, s * 1.365); if (s < 0) w.rotation.y = Math.PI; g.add(w); } const u = new THREE.Mesh(new THREE.BoxGeometry(16, 0.7, 2.2), D); u.position.set(x, 0.3, 0); g.add(u); }
  g.traverse((o) => { if (o.isMesh) inProbe(o); }); g.position.set(-500, RAIL_Y + 0.05, RAIL_Z); g.visible = false; scene.add(g); return { g, x: -500, wait: 6, dir: 1 };
})();
const VENTS = [[-3.4, -26], [3.6, 31], [44, 1.2], [-52, -2], [-3, -140], [4.5, -205], [-120, ROUTE_Z + 3], [78, 4], [-84, 5]]; let ventT = 0;
function updateCity(dt) {
  // screens throw the colour of whatever they're showing into the street
  for (const s of screens) { const T = WET.uWT.value / 7 + s.phase, i = Math.floor(T), f = Math.min(1, (T - i) / 0.07), a = AD_COL[((i - 1) % 6 + 6) % 6], b = AD_COL[(i % 6 + 6) % 6]; for (const l of s.l) { l.r = (a.r + (b.r - a.r) * f) * s.k; l.g = (a.g + (b.g - a.g) * f) * s.k; l.b = (a.b + (b.b - a.b) * f) * s.k; } }
  // a mast right in front of the crash camera steps out of shot
  for (const m of masts) { const cx = camera.position.x - m.x, cz = camera.position.z - m.z, t = THREE.MathUtils.clamp(cx * m.dx + cz * m.dz, 0, m.len), near = state !== 'ready' && player.crashed && Math.hypot(cx - m.dx * t, cz - m.dz * t) < 17; for (const o of m.o) o.visible = !near; }
  if (train.wait > 0) { train.wait -= dt; if (train.wait <= 0) { train.g.visible = true; train.dir = -train.dir; train.x = train.dir > 0 ? -420 : 420; train.g.rotation.y = train.dir > 0 ? 0 : Math.PI; } }
  else { train.x += train.dir * 19 * dt; train.g.position.x = train.x; if (Math.abs(train.x) > 505) { train.g.visible = false; train.wait = 14 + Math.random() * 14; } }
  if (train.g.visible) for (let c = 0; c < 5; c++) dynLight(train.x - train.dir * c * 17.6, RAIL_Y + 0.6, RAIL_Z, 60, 52, 40, 17, 2, 0.25, 0);
  ventT -= dt; if (ventT <= 0) { ventT = 0.16; for (const [x, z] of VENTS) { const q = (x - camera.position.x) ** 2 + (z - camera.position.z) ** 2; if (q > 100 * 100 || Math.random() < 0.35) continue; softPool.emit({ x: x + (Math.random() - 0.5) * 0.5, y: groundY(x, z) + 0.15, z: z + (Math.random() - 0.5) * 0.5, vx: (Math.random() - 0.5) * 0.4, vy: 1.3 + Math.random() * 0.8, vz: (Math.random() - 0.5) * 0.4, r: 0.75, gC: 0.78, b: 0.82, s0: 0.7, s1: 5 + Math.random() * 2.5, a: 0.2, life: 3.4 + Math.random() * 1.6, drag: 0.35, wind: 0.45, g: 0 }); } }
  for (let i = geysers.length - 1; i >= 0; i--) { const G = geysers[i]; G.t += dt; if (G.t > 26) { geysers.splice(i, 1); continue; } const k = Math.min(1, (26 - G.t) / 5); for (let n = 0; n < 3; n++) softPool.emit({ x: G.x + (Math.random() - 0.5) * 0.2, y: 0.3, z: G.z + (Math.random() - 0.5) * 0.2, vx: (Math.random() - 0.5) * 1.6, vy: (8.5 + Math.random() * 2.5) * k, vz: (Math.random() - 0.5) * 1.6, r: 0.8, gC: 0.88, b: 0.95, s0: 0.35, s1: 2.3, a: 0.34, life: 1.7, drag: 0.15, wind: 0.5, g: -9.5 }); }
}
const geysers = [];
// Headlights on the way in; after the crash the helicopter finds you and holds its light on the wreckage
const heli = { k: 0, a: 0, g: null };
heli.g = (() => { const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: '#0c1016', roughness: 0.35, metalness: 0.5 }), add = (geo, x, y, z, rx = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.x = rx; g.add(o); return o; }; add(new THREE.SphereGeometry(1.3, 18, 12).scale(1, 0.95, 1.7), 0, 0, 0); add(new THREE.CylinderGeometry(0.16, 0.36, 5, 10), 0, 0.35, -4.2, Math.PI / 2); add(new THREE.BoxGeometry(0.1, 1.5, 0.8), 0, 0.9, -6.6); for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.06, 0.06, 3.4, 8), s * 1.1, -1.6, 0, Math.PI / 2); const rot = new THREE.Mesh(new THREE.CircleGeometry(5.2, 40), new THREE.MeshBasicMaterial({ color: '#20242c', transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false })); rot.rotation.x = -Math.PI / 2; rot.position.y = 1.55; g.add(rot); g.visible = false; scene.add(g); return g; })();
const _hb = new THREE.Vector3();
function updateBeam(dt) {
  const run = state === 'running' || state === 'results', crashed = run && player.crashed, driving = state === 'running' && !player.crashed && player.mesh;
  if (driving) {
    const y = player.drawYaw ?? player.yaw, fx = Math.sin(y), fz = Math.cos(y), m = player.mesh.position; heli.k = 0; heli.g.visible = false;
    beam.position.set(m.x + fx * 2.1, m.y + 0.25, m.z + fz * 2.1); beam.target.position.set(m.x + fx * 30, groundY(m.x + fx * 30, m.z + fz * 30) + 0.2, m.z + fz * 30); beam.angle = 0.52; beam.penumbra = 0.7; beam.distance = 95; beam.decay = 1.35; beam.intensity = 260; beam.color.setRGB(1, 0.93, 0.82);
    for (const s of [-1, 1]) dynLight(m.x + fx * 2.2 + fz * 0.6 * s, m.y + 0.15, m.z + fz * 2.2 - fx * 0.6 * s, 42, 39, 34, 34, 1.4, 1.1, 1.5, fx * 0.995, -0.05, fz * 0.995, 0.86, 0.985);
  } else if (crashed && !replay.on || crashed && replay.on) {
    heli.k += dt; const k = THREE.MathUtils.smoothstep(heli.k, 2.5, 6), c = cam.centre; heli.a += dt * 0.16; if (heli.k < dt * 2) { heli.a = Math.random() * 6; }
    _hb.set(c.x + Math.sin(heli.a) * 30, 44 + Math.sin(realClock * 0.7) * 1.2 + (1 - k) * 30, c.z + Math.cos(heli.a) * 30); heli.g.visible = k > 0; heli.g.position.copy(_hb); heli.g.rotation.set(0.12, heli.a + Math.PI / 2, Math.sin(realClock * 0.9) * 0.05);
    const wx = c.x + Math.sin(realClock * 0.31) * 3.5, wz = c.z + Math.cos(realClock * 0.43) * 3.5; beam.position.copy(_hb); beam.position.y -= 1.6; beam.target.position.set(wx, groundY(wx, wz), wz); beam.angle = 0.2; beam.penumbra = 0.35; beam.distance = 0; beam.decay = 0; beam.intensity = 11 * k; beam.color.setRGB(0.82, 0.92, 1);
    _hb.set(wx - beam.position.x, -beam.position.y, wz - beam.position.z).normalize(); dynLight(beam.position.x, beam.position.y, beam.position.z, 700 * k * 0.8, 700 * k * 0.92, 700 * k, 75, 14, 1.3, 1.6, _hb.x, _hb.y, _hb.z, 0.978, 0.992);
    const bl = Math.sin(realClock * 9) > 0.6; if (k > 0) addFlare(heli.g.position.x, heli.g.position.y - 1.2, heli.g.position.z, bl ? 9 : 0.4, bl ? 0.5 : 0.3, bl ? 0.4 : 2, 2.2, 0.8);
  } else { beam.intensity = 0; heli.g.visible = false; heli.k = 0; }
  beam.target.updateMatrixWorld();
}
cityReady = true;
function placeProps() { // roadworks at the corners: the solid jersey barriers and drums from the original junction
  const place = (name, list) => { const P = PROPS[name]; if (!P || !list.length) return; const im = new THREE.InstancedMesh(P.geo, P.mat, list.length), d = new THREE.Object3D(); list.forEach(([x, z, yaw], i) => { d.position.set(x, groundY(x, z), z); d.rotation.set(0, yaw, 0); d.updateMatrix(); im.setMatrixAt(i, d.matrix); }); im.castShadow = true; im.receiveShadow = true; scene.add(im); };
  const bs = PROPS.barrier ? PROPS.barrier.size : [2.6, 0.85, 0.7], bars = [], drums = [], pr = rng(4242), OFF = ROAD_HALF - 0.9;
  for (const [sx, sz] of [[1, 1], [-1, 1]]) { const a0 = 58 + pr() * 6; for (let k = 0; k < 5; k++) { const x = sx * (a0 + k * (bs[0] + 0.05)), z = sz * OFF; bars.push([x, z, 0]); addStatic(new CANNON.Box(new CANNON.Vec3(bs[0] / 2, bs[1] / 2, bs[2] / 2)), new THREE.Vector3(x, bs[1] / 2, z), null, M_WALL, false); } for (let k = 0; k < 4; k++) drums.push([sx * (a0 - 1.6 - k * 1.5), sz * (OFF + 0.35 * k), pr() * 6]); }
  place('barrier', bars); place('oil_drum', drums); for (const [x, z] of [[58, OFF], [-58, OFF], [66, OFF], [-66, OFF]]) addStaticLight({ x, y: 1.1, z, r: 9, g: 4, b: 0.4, rad: 7, size: 0.5, vol: 0.1 });
}
function placeRoadside() {}
