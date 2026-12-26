"""Builds coast.html: the same game, engine and effects as night.html, with the Riviera world (world.js) and daylight."""
import re, pathlib
C = pathlib.Path(__file__).resolve().parent; N = C.parent / 'night'
SRC = {n: (N / n).read_text() for n in ['render.js', 'city.js', 'fx1.js', 'fx2.js', 'ui.css']}
def ed(n, a, b, k=1):
    assert SRC[n].count(a) == k, (n, SRC[n].count(a), a[:110]); SRC[n] = SRC[n].replace(a, b)
def edcut(n, a, b, new):
    s = SRC[n]; i = s.index(a); j = s.index(b, i + 1); SRC[n] = s[:i] + new + s[j:]
# the world, with shared pieces lifted from the city
city = SRC['city.js']; w = (C / 'world.js').read_text()
def lift(m):
    a, b = m.group(1).split('||'); i = city.index(a); return city[i:city.index(b, i + 1)]
SRC['city.js'] = re.sub(r'^//@city (.*)$', lift, w, flags=re.M) + "\nconst train = null;\n"
r = 'render.js'
ed(r, "const LAY = { WORLD: 0, GROUND: 1, PROBE: 2, FX: 3 };", "const LAY = { WORLD: 0, GROUND: 1, PROBE: 2, FX: 3, STATIC: 4 }, SEA = -2.7; // STATIC: what the baked sun shadows are drawn from")
# --- sky and haze
ed(r, "uBoltDir: { value: new THREE.Vector3(0.4, 0.3, 0.86) }, uFogD: { value: 0.0046 },", "uBoltDir: { value: new THREE.Vector3(0.4, 0.3, 0.86) }, uFogD: { value: 0.0009 }, uSunD: { value: new THREE.Vector3(-0.9, 0.3, 0.2) }, uSunC: { value: new THREE.Color(3, 2.5, 2) }, uDisc: { value: 0 }, uCloud: { value: 0.4 },")
edcut(r, "  // the glow of the city on the air", "const HAZE =", """  uniform vec3 uSunD, uSunC;
  // the air in a given direction: pale at the horizon, deep overhead, warm and bright towards the sun. The sky dome and the distance haze share it
  vec3 cityHaze(vec3 d){
    float up = clamp(d.y, 0.0, 1.0), mu = max(dot(d, uSunD), 0.0); vec3 c = mix(uHazeLo, uHazeHi, 1.0 - exp(-up * 3.4));
    return c + uGlow * (0.42 * pow(mu, 2.5) * exp(-up * 2.2) + 0.75 * pow(mu, 12.0) + 1.5 * pow(mu, 70.0));
  }`;
""")
ed(r, "uFogD * (0.55 + 0.45 * exp(-max(0.0, cameraPosition.y + vFogW.y * 0.5) * 0.03))", "uFogD * (0.6 + 0.4 * exp(-max(0.0, cameraPosition.y + vFogW.y * 0.5) * 0.02))")
edcut(r, "      vec2 p = d.xz / (up + 0.13)", "      gl_FragColor = vec4(c, 1.0);\n    }`,\n});", """      // fair-weather cloud, shaded by how much of itself lies between it and the sun; high streaks above
      vec2 p = d.xz / (up + 0.10) * 0.9 + vec2(uWT * 0.004, uWT * 0.0025), sd = normalize(uSunD.xz) * 0.16; float n1 = nz_f(p * 1.15 + nz_f(p * 2.6) * 0.55), n2 = nz_f((p + sd) * 1.15 + nz_f((p + sd) * 2.6) * 0.55), th = 0.66 - uCloud * 0.26, cl = smoothstep(th, th + 0.17, n1), thick = smoothstep(th, th + 0.42, n2), mu = max(dot(d, uSunD), 0.0);
      vec3 lit = uSunC * (0.36 * exp(-thick * 2.3) + 0.5 * pow(mu, 10.0) * (1.0 - cl * 0.6)) + uHazeHi * 0.65 + uHazeLo * 0.28; c = mix(c, lit, cl * smoothstep(0.015, 0.16, up) * 0.93);
      vec2 q = d.xz / (up + 0.3) * 1.4; float ci = smoothstep(0.52, 0.85, nz_f(vec2(q.x * 0.8 + q.y * 0.5, q.y * 3.6 - q.x * 1.4) + nz_f(q * 2.0))); c += uSunC * 0.07 * ci * (1.0 - cl) * smoothstep(0.08, 0.4, up);
      float ds = dot(d, uSunD); c += uSunC * (1.0 - cl * 0.9) * uDisc * (smoothstep(0.99985, 0.99996, ds) * 26.0 + smoothstep(0.998, 1.0, ds) * 0.7);
""")
ed(r, "varying vec3 vD; uniform float uWT; ${NOISE_GLSL}", "varying vec3 vD; uniform float uWT, uDisc, uCloud; ${NOISE_GLSL}")
ed(r, "uFogD: SKY.uFogD, uWT: WET.uWT, uRain: WET.uRain, uRefl", "uFogD: SKY.uFogD, uSunD: SKY.uSunD, uSunC: SKY.uSunC, uDisc: SKY.uDisc, uCloud: SKY.uCloud, ...SHU, uWT: WET.uWT, uRain: WET.uRain, uRefl")
ed(r, "cityHaze(vFogW / max(fl, 1e-3)), fogFactor); }", "cityHaze(vFogW / max(fl, 1e-3)), fogFactor); float ok = dot(gl_FragColor.rgb, vec3(1.0)); if (!(ok >= 0.0 && ok < 3000.0)) gl_FragColor.rgb = vec3(0.0); } // one bad pixel would spread through every reflection and blur")
# --- baked sun shadows for everything that doesn't move: one fine map round the junction, one for the whole coast
ed(r, "/* ------------------------------------------------------------------ every lit material gets", """/* ------------------------------------------------------------------ sun shadows of the town, hills and trees, drawn once per time of day */
const smRT = (n) => { const t = new THREE.WebGLRenderTarget(n, n, { depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }); t.depthTexture = new THREE.DepthTexture(n, n, THREE.UnsignedIntType); t.depthTexture.compareFunction = THREE.LessEqualCompare; t.depthTexture.minFilter = t.depthTexture.magFilter = THREE.LinearFilter; return t; };
const SM = { none: smRT(4), maps: null, cam: new THREE.OrthographicCamera() }; { const o = renderer.getRenderTarget(); renderer.setRenderTarget(SM.none); renderer.clear(); renderer.setRenderTarget(o); }
const SHU = { uSM0: { value: SM.none.depthTexture }, uSM1: { value: SM.none.depthTexture }, uSMM0: { value: new THREE.Matrix4() }, uSMM1: { value: new THREE.Matrix4() } };
const SHADOW_GLSL = `
  uniform highp sampler2DShadow uSM0, uSM1; uniform mat4 uSMM0, uSMM1;
  float sm_far(vec3 wp){ vec3 c = (uSMM1 * vec4(wp, 1.0)).xyz; if (min(c.x, c.y) < 0.002 || max(c.x, c.y) > 0.998 || c.z > 1.0) return 1.0; return textureLod(uSM1, vec3(c.xy, c.z), 0.0); }
  float sm_sun(vec3 wp, vec3 wn){ vec3 c = (uSMM0 * vec4(wp + wn * 0.12, 1.0)).xyz; float s = 0.0;
    if (min(c.x, c.y) > 0.004 && max(c.x, c.y) < 0.996) { for (int i = 0; i < 9; i++) { vec2 o = vec2(float(i % 3) - 1.0, float(i / 3) - 1.0) * 1.15 / 4096.0; s += textureLod(uSM0, vec3(c.xy + o, c.z), 0.0); } return s / 9.0; }
    c = (uSMM1 * vec4(wp + wn * 0.55, 1.0)).xyz; if (min(c.x, c.y) < 0.002 || max(c.x, c.y) > 0.998 || c.z > 0.999) return 1.0; for (int i = 0; i < 9; i++) { vec2 o = vec2(float(i % 3) - 1.0, float(i / 3) - 1.0) * 0.8 / 4096.0; s += textureLod(uSM1, vec3(c.xy + o, c.z), 0.0); } return s / 9.0; }`;
function bakeSun() {
  if (!SM.maps) SM.maps = [smRT(4096), smRT(PHONE ? 2048 : 4096)]; SHU.uSM0.value = SHU.uSM1.value = SM.none.depthTexture; const c = SM.cam, old = renderer.getRenderTarget(), su = renderer.shadowMap.needsUpdate, ro = WET.uReflOn.value; renderer.shadowMap.needsUpdate = false; WET.uReflOn.value = 0; c.layers.set(LAY.STATIC);
  [[0, 6, 4, 92, 420], [-40, 10, -110, 400, 1300]].forEach(([x, y, z, half, far], i) => { c.left = -half; c.right = half; c.top = half; c.bottom = -half; c.near = 1; c.far = far; c.position.set(x, y, z).addScaledVector(SUN_DIR, far * 0.55); c.up.set(0, 1, 0); c.lookAt(x, y, z); c.updateProjectionMatrix(); c.updateMatrixWorld(true); renderer.setRenderTarget(SM.maps[i]); renderer.clear(); renderer.render(scene, c); SHU['uSMM' + i].value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5 - (i ? 0.0009 : 0.0004), 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse); });
  renderer.setRenderTarget(old); renderer.shadowMap.needsUpdate = su; WET.uReflOn.value = ro; SHU.uSM0.value = SM.maps[0].depthTexture; SHU.uSM1.value = SM.maps[1].depthTexture;
}

/* ------------------------------------------------------------------ every lit material gets""")
ed(r, "THREE.ShaderChunk.lights_pars_begin = LIGHTS_GLSL + '\\n'", "THREE.ShaderChunk.lights_pars_begin = LIGHTS_GLSL + SHADOW_GLSL + '\\n'")
ed(r, "clSh = receiveShadow ? $1 : 1.0; directLight.color *= clSh;", "clSh = receiveShadow ? $1 : 1.0; clSh *= sm_sun(cameraPosition + geometryPosition * mat3(viewMatrix), normalize(vNormal) * mat3(viewMatrix) * faceDirection);\\n#ifdef LOCAL_SHADE\\n clSh *= f_shade;\\n#endif\\n directLight.color *= clSh;")
ed(r, "irradiance *= mix(0.35, 1.0, clSh); iblIrradiance *= mix(0.3, 1.0, clSh);", "irradiance *= mix(0.86, 1.0, clSh); iblIrradiance *= mix(0.84, 1.0, clSh);")
ed(r, "float clK = mix(0.3, 1.0, clSh);", "float clK = 1.0;")
# --- sun, probe, sea mirror
ed(r, "const SUN_DIR = new THREE.Vector3(0.22, 0.93, 0.3).normalize();", "const SUN_DIR = new THREE.Vector3(-0.9, 0.3, 0.2).normalize();")
ed(r, "sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.04;", "sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.05;")
ed(r, "  const old = renderer.getRenderTarget();\n  for (let i = 0; i < faces", "  const old = renderer.getRenderTarget(), ro = WET.uReflOn.value; WET.uReflOn.value = 0; SKY.uDisc.value = 0;\n  for (let i = 0; i < faces")
ed(r, "  renderer.setRenderTarget(old); renderer.shadowMap.needsUpdate = su;\n  if (probe.face >= 6)", "  renderer.setRenderTarget(old); renderer.shadowMap.needsUpdate = su; WET.uReflOn.value = ro;\n  if (probe.face >= 6)")
edcut(r, "function mirrorPlane() {", "function renderMirror() {", "function mirrorPlane() { mirror.n.set(0, 1, 0); mirror.p.set(camera.position.x, SEA, camera.position.z); }\nconst seaBox = new THREE.Box3(new THREE.Vector3(-2500, SEA - 1, -2500), new THREE.Vector3(-17, SEA + 1, 0)), _fr = new THREE.Frustum(), _frm = new THREE.Matrix4();\n")
# the reflection used to swallow the shadow update, so with the sea in shot nothing that moves had a shadow
ed(r, "renderer.setRenderTarget(RT.mirror); renderer.clear(); renderer.render(scene, mc);", "const su = renderer.shadowMap.needsUpdate; renderer.shadowMap.needsUpdate = false; renderer.setRenderTarget(RT.mirror); renderer.clear(); renderer.render(scene, mc); renderer.shadowMap.needsUpdate = su;")
ed(r, "function renderMirror() {\n", "function renderMirror() {\n  _fr.setFromProjectionMatrix(_frm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)); if (!_fr.intersectsBox(seaBox)) return; // no water in shot\n")
ed(r, "if (d2 > 75 * 75)", "if (d2 > 45 * 45)")
ed(r, "  renderer.setRenderTarget(RT.main); renderer.clear();", "  SKY.uDisc.value = 1; renderer.setRenderTarget(RT.main); renderer.clear();")
ed(r, "pn * min(dist * 0.32, 5.0)", "pn * min(dist * 0.22, 9.0)"); ed(r, "1.0 - smoothstep(0.35, 1.5, abs(off))", "1.0")
# --- sun shafts through the air
ed(r, "`${DEPTH_GLSL} ${LIGHTS_GLSL} ${NOISE_GLSL} uniform float uDens, uWT, uSteps; varying vec2 vUv;", "`${DEPTH_GLSL} ${LIGHTS_GLSL} ${SHADOW_GLSL} ${NOISE_GLSL} uniform vec3 uSunD, uSunC; uniform float uDens, uWT, uSteps; varying vec2 vUv;")
ed(r, "      ivec2 c = lg_cell(p); if (c.x < 0) continue;\n      bool e = false;", "      acc += uSunC * (0.10 + 1.5 * pow(max(dot(dir, uSunD), 0.0), 6.0)) * sm_far(p) * step(p.x < -302.0 && abs(p.z + 360.0) < 12.0 ? 1.0 : 0.0, 0.5) * dn * dt;\n      ivec2 c = lg_cell(p); if (c.x < 0) continue;\n      bool e = false;")
ed(r, "float D = min(z * len, 120.0)", "float D = min(z * len, 150.0)")
# --- fire: broad, round-bottomed tongues that merge into a sheet
ed('fx1.js', "float w = mix(0.42, 0.05, pow(h, 0.8)) * (0.6 + 0.8 * n)", "float w = mix(0.5, 0.04, pow(h, 0.75)) * (0.45 + 1.05 * n) * sqrt(clamp(h * 4.5, 0.0, 1.0))"); ed('fx1.js', "smoothstep(0.0, 0.18, h)", "smoothstep(0.02, 0.4, h)")
ed('fx1.js', "vA = aAlpha * smoothstep(0.35, 1.6, vZ);", "vA = aAlpha * ${kind === 'smoke' ? 'smoothstep(1.2, 6.5, vZ)' : 'smoothstep(0.35, 1.6, vZ)'};"); ed('fx1.js', "tyre: { c: lin('#c3c8cf'), s0: 0.6, s1: 4.2, a: 0.34", "tyre: { c: lin('#ece8e0'), s0: 0.6, s1: 4.2, a: 0.24")
# --- lens
ed(r, "r *= smoothstep(0.35, 2.2, max(r.r, max(r.g, r.b)));", "r *= smoothstep(1.6, 5.0, max(r.r, max(r.g, r.b)));"); ed(r, "(1.0 - smoothstep(0.8, 3.0, l))", "(1.0 - 0.6 * smoothstep(2.0, 6.0, l))")
ed(r, "uVig: { value: 0.34 }", "uVig: { value: 0.26 }"); ed(r, "uGrain: { value: 0.018 }", "uGrain: { value: 0.012 }")
edcut(r, "/* ------------------------------------------------------------------ three nights, one per run */", "let lookIdx = -1;", """/* ------------------------------------------------------------------ three times of day, one per run */
// el, az: the sun's height and bearing in degrees (270 = due west, out to sea)
const LOOKS = [
  { name: 'Golden hour', el: 18, az: 234, sunC: [1.0, 0.72, 0.42], sunI: 13.5, lo: [0.80, 0.67, 0.53], hi: [0.10, 0.27, 0.58], glow: [1.25, 0.68, 0.28], cloud: 0.42, fog: 0.0005, dens: 0.0006, hemi: '#a9c0e8', gnd: '#8a7358', hemiI: 0.35, exp: 0.9, tint: [1.045, 1.0, 0.95], shad: [0.95, 0.99, 1.07], sat: 1.12, night: 0.12, rain: 0, lens: 0 },
  { name: 'High noon', el: 47, az: 216, sunC: [1.0, 0.93, 0.82], sunI: 14.5, lo: [0.62, 0.78, 0.92], hi: [0.085, 0.24, 0.62], glow: [0.55, 0.5, 0.42], cloud: 0.5, fog: 0.00045, dens: 0.0003, hemi: '#b4d0ff', gnd: '#9a8a70', hemiI: 0.4, exp: 0.74, tint: [1.01, 1.0, 0.99], shad: [0.94, 1.0, 1.06], sat: 1.14, night: 0, rain: 0, lens: 0 },
  { name: 'Last light', el: 6, az: 238, sunC: [1.0, 0.44, 0.17], sunI: 8.5, lo: [0.72, 0.36, 0.25], hi: [0.075, 0.095, 0.25], glow: [1.5, 0.48, 0.13], cloud: 0.62, fog: 0.0009, dens: 0.0010, hemi: '#8f8fc8', gnd: '#6a4c48', hemiI: 0.4, exp: 1.18, tint: [1.05, 0.985, 0.97], shad: [0.93, 0.95, 1.13], sat: 1.14, night: 1, rain: 0, lens: 0 },
];
""")
ed(r, "hemi.intensity = L.hemiI; sun.color.set(L.sun); sun.intensity = L.sunI; storm.sunI = L.sunI;", """hemi.intensity = L.hemiI; sun.color.setRGB(...L.sunC); sun.intensity = L.sunI; storm.sunI = L.sunI; { const e = L.el * Math.PI / 180, a = L.az * Math.PI / 180; SUN_DIR.set(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)); SUN_OFFSET.copy(SUN_DIR).multiplyScalar(120); }
  SKY.uSunD.value.copy(SUN_DIR); SKY.uSunC.value.setRGB(...L.sunC).multiplyScalar(L.sunI / Math.PI); SKY.uCloud.value = L.cloud; NK = Math.max(0.2, L.night);""")
ed(r, "  storm.on = L.bolt;", "  storm.on = 0;"); ed(r, "if (cityReady) { cityLook(i); buildEnv(); }", "if (cityReady) { cityLook(i); bakeSun(); buildEnv(); }")
ed(r, "let lookIdx = -1;", "let lookIdx = -1, NK = 0.2; // NK: how much vehicle lamps show up against the daylight")
# --- crisper picture: less blur, fringing and glow, contrast-aware sharpening, steady shading noise
ed(r, "ca = (uCA + 0.0011) * (0.1 + r2 * 4.0)", "ca = uCA * (0.1 + r2 * 4.0)")
ed(r, "uBloom: { value: 0.075 }", "uBloom: { value: 0.045 }")
SRC[r] = SRC[r].replace("uGrain: { value: 0.012 }", "uGrain: { value: 0.004 }").replace("uVig: { value: 0.26 }", "uVig: { value: 0.17 }")
ed(r, "CAMU.uFr.value = frameNo % 64;", "CAMU.uFr.value = 0;")
ed(r, "clamp(0.55 * (1 / 60)", "clamp(0.13 * (1 / 60)"); ed(r, "0.15, 1.2); // a cut", "0.03, 0.35); // a cut"); ed(r, "player.boosting ? 0.05 : 0;", "player.boosting ? 0.018 : 0;"); ed(r, "own ? 2.75 : 0);", "own ? 3.6 : 0);")
ed(r, "rad = 0.013 * uAmt", "rad = 0.0055 * uAmt")
edcut(r, "    if (rg > max(0.05, mx * 0.13))", "    c += (h(gl_FragCoord.xy", """    if (rg > max(0.09, mx * 0.22)) { vec2 g = vec2(ls - ln, le - lw); vec2 dir = normalize(g + 1e-5) * uPx; vec3 a = 0.5 * (texture2D(tC, vUv + dir * 0.33).rgb + texture2D(tC, vUv - dir * 0.33).rgb); c = mix(m, a, uAA); }
    { vec3 lo = min(m, min(min(n, s), min(e, w))), hi = max(m, max(max(n, s), max(e, w))), amp = sqrt(clamp(min(lo, 1.0 - hi) / max(hi, vec3(1e-3)), 0.0, 1.0)), k = -amp * uSharp; c = clamp((c + (n + s + e + w) * k) / (1.0 + 4.0 * k), 0.0, 1.0); } // sharpens texture, leaves hard edges alone
""")
ed(r, "uTime: { value: 0 }, uGrain: { value: 0.004 } }, `uniform sampler2D tC; uniform vec2 uPx; uniform float uTime, uGrain;", "uTime: { value: 0 }, uGrain: { value: 0.004 }, uAA: { value: 0.8 }, uSharp: { value: 0.15 } }, `uniform sampler2D tC; uniform vec2 uPx; uniform float uTime, uGrain, uAA, uSharp;")
# reflections: sharper on the cars, one side of the box at a time so no frame is slower than the next; the sea mirrors the town, boats and trees only
ed(r, "new THREE.WebGLCubeRenderTarget(128,", "new THREE.WebGLCubeRenderTarget(PHONE ? 128 : 256,")
ed(r, "function updateProbe(pos, faces = 2) {", "function updateProbe(pos, faces = 1) {")
ed(r, "  if (probe.face >= 6) { probe.face = 0;", "  if (probe.face >= 6 && faces === 1 && !probe.wait) { probe.wait = 1; return; }\n  if (probe.face >= 6) { probe.wait = 0; probe.face = 0;")
ed(r, "FX: 3, STATIC: 4 }", "FX: 3, STATIC: 4, MIRROR: 5, SOFT: 6 }")
SRC[r] = SRC[r].replace("mirror.cam.layers.set(LAY.WORLD); mirror.cam.layers.enable(LAY.FX);", "mirror.cam.layers.set(LAY.MIRROR);")
ed(r, "mc.far = 900;", "mc.far = 700;")
# --- phones: the same picture from far fewer sums per pixel
ed(r, "const NOISE_GLSL = `", """const NOISE_TEX = (() => { // every cloudy pattern in the game, worked out once and looked up from then on. R: four layers of detail, G: one
  if (!PHONE) return null; const N = 1024, C = 32, h = new Float32Array(256 * 256); let s = 1234567; for (let i = 0; i < h.length; i++) { s = (s * 16807) % 2147483647; h[i] = s / 2147483647; }
  const d = new Uint8Array(N * N * 4), n = (x, y, per, o) => { const i = Math.floor(x), j = Math.floor(y); let f = x - i, g = y - j; f = f * f * (3 - 2 * f); g = g * g * (3 - 2 * g); const a = (p, q) => h[(((q % per) + o) & 255) * 256 + (((p % per) + o * 3) & 255)]; return (a(i, j) * (1 - f) + a(i + 1, j) * f) * (1 - g) + (a(i, j + 1) * (1 - f) + a(i + 1, j + 1) * f) * g; };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const u = x / N * C, v = y / N * C, k = (y * N + x) * 4, a = n(u, v, C, 0); d[k] = 255 * (a * 0.5 + n(u * 2, v * 2, C * 2, 11) * 0.27 + n(u * 4, v * 4, C * 4, 23) * 0.15 + n(u * 8, v * 8, 256, 37) * 0.08); d[k + 1] = 255 * a; d[k + 3] = 255; }
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
})(); if (PHONE) MAT_UNIFORMS.uNz = { value: NOISE_TEX };
const NOISE_HQ = `""")
ed(r, "nz_n(p * 8.3 + 1.7) * 0.08; }`;", """nz_n(p * 8.3 + 1.7) * 0.08; }`;
const NOISE_GLSL = !PHONE ? NOISE_HQ : NOISE_HQ.slice(0, NOISE_HQ.indexOf('float nz_n(')) + 'uniform sampler2D uNz; float nz_n(vec2 p){ return texture(uNz, p * 0.03125).g; } float nz_f(vec2 p){ return texture(uNz, p * 0.03125).r; }';""")
ed(r, "for (int k = 0; k < 4; k++) {\n        if (clEnd) break;", "for (int k = 0; k < ${PHONE ? 1 : 4}; k++) {\n        if (clEnd) break;")
ed(r, "renderer.shadowMap.type = THREE.PCFSoftShadowMap;", """const PHONE = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
renderer.shadowMap.type = PHONE ? THREE.BasicShadowMap : THREE.PCFSoftShadowMap;
if (PHONE) { const a = 'shadow = texture2DCompare( shadowMap, shadowCoord.xy, shadowCoord.z );', c = THREE.ShaderChunk.shadowmap_pars_fragment; if (c.includes(a)) THREE.ShaderChunk.shadowmap_pars_fragment = c.replace(a, '{ float an = 6.2832 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); vec2 o = vec2(cos(an), sin(an)) * 1.1 / shadowMapSize, q = vec2(-o.y, o.x); shadow = 0.25 * (texture2DCompare(shadowMap, shadowCoord.xy + o, shadowCoord.z) + texture2DCompare(shadowMap, shadowCoord.xy - o, shadowCoord.z) + texture2DCompare(shadowMap, shadowCoord.xy + q * 0.6, shadowCoord.z) + texture2DCompare(shadowMap, shadowCoord.xy - q * 0.6, shadowCoord.z)); }'); }""")
ed(r, "const SHU = {", "const SMT = PHONE ? ['i < 4', 'vec2(float(i % 2) - 0.5, float(i / 2) - 0.5) * 1.5', '4.0'] : ['i < 9', 'vec2(float(i % 3) - 1.0, float(i / 3) - 1.0) * 1.15', '9.0'];\nconst SHU = {")
SRC[r] = SRC[r].replace("for (int i = 0; i < 9; i++) { vec2 o = vec2(float(i % 3) - 1.0, float(i / 3) - 1.0) * 1.15 / 4096.0;", "for (int i = 0; ${SMT[0]}; i++) { vec2 o = ${SMT[1]} / 4096.0;").replace("for (int i = 0; i < 9; i++) { vec2 o = vec2(float(i % 3) - 1.0, float(i / 3) - 1.0) * 0.8 / 4096.0;", "for (int i = 0; ${SMT[0]}; i++) { vec2 o = ${SMT[1]} * 0.7 / 4096.0;").replace("return s / 9.0;", "return s / ${SMT[2]};"); assert SRC[r].count("${SMT[2]}") == 2 and SRC[r].count("${SMT[0]}") == 2
# the sky goes in last, only where nothing covers it
ed(r, "sky.renderOrder = -10;", "sky.renderOrder = 6;")
# --- particles
# phones: smoke and flames are soft, so they are drawn at half size and laid over the picture; sparks and lamps stay sharp
ed('fx1.js', "ivec2(gl_FragCoord.xy), 0).x, s =", "ivec2(gl_FragCoord.xy * uSoft), 0).x, s =")
ed('fx1.js', "this.points.layers.set(LAY.FX);", "this.points.layers.set(PHONE && (kind === 'smoke' || kind === 'fire') ? LAY.SOFT : LAY.FX); if (PHONE && add) { const m = this.mat; m.blending = THREE.CustomBlending; m.blendSrc = THREE.SrcAlphaFactor; m.blendDst = THREE.OneFactor; m.blendSrcAlpha = THREE.ZeroFactor; m.blendDstAlpha = THREE.OneFactor; }")
ed('fx1.js', "softPool.setScale(s); sparkPool.setScale(s); firePool.setScale(s);", "const q = PHONE ? 0.5 : 1; softPool.setScale(s * q); sparkPool.setScale(s); firePool.setScale(s * q);")
ed(r, "renderer.setRenderTarget(RT.a); renderer.render(scene, fxCam); scene.background = bg;", """if (PHONE && (softPool.points.visible || firePool.points.visible || flameMesh.visible)) {
    if (!RT.soft) { RT.soft = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); }
    const w = RT.a.width >> 1, h = RT.a.height >> 1; if (RT.soft.width !== w || RT.soft.height !== h) RT.soft.setSize(w, h);
    const ca = renderer.getClearAlpha(); renderer.getClearColor(_ccS); renderer.setClearColor(0x000000, 0); renderer.setRenderTarget(RT.soft); renderer.clear(); FXU.uSoft.value = 2; fxCam.layers.set(LAY.SOFT); renderer.render(scene, fxCam); fxCam.layers.set(LAY.FX); FXU.uSoft.value = 1; renderer.setClearColor(_ccS, ca);
    softMat.uniforms.tA.value = RT.soft.texture; softMat.uniforms.uPx.value.set(1 / w, 1 / h); blit(softMat, RT.a);
  }
  renderer.setRenderTarget(RT.a); renderer.render(scene, fxCam); scene.background = bg;""")
ed(r, "function renderMirror() {\n", """const _ccS = new THREE.Color(), softMat = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: { tA: { value: null }, uPx: { value: new THREE.Vector2() } }, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: 'uniform sampler2D tA; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tA, vUv); }' });
function renderMirror() {\n""")
# sparks and smoke: only what's alive is worked through and sent to the graphics card
ed('fx1.js', "this.max = max; this.head = 0;", "this.max = max; this.head = 0; this.low = 0; this.top = 0;")
ed('fx1.js', "emit(o) { const p = this.p[this.head]; this.head = (this.head + 1) % this.max;", "emit(o) { let i = this.low; while (i < this.max && this.p[i].life > 0) i++; if (i < this.max) { this.low = i + 1; } else { i = this.head; this.head = (this.head + 1) % this.max; } if (i >= this.top) this.top = i + 1; const p = this.p[i];")
ed('fx1.js', "let live = 0, top = 0;", "let live = 0, top = 0; if (!this.top && !this.wasLive) { this.points.visible = false; return 0; }")
ed('fx1.js', "for (let i = 0; i < this.max; i++) {\n      const p = this.p[i];", "for (let i = 0; i < this.top; i++) {\n      const p = this.p[i];")
ed('fx1.js', "if (p.age >= p.life) { p.life = 0; this.alpha[i] = 0; continue; } live++; top = i;", "if (p.age >= p.life) { p.life = 0; this.alpha[i] = 0; if (i < this.low) this.low = i; continue; } live++; top = i + 1;")
ed('fx1.js', "this.wasLive = live; if (this.points.visible) this.flush(); return live;", "this.wasLive = live; if (this.points.visible) this.flush(); this.top = top; return live;")
ed('fx1.js', "flush() { const A = this.geo.attributes; for (const a in A) if (a !== 'position' || !this.vel) A[a].needsUpdate = true; }", "flush() { const A = this.geo.attributes, n = Math.max(1, this.top); for (const a in A) if (a !== 'position' || !this.vel) { A[a].clearUpdateRanges(); A[a].addUpdateRange(0, n * A[a].itemSize); A[a].needsUpdate = true; } if (this.vel) this.geo.instanceCount = n; else this.geo.setDrawRange(0, n); }")
ed('fx1.js', "clear() { for (const p of this.p) p.life = 0; }", "clear() { for (const p of this.p) p.life = 0; this.low = 0; }")
ed('fx1.js', "vec3 amb = cityHaze(vec3(0.0, 0.35, 0.94)) * 1.5 + vec3(0.02), dir = vec3(0.0, 0.02, 0.0), L;", "vec3 amb = cityHaze(vec3(0.0, 0.35, 0.94)) * 0.9 + uSunC * 0.42, dir = uSunD * 4.0, L;")
ed('fx1.js', "vL = amb * 2.2 / (2.2 + dot(amb, vec3(0.3, 0.5, 0.2)));", "vL = amb * 5.0 / (5.0 + dot(amb, vec3(0.3, 0.5, 0.2)));")
ed('fx1.js', "body * vA * softK(vZ, 0.5) * (1.0 - vF * 0.4) * (vS > 2.6 ? 0.85 : 1.0)", "body * vA * softK(vZ, 0.5) * (1.0 - vF * 0.4) * (vS > 2.6 ? 1.9 : 2.2)")
ed('fx1.js', "black: { c: lin('#4b4745'), s0: 1.0, s1: 6.8, a: 0.42", "black: { c: lin('#37322e'), s0: 1.0, s1: 7.4, a: 0.6"); ed('fx1.js', "dust: { c: lin('#a9adb4')", "dust: { c: lin('#b9a88c')")
ed('fx2.js', "spray = realClock - sprayT > 0.05;", "spray = false;"); ed('fx2.js', "mk(9000, rainMat,", "mk(1, rainMat,"); ed('fx2.js', "mk(1600, splashMat,", "mk(1, splashMat,")
ed('fx2.js', "k = (broke > 1.1 ? 0 : 1) * flick;", "k = (broke > 1.1 ? 0 : 1) * flick * NK;"); ed('fx2.js', "const k = (br ? 1 : 0.3) * flick,", "const k = (br ? 1 : 0.3) * flick * Math.max(0.45, NK),")
ed('fx2.js', "opacity: 0.8, depthWrite", "opacity: 0.62, depthWrite")
# --- interface
SRC['ui.css'] = SRC['ui.css'].replace('</style>', """
@media (max-width: 600px) and (min-height: 521px) { .flash { bottom: calc(118px + env(safe-area-inset-bottom, 0px)) !important; } .boostmeter { top: calc(112px + env(safe-area-inset-top, 0px)); } .sbtn { height: clamp(84px, 12vh, 116px); background: rgba(22,25,33,.34); border-color: rgba(244,241,232,.25); } body.touchmode .hud-bl { bottom: calc(clamp(84px, 12vh, 116px) + 30px + env(safe-area-inset-bottom, 0px)); } }
body.touchmode[data-ui="running"] .tune-toggle { display: block; } body.touchmode .tune-toggle { right: auto; bottom: auto; left: calc(14px + env(safe-area-inset-left, 0px)); top: calc(152px + env(safe-area-inset-top, 0px)); padding: 9px 12px; font-size: 12px; }
@media (max-width: 1199px) and (min-height: 521px) { .title-wrap { grid-template-columns: minmax(0, 1fr); } } @media (max-width: 719px) and (min-height: 521px) { .card.title-card { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 600px) { .title-wrap { width: 100%; } .card.title-card { padding: 18px 16px; box-sizing: border-box; min-width: 0; max-width: 100%; } }
/* ---- Riviera: sea-blue ink and sunlit yellow */
:root { --panel-solid: rgba(8, 34, 48, 0.88); --yellow: #FFD25E; --ink-dim: #B9D0D8; } body { background: #0c2f40; }
.logo-type em { color: #FFD25E; -webkit-text-stroke: 0; text-shadow: 0 10px 60px rgba(0,30,45,.45); animation: none; } .logo-type { text-shadow: 0 4px 40px rgba(0,30,45,.5); }
.splash { background: linear-gradient(180deg, #0b3a52, #0f5a6b 58%, #e0935a 58.2%, #f3c98a); } .title-ov { background: linear-gradient(90deg, rgba(4,26,38,.5), rgba(4,26,38,0) 50%, rgba(4,26,38,.35)); } .overlay:not(.title-ov) { background: linear-gradient(180deg, rgba(4,26,38,.15), rgba(4,26,38,.5)); }
.score-row.total .v { text-shadow: 0 1px 3px rgba(0,0,0,.8), 0 0 24px rgba(0,20,30,.6); } .tag, .logo .eyebrow { text-shadow: 0 1px 10px rgba(0,25,35,.8); } .flash { text-shadow: 0 0 30px rgba(255,80,30,.8); }
</style>""")
# --- run the shared build with those sources
b = (N / 'assemble.py').read_text()
def edb(a, x, k=1):
    global b
    assert b.count(a) == k, ('assemble', b.count(a), a[:110]); b = b.replace(a, x)
edb("R = pathlib.Path(__file__).resolve().parent; s =", "s =")
edb("f = lambda n: (R / n).read_text()", "f = lambda n: SRC[n]"); edb("(R.parent / 'night.html')", "(R.parent / 'coast.html')")
i = b.index('rep("  beam.target.updateMatrixWorld();'); b = b[:i] + b[b.index('\n', i) + 1:]
edb("function openAir(x, z) { return ", "function openAir(x, z) { return inSea(x, z) || ")
i = b.index("const TITLE_SHOTS = ["); j = b.index("]; const titleCam", i)
b = b[:i] + """const TITLE_SHOTS = [
  { p0: [-58, 3.2, -46], p1: [-36, 4.4, -33], l0: [-6, 5, 18], l1: [6, 7.5, 24], T: 16 }, { p0: [-262, 14.2, -354.5], p1: [-205, 14.6, -355], l0: [-90, 7, -250], l1: [-60, 5, -200], T: 15 }, { p0: [-128, 1.5, 15.4], p1: [-96, 1.8, 14.8], l0: [-40, 4, 4], l1: [-10, 6, 6], T: 15 }, { p0: [-7.6, 13.6, -190], p1: [-5.5, 9.8, -140], l0: [6, 6, -10], l1: [12, 9, 20], T: 15 },
""" + b[j:]
edb("Downtown · Junction 1", "Porto Sereno · Junction 1"); edb("Crash Junction Midnight</title>", "Crash Junction Riviera</title>"); edb("Downtown junction at night, 3D scene", "Harbour-town junction on the coast, 3D scene")
edb("Out of the tunnel, round the bend and down the hill into a packed downtown junction. You have 10 seconds of boost to time your arrival.", "Out of the cliff tunnel, round the bay and down the hill to a packed harbour crossroads. You have 10 seconds of boost to time your arrival.")
edb("cjn-gfx", "cjr-gfx"); edb("'cjn-best'", "'cjr-best'")
edb("(R.parent / 'coast.html').write_text(s)", '''rep("  world.step(dt);\\n  // safety net", "  for (const v of vehicles) if (v.state === 'loose') harbour(v, dt);\\n  if (player.crashed) harbour(player.veh, dt); flotsam();\\n  world.step(dt);\\n  // safety net")
rep("  for (const v of vehicles) if (v.state === 'loose') tyres(v, dt);\\n  if (player.crashed) tyres(player.veh, dt);", "  for (const v of vehicles) if (v.state === 'loose' && !v.wet) tyres(v, dt);\\n  if (player.crashed && !player.veh.wet) tyres(player.veh, dt);")
rep("spillRng = rng(9091); spillT = 0;", "spillRng = rng(9091); spillT = 0; if (player.veh) { player.veh.wet = 0; player.veh.sunk = false; } if (player.body) player.body.collisionFilterMask = MASK_ALL;")
rep("const n = Math.min(80, 26 * R) * I * dt;", "const n = Math.min(150, 44 * R) * I * dt;"); rep("s0: (1.3 + Math.random() * 1.1) * (0.5 + I * 0.6), s1: 0.5, a: 0.75,", "s0: (1.5 + Math.random() * 1.05) * (0.5 + I * 0.5), s1: 0.7, a: 0.5,")
rep("    _tgtLook.set(mp.x + _fwd.x * 10, mp.y + 0.9, mp.z + _fwd.z * 10);", "    const bay = THREE.MathUtils.smoothstep(mp.x, -300, -270) * (1 - THREE.MathUtils.smoothstep(mp.z, -120, -60)); _tgtPos.y += 0.85 * bay; // above the bay the camera rides a little higher and leans towards the water\\n    _tgtLook.set(mp.x + _fwd.x * 10 - _fwd.z * 0.9 * bay, mp.y + 0.9 + 0.45 * bay, mp.z + _fwd.z * 10 + _fwd.x * 0.9 * bay);")
rep("        const dx = c.x - b.position.x, dz = c.z - b.position.z;\\n        if (dx * dx + dz * dz > (hl + c.r + 1) ** 2) continue;", "        const cx = c.wall ? THREE.MathUtils.clamp(b.position.x, c.x - c.ex, c.x + c.ex) : c.x, cz = c.wall ? THREE.MathUtils.clamp(b.position.z, c.z - c.ez, c.z + c.ez) : c.z, dx = cx - b.position.x, dz = cz - b.position.z;\\n        if (dx * dx + dz * dz > (hl + c.r + 1) ** 2 || (c.wall && b.position.y - u.t.H * 0.5 > 1.1)) continue;")
rep("let nx = px - c.x, nz = pz - c.z; const dist", "let nx = px - cx, nz = pz - cz; const dist")
rep("if (sp > (c.small ? 2.2 : 9) && u.t.mass > 900) { // snap it", "if (sp > (c.wall ? 3.4 : c.small ? 2.2 : 9) && u.t.mass > 900) { // snap it")
rep("const ls = c.small ? 0.06 : 0.3; ox", "const ls = c.wall ? 0.16 : c.small ? 0.06 : 0.3; if (c.wall) puff(pos, 'dust'); if (c.wall && u.isPlayer && !player.crashed) crash({ body: null }); ox")
rep("fxState.flash = 0.35;", "fxState.flash = 0.16;")
rep("    if (v.state === 'gone') continue;\\n    let w = 0;", "    if (v.state === 'gone' || v.sunk) continue; // nothing left to look at under the water\\n    let w = 0;")
rep("  _ac.multiplyScalar(1 / ws);", "  _ac.multiplyScalar(1 / ws); _ac.y = Math.max(_ac.y, 0.6);")
# photographed surfaces
rep("const MAT_UNIFORMS = { ...LU,", PHOTOJS + "const MAT_UNIFORMS = { ...LU, ...PHOTO,")
rep("CFG.dof && GFX.level < 2 ? 1 : 0", "CFG.dof && Q.dof ? 1 : 0")
# tall phone screens: sit back and higher so the car clears the buttons
# broken glass and paint flakes: one batch each, not one object per flake
rep("const shards = [];", """const shards = [], FLAKE = {};
function flakeSync() {
  if (!FLAKE.paint) { const mk = (mat, cast) => { const im = new THREE.InstancedMesh(shardGeo, mat, 440); im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.setColorAt(0, new THREE.Color(1, 1, 1)); im.instanceColor.setUsage(THREE.DynamicDrawUsage); im.frustumCulled = false; im.castShadow = cast; im.count = 0; im.visible = false; scene.add(im); return im; }; FLAKE.paint = mk(new THREE.MeshStandardMaterial({ metalness: 0.5, roughness: 0.4 }), !PHONE); FLAKE.glass = mk(glassShardMat, false); }
  FLAKE.paint.count = FLAKE.glass.count = 0;
  for (const s of shards) { const o = s.mesh, k = o.userData.flake; if (!k) continue; const im = FLAKE[k]; if (im.count >= 440) continue; o.updateMatrix(); o.matrix.toArray(im.instanceMatrix.array, im.count * 16); o.userData.col.toArray(im.instanceColor.array, im.count * 3); im.count++; }
  for (const k in FLAKE) { const im = FLAKE[k]; im.visible = im.count > 0; if (im.count) for (const [a, n] of [[im.instanceMatrix, 16], [im.instanceColor, 3]]) { a.clearUpdateRanges(); a.addUpdateRange(0, im.count * n); a.needsUpdate = true; } }
}
const WHITE = new THREE.Color(1, 1, 1);""")
rep("    const m = new THREE.Mesh(shardGeo, kind === 'glass' ? glassShardMat : colourMat);\\n    m.position.copy(point); m.castShadow = kind !== 'glass';", "    const m = new THREE.Object3D(); m.userData.flake = kind === 'glass' || !colourMat ? 'glass' : 'paint'; m.userData.col = m.userData.flake === 'glass' ? WHITE : colourMat.color;\\n    m.position.copy(point);")
rep("    scene.add(m);\\n    const a = Math.random() * Math.PI * 2, up = 0.25 + Math.random() * 0.7;", "    const a = Math.random() * Math.PI * 2, up = 0.25 + Math.random() * 0.7;")
rep("  softPool.update(dt); sparkPool.update(dt); firePool.update(dt);", "  charStep(); flakeSync(); softPool.update(dt); sparkPool.update(dt); firePool.update(dt);")
rep("const DETAIL_NEAR2 = 100 * 100, DETAIL_FAR2 = 120 * 120;", "const DETAIL_NEAR2 = PHONE ? 32 * 32 : 100 * 100, DETAIL_FAR2 = PHONE ? 38 * 38 : 120 * 120;")
# scorching a burnt-out trailer's paint is thousands of sums: do a few hundred corners a frame while the last flames cover it
rep("function charPaint(m, darkDeck) {", """const charJobs = [];
function charPaint(m, darkDeck) { charJobs.push({ m, darkDeck, i: 0 }); }
function charStep() { let left = 500; while (charJobs.length && left > 0) { const J = charJobs[0], n = J.m.geometry.attributes.color.array.length / 3, k = Math.min(left, n - J.i); charPaintPart(J.m, J.darkDeck, J.i * 3, (J.i + k) * 3); J.i += k; left -= Math.max(1, k); if (J.i >= n) charJobs.shift(); } }
function charPaintPart(m, darkDeck, from, to) {""")
rep("  for (let i = 0; i < a.length; i += 3) {\\n    const x = pos[i], y = pos[i + 1], z = pos[i + 2], t = (y - bb.min.y) / span;", "  for (let i = from; i < to; i += 3) {\\n    const x = pos[i], y = pos[i + 1], z = pos[i + 2], t = (y - bb.min.y) / span;")
# simulated fire
rep("/* ------------------------------------------------------------------ fire: ignition, growth, spread, burn damage, tanker explosions */", FLAMEJS + "/* ------------------------------------------------------------------ fire: ignition, growth, spread, burn damage, tanker explosions */")
i = s.index("function emitFlame(p, big, I) {"); j = s.index("  // glowing embers lifting off the fire", i)
s = s[:i] + "function emitFlame(p, big, I) {\\n  for (let i = 0; i < 6; i++) fireRng(); // the flames themselves are drawn by syncFlames; the dice are still rolled so every pile-up burns, spreads and scores exactly as before\\n" + s[j:]
rep("if (Math.random() < 0.3 * I + 0.05) {", "if (Math.random() < 0.13 * I + 0.03) {")
i = s.index("  const n = Math.min(150, 44 * R) * I * dt;"); j = s.index("  u.smokeT = (u.smokeT || 0) - dt;", i); s = s[:i] + s[j:]
i = s.index("  for (let i = 0, n = Math.round(170 * (0.25 + 0.75 * pw)); i < n; i++) {"); j = s.index("  for (let i = 0, n = Math.round(30 * sc)", i)
s = s[:i] + "  for (let i = 6 * Math.round(170 * (0.25 + 0.75 * pw)); i > 0; i--) fireRng();\\n  flameBlast(c, sc);\\n" + s[j:]
rep("_fp.copy(flamePoint(u, _fp)); _fp.y += 1.6; puff(_fp, 'black'); }", "_fp.copy(flamePoint(u, _fp)); _fp.y += 2.3; if (Math.random() < (PHONE ? 0.4 : 0.7)) puff(_fp, 'black'); }")
rep("function clearFires() {", "function clearFires() { FLAME.blasts.length = 0; charJobs.length = 0; ")
rep("  updateParticles(dtReal * timeScale);", "  updateParticles(dtReal * timeScale); syncFlames(dtReal * timeScale);")
rep("function render() { if (particleSys) particleSys.setScale(pScale);", "function render() { if (particleSys) { particleSys.setScale(pScale); flameMesh.material.uniforms.uPx.value = pScale * (PHONE ? 0.5 : 1); }")
# copying a material used to turn every picture it knew about into text and back (three.js clones userData through JSON): most of a second, each time a car became a wreck
rep("const shellBodyMat = new THREE.MeshStandardMaterial({ ", "const shellBodyMat = new THREE.MeshStandardMaterial({ shadowSide: THREE.BackSide, ")
rep("const SHARED_GEO = ", """{ const P = THREE.Material.prototype, copy = P.copy; P.copy = function (src) { const u = src.userData; src.userData = {}; try { copy.call(this, src); } finally { src.userData = u; } this.userData = { ...u }; return this; }; }
const SHARED_GEO = """)
rep("const fmt = (n) => '$' + Math.round(n).toLocaleString('en-US');", "const _nf = new Intl.NumberFormat('en-US'), fmt = (n) => '$' + _nf.format(Math.round(n));")
# the rehearsal is drawn wherever it happens to be, and long enough to see a car turn into a wreck, so nothing is left to prepare during a real crash
rep("    for (let i = 0; i < 24; i++) { tick(1 / 30); if (i % 6 === 0) await loadStage('Warming up…'); }", """    const shy = [], showAll = () => scene.traverse((o) => { if (o.isMesh && o.frustumCulled) { o.frustumCulled = false; shy.push(o); } });
    const trs = [true, false].map((k) => vehicles.find((v) => v.state === 'driven' && v.tractor && v.isTank === k)).filter(Boolean); for (const v of trs) { makeLoose(v); ignite(v, 0.9); } dropPuddle(dv.body.position.x, dv.body.position.z, 1); igniteSpill(puddles[0]); flameBlast(dv.body.position, 0.5); burst(dv.body.position, 6, glassShardMat, 3, 'glass'); burst(dv.body.position, 4, dv.shardMat, 3);
    for (let i = 0; i < 44; i++) { if (i % 3 === 0) showAll(); tick(1 / 30); if (i % 6 === 0) await loadStage('Warming up…'); if (i === 38) for (const v of trs) gutVehicle(v); }""")
rep("stash(b.group); if (b.trailer) stash(b.trailer.group); }", "stash(b.group); if (b.trailer) { stash(b.trailer.group); rigs.push(b.trailer); } }")
rep("  for (const [ty, pl, t] of kinds) { await loadStage(", "  const rigs = []; for (const [ty, pl, t] of kinds) { await loadStage(")
rep("  for (const o of tmp) scene.remove(o);", "  for (const b of rigs) gutVehicle({ parts: b.parts, inner: b.inner, group: b.group, state: 'loose', t: TYPES.lorry.trailer });\\n  for (let i = 0; i < 2; i++) { for (const o of tmp) o.traverse((c) => { c.frustumCulled = false; }); composer.render(); await new Promise((r) => requestAnimationFrame(r)); }\\n  clipped.length = 0; for (const o of tmp) scene.remove(o);")
rep("  for (const k in PROPS) stash(new THREE.Mesh(PROPS[k].geo, PROPS[k].mat));", "  for (const k in PROPS) stash(new THREE.Mesh(PROPS[k].geo, PROPS[k].mat)); stash(new THREE.Mesh(flatGeo, scorchProto));")
rep("    for (let i = 0; i < 6; i++) tick(1 / 30);\\n  }", "    for (let i = 0; i < 6; i++) { showAll(); tick(1 / 30); }\\n    for (const o of shy) o.frustumCulled = true;\\n  }")
# batched traffic
rep("const dtReal = Math.min(0.05, (now - last) / 1000);", "if (PACE.on && !pace(now)) { requestAnimationFrame(frame); return; }\\n  const dtReal = Math.min(0.05, (now - last) / 1000);")
rep("function flushNormals() {", """function quickNormals(g) { // the same sum three.js does, straight on the numbers: a crash used to hold everything up while panels were re-lit
  const P = g.attributes.position, N = g.attributes.normal; if (!N || P.isInterleavedBufferAttribute || N.isInterleavedBufferAttribute || !(N.array instanceof Float32Array)) { g.computeVertexNormals(); return; }
  const p = P.array, n = N.array, ix = g.index && g.index.array, c = ix ? ix.length : P.count; n.fill(0);
  for (let i = 0; i < c; i += 3) { const a = (ix ? ix[i] : i) * 3, b = (ix ? ix[i + 1] : i + 1) * 3, d = (ix ? ix[i + 2] : i + 2) * 3, bx = p[b], by = p[b + 1], bz = p[b + 2], ex = p[d] - bx, ey = p[d + 1] - by, ez = p[d + 2] - bz, fx = p[a] - bx, fy = p[a + 1] - by, fz = p[a + 2] - bz, x = ey * fz - ez * fy, y = ez * fx - ex * fz, z = ex * fy - ey * fx;
    n[a] += x; n[a + 1] += y; n[a + 2] += z; n[b] += x; n[b + 1] += y; n[b + 2] += z; n[d] += x; n[d + 1] += y; n[d + 2] += z; }
  for (let i = 0; i < n.length; i += 3) { const l = 1 / (Math.sqrt(n[i] * n[i] + n[i + 1] * n[i + 1] + n[i + 2] * n[i + 2]) || 1); n[i] *= l; n[i + 1] *= l; n[i + 2] *= l; } N.needsUpdate = true;
}
function flushNormals() {""")
rep("      g.computeVertexNormals(); const n = g.attributes.normal.array;", "      quickNormals(g); const n = g.attributes.normal.array;")
rep("    } else g.computeVertexNormals();", "    } else quickNormals(g);")
rep("    makeLoose(dv); ignite(dv, 0.9);", """    makeLoose(dv);
    // and rehearse the smash itself: the first real one used to catch the machine cold and hang for a moment
    for (const u of vehicles.filter((v) => v !== dv && v.state === 'driven' && !v.tractor && !v.trailer).slice(0, 6)) { makeLoose(u); u.body.quaternion.vmult(LOCAL_Z, _f); const d = new THREE.Vector3(-_f.x, 0, -_f.z);
      for (let k = 0; k < 8; k++) applyHit({ v: u, vel: 9 + k * 3, point: new THREE.Vector3(u.body.position.x + _f.x * u.t.L * 0.48, u.body.position.y, u.body.position.z + _f.z * u.t.L * 0.48), dirIn: d, otherMass: 1400, isGround: false }); flushNormals(); await loadStage('Warming up…'); }
    ignite(dv, 0.9);""")
rep("  await loadStage('Checking graphics…');", "  await stockYard(); await loadStage('Checking graphics…');")
rep("  const paint = new THREE.Color(colour), refLin = Math.pow(M.refLum, 2.2);", "  const paint = new THREE.Color(colour), refLin = Math.pow(M.refLum, 2.2); m.userData.cj = { M, paint };")
rep("function buildVehicle(type, colour, isPlayer = false, tOv = null) {", FLEETJS + "\\nfunction buildVehicle(type, colour, isPlayer = false, tOv = null) {")
rep("  BUILD.B = -t.H / 2; BUILD.dirt = isPlayer", "  if (!isPlayer && !YARD.fresh) { const y = unpark(type, t, colour); if (y) return y; }\\n  BUILD.B = -t.H / 2; BUILD.dirt = isPlayer")
rep("  A.parts.detailRef = detailList(A.parts, A.inner);\\n  return out;", "  A.parts.detailRef = detailList(A.parts, A.inner); if (!isPlayer) out.group.userData.yard = { key: yardKey(type, t, colour), colour, built: out };\\n  return out;")
rep("function dropGhost(g) { for", "function dropGhost(g) { if (park(g.built)) return; for")
rep("  scene.remove(v.group);\\n  disposeTree(v.group);", "  if (!(v.state === 'driven' && !v.tractor && v.group.userData.yard && intact(v) && (!v.trailer || v.parkOk) && park(v.group.userData.yard.built)) && !v.parked) { scene.remove(v.group); disposeTree(v.group); if (v.trailer && v.trailer.parked) { scene.remove(v.trailer.group); disposeTree(v.trailer.group); } }")
rep("  if (v.trailer && v.trailer.state !== 'gone') removeVehicle(v.trailer);", "  if (v.trailer && v.trailer.state !== 'gone') { v.parkOk = v.state === 'driven' && !!v.group.userData.yard && intact(v) && intact(v.trailer); v.trailer.parked = v.parkOk; removeVehicle(v.trailer); }")
rep("    g.visible = d2 < CULL_D2;\\n    setDetail(v.parts, d2);", "    setDetail(v.parts, d2);")
rep("  for (const gh of ghostsIn.values()) cullGhost(gh, cx, cz);\\n  for (const gh of ghostsOut) cullGhost(gh, cx, cz);", "  fleetSync(cx, cz);")
rep("if (v.state === 'gone' || !v.group.visible) continue; addBlob", "if (v.state === 'gone' || !v.shown) continue; addBlob")
rep("function setLoose(v) {\\n  v.state = 'loose';", "function setLoose(v) {\\n  v.state = 'loose'; v.group.visible = true; v.group.matrixWorldAutoUpdate = true;")
rep("function dent(veh, pointW, dirInW, depth, radius) {", "function dent(veh, pointW, dirInW, depth, radius) { veh.parts.touched = true;"); rep("function scrapePaint(veh, pointW, width, len) {", "function scrapePaint(veh, pointW, width, len) { veh.parts.touched = true;")
# one matrix update a frame, not one for every pass
rep("  frameNo++; renderer.info.reset();", "  frameNo++; renderer.info.reset(); scene.matrixWorldAutoUpdate = false; scene.updateMatrixWorld();")
# steady chase camera: the lag behind the car is worked out exactly, so uneven frame times can't make the car swim on screen
rep("    kPos = kLook = 1 - Math.pow(0.00003, dtReal);\\n  } else if", "    if (camera.aspect < 0.8) { _tgtPos.x -= _fwd.x * 0.9; _tgtPos.z -= _fwd.z * 0.9; _tgtPos.y += 0.85; _tgtLook.y -= 1.5; }\\n    kPos = kLook = 1; chase(_tgtPos, cam.pos, 'cp', dtReal); chase(_tgtLook, cam.look, 'cl', dtReal);\\n  } else if")
rep("function updateCamera(dtReal) {", """const _ch = { cp: new THREE.Vector3(), cl: new THREE.Vector3(), t: -9 };
// T: where the camera wants to be now, x: where it is. Follows as if on a spring whose target moved in a straight line since the last frame; T becomes the answer
function chase(T, x, k, dt) {
  const P = _ch[k], R = 10.4, E = Math.exp(-R * dt), fresh = realClock - (_ch[k + 't'] ?? -9) < 0.2 && P.distanceToSquared(T) < 64; _ch[k + 't'] = realClock;
  for (const a of ['x', 'y', 'z']) { const now = T[a], was = fresh ? P[a] : now, u = dt > 1e-5 ? (now - was) / dt : 0; P[a] = now; T[a] = now - ((was - x[a]) * E + u / R * (1 - E)); }
}
// A knock moves the camera in one smooth, quickly fading sway, not a random jump every frame
function sway(o, a, t) { o.x += a * 0.16 * Math.sin(t * 27); o.y += a * 0.13 * Math.sin(t * 34 + 1.3); o.z += a * 0.10 * Math.sin(t * 23 + 2.1); }
function updateCamera(dtReal) {""")
i = s.index("  if (driving && sf > 0.3) { const a = 0.014"); j = s.index("\\n", i); s = s[:i] + s[j + 1:]
rep("  cam.shake *= Math.exp(-dtReal * 5);\\n  if (cam.shake > 0.01) camera.position.add(new THREE.Vector3((Math.random() - 0.5) * cam.shake, (Math.random() - 0.5) * cam.shake, (Math.random() - 0.5) * cam.shake));", "  cam.shake *= Math.exp(-dtReal * 6); if (cam.shake > 0.01) sway(camera.position, cam.shake * (state === 'running' && !player.crashed ? 0.35 : 1), realClock);", 2)
# shadow map moves in whole texels, so shadow edges don't crawl as you drive
rep("  sun.target.position.copy(cam.look);\\n  sun.position.copy(cam.look).add(SUN_OFFSET);", "  aimSun(cam.look);"); rep("  sun.target.position.copy(cam.look); sun.position.copy(cam.look).add(SUN_OFFSET);", "  aimSun(cam.look);")
rep("const _ch = {", """const _sx = new THREE.Vector3(), _sy = new THREE.Vector3(), _sz = new THREE.Vector3(), _sp2 = new THREE.Vector3();
function aimSun(at) { _sz.copy(SUN_OFFSET).normalize(); _sx.set(0, 1, 0).cross(_sz).normalize(); _sy.crossVectors(_sz, _sx); const px = 96 / sun.shadow.mapSize.x, a = Math.round(at.dot(_sx) / px) * px, b = Math.round(at.dot(_sy) / px) * px, c = at.dot(_sz); _sp2.set(0, 0, 0).addScaledVector(_sx, a).addScaledVector(_sy, b).addScaledVector(_sz, c); sun.target.position.copy(_sp2); sun.position.copy(_sp2).add(SUN_OFFSET); }
const _ch = {""")
# frame clock: the browser's time stamps wobble by a millisecond or two; the screen doesn't
rep("  const dtReal = Math.min(0.05, (now - last) / 1000);\\n  last = now;", "  const dtReal = Math.min(0.05, evenDt((now - last) / 1000));\\n  last = now;")
rep("function frame(now) {", """const _dts = []; let _drift = 0, _per = 1 / 60;
function evenDt(raw) {
  if (raw > 0.1 || raw <= 0) { _drift = 0; return Math.max(raw, 1e-3); }
  _dts.push(raw); if (_dts.length > 50) _dts.shift(); if (_dts.length >= 12) { const a = [..._dts].sort((x, y) => x - y); _per = a[Math.floor(a.length * 0.3)]; } // the shortest steady gap is one screen refresh
  const n = Math.max(1, Math.round(raw / _per)), snap = n * _per; if (Math.abs(raw - snap) > _per * 0.35) { _drift = 0; return raw; }
  _drift += raw - snap; if (Math.abs(_drift) > _per * 1.5) { _drift = 0; return raw; } const fix = THREE.MathUtils.clamp(_drift, -_per * 0.03, _per * 0.03); _drift -= fix; return snap + fix;
}
function frame(now) {""")
# ---------- quality: resolution is the last thing to go, and only the graphics card's own time counts against it
i = s.index("function setGfx(level) {"); j = s.index("// GFX_END"  ) if "// GFX_END" in s else s.index("\\n/* ------------------------------------------------------------------ loop */", i)
s = s[:i] + GFXJS + s[j:]
i = s.index("  const gl = renderer.getContext();\\n  const bench"); j = s.index("\\n} catch (e) { console.warn('warm-up'", i); s = s[:i] + "  await pickQuality();" + s[j:]
rep("setGfx(window.__cjnFast - 1); }", "GFX.fixed = true; setGfx(window.__cjnFast - 1); }")
rep("const GFX = { level: -1, slowT: 0, warm: 0, best: TOUCH_DEVICE ? 2 : 0, fastT: 0 };", "const GFX = { level: -1, slowT: 0, warm: 0, best: 0, fastT: 0, ms: 0, want: 'auto' };")
rep("  camera.updateMatrixWorld(); camera.matrixWorldInverse.copy(camera.matrixWorld).invert();\\n  buildLightGrid();", "  camera.updateMatrixWorld(); camera.matrixWorldInverse.copy(camera.matrixWorld).invert(); gpuBegin();\\n  buildLightGrid();")
rep("blit(finMat, null);\\n", "blit(finMat, null); gpuEnd();\\n")
rep('  <label for="tuneMusic">', """  <label for="tuneGfx"><span>Graphics <b id="tuneGfxV"></b></span><select id="tuneGfx"><option value="auto">Automatic</option><option value="0">Ultra (sharper than your screen)</option><option value="1">High</option><option value="2">Medium</option><option value="3">Low</option></select></label>
  <label for="tuneMusic">""")
rep("fps ${fpsAvg.toFixed(0)} · gfx ${GFX.level}", "fps ${fpsAvg.toFixed(0)} · gfx ${GFX.level} · card ${GFX.ms.toFixed(1)} ms · ${renderer.domElement.width}×${renderer.domElement.height} · draws ${renderer.info.render.calls}")
rep("$('#tuneDone').addEventListener('click', () => toggleTune(false));", """$('#tuneDone').addEventListener('click', () => toggleTune(false));
{ const sel = $('#tuneGfx'); if (TOUCH_DEVICE) ['Automatic', 'Sharpest (full screen resolution)', 'High', 'Medium', 'Fastest'].forEach((n, i) => { sel.options[i].textContent = n; }); sel.value = GFX.want; sel.addEventListener('change', () => { GFX.want = sel.value; try { localStorage.setItem('cjr-gfx-want', sel.value); } catch (_) {} GFX.slowT = GFX.fastT = GFX.warm = 0; PACE.half = PACE.trial = false; PACE.bad = PACE.good = PACE.cap = 0; if (sel.value !== 'auto') setGfx(+sel.value); else { GFX.best = 0; } }); setInterval(() => { if (!$('#tune').hidden) $('#tuneGfxV').textContent = `${renderer.domElement.width} × ${renderer.domElement.height} · ${fpsAvg.toFixed(0)} fps`; }, 500); }""")
rep("cityReady = true;", "cityReady = true;\\nscene.traverse((o) => { if (!o.isMesh) return; const st = (o.layers.mask >> LAY.STATIC) & 1, tree = o.isInstancedMesh && (o.material === leafMat || o.material === barkMat); if (o === sky || (st && !(tree && (PHONE || o.userData.scrub)))) o.layers.enable(LAY.MIRROR); if (tree || o.material === boardMat) o.layers.disable(LAY.PROBE); });\\nfor (const b of boats) b.im.layers.enable(LAY.MIRROR);")
# full-size vehicle textures with surface relief and roughness, from the original models
rep("async function loadModels() {", """const HD = {};
async function loadHD() {
  const one = async (n, k) => { try { const r = await fetch(new URL('models/hd/' + n + '_' + k + '.jpg', document.baseURI)); if (!r.ok) throw 0; const im = await createImageBitmap(await r.blob(), { imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); const t = new THREE.Texture(im); t.flipY = false; t.colorSpace = k === 'c' ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 16; t.needsUpdate = true; (HD[n] ||= {})[k] = t; } catch (e) { console.warn('hd', n, k); } };
  if (!TOUCH_HD) await Promise.all(['player', 'coupe', 'fastback', 'estate', 'pickup', 'bus', 'boxtruck', 'hauler', 'tanker'].flatMap((n) => (n === 'estate' ? ['c'] : ['c', 'd']).map((k) => one(n, k))));
}
const TOUCH_HD = window.matchMedia && matchMedia('(pointer: coarse)').matches; // phones keep the smaller set
async function loadModels() {
  const hd = Promise.all([loadHD(), loadPhotos(), loadFlames()]);""")
rep("      if (WHITE_PAINT.has(name)) whitePaintMask(MODELS[name]);", "      if (WHITE_PAINT.has(name)) whitePaintMask(MODELS[name]);\\n      await hd; { const h = HD[name.split('_')[0]]; if (h && h.c) { MODELS[name].tex.dispose(); MODELS[name].tex = h.c; MODELS[name].det = h.d || null; } }")
rep("sh.uniforms.uRef = { value: refLin };", "sh.uniforms.uRef = { value: refLin }; if (M.det) sh.uniforms.uDet = { value: M.det };")
rep("  roughnessFactor = mix(mix(roughnessFactor, 0.34, mk.g), 0.24, pm);')", "' + (M.det ? '  vec3 dtl = texture2D(uDet, vMapUv).rgb; roughnessFactor = clamp(dtl.b, 0.08, 1.0);' : '') + '  roughnessFactor = mix(mix(roughnessFactor, 0.34, mk.g * 0.6), 0.24, pm);')")
rep("  m.customProgramCacheKey = () => 'cjmodel';", """  if (M.det) { const f0 = m.userCompile(); m.onBeforeCompile = (sh) => { f0(sh); sh.fragmentShader = 'uniform sampler2D uDet; ' + sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
    { vec3 e0 = dFdx(-vViewPosition), e1 = dFdy(-vViewPosition); vec2 s0 = dFdx(vMapUv), s1 = dFdy(vMapUv); vec3 p1 = cross(e1, normal), p0 = cross(normal, e0), tT = p1 * s0.x + p0 * s1.x, tB = p1 * s0.y + p0 * s1.y; float dd = max(dot(tT, tT), dot(tB, tB)); if (dd > 0.0) { vec2 nd = (dtl.rg * 2.0 - 1.0) * vec2(1.0, -1.0); normal = normalize((tT * nd.x + tB * nd.y) * inversesqrt(dd) + normal * sqrt(max(0.05, 1.0 - dot(nd, nd)))); } }`); }; }
  m.customProgramCacheKey = () => (M.det ? 'cjmodelhd' : 'cjmodel');""")
rep("clearcoatNormal + (t1 * b.x + t2 * b.y) * 0.42 * wd * (0.4 + 0.6 * uRain)", "clearcoatNormal + (t1 * b.x + t2 * b.y) * 0.42 * wd * uRain")
rep("emissive: '#fff1d6', emissiveIntensity: 16", "emissive: '#fff1d6', emissiveIntensity: 6"); rep("emissive: '#fff0d2', emissiveIntensity: 9,", "emissive: '#fff0d2', emissiveIntensity: 4,"); rep("emissiveMap: M.tex, emissiveIntensity: 13,", "emissiveMap: M.tex, emissiveIntensity: 5,")
rep(" setGfx, GFX, applyLook,", " setGfx, GFX, applyLook, bakeSun, SM, inSea, harbour, LOOKS,")
# boost flames stay on the pipes instead of being left behind on the road
rep("s0: 0.24 + Math.random() * 0.14, s1: 0.06, a: 0.55, life: 0.1 + Math.random() * 0.08, drag: 2.5,", "s0: 0.34 + Math.random() * 0.16, s1: 0.08, a: 0.7, life: 0.06 + Math.random() * 0.06, drag: 0,")
# your car: the hand-made concept car (tools/model_prep/racer.py) in place of the Meshy coupe
rep("const emb = window.__hsxModels && window.__hsxModels[name];", "const file = name === 'player' ? 'racer' : name, emb = window.__hsxModels && window.__hsxModels[file];")
rep("new URL('models/' + name + (window.__hsxModelExt || '.cjm'), document.baseURI); const r = await fetch(u); if (!r.ok) continue;", "new URL('models/' + file + (window.__hsxModelExt || '.cjm'), document.baseURI); const r = await fetch(u); if (!r.ok) continue;")
rep("new THREE.BufferAttribute(Float32Array.from(blob(d.nrm, Int8Array), (v) => Math.max(-1, v / 127)), 3)); // packed as bytes", "new THREE.BufferAttribute(d.nf ? blob(d.nrm, Float32Array) : Float32Array.from(blob(d.nrm, Int8Array), (v) => Math.max(-1, v / 127)), 3));")
rep("await Promise.all(['player', 'coupe',", "await Promise.all(['racer', 'coupe',")
rep("const h = HD[name.split('_')[0]];", "const h = HD[file.split('_')[0]];")
rep("metalnessFactor = mix(metalnessFactor, 0.3 * pm, gm);'", "metalnessFactor = max(mix(metalnessFactor, 0.3 * pm, gm), mk.b * 0.92);'")
i = s.index("    const cab = { ...M.cab, drop: 0.11 }; playerCabin(inner, B, cab, t.W);"); j = s.index("  } else if (name === 'estate' || M.cab) {", i)
s = s[:i] + """    parts.cab = { c: M.cab, B, cz: 0, W: t.W, pillars: false, seats: [0.2, -0.6] }; racerDriver(inner, B);
    parts.revMat = new THREE.MeshStandardMaterial({ color: '#cfd3d6', emissive: '#ffffff', emissiveIntensity: 0.05, roughness: 0.1 });
    part(inner, new THREE.BoxGeometry(0.34, 0.12, 0.015), crashPlateMat, 0, B + 0.335, -2.29).rotation.y = Math.PI;
    parts.exhaust = []; const soot = new THREE.MeshStandardMaterial({ color: '#0c0c0d', roughness: 0.9 });
    for (const s of [-1, 1]) {
      const pipe = part(inner, new THREE.CylinderGeometry(0.06, 0.06, 0.2, 24, 1, true), chrome, s * 0.4, B + 0.27, -2.26); pipe.rotation.x = Math.PI / 2;
      const core = part(inner, new THREE.CircleGeometry(0.056, 20), soot, s * 0.4, B + 0.27, -2.3); core.rotation.y = Math.PI;
      const tip = new THREE.Object3D(); tip.position.set(s * 0.4, B + 0.27, -2.4); inner.add(tip); parts.exhaust.push(tip);
    }
""" + s[j:]
rep("function playerCabin(inner, B, cab, W) {", """function racerDriver(inner, B) { // central driving seat: race suit, gloves on the wheel, white helmet with a dark visor
  const suit = new THREE.MeshStandardMaterial({ color: '#1d3f8f', roughness: 0.8 }), dark = new THREE.MeshStandardMaterial({ color: '#0d0e10', metalness: 0.6, roughness: 0.15 });
  part(inner, new RoundedBoxGeometry(0.36, 0.44, 0.22, 3, 0.09), suit, 0, B + 0.62, 0.22).rotation.x = -0.32;
  for (const s of [-1, 1]) { const a = part(inner, new THREE.CapsuleGeometry(0.045, 0.36, 4, 10), suit, s * 0.17, B + 0.66, 0.5); a.rotation.set(1.42, 0, s * 0.12); }
  part(inner, new THREE.SphereGeometry(0.125, 24, 16), new THREE.MeshPhysicalMaterial({ color: '#f2f2ee', roughness: 0.25, clearcoat: 1 }), 0, B + 0.96, 0.17);
  part(inner, new THREE.SphereGeometry(0.127, 24, 8, Math.PI * 0.15, Math.PI * 0.7, Math.PI * 0.36, Math.PI * 0.2), dark, 0, B + 0.96, 0.17);
}
function playerCabin(inner, B, cab, W) {""")
rep("<p class=\\"small\\">Vehicle models made with Meshy (CC BY 4.0).</p>", "<p class=\\"small\\">Your car: “Car Concept” by Eric Chadwick / Darmstadt Graphics Group GmbH, from a public-domain model by Unity Fan (CC BY 4.0), adapted. Traffic made with Meshy (CC BY 4.0).</p>")
rep("ty2 = p.y - _bf.y * L * 0.5 + ly + 0.12,", "ty2 = p.y - _bf.y * L * 0.5 + ly + (own ? -0.16 : 0.12),")
rep("if (d < 85) dynLight(tx - _bf.x * 0.4, ty2, tz - _bf.z * 0.4,", "if (d < 85) dynLight(tx - _bf.x * (own ? 1.8 : 0.4), ty2 - (own ? 0.74 : 0), tz - _bf.z * (own ? 1.8 : 0.4),")
# racing-game chase view: always the same distance behind, low over the boot, swinging a touch wide in bends and tipping with the road
i = s.index("    const back = 5.1 + player.speed * 0.02;"); j = s.index("    kPos = kLook = 1; chase(_tgtPos, cam.pos, 'cp', dtReal);", i); j = s.index("\\n", j)
s = s[:i] + """    raceCam(player.mesh.position, dy, dtReal); kPos = kLook = 1;""" + s[j:]
rep("function updateCamera(dtReal) {", """const RC = { yaw: 0, pitch: 0, y: 0, back: 0, v: 0, a: 0, t: -9 };
function raceCam(p, yaw, dt) {
  const tall = camera.aspect < 0.8, v = Math.abs(player.speed), fresh = realClock - RC.t < 0.25 && Math.abs(RC.y - p.y) < 6; RC.t = realClock; const ease = (r) => fresh ? 1 - Math.exp(-dt * r) : 1;
  const w = Math.atan2(Math.sin(yaw - RC.yaw), Math.cos(yaw - RC.yaw)); RC.yaw += w * ease(6.5); // the nose turns in first, the view follows
  const fx = Math.sin(yaw), fz = Math.cos(yaw), slope = (groundY(p.x + fx * 9, p.z + fz * 9) - groundY(p.x - fx * 4, p.z - fz * 4)) / 13; RC.pitch += (slope - RC.pitch) * ease(4.5); RC.y += (p.y - RC.y) * ease(22);
  RC.a += ((fresh && dt > 0.001 ? THREE.MathUtils.clamp((v - RC.v) / dt, -14, 14) : 0) - RC.a) * ease(3); RC.v = v; // pulls away a little under power, closes up under braking
  const back = (tall ? 6.7 : 5.15) + THREE.MathUtils.clamp(RC.a * 0.045, -0.4, 0.5) + (player.boosting ? 0.35 : 0); RC.back += (back - RC.back) * ease(3.5);
  const cx = Math.sin(RC.yaw), cz = Math.cos(RC.yaw), B = RC.back, up = tall ? 1.46 : 1.2, A = 14;
  _tgtPos.set(p.x - cx * B, RC.y + up - RC.pitch * B * 0.85, p.z - cz * B); _tgtLook.set(p.x + cx * A, RC.y + (tall ? -0.35 : 0.5) + RC.pitch * A * 0.85, p.z + cz * A);
}
function updateCamera(dtReal) {""")
rep("14 * sf * sf + (player.boosting ? 13 : 0)", "9 * sf * sf + (player.boosting ? 8 : 0)")
(R.parent / 'coast.html').write_text(s)''')
exec(compile(b, 'assemble', 'exec'), {'SRC': SRC, 'FLEETJS': (C / 'fleet.js').read_text(), 'GFXJS': (C / 'gfx.js').read_text(), 'PHOTOJS': (C / 'photo.js').read_text(), 'FLAMEJS': (C / 'flames.js').read_text(), 'R': N, '__file__': str(N / 'assemble.py'), '__name__': 'x'})
