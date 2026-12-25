"""One-off: builds night.html from game.html (the crash simulation) and the new city, renderer and effects."""
import re, pathlib
R = pathlib.Path(__file__).resolve().parent; s = (R.parent / 'game.html').read_text()
def rep(a, b, n=1):
    global s
    assert s.count(a) == n, (s.count(a), a[:120]); s = s.replace(a, b)
def cut(a, b, new):  # replace from marker a up to (not including) marker b
    global s
    i = s.index(a); j = s.index(b, i + 1); s = s[:i] + new + s[j:]
f = lambda n: (R / n).read_text()
cut("/* ------------------------------------------------------------------ renderer, sky, light, post-processing */", "/* ------------------------------------------------------------------ procedural textures and materials */", f('render.js') + '\n')
cut("/* ------------------------------------------------------------------ the desert */", "/* ------------------------------------------------------------------ vehicle meshes: sculpted, deformable bodies */", f('city.js') + '\n')
cut("// Roadside dressing: wire fences", "async function loadModels() {", '')
cut("/* ------------------------------------------------------------------ particles: soft smoke", "// Solid debris: paint flakes", f('fx1.js'))
cut("/* ------------------------------------------------------------------ atmosphere and vehicle lighting effects */", "/* ------------------------------------------------------------------ crash scenery: shockwave dust", f('fx2.js') + '\n')
rep("const SHARED_GEO = new Set();", "const SHARED_GEO = new Set(SHARED_LATER);")
# loader: only what's used
cut("let THREE, CANNON, Sky", "} catch (e) {", """let THREE, CANNON, BGU, RoundedBoxGeometry;
try {
  const m = await Promise.all([import('three'), import('cannon-es'), import('three/addons/utils/BufferGeometryUtils.js'), import('three/addons/geometries/RoundedBoxGeometry.js')]);
  [THREE, CANNON, BGU] = m; ({ RoundedBoxGeometry } = m[3]);
""")
rep("['barrier', 'oil_drum', 'stop_sign', 'boulder', 'hoodoo', 'rock_arch', 'dead_tree', ", "['barrier', 'oil_drum', ")
s = re.sub(r", 'gas_station', 'barn', 'windmill', 'water_tower'", "", s)
# stop lines set back behind the crosswalks
s = s.replace("ROAD_HALF - 2.1", "ROAD_HALF - STOP_BACK").replace("ROAD_HALF + 2.1", "ROAD_HALF + STOP_BACK"); rep("const LANE = 2.85;", "const STOP_BACK = 5.6;    // vehicles stop this far short of the junction, behind the crosswalk\nconst LANE = 2.85;")
# shock ring and debris dust: reflected light now
rep("r: (sand ? 0.78 : 0.6) * sh, gC: (sand ? 0.64 : 0.56) * sh, b: (sand ? 0.47 : 0.5) * sh", "r: 0.62 * sh, gC: 0.66 * sh, b: 0.72 * sh")
# fire light: straight into the light grid
rep("for (let i = 0; i < 6; i++) { const l = new THREE.PointLight('#ff7a2a', 0, 30, 2); scene.add(l); fireLights.push(l); }\nconst flashLight = new THREE.PointLight('#ffb36b', 0, 120, 1.6); scene.add(flashLight);", "const flashLight = { intensity: 0 };")
cut("// Firelight: the strongest fires", "function clearFires()", """// Firelight: every fire lights the street, the smoke and the cars around it; a blast lights the whole block
function updateFireLights(dt) {
  for (let i = 0; i < burning.length; i++) { const u = burning[i]; if (u.state === 'gone' || u.burnt) continue; const b = u.body, f = 0.78 + 0.3 * Math.sin(realClock * 23 + i * 7) * Math.sin(realClock * 9.3 + i) + 0.12 * Math.sin(realClock * 51 + i * 3), k = 125 * u.fire.I * f * (u.t.mass > 4000 ? 1.8 : 1); dynLight(b.position.x + Math.sin(realClock * 13 + i) * 0.3, b.position.y + 1.7, b.position.z, k, k * 0.36, k * 0.06, 30, 1.7, 0.07, 1.2); }
  for (const m of puddles) if (m && m.visible && m.userData.fire) { const F = m.userData.fire, k = 34 * Math.max(0, Math.min(1, F.t / 0.8, (F.life - F.t) / 1.5)) * (0.8 + 0.3 * Math.sin(realClock * 19 + m.position.x)); dynLight(m.position.x, m.position.y + 0.7, m.position.z, k, k * 0.36, k * 0.06, 14, 1.4, 0.06, 0.6); }
  explFlash.t += dt;
  if (explFlash.pos && explFlash.t < 1.6) { const e = Math.exp(-explFlash.t * 3.2) * (explFlash.k || 1), p = explFlash.pos; dynLight(p.x, p.y + 3 + explFlash.t * 5, p.z, 15000 * e, 6600 * e, 1700 * e, 95, 5, 0.06, 4); }
}
""")
# heat shimmer: done in the lens pass
cut("const shimmer = new ShaderPass({", "const _sv = new THREE.Vector3();", "const shimmer = { enabled: false, uniforms: { ...SHIM, uTime: { value: 0 }, uAspect: { value: 1 } } };\n")
# blast
rep("explFlash = { t: 0, pos: c.clone(), k: 0.35 + 0.65 * pw };", "explFlash = { t: 0, pos: c.clone(), k: 0.35 + 0.65 * pw };\n  fxState.flash = Math.max(fxState.flash, 0.5 * pw); bigMoment(0.22, 0.9 * pw);")
rep("sparks(c, Math.round(90 * sc), 18 * sc);", "sparks(c, Math.round(260 * sc), 24 * sc);\n  for (let i = 0, n = Math.round(46 * sc); i < n; i++) { const a = i / n * 6.283; softPool.emit({ x: c.x + Math.cos(a) * 2, y: groundY(c.x, c.z) + 0.4, z: c.z + Math.sin(a) * 2, vx: Math.cos(a) * 24 * sc, vy: 0.6, vz: Math.sin(a) * 24 * sc, r: 0.7, gC: 0.72, b: 0.76, s0: 1.4, s1: 6, a: 0.2, life: 1.2, drag: 2.4, wind: 0, g: 0 }); }")
# snapped street furniture
rep("feed('Saguaro down', 0);", "feed(c.name + ' down', 0);")
rep("if (sp > 11 && u.t.mass > 900) { // snap it", "if (sp > (c.small ? 2.2 : 9) && u.t.mass > 900) { // snap it")
rep("ox = vx - nx * vn * 0.35; oz = vz - nz * vn * 0.35;\n          sfxImpact(9, pos, false); dustCloud(pos, 6, 1.5);", "const ls = c.small ? 0.06 : 0.3; ox = vx - nx * vn * ls; oz = vz - nz * vn * ls;\n          sfxImpact(c.small ? 5 : 9, pos, false); sparks(pos, c.small ? 8 : 34, 7); if (c.water) geysers.push({ x: c.x, z: c.z, t: 0 });")
rep("c.im.setMatrixAt(c.i, _wm); c.im.instanceMatrix.needsUpdate = true;", "c.im.setMatrixAt(c.i, _wm); c.im.instanceMatrix.needsUpdate = true; if (c.light) c.light.on = 0;")
rep("new CANNON.Body({ mass: 350,", "new CANNON.Body({ mass: c.small ? 60 : 350,")
rep("if (c.down) { c.down = false;", "if (c.down) { c.down = false; if (c.light) c.light.on = 1;")
rep("  fallen.length = 0;\n", "  fallen.length = 0; geysers.length = 0;\n")
rep("// Saguaros are solid.", "// Lamp posts, hydrants, bins and meters are solid.")
# vehicles: night lamps, wet paint
rep("emissive: '#fff1d6', emissiveIntensity: 2.2", "emissive: '#fff1d6', emissiveIntensity: 16"); rep("TAIL_DIM = 0.6, TAIL_BRAKE = 7", "TAIL_DIM = 2.6, TAIL_BRAKE = 17")
rep("emissive: '#fff0d2', emissiveIntensity: 0.55, envMapIntensity: 2.4", "emissive: '#fff0d2', emissiveIntensity: 9, envMapIntensity: 1.6")
rep("emissiveMap: M.tex, emissiveIntensity: 0.5,", "emissiveMap: M.tex, emissiveIntensity: 13,")
rep("  m.userData.base = new THREE.Color(1, 1, 1);\n  const paint", """  m.userData.base = new THREE.Color(1, 1, 1); if (M.big) { m.clearcoatRoughness = 0.3; m.clearcoat = 0.7; } // the big vehicles' flat panels are coarse: a mirror finish would show every triangle
  const paint""")
rep("      if (WHITE_PAINT.has(name))", "      MODELS[name].big = !['estate', 'fastback', 'coupe', 'pickup', 'player'].includes(name);\n      if (WHITE_PAINT.has(name))")
rep(".replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\\n  material.clearcoat *= max(pm, 0.35 * mk.g);');", ".replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\\n  material.clearcoat *= max(pm, 0.55 * mk.g);'); wetPaint(sh);")
rep("const modelMats = new Map();", """// Rain on the bodywork: beads on the flat panels and slow runs down the sides, refracting the city in the clearcoat
function wetPaint(sh) {
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\\n varying vec3 vWPo, vWPn;').replace('#include <begin_vertex>', '#include <begin_vertex>\\n vWPo = position; vWPn = normal;');
  sh.fragmentShader = sh.fragmentShader.replace('void main() {', `varying vec3 vWPo, vWPn; uniform float uWT, uRain;
    float wp_h(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    vec2 wp_beads(vec2 uv, float n){ vec2 g = uv * n, id = floor(g), f = fract(g) - 0.5; float h = wp_h(id); if (h > 0.62) return vec2(0.0); vec2 o = (vec2(wp_h(id + 3.1), wp_h(id + 7.7)) - 0.5) * 0.5, d = f - o; float r = 0.12 + 0.24 * wp_h(id + 5.3), l = length(d); return d / r * smoothstep(r, r * 0.6, l); }
    void main() {`).replace('#include <clearcoat_normal_fragment_maps>', `#include <clearcoat_normal_fragment_maps>
    #ifdef USE_CLEARCOAT
    { float wd = 1.0 - smoothstep(5.0, 16.0, length(vViewPosition)); if (wd > 0.0) { vec3 an = abs(vWPn); vec2 b; if (an.y > 0.6) b = wp_beads(vWPo.xz, 34.0) * 0.55 + wp_beads(vWPo.xz + 3.3, 71.0) * 0.35; else { vec2 q = an.x > an.z ? vWPo.zy : vWPo.xy; float c = floor(q.x * 26.0); q.y += uWT * (0.02 + 0.1 * step(0.8, wp_h(vec2(c, 1.0)))); b = wp_beads(q * vec2(1.0, 0.6), 40.0) * 0.4; }
      vec3 t1 = normalize(dFdx(vViewPosition)), t2 = normalize(cross(clearcoatNormal, t1)); clearcoatNormal = normalize(clearcoatNormal + (t1 * b.x + t2 * b.y) * 0.42 * wd * (0.4 + 0.6 * uRain)); } }
    #endif`);
}
const modelMats = new Map();""")
# your car is held between the parapets on the way in, scraping along them
rep("    // Planted: the car follows the road surface", """    railScrape(pb, dt);
    // Planted: the car follows the road surface""")
rep("// Physics runs at a fixed 60 Hz; the screen may not", """// The approach is walled: run wide and the car grinds along the parapet, shedding speed and sparks
let _scrapeT = 0;
function railScrape(pb, dt) {
  const x = pb.position.x, z = pb.position.z; if (z > -46 || x < -640) return;
  const lat = routeLat(x, z), lim = 10.0 - PT.W / 2; if (Math.abs(lat) <= lim) return;
  const sd = Math.sign(lat); let nx, nz; if (z >= ROUTE_S2Z) { nx = -1; nz = 0; } else if (x <= -ROUTE_R) { nx = 0; nz = 1; } else { const l = Math.hypot(x + ROUTE_R, z - ROUTE_S2Z) || 1; nx = -(x + ROUTE_R) / l; nz = -(z - ROUTE_S2Z) / l; } nx *= sd; nz *= sd; // outwards, towards the wall
  const over = Math.abs(lat) - lim; pb.position.x -= nx * over; pb.position.z -= nz * over; const vn = pb.velocity.x * nx + pb.velocity.z * nz; if (vn <= 0) return;
  pb.velocity.x -= nx * vn * 1.15; pb.velocity.z -= nz * vn * 1.15; const f = Math.max(0.9, 1 - dt * 0.35 - vn * 0.006); pb.velocity.x *= f; pb.velocity.z *= f;
  const yf = Math.sin(player.yaw), yz = Math.cos(player.yaw), tx = -nz, tz = nx, along = Math.sign(yf * tx + yz * tz) || 1, want = Math.atan2(tx * along, tz * along); let dy = want - player.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); player.yaw += dy * Math.min(1, dt * 5); player.r *= 0.9;
  player.u = pb.velocity.x * yf + pb.velocity.z * yz; player.vl = pb.velocity.x * yz - pb.velocity.z * yf; player.speed = player.u;
  if (runTime - _scrapeT > 0.05 || runTime < _scrapeT) { const first = runTime - _scrapeT > 0.5 || runTime < _scrapeT; _scrapeT = runTime; const p = new THREE.Vector3(pb.position.x + nx * PT.W * 0.52 + yf * (Math.random() - 0.2) * 3, pb.position.y + 0.1 + Math.random() * 0.3, pb.position.z + nz * PT.W * 0.52 + yz * (Math.random() - 0.2) * 3); if (Math.abs(player.u) > 6) sparks(p, 7, Math.min(9, Math.abs(player.u) * 0.25)); if (first) { sfxImpact(Math.min(12, 4 + vn), p, false); cam.shake = Math.max(cam.shake, Math.min(0.4, 0.1 + vn * 0.03)); rumble(0.4, 0.5, 120); } }
}

// Physics runs at a fixed 60 Hz; the screen may not""")
# camera: title shots, impact shot, and orbits that stay in the street
rep("function updateCamera(dtReal) {\n", """// Keep the camera out of the buildings: walk outwards along its line and stop at the last clear spot
function openAir(x, z) { return Math.abs(z) < 17 || routeDist(x, z) < 15.5; }
function streetReach(cx, cz, sx, sz, dist) { let d = 0; while (d < dist && openAir(cx + sx * (d + 1), cz + sz * (d + 1))) d += 1; return Math.max(9, d); }
// The impact shot: time all but stops as the camera drops in beside the car, swings round it, then lets go into the wider view
const impactCam = { on: false, t: 0, side: 1, slow: 0, slowK: 1 };
function overTraffic(p) { for (const v of vehicles) { if (v.state === 'gone') continue; const b = v.body.position; if (Math.abs(b.x - p.x) < 7 && Math.abs(b.z - p.z) < 7) p.y = Math.max(p.y, b.y + v.t.H * 0.5 + 2.2); } }
// A tanker going up is worth a cut: jump to the clearest angle on it, low and wide
function poleInShot(p, a, dist) { const q = streetReach(p.x, p.z, Math.sin(a), Math.cos(a), dist), cx = p.x + Math.sin(a) * q, cz = p.z + Math.cos(a) * q, dx = -Math.sin(a), dz = -Math.cos(a); let k = 0; const chk = (x, z) => { const along = (x - cx) * dx + (z - cz) * dz, side = Math.abs((x - cx) * dz - (z - cz) * dx); if (along > 0 && along < q * 0.75 && side < along * 0.34 + 0.4) k = Math.max(k, 1 - along / 26); }; for (const sx of [-1, 1]) for (const sz of [-1, 1]) chk(sx * (ROAD_HALF + 2.8), sz * (ROAD_HALF + 2.8)); for (const c of lampPosts) if (!c.down) chk(c.x, c.z); return k; }
function blastCut(pos) { let best = 0, a0 = cam.ang; for (let i = 0; i < 24; i++) { const a = i / 24 * 6.283, d = streetReach(pos.x, pos.z, Math.sin(a), Math.cos(a), 27) - Math.abs(Math.atan2(Math.sin(a - cam.ang), Math.cos(a - cam.ang))) * 1.5 - poleInShot(pos, a, 25) * 14; if (d > best) { best = d; a0 = a; } }
  impactCam.on = false; const q = streetReach(pos.x, pos.z, Math.sin(a0), Math.cos(a0), 25); cam.ang = a0; cam.centre.copy(pos); focus.w = 1; cam.pos.set(pos.x + Math.sin(a0) * q, groundY(pos.x, pos.z) + 6, pos.z + Math.cos(a0) * q); overTraffic(cam.pos); cam.look.set(pos.x, pos.y + 3, pos.z); }
function bigMoment(k, sec) { if (replay.on || !player.crashed || impactCam.on || focus.w < 0.05 && runTime - player.crashTime < 1) return; impactCam.slow = sec; impactCam.slowK = k; }
function startImpactCam() { if (replay.on) return; const yaw = player.yaw, x = player.body.position.x, z = player.body.position.z, rx = Math.cos(yaw), rz = -Math.sin(yaw); impactCam.side = openAir(x + rx * 9, z + rz * 9) && (Math.abs(x + rx * 9) + Math.abs(z + rz * 9) < Math.abs(x - rx * 9) + Math.abs(z - rz * 9) + 4) ? 1 : -1; impactCam.on = true; impactCam.t = 0; impactCam.yaw = yaw; impactCam.slow = 0; }
function impactShot(dt) {
  const I = impactCam; I.t += dt; const t = I.t, pb = player.body.position; if (t > 2.7 || !player.crashed || state !== 'running') { I.on = false; timeScale = 1; cam.cut = false; cam.centre.set(pb.x, pb.y, pb.z); cam.R = 21; cam.ang = Math.atan2(cam.pos.x - pb.x, cam.pos.z - pb.z); cam.zt = 0; return false; }
  timeScale = t < 0.12 ? 0.5 : t < 1.5 ? 0.09 : 0.09 + 0.91 * THREE.MathUtils.smoothstep(t, 1.5, 2.7);
  const k = THREE.MathUtils.smoothstep(t, 0, 2.7), a = I.yaw + I.side * (1.95 - k * 1.25), d = streetReach(pb.x, pb.z, Math.sin(a), Math.cos(a), 6.2 + k * 3.4) ; _tgtPos.set(pb.x + Math.sin(a) * d, groundY(pb.x, pb.z) + 0.95 + k * 1.6, pb.z + Math.cos(a) * d); _tgtLook.set(pb.x + Math.sin(I.yaw) * 1.2, pb.y + 0.35, pb.z + Math.cos(I.yaw) * 1.2);
  if (t <= dt * 1.5) { cam.pos.copy(_tgtPos); cam.look.copy(_tgtLook); } else { cam.pos.lerp(_tgtPos, 1 - Math.exp(-dt * 9)); cam.look.lerp(_tgtLook, 1 - Math.exp(-dt * 12)); }
  fovAdd += (-15 - fovAdd) * (t < 0.05 ? 1 : 1 - Math.exp(-dt * 4)); camera.fov = baseFov + fovAdd; camera.updateProjectionMatrix(); return true;
}
// Behind the menus: slow dolly shots through the city
const TITLE_SHOTS = [
  { p0: [-8.6, 1.2, 27], p1: [-7.4, 1.6, 19.5], l0: [5, 4.2, -20], l1: [2, 5, -24], T: 15 }, { p0: [-4.6, 15.4, -196], p1: [-3, 11.6, -158], l0: [0, 2, -40], l1: [0, 1, -10], T: 14 }, { p0: [62, 1.3, 3.4], p1: [36, 1.7, 5.6], l0: [0, 5, -2], l1: [-14, 7.5, -7], T: 15 }, { p0: [14, 21, 34], p1: [-12, 15, 27], l0: [0, 0, -6], l1: [2, 2, -18], T: 15 },
]; const titleCam = { i: 0, t: 0, new: true };
function titleShot(dt) { const T = titleCam; T.t += dt; let S = TITLE_SHOTS[T.i]; if (T.t > S.T) { T.i = (T.i + 1) % TITLE_SHOTS.length; T.t = 0; S = TITLE_SHOTS[T.i]; } const k = T.t / S.T, m = (a, b, i) => a[i] + (b[i] - a[i]) * k; cam.pos.set(m(S.p0, S.p1, 0), m(S.p0, S.p1, 1), m(S.p0, S.p1, 2)); cam.look.set(m(S.l0, S.l1, 0), m(S.l0, S.l1, 1), m(S.l0, S.l1, 2)); }
function updateCamera(dtReal) {
""")
rep("""    cam.orbit += dtReal * 0.08;
    _tgtLook.set(0, 3, -10);
    _tgtPos.set(Math.sin(cam.orbit) * 70, 34, Math.cos(cam.orbit) * 70 - 10);
    kPos = kLook = 1 - Math.pow(0.04, dtReal);""", """    titleShot(dtReal); _tgtPos.copy(cam.pos); _tgtLook.copy(cam.look); kPos = kLook = 1;""")
rep("  } else {\n    const spread = actionFrame();\n    cam.R +=", "  } else if (impactCam.on && impactShot(dtReal)) {\n    _tgtPos.copy(cam.pos); _tgtLook.copy(cam.look); kPos = kLook = 1;\n  } else {\n    if (impactCam.slow > 0) { impactCam.slow -= dtReal; timeScale += (impactCam.slowK - timeScale) * Math.min(1, dtReal * 14); } else if (state === 'running') timeScale += (1 - timeScale) * Math.min(1, dtReal * 3);\n    const spread = actionFrame();\n    cam.R +=")
rep("    _tgtPos.set(cam.centre.x + Math.sin(cam.ang) * dist, cam.centre.y + dist * hk, cam.centre.z + Math.cos(cam.ang) * dist);", "    const sA = Math.sin(cam.ang), cA = Math.cos(cam.ang), reach = streetReach(cam.centre.x, cam.centre.z, sA, cA, dist), full = dist * Math.hypot(0.9, hk * 0.62); // hemmed in by a building: climb instead of backing off\n    _tgtPos.set(cam.centre.x + sA * reach, cam.centre.y + THREE.MathUtils.clamp(Math.sqrt(Math.max(1, full * full - reach * reach)), 6.5, 25), cam.centre.z + cA * reach);")
rep("  fovAdd += ((driving ? 11 * sf * sf + (player.boosting ? 9 : 0) : 0) - fovAdd) * (1 - Math.exp(-dtReal * 3));", "  if (!impactCam.on) fovAdd += ((driving ? 14 * sf * sf + (player.boosting ? 13 : 0) : 0) - fovAdd) * (1 - Math.exp(-dtReal * 3));")
rep("    const back = 5.4 + player.speed * 0.035;", "    const back = 5.1 + player.speed * 0.02;")
rep("_tgtPos.set(mp.x - _fwd.x * back, mp.y + 1.9 + player.speed * 0.008, mp.z - _fwd.z * back);", "_tgtPos.set(mp.x - _fwd.x * back, mp.y + 1.42 + player.speed * 0.004, mp.z - _fwd.z * back);")
rep("cam.pos.set(START_X - 12, HILL_H + 6, ROUTE_Z + LANE); cam.look.set(START_X + 20, HILL_H, ROUTE_Z + LANE);", "cam.pos.set(START_X - 16, HILL_H + 1.2, ROUTE_Z - 3.5); cam.look.set(START_X + 3, HILL_H + 0.8, ROUTE_Z + LANE); impactCam.on = false; impactCam.slow = 0; fovAdd = 0;")
rep("  cam.cut = true; // straight to the crash camera", "  cam.cut = true; startImpactCam(); fxState.flash = 0.35; // straight to the impact shot")
rep("if (cam.pos.y < groundY(cam.pos.x, cam.pos.z) + 1.2) cam.pos.y = groundY(cam.pos.x, cam.pos.z) + 1.2;", "if (cam.pos.y < groundY(cam.pos.x, cam.pos.z) + 0.7) cam.pos.y = groundY(cam.pos.x, cam.pos.z) + 0.7;")
cut("// Wind streaks: thin white lines", "// Keep the camera out of the buildings", "")
rep("  updateStreaks(dtReal, sf);\n", "")
rep("    kPos = cam.cut ? 1 : 1 - Math.exp(-dtReal * 1.5); kLook", "    overTraffic(_tgtPos);\n    kPos = cam.cut ? 1 : 1 - Math.exp(-dtReal * 1.5); kLook")
rep("  const K = EVENT_KIND[kind];\n", "  const K = EVENT_KIND[kind];\n  if (!replay.on && kind === 'hit' && Math.hypot(pos.x - player.body.position.x, pos.z - player.body.position.z) > 30) return; // knocks far back in the queue aren't worth looking away for\n  if (!replay.on && kind === 'boom') blastCut(pos);\n")
rep("function emitFlame(p, big, I) {", "function emitFlame(p, big, I) { I *= 1.25;")
rep("s0: (big ? 1.8 : 1.1) * (0.6 + I * 0.6)", "s0: (big ? 2.5 : 1.75) * (0.6 + I * 0.6)")
rep("(0.7 + Math.random() * 0.5) * (0.5 + I * 0.6), s1: 0.2, a: 0.8, life: 0.35", "(1.3 + Math.random() * 1.1) * (0.5 + I * 0.6), s1: 0.5, a: 0.75, life: 0.45")
rep("const n = Math.min(70, 16 * R) * I * dt;", "const n = Math.min(80, 26 * R) * I * dt;")
rep("s0: (3 + fireRng() * 4) * sc, s1: (6 + fireRng() * 5) * sc, a: 0.9, life: (0.6 + fireRng() * 0.8)", "s0: (2.7 + fireRng() * 4) * sc, s1: (6 + fireRng() * 8) * sc, a: 0.8, life: (0.7 + fireRng() * 1.5)")
rep("if (ms < 8) break;", "if (ms < 14) break;")
# spills run on the physics clock with their own seed, so a replay burns exactly like the run did
rep("const spillRng = rng(9091); let spillT = 0;", "let spillRng = rng(9091), spillT = 0;")
rep("  updateLeaks(dtReal * timeScale);\n", ""); rep("  updateSpills(dt);\n  // Steam", "  updateLeaks(dt); updateSpills(dt);\n  // Steam"); rep(" updateLeaks(STEP);", "")
rep("fireRng = rng(451); spreadT = 0; rollRng = rng(913);", "fireRng = rng(451); spreadT = 0; rollRng = rng(913); spillRng = rng(9091); spillT = 0;")
rep("m.userData.stretch = 0.7 + Math.random() * 0.6;", "m.userData.stretch = 0.7 + spillRng() * 0.6;"); rep("dropPuddle(p.x, p.z, 0.8 + Math.random() * 1.1", "dropPuddle(p.x, p.z, 0.8 + spillRng() * 1.1")
# interface
_bm = '<div class="boostmeter" id="boostMeter"><div class="boostbar" id="boostBar"><i id="boostI"></i></div><div class="boostlbl" id="boostLbl">Boost</div></div>'
rep("  " + _bm + "\n</div>", "</div>\n" + _bm.replace('class="boostmeter"', 'class="hud boostmeter"'))
s = s.replace("</style>", f('ui.css'), 1)
s = s.replace("Mesa Ridge · Junction 1", "Downtown · Junction 1"); rep("<title>Crash Junction</title>", "<title>Crash Junction Midnight</title>"); rep("Mesa Ridge Junction 3D scene", "Downtown junction at night, 3D scene")
rep("Race across the mesa and down the ridge to a busy crossroads, past traffic both ways. You get 10 seconds of boost: hold it when you need it to time your arrival.", "Out of the tunnel, round the bend and down the hill into a packed downtown junction. You have 10 seconds of boost to time your arrival.")
rep("Fires, exploding tankers, rollovers and jackknifed semis all add to it.", "Fires, tankers, rollovers and jackknifed semis all add to it.")
rep("$('#tRun').textContent = `Run ${game.round + 1} of ${RUNS}`", "$('#tRun').textContent = `Run ${game.round + 1} of ${RUNS} · ${LOOKS[game.round % LOOKS.length].name}`")
rep("kPos = kLook = 1 - Math.pow(0.0005, dtReal);", "kPos = kLook = 1 - Math.pow(0.00003, dtReal);")
# replay shots stay in the street too
rep("replay.trackPos = new THREE.Vector3(rec.crashPos.x + _rfw.x * 9 + _rfw.z * 15 * s, 0, rec.crashPos.z + _rfw.z * 9 - _rfw.x * 15 * s);", "{ let dx = _rfw.x * 9 + _rfw.z * 11 * s, dz = _rfw.z * 9 - _rfw.x * 11 * s; const l = Math.hypot(dx, dz), q = streetReach(rec.crashPos.x, rec.crashPos.z, dx / l, dz / l, l); replay.trackPos = new THREE.Vector3(rec.crashPos.x + dx / l * q, 0, rec.crashPos.z + dz / l * q); }")
rep("replay.trackPos.y = groundY(replay.trackPos.x, replay.trackPos.z) + 3.2;", "replay.trackPos.y = groundY(replay.trackPos.x, replay.trackPos.z) + 1.5;")
rep("cam: new THREE.Vector3(best.pos.x + Math.sin(a) * d, 0, best.pos.z + Math.cos(a) * d) };", "cam: (() => { const q = streetReach(best.pos.x, best.pos.z, Math.sin(a), Math.cos(a), d); return new THREE.Vector3(best.pos.x + Math.sin(a) * q, 0, best.pos.z + Math.cos(a) * q); })() };")
rep("(best.kind === 'boom' ? 11 : 5.5);", "(best.kind === 'boom' ? 7 : 2.4);")
rep("_tgtPos.set(_ac.x + Math.sin(S.ang) * R, _ac.y + R * 0.55, _ac.z + Math.cos(S.ang) * R);", "{ const q = streetReach(_ac.x, _ac.z, Math.sin(S.ang), Math.cos(S.ang), R); _tgtPos.set(_ac.x + Math.sin(S.ang) * q, _ac.y + Math.min(40, Math.sqrt(Math.max(9, R * R * 1.2 - q * q))), _ac.z + Math.cos(S.ang) * q); }")
rep("_tgtPos.set(pb.x - fwd.x * 10 + fwd.z * 1.6, pb.y + 3.0, pb.z - fwd.z * 10 - fwd.x * 1.6);", "_tgtPos.set(pb.x - fwd.x * 7.5 + fwd.z * 1.4, pb.y + 1.7, pb.z - fwd.z * 7.5 - fwd.x * 1.4);")
# sound: thunder and the helicopter
rep("function sfxUi(hi) {", """function sfxThunder(k = 1) { if (!AU.ctx || AU.silent || AU.ctx.state !== 'running') return; const t = AU.ctx.currentTime, o = out((Math.random() - 0.5) * 1.2); noiseHit(t, o, 'lowpass', 900, 0.4, 0.34 * k, 0.02, 0.8, 200); noiseHit(t + 0.12, o, 'lowpass', 260, 0.7, 0.62 * k, 0.12, 3.8, 50); noiseHit(t + 0.9, o, 'lowpass', 170, 0.7, 0.4 * k, 0.4, 3.4, 45); }
function sfxImpactDrop() { if (!AU.ctx || AU.silent) return; const t = AU.ctx.currentTime; tone(t, AU.sfx, 'sine', 110, 0.8, 0.004, 1.5, 24); noiseHit(t + 1.35, AU.sfx, 'bandpass', 300, 1.2, 0.3, 0.6, 0.45, 3600); }
let _rot = null;
function rotorSound(k) { // the helicopter: chopped low noise
  if (!AU.ctx) return; const c = AU.ctx; if (!_rot) { if (k <= 0) return; const n = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), m = c.createGain(), l = c.createOscillator(), d = c.createGain(); n.buffer = AU.noise; n.loop = true; f.type = 'lowpass'; f.frequency.value = 330; g.gain.value = 0; m.gain.value = 0.5; l.type = 'sawtooth'; l.frequency.value = 11.5; d.gain.value = 0.5; l.connect(d); d.connect(m.gain); n.connect(f); f.connect(m); m.connect(g); g.connect(AU.sfx); n.start(); l.start(); _rot = g; } _rot.gain.setTargetAtTime(AU.silent ? 0 : k, c.currentTime, 0.4); }
function sfxUi(hi) {""")
rep("fxState.flash = 0.35;", "fxState.flash = 0.35; sfxImpactDrop();")
# quality levels
cut("/* ------------------------------------------------------------------ graphics quality:", "function adaptQuality(dt) {", """/* ------------------------------------------------------------------ graphics quality: drops a step at a time if the frame rate can't keep up */
// 0: everything, supersampled where there's room; 1: native resolution, lighter mirror; 2: half-rate probe, no occlusion or soft focus; 3: no mirror or light beams
const TOUCH_DEVICE = window.matchMedia && matchMedia('(pointer: coarse)').matches;
const GFX = { level: -1, slowT: 0, warm: 0, best: TOUCH_DEVICE ? 2 : 0, fastT: 0 };
function setGfx(level) {
  level = Math.max(0, Math.min(3, level)); if (level === GFX.level) return; GFX.level = level;
  const dpr = window.devicePixelRatio || 1, area = innerWidth * innerHeight, cap = (mp) => Math.sqrt(mp * 1e6 / area); // never more than a set number of megapixels
  renderer.setPixelRatio([Math.min(2, Math.max(dpr, 1.25), cap(6)), Math.min(dpr, 1.5, cap(3.8)), Math.min(dpr, 1.1, cap(2.2)), Math.min(0.85, cap(1.3))][level]);
  const sm = [4096, 2048, 2048, 1024][level]; if (sun.shadow.mapSize.x !== sm) { sun.shadow.mapSize.set(sm, sm); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  Q.ao = level < 2; Q.vol = level < 3; Q.mirror = level < 3; Q.bloom = true; Q.mblur = level < 3; mirror.scale = [0.6, 0.5, 0.35, 0.3][level]; probe.every = [1, 2, 3, 6][level]; volMat.uniforms.uSteps.value = [16, 12, 8, 8][level];
  const smp = [4, 4, 2, 0][level]; if (RT.main.userSamples !== smp) makeMain(smp); resize();
}
setGfx(TOUCH_DEVICE ? 2 : 0);
""")
rep("hsx-gfx", "cjn-gfx", 2)
s = s.replace("'hsx-best'", "'cjn-best'")
rep("color: '#101114', transparent: true, opacity: 0.78", "color: '#050506', transparent: true, opacity: 0.42")
# hooks
rep(" sun, composer, gtao, bloom, grade, sky,", " sun, composer, grade, sky, Q, RT, LG, renderFrame, staticLights, beam, heli, train, titleCam, impactCam, TITLE_SHOTS, probe, updateCity, storm, WET, camera, cam, routePt, openAir,")
rep("...FLAME, s0: 0.38 + Math.random() * 0.2, s1: 0.08, a: 0.9,", "...FLAME, s0: 0.24 + Math.random() * 0.14, s1: 0.06, a: 0.55,")
rep(" setCam: (c) => { camOverride = c; }, fxPass,", " setCam: (c) => { camOverride = c; },")
rep("await loadStage('Building the junction…');\nplaceProps();\nplaceRoadside();", "await loadStage('Building the city…');\nplaceProps();\napplyLook(0);")
rep("const bench = (n) => {", "const bench = (n) => { _flN = 0; updateVehicleFx();")
rep("await loadStage('Warming up…'); // compile", "if (!window.__cjnFast) await loadStage('Warming up…'); // compile")
rep("try {\n  // 1. draw one of everything", "if (window.__cjnFast) { GFX.ready = true; setGfx(window.__cjnFast - 1); } else try {\n  // 1. draw one of everything")
rep(" renderFrame, staticLights,", " renderFrame, setGfx, GFX, applyLook, buildEnv, updateFx, staticLights,")
rep("  beam.target.updateMatrixWorld();\n}", "  beam.target.updateMatrixWorld(); rotorSound(state === 'running' && player.crashed ? THREE.MathUtils.smoothstep(heli.k, 2, 7) * 0.13 : 0);\n}")
(R.parent / 'night.html').write_text(s)
print('ok', len(s))
