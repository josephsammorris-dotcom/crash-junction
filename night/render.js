/* ------------------------------------------------------------------ renderer */
const canvas = $('#scene');
// Which phase the screen is in drives what the HUD, touch controls and buttons show (see the CSS)
function setUI(st) { document.body.dataset.ui = st; }
setUI('ready');
function showGfxCard(msg, canReload = true) {
  setUI('gfx');
  for (const id of ['#titleCard', '#turnCard', '#finalCard', '#resultCard', '#finishBtn']) { const el = $(id); if (el) el.hidden = true; }
  if (msg) $('#gfxMsg').textContent = msg;
  $('#gfxReload').hidden = !canReload;
  $('#gfxCard').hidden = false;
}
$('#gfxReload').addEventListener('click', () => location.reload());
if (!document.createElement('canvas').getContext('webgl2')) {
  showGfxCard('Your browser has switched off 3D graphics for this page, usually after its graphics crashed. Quit the browser completely (all windows), reopen it and load the game again.', true);
  throw new Error('WebGL2 unavailable');
}
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); gfxLost = true; showGfxCard(); });
canvas.addEventListener('webglcontextrestored', () => location.reload());
let gfxLost = false;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false });
renderer.shadowMap.enabled = true;
renderer.shadowMap.autoUpdate = false; // drawn once a frame, before the reflection
renderer.localClippingEnabled = true;  // burnt-out box bodies are cut open
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping; // everything is drawn in linear HDR; the lens pass at the end does the tone mapping
renderer.info.autoReset = false;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, 1, 0.25, 2600);
// Layers: 0 the world; 1 the ground (left out of the mirror pass); 2 what the car-paint reflection probe sees; 3 particles and rain, drawn after the fog
const LAY = { WORLD: 0, GROUND: 1, PROBE: 2, FX: 3 };
camera.layers.enable(LAY.GROUND);

/* ------------------------------------------------------------------ the night sky, and the city haze everything fades into */
const SKY = {
  uTime: { value: 0 }, uHazeLo: { value: new THREE.Color(0.062, 0.043, 0.062) }, uHazeHi: { value: new THREE.Color(0.012, 0.017, 0.034) }, uGlow: { value: new THREE.Color(0.13, 0.058, 0.07) },
  uBolt: { value: 0 }, uBoltDir: { value: new THREE.Vector3(0.4, 0.3, 0.86) }, uFogD: { value: 0.0046 },
};
const SKY_GLSL = `
  uniform vec3 uHazeLo, uHazeHi, uGlow, uBoltDir; uniform float uBolt, uFogD;
  // the glow of the city on the air in a given direction: warm over downtown, cool overhead. The sky dome and the fog share it, so distance melts into the sky
  vec3 cityHaze(vec3 d){
    float up = clamp(d.y, 0.0, 1.0), dt = max(0.0, dot(normalize(d.xz + 1e-5), normalize(vec2(0.25, 1.0))));
    vec3 c = mix(uHazeLo + uGlow * (0.25 + 0.75 * dt * dt), uHazeHi, 1.0 - exp(-up * 5.0));
    return c + vec3(0.55, 0.62, 0.9) * uBolt * (0.05 + 0.22 * pow(max(0.0, dot(d, uBoltDir)), 3.0));
  }`;
const HAZE = new THREE.Color('#1a1320');
scene.fog = new THREE.FogExp2(HAZE, 0.0046);
THREE.ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\n varying float vFogDepth;\n varying vec3 vFogW;\n#endif';
THREE.ShaderChunk.fog_vertex = '#ifdef USE_FOG\n vFogDepth = - mvPosition.z;\n vFogW = transpose(mat3(viewMatrix)) * mvPosition.xyz;\n#endif';
THREE.ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG
  uniform vec3 fogColor; uniform float fogDensity; varying float vFogDepth; varying vec3 vFogW;
  ${SKY_GLSL}
#endif`;
THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
  { float fl = length(vFogW), fk = uFogD * (0.55 + 0.45 * exp(-max(0.0, cameraPosition.y + vFogW.y * 0.5) * 0.03));
    float fogFactor = 1.0 - exp(-fk * fl - fk * fk * fl * fl * 0.35);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, cityHaze(vFogW / max(fl, 1e-3)), fogFactor); }
#endif`;

/* ------------------------------------------------------------------ hundreds of lights: a world-space grid of 8 m cells, each listing the lights that reach it */
// Street lamps, neon, shop windows, every headlight, fires and explosions are all real lights on every surface. Each frame the lights near the
// camera are written to a small texture and binned into the grid; a pixel only works through the lights listed in its own cell.
const LG = { MAX: 255, N: 64, CELL: 8, n: 0, ox: 0, oz: 0 };
const ltData = new Float32Array(256 * 4 * 4), lgData = new Uint8Array(LG.N * 4 * LG.N * 4), lgCount = new Uint8Array(LG.N * LG.N);
const ltTex = new THREE.DataTexture(ltData, 256, 4, THREE.RGBAFormat, THREE.FloatType), lgTex = new THREE.DataTexture(lgData, LG.N * 4, LG.N, THREE.RGBAFormat, THREE.UnsignedByteType);
for (const t of [ltTex, lgTex]) { t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; }
const LU = { uLT: { value: ltTex }, uLG: { value: lgTex }, uLGO: { value: new THREE.Vector4(0, 0, 1 / LG.CELL, LG.N) } };
const LIGHTS_GLSL = `
  uniform highp sampler2D uLT; uniform highp sampler2D uLG; uniform vec4 uLGO;
  ivec2 lg_cell(vec3 wp){ vec2 c = (wp.xz - uLGO.xy) * uLGO.z; return (c.x < 0.0 || c.y < 0.0 || c.x >= uLGO.w || c.y >= uLGO.w) ? ivec2(-1) : ivec2(c); }
  // colour arriving at wp from light id (falloff, reach and cone applied); L = the unit vector towards it
  vec3 lg_light(int id, vec3 wp, out vec3 L){
    vec4 a = texelFetch(uLT, ivec2(id, 0), 0); vec3 d = a.xyz - wp; float d2 = dot(d, d);
    if (d2 > a.w * a.w) return vec3(0.0);
    vec4 b = texelFetch(uLT, ivec2(id, 1), 0), c = texelFetch(uLT, ivec2(id, 2), 0);
    L = d / sqrt(max(d2, 1e-6)); float w = 1.0 - (d2 * d2) / (a.w * a.w * a.w * a.w), at = w * w / max(d2, b.w);
    if (c.w > -1.5) { float ci = texelFetch(uLT, ivec2(id, 3), 0).x; float k = clamp((dot(-L, c.xyz) - c.w) / max(ci - c.w, 1e-3), 0.0, 1.0); at *= k * k; }
    return b.rgb * at;
  }
  // unshadowed light on a point with no surface (smoke, rain, spray)
  vec3 lg_ambient(vec3 wp){
    ivec2 c = lg_cell(wp); vec3 s = vec3(0.0), L; if (c.x < 0) return s;
    for (int k = 0; k < 4; k++) { ivec4 id = ivec4(texelFetch(uLG, ivec2(c.x * 4 + k, c.y), 0) * 255.0 + 0.5); for (int j = 0; j < 4; j++) { if (id[j] == 0) return s; s += lg_light(id[j], wp, L); } }
    return s;
  }`;
let _lpri = [];
const staticLights = [];   // { x,y,z, r,g,b, rad, size, dx,dy,dz, co, ci, vol, on }
const frameLights = [];    // rebuilt every frame: headlights, fires, blasts
function mkLight(o) { return { x: 0, y: 0, z: 0, r: 1, g: 1, b: 1, rad: 20, size: 0.3, dx: 0, dy: -1, dz: 0, co: -2, ci: 1, vol: 0, on: 1, pri: 0, ...o }; }
function addStaticLight(o) { const l = mkLight(o); staticLights.push(l); return l; }
let _flN = 0;
function dynLight(x, y, z, r, g, b, rad, size, vol, pri, dx, dy, dz, co, ci) { // pooled, so a busy junction makes no garbage
  const l = frameLights[_flN] || (frameLights[_flN] = mkLight({})); _flN++;
  l.x = x; l.y = y; l.z = z; l.r = r; l.g = g; l.b = b; l.rad = rad; l.size = size; l.vol = vol; l.pri = pri; l.on = 1;
  if (co === undefined) { l.co = -2; } else { l.dx = dx; l.dy = dy; l.dz = dz; l.co = co; l.ci = ci; }
}
const LFOC = new THREE.Vector3();
function buildLightGrid() {
  const half = LG.N * LG.CELL / 2;
  camera.getWorldDirection(LFOC); LFOC.y = 0; if (LFOC.lengthSq() > 1e-6) LFOC.normalize();
  const cx = camera.position.x + LFOC.x * half * 0.45, cz = camera.position.z + LFOC.z * half * 0.45; // most of the grid ahead of the camera
  LG.ox = Math.floor((cx - half) / LG.CELL) * LG.CELL; LG.oz = Math.floor((cz - half) / LG.CELL) * LG.CELL;
  LU.uLGO.value.x = LG.ox; LU.uLGO.value.y = LG.oz;
  _lpri.length = 0;
  const take = (l) => {
    if (!l.on || l.x + l.rad < LG.ox || l.z + l.rad < LG.oz || l.x - l.rad > LG.ox + half * 2 || l.z - l.rad > LG.oz + half * 2) return;
    l._d = Math.hypot(l.x - camera.position.x, l.z - camera.position.z) - l.pri * 60; _lpri.push(l);
  };
  for (let i = 0; i < _flN; i++) take(frameLights[i]);
  for (const l of staticLights) take(l);
  _lpri.sort((a, b) => a._d - b._d);
  lgCount.fill(0); lgData.fill(0);
  const n = Math.min(LG.MAX, _lpri.length); LG.n = n;
  for (let i = 0; i < n; i++) {
    const l = _lpri[i], id = i + 1, k = id * 4, W = 256 * 4;
    ltData[k] = l.x; ltData[k + 1] = l.y; ltData[k + 2] = l.z; ltData[k + 3] = l.rad;
    ltData[W + k] = l.r * l.on; ltData[W + k + 1] = l.g * l.on; ltData[W + k + 2] = l.b * l.on; ltData[W + k + 3] = l.size * l.size;
    ltData[2 * W + k] = l.dx; ltData[2 * W + k + 1] = l.dy; ltData[2 * W + k + 2] = l.dz; ltData[2 * W + k + 3] = l.co;
    ltData[3 * W + k] = l.ci; ltData[3 * W + k + 1] = l.vol;
    const x0 = Math.max(0, Math.floor((l.x - l.rad - LG.ox) / LG.CELL)), x1 = Math.min(LG.N - 1, Math.floor((l.x + l.rad - LG.ox) / LG.CELL));
    const z0 = Math.max(0, Math.floor((l.z - l.rad - LG.oz) / LG.CELL)), z1 = Math.min(LG.N - 1, Math.floor((l.z + l.rad - LG.oz) / LG.CELL));
    for (let gz = z0; gz <= z1; gz++) for (let gx = x0; gx <= x1; gx++) {
      const ci = gz * LG.N + gx, c = lgCount[ci]; if (c >= 16) continue;
      const qx = Math.max(LG.ox + gx * LG.CELL - l.x, 0, l.x - LG.ox - (gx + 1) * LG.CELL), qz = Math.max(LG.oz + gz * LG.CELL - l.z, 0, l.z - LG.oz - (gz + 1) * LG.CELL);
      if (qx * qx + qz * qz > l.rad * l.rad) continue;
      if (l.co > 0) { // a cone pointing away from this cell can't reach it
        const vx = LG.ox + (gx + 0.5) * LG.CELL - l.x, vz = LG.oz + (gz + 0.5) * LG.CELL - l.z;
        if (vx * l.dx + vz * l.dz < -LG.CELL && Math.abs(l.dy) < 0.7) continue;
      }
      lgData[(gz * LG.N * 4 + gx * 4) * 4 + c] = id; lgCount[ci] = c + 1;
    }
  }
  ltTex.needsUpdate = true; lgTex.needsUpdate = true;
}

/* ------------------------------------------------------------------ every lit material gets the light grid, wet-weather shine and shared fog */
const WET = { uWT: { value: 0 }, uRain: { value: 1 }, uRefl: { value: null }, uReflM: { value: new THREE.Matrix4() }, uReflP: { value: new THREE.Vector4(0, 1, 0, 0) }, uReflOn: { value: 0 }, uReflPx: { value: new THREE.Vector2(1 / 960, 1 / 540) } };
const MAT_UNIFORMS = { ...LU, uHazeLo: SKY.uHazeLo, uHazeHi: SKY.uHazeHi, uGlow: SKY.uGlow, uBolt: SKY.uBolt, uBoltDir: SKY.uBoltDir, uFogD: SKY.uFogD, uWT: WET.uWT, uRain: WET.uRain, uRefl: WET.uRefl, uReflM: WET.uReflM, uReflP: WET.uReflP, uReflOn: WET.uReflOn, uReflPx: WET.uReflPx };
{
  const user = new WeakMap(), key0 = THREE.Material.prototype.customProgramCacheKey;
  // onBeforeCompile becomes a property that wraps whatever the material's owner set, so the shared uniforms always go in
  for (const C of [THREE.Material]) Object.defineProperty(C.prototype, 'onBeforeCompile', {
    configurable: true,
    get() { const fn = user.get(this), self = this; return function (sh, r) { if (fn) fn.call(self, sh, r); if (!self.isRawShaderMaterial) Object.assign(sh.uniforms, MAT_UNIFORMS); }; },
    set(fn) { user.set(this, fn); },
  });
  THREE.Material.prototype.customProgramCacheKey = function () { const fn = user.get(this); return fn ? fn.toString() : ''; };
  THREE.Material.prototype.userCompile = function () { return user.get(this); };
  // clones keep their owner's shader changes (three drops them)
  const copy0 = THREE.Material.prototype.copy;
  THREE.Material.prototype.copy = function (src) { copy0.call(this, src); const fn = user.get(src); if (fn) user.set(this, fn); if (Object.prototype.hasOwnProperty.call(src, 'customProgramCacheKey')) this.customProgramCacheKey = src.customProgramCacheKey; return this; };
  THREE.ShaderChunk.lights_pars_begin = LIGHTS_GLSL + '\n' + THREE.ShaderChunk.lights_pars_begin;
  let c = THREE.ShaderChunk.lights_fragment_begin;
  // what the overhead light can't reach (under a car, beneath an awning) gets little of the street lighting either
  c = c.replace('IncidentLight directLight;', 'IncidentLight directLight; float clSh = 1.0;');
  c = c.replace(/directLight\.color \*= \( directLight\.visible && receiveShadow \) \? (getShadow\( directionalShadowMap\[ i \][^;]*?\)) : 1\.0;/, 'clSh = receiveShadow ? $1 : 1.0; directLight.color *= clSh;');
  c = c.replace('#if defined( RE_IndirectDiffuse )', `
  #if defined( RE_Direct )
  {
    mat3 clVM = mat3(viewMatrix); vec3 clW = cameraPosition + geometryPosition * clVM; ivec2 clC = lg_cell(clW);
    if (clC.x >= 0) {
      #if defined( STANDARD )
        float clR0 = material.roughness; material.roughness = max(clR0, 0.13);
        #ifdef USE_CLEARCOAT
          float clR1 = material.clearcoatRoughness; material.clearcoatRoughness = max(clR1, 0.1);
        #endif
      #endif
      bool clEnd = false; float clK = mix(0.3, 1.0, clSh);
      for (int k = 0; k < 4; k++) {
        if (clEnd) break;
        ivec4 clI = ivec4(texelFetch(uLG, ivec2(clC.x * 4 + k, clC.y), 0) * 255.0 + 0.5);
        for (int j = 0; j < 4; j++) {
          if (clI[j] == 0) { clEnd = true; break; }
          vec3 clL = vec3(0.0, 1.0, 0.0), clCol = lg_light(clI[j], clW, clL);
          if (clCol.r + clCol.g + clCol.b < 0.0008) continue;
          directLight.color = clCol * mix(1.0, clK, clamp(clL.y * 2.0, 0.0, 1.0)); directLight.direction = normalize(clVM * clL); directLight.visible = true;
          RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
        }
      }
      #if defined( STANDARD )
        material.roughness = clR0;
        #ifdef USE_CLEARCOAT
          material.clearcoatRoughness = clR1;
        #endif
      #endif
    }
  }
  #endif
  #if defined( RE_IndirectDiffuse )`);
  THREE.ShaderChunk.lights_fragment_begin = c;
  THREE.ShaderChunk.lights_fragment_maps = THREE.ShaderChunk.lights_fragment_maps + '\n#if defined( RE_IndirectDiffuse )\n irradiance *= mix(0.35, 1.0, clSh); iblIrradiance *= mix(0.3, 1.0, clSh);\n#endif\n#ifdef WET_MIRROR\n wetMirror(radiance, geometryPosition, geometryNormal, material.roughness);\n#endif';
}
// Mirror for the wet road: the scene drawn from below the road, blurred by how rough the surface is and stretched towards the viewer like real wet tarmac
const MIRROR_GLSL = `
  uniform sampler2D uRefl; uniform mat4 uReflM; uniform vec4 uReflP; uniform float uReflOn; uniform vec2 uReflPx;
  float wm_ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
  void wetMirror(inout vec3 rad, vec3 vp, vec3 n, float rough){
    if (uReflOn < 0.5) return;
    vec3 wp = cameraPosition + vp * mat3(viewMatrix), wn = n * mat3(viewMatrix);
    float off = dot(wp, uReflP.xyz) + uReflP.w, fade = 1.0 - smoothstep(0.35, 1.5, abs(off)); if (fade <= 0.0) return;
    float dist = length(vp);
    vec3 pn = wn - uReflP.xyz * dot(wn, uReflP.xyz);
    vec4 q = uReflM * vec4(wp - uReflP.xyz * off + pn * min(dist * 0.32, 5.0), 1.0); vec2 uv = q.xy / q.w;
    float r = clamp(rough, 0.0, 1.0), st = r * (0.035 + 0.34 / (1.0 + dist * 0.12)), lod = clamp(log2(max(st * 2.0 / 13.0 / uReflPx.y, 0.001)) + 0.35, 0.0, 6.0), j = wm_ign(gl_FragCoord.xy) - 0.5;
    vec3 s = vec3(0.0); float tw = 0.0;
    for (int i = -6; i <= 6; i++) { float fi = float(i), f = (fi + j) / 6.5, w = exp(-f * f * 2.0); vec2 u = uv + vec2(sin(fi * 2.4) * r * 0.011, f * st); u = clamp(u, vec2(0.002), vec2(0.998)); s += min(textureLod(uRefl, u, lod).rgb, vec3(30.0)) * w; tw += w; }
    rad = mix(rad, s / tw, fade);
  }`;
/* noise shared by the hand-written surfaces */
const NOISE_GLSL = `
  float nz_h(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  vec2 nz_h2(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
  float nz_n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(nz_h(i), nz_h(i + vec2(1.0, 0.0)), f.x), mix(nz_h(i + vec2(0.0, 1.0)), nz_h(i + vec2(1.0, 1.0)), f.x), f.y); }
  float nz_f(vec2 p){ return nz_n(p) * 0.5 + nz_n(p * 2.03 + 7.1) * 0.27 + nz_n(p * 4.1 + 3.3) * 0.15 + nz_n(p * 8.3 + 1.7) * 0.08; }`;

/* ------------------------------------------------------------------ sky dome: low cloud lit from beneath by the city, and lightning */
const SUN_DIR = new THREE.Vector3(0.22, 0.93, 0.3).normalize(); // the faint overhead light through the cloud (kept under the old name: other code aims shadows with it)
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0); gl_Position = p.xyww; }',
  fragmentShader: `varying vec3 vD; uniform float uWT; ${NOISE_GLSL} ${SKY_GLSL}
    void main(){
      vec3 d = normalize(vD); vec3 c = cityHaze(d); float up = max(d.y, 0.0);
      vec2 p = d.xz / (up + 0.13) * 1.15 + vec2(uWT * 0.006, uWT * 0.0035);
      float a = nz_f(p * 1.1 + nz_f(p * 2.3) * 0.7), b = nz_f(p * 3.2 + 9.0);
      float cl = smoothstep(0.34, 0.74, a * 0.75 + b * 0.25);
      // the undersides of the clouds glow with the light of the streets, most over downtown
      vec3 lit = (uGlow * 1.25 + uHazeLo * 0.7) * (0.45 + 0.9 * b) + vec3(0.6, 0.7, 1.0) * uBolt * (0.12 + 1.1 * pow(max(0.0, dot(d, uBoltDir)), 4.0)) * (0.4 + b);
      c = mix(c, lit, cl * smoothstep(0.02, 0.32, up) * 0.75);
      gl_FragColor = vec4(c, 1.0);
    }`,
});
Object.assign(skyMat.uniforms, MAT_UNIFORMS);
const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 18), skyMat);
sky.frustumCulled = false; sky.renderOrder = -10; sky.layers.enable(LAY.PROBE); scene.add(sky);

const hemi = new THREE.HemisphereLight('#4a5878', '#2a1f24', 0.55); hemi.layers.enableAll(); scene.add(hemi);
const sun = new THREE.DirectionalLight('#9fb4e0', 0.42);
sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -48, right: 48, top: 48, bottom: -48, near: 1, far: 260 });
sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.04; sun.shadow.radius = 2.2;
sun.layers.enableAll(); scene.add(sun, sun.target);
const SUN_OFFSET = SUN_DIR.clone().multiplyScalar(120);
// One shadow-casting spotlight does two jobs: your headlights on the way in, then the police helicopter's searchlight over the wreckage
const beam = new THREE.SpotLight('#fff2dc', 0, 120, 0.5, 0.55, 1.6);
beam.castShadow = true; beam.shadow.mapSize.set(2048, 2048); beam.shadow.camera.near = 0.6; beam.shadow.camera.far = 130; beam.shadow.bias = -0.0008; beam.shadow.normalBias = 0.03; beam.shadow.radius = 1.6;
beam.layers.enableAll(); beam.target.layers.enableAll(); scene.add(beam, beam.target);

/* ------------------------------------------------------------------ reflection probe: a small live cube map of the city around the action, for paint, glass and chrome */
const probe = { rt: new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType, generateMipmaps: false }), cam: null, face: 0, pm: new THREE.PMREMGenerator(renderer), env: null, on: true, every: 2 };
probe.cam = new THREE.CubeCamera(0.8, 700, probe.rt); probe.cam.layers.set(LAY.PROBE); for (const c of probe.cam.children) c.layers.mask = probe.cam.layers.mask; scene.add(probe.cam);
function updateProbe(pos, faces = 2) {
  if (probe.cam.coordinateSystem !== renderer.coordinateSystem) { probe.cam.coordinateSystem = renderer.coordinateSystem; probe.cam.updateCoordinateSystem(); }
  if (probe.face === 0) { probe.cam.position.copy(pos); probe.cam.updateMatrixWorld(true); }
  const su = renderer.shadowMap.needsUpdate; renderer.shadowMap.needsUpdate = false;
  const old = renderer.getRenderTarget();
  for (let i = 0; i < faces && probe.face < 6; i++, probe.face++) { renderer.setRenderTarget(probe.rt, probe.face); renderer.clear(); renderer.render(scene, probe.cam.children[probe.face]); }
  renderer.setRenderTarget(old); renderer.shadowMap.needsUpdate = su;
  if (probe.face >= 6) { probe.face = 0; probe.env = probe.pm.fromCubemap(probe.rt.texture, probe.env); if (scene.environment !== probe.env.texture) scene.environment = probe.env.texture; }
}
function buildEnv() { probe.face = 0; for (let i = 0; i < 2; i++) updateProbe(new THREE.Vector3(0, 3.2, -4), 6); }

/* ------------------------------------------------------------------ the frame: shadows → mirror → world (HDR, 4× MSAA) → occlusion, light in the air → particles → motion blur / focus → bloom → lens */
const HF = THREE.HalfFloatType;
const rt = (o = {}) => { const t = new THREE.WebGLRenderTarget(8, 8, { type: HF, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...o }); return t; };
const RT = {
  main: null,
  mirror: rt({ depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }),
  a: rt(), b: rt(), ao: rt({ type: THREE.UnsignedByteType }), ao2: rt({ type: THREE.UnsignedByteType }), vol: rt(), vol2: rt(),
  ldr: rt({ type: THREE.UnsignedByteType }), bloom: [], streak: rt(), streak2: rt(),
};
for (let i = 0; i < 7; i++) RT.bloom.push(rt());
function makeMain(samples, w = 8, h = 8) { // made afresh at each size: a multisampled target can't resize its depth texture
  if (RT.main) { RT.main.depthTexture.dispose(); RT.main.dispose(); }
  const m = rt({ depthBuffer: true, samples }); m.setSize(w, h); m.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType); m.depthTexture.minFilter = m.depthTexture.magFilter = THREE.NearestFilter; RT.main = m; RT.main.userSamples = samples;
}
makeMain(4);
const fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), fsGeo = new THREE.BufferGeometry();
fsGeo.setAttribute('position', new THREE.Float32BufferAttribute([-1, 3, 0, -1, -1, 0, 3, -1, 0], 3)); fsGeo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 2, 0, 0, 2, 0], 2));
const fsQuad = new THREE.Mesh(fsGeo); fsQuad.frustumCulled = false; const fsScene = new THREE.Scene(); fsScene.add(fsQuad);
function fsPass(uniforms, fragmentShader, extra = {}) {
  return new THREE.ShaderMaterial({ uniforms, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader, depthTest: false, depthWrite: false, fog: false, ...extra });
}
function blit(mat, target) { fsQuad.material = mat; renderer.setRenderTarget(target); renderer.render(fsScene, fsCam); }
const CAMU = { tDepth: { value: null }, uIVP: { value: new THREE.Matrix4() }, uVP: { value: new THREE.Matrix4() }, uPVP: { value: new THREE.Matrix4() }, uCam: { value: new THREE.Vector3() }, uProj: { value: new THREE.Vector4() }, uNF: { value: new THREE.Vector2(0.25, 2600) }, uFr: { value: 0 } };
const DEPTH_GLSL = `uniform highp sampler2D tDepth; uniform mat4 uIVP; uniform vec3 uCam; uniform vec4 uProj; uniform vec2 uNF; uniform float uFr;
  float linZ(vec2 uv){ float d = textureLod(tDepth, uv, 0.0).x; return uNF.x * uNF.y / (uNF.y - (uNF.y - uNF.x) * d); }
  vec3 viewP(vec2 uv){ float z = linZ(uv); return vec3((uv * 2.0 - 1.0) * uProj.xy * z, -z); }
  float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }`;

// Ambient occlusion from the depth buffer (half resolution)
const aoMat = fsPass({ ...CAMU, uPx: { value: new THREE.Vector2() } }, `${DEPTH_GLSL} uniform vec2 uPx; varying vec2 vUv;
  void main(){
    vec2 U = vUv + uPx * 0.5; // a half-size pixel's centre falls between four full-size ones: step onto one of them, or rounding draws faint lines
    vec3 p = viewP(U); if (-p.z > 150.0) { gl_FragColor = vec4(1.0); return; }
    vec3 r = viewP(U + vec2(uPx.x, 0.0)), l = viewP(U - vec2(uPx.x, 0.0)), t = viewP(U + vec2(0.0, uPx.y)), b = viewP(U - vec2(0.0, uPx.y));
    vec3 dx = abs(r.z - p.z) < abs(p.z - l.z) ? r - p : p - l, dy = abs(t.z - p.z) < abs(p.z - b.z) ? t - p : p - b, n = normalize(cross(dx, dy));
    float R = 1.15, rs = min(0.16, R / (-p.z * uProj.y * 2.0)), j = ign(gl_FragCoord.xy + 5.588 * mod(uFr, 8.0)), occ = 0.0;
    for (int i = 0; i < 4; i++) {
      float a = (float(i) + j) * 1.5708; vec2 dir = vec2(cos(a) * uProj.y / uProj.x, sin(a)); float h = 0.05;
      for (int k = 0; k < 4; k++) {
        vec2 u = U + dir * rs * (float(k) + 0.4 + 0.6 * fract(j * 7.3 + float(i) * 0.37)) / 4.0; vec3 v = viewP(u) - p; float d2 = dot(v, v), c = dot(v, n) * inversesqrt(d2 + 1e-5);
        h = max(h, c * (1.0 - smoothstep(R * R * 0.3, R * R * 1.6, d2)));
      }
      occ += h - 0.05;
    }
    gl_FragColor = vec4(clamp(1.0 - occ * 0.42, 0.0, 1.0));
  }`);
const aoBlur = fsPass({ ...CAMU, tA: { value: null }, uPx: { value: new THREE.Vector2() } }, `${DEPTH_GLSL} uniform sampler2D tA; uniform vec2 uPx; varying vec2 vUv;
  void main(){ float z = linZ(vUv), s = 0.0, w = 0.0; for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { vec2 u = vUv + vec2(float(x), float(y)) * uPx; float k = exp(-abs(linZ(u) - z) * 3.0 / (0.3 + z * 0.02)); s += texture2D(tA, u).x * k; w += k; } gl_FragColor = vec4(s / w); }`);

// Light in the wet air: marches through the haze gathering the light grid, so lamps, neon, headlights and fires all throw real beams and halos (quarter resolution)
const volMat = fsPass({ ...CAMU, ...MAT_UNIFORMS, uDens: { value: 0.016 }, uSteps: { value: 14 } }, `${DEPTH_GLSL} ${LIGHTS_GLSL} ${NOISE_GLSL} uniform float uDens, uWT, uSteps; varying vec2 vUv;
  void main(){
    float z = linZ(vUv); vec3 vd = vec3((vUv * 2.0 - 1.0) * uProj.xy, -1.0); float len = length(vd);
    vec4 w = uIVP * vec4(vUv * 2.0 - 1.0, 0.5, 1.0); vec3 dir = normalize(w.xyz / w.w - uCam);
    float D = min(z * len, 120.0), j = ign(gl_FragCoord.xy + 5.588 * mod(uFr, 8.0)); vec3 acc = vec3(0.0); float prev = 0.0;
    for (float i = 0.0; i < uSteps; i++) {
      float f = (i + j) / uSteps, t = D * f * (0.35 + 0.65 * f), dt = t - prev; prev = t; vec3 p = uCam + dir * t;
      float g = p.y - (p.z < -170.0 ? 12.0 : p.z < -50.0 ? (-50.0 - p.z) * 0.1 : 0.0);
      float dn = uDens * (0.55 + 0.9 * nz_n(p.xz * 0.09 + vec2(uWT * 0.25, 0.0) + p.y * 0.12)) * exp(-max(g, 0.0) * 0.055);
      ivec2 c = lg_cell(p); if (c.x < 0) continue;
      bool e = false;
      for (int k = 0; k < 4 && !e; k++) { ivec4 id = ivec4(texelFetch(uLG, ivec2(c.x * 4 + k, c.y), 0) * 255.0 + 0.5); for (int m = 0; m < 4; m++) { if (id[m] == 0) { e = true; break; }
        float v = texelFetch(uLT, ivec2(id[m], 3), 0).y; if (v <= 0.0) continue; vec3 L; vec3 q = lg_light(id[m], p, L); float cs = dot(-L, -dir); acc += min(q * v, vec3(60.0)) * (0.6 + 0.9 * pow(max(0.0, 0.5 - 0.5 * cs), 4.0)) * dn * dt; } }
    }
    gl_FragColor = vec4(min(acc, vec3(20.0)), 1.0);
  }`);
const blurSep = fsPass({ tA: { value: null }, uD: { value: new THREE.Vector2() } }, `uniform sampler2D tA; uniform vec2 uD; varying vec2 vUv;
  void main(){ vec4 c = texture2D(tA, vUv) * 0.227; c += (texture2D(tA, vUv + uD * 1.385) + texture2D(tA, vUv - uD * 1.385)) * 0.3162; c += (texture2D(tA, vUv + uD * 3.231) + texture2D(tA, vUv - uD * 3.231)) * 0.0703; gl_FragColor = c; }`);
const compMat = fsPass({ ...CAMU, tC: { value: null }, tAO: { value: null }, tVol: { value: null }, uAO: { value: 1 }, uVol: { value: 1 } }, `uniform sampler2D tC, tAO, tVol; uniform float uAO, uVol; varying vec2 vUv;
  void main(){ vec3 c = min(texture2D(tC, vUv).rgb, vec3(400.0)); float l = max(c.r, max(c.g, c.b)); float ao = mix(1.0, texture2D(tAO, vUv).x, uAO * (1.0 - smoothstep(0.8, 3.0, l))); gl_FragColor = vec4(c * ao + texture2D(tVol, vUv).rgb * uVol, 1.0); }`);

// Motion blur from real camera movement (your own car stays sharp), plus the zoom jolt of an impact
const blurPass = fsPass({ ...CAMU, tC: { value: null }, uCenter: { value: new THREE.Vector2(0.5, 0.5) }, uAmt: { value: 0 }, uShut: { value: 0 }, uKeep: { value: new THREE.Vector4(0, 0, 0, 0) } }, `${DEPTH_GLSL} uniform sampler2D tC; uniform mat4 uPVP; uniform vec2 uCenter; uniform float uAmt, uShut; uniform vec4 uKeep; varying vec2 vUv;
  void main(){
    float d = textureLod(tDepth, vUv, 0.0).x; vec4 w = uIVP * vec4(vec3(vUv, d) * 2.0 - 1.0, 1.0); w /= w.w; vec4 pp = uPVP * w; vec2 v = (vUv - (pp.xy / pp.w * 0.5 + 0.5)) * uShut;
    if (uKeep.w > 0.0) v *= smoothstep(uKeep.w * 0.8, uKeep.w * 1.15, length(w.xyz - uKeep.xyz));
    float l = length(v); v *= min(1.0, 0.045 / max(l, 1e-5)); v += (vUv - uCenter) * uAmt * 0.9;
    if (dot(v, v) < 1e-7) { gl_FragColor = texture2D(tC, vUv); return; }
    float j = ign(gl_FragCoord.xy + 5.588 * mod(uFr, 8.0)); vec3 s = vec3(0.0); for (int i = 0; i < 12; i++) s += min(texture2D(tC, vUv - v * ((float(i) + j) / 12.0 - 0.35)).rgb, vec3(60.0)); gl_FragColor = vec4(s / 12.0, 1.0);
  }`);
// Depth of field for the replay and the impact shot: bright points open into bokeh discs
const dofPass = fsPass({ ...CAMU, tC: { value: null }, uFocus: { value: 20 }, uAmt: { value: 0 }, uAspect: { value: 1.7 } }, `${DEPTH_GLSL} uniform sampler2D tC; uniform float uFocus, uAmt, uAspect; varying vec2 vUv;
  float coc(float z){ return clamp(abs(z - uFocus) / max(uFocus, 4.0) * 0.6 - 0.12, 0.0, 1.0) * (z < uFocus ? 0.8 : min(1.0, 14.0 / uFocus + 0.35)); }
  void main(){ float z = linZ(vUv), c0 = coc(z), rad = 0.013 * uAmt; vec3 s = texture2D(tC, vUv).rgb; float w = 1.0, j = ign(gl_FragCoord.xy) * 6.283;
    for (int i = 1; i < 40; i++) { float f = float(i), a = f * 2.39996 + j, r = sqrt(f / 40.0); vec2 u = vUv + vec2(cos(a) / uAspect, sin(a)) * r * rad; float zz = linZ(u), c = coc(zz); if (zz > z) c = min(c, c0 * 1.5 + 0.0); float k = smoothstep(r - 0.12, r + 0.12, c); s += min(texture2D(tC, u).rgb, vec3(30.0)) * k; w += k; }
    gl_FragColor = vec4(s / w, 1.0); }`);
const bloomDown = fsPass({ tA: { value: null }, uPx: { value: new THREE.Vector2() }, uFirst: { value: 0 } }, `uniform sampler2D tA; uniform vec2 uPx; uniform float uFirst; varying vec2 vUv;
  vec3 S(float x, float y){ return texture2D(tA, vUv + vec2(x, y) * uPx).rgb; } vec3 K(vec3 c){ return c / (1.0 + max(c.r, max(c.g, c.b)) * 0.25 * uFirst); }
  void main(){ vec3 a = S(-1.0, -1.0) + S(1.0, -1.0) + S(-1.0, 1.0) + S(1.0, 1.0); vec3 b = S(-2.0, -2.0) + S(2.0, -2.0) + S(-2.0, 2.0) + S(2.0, 2.0), c = S(-2.0, 0.0) + S(2.0, 0.0) + S(0.0, -2.0) + S(0.0, 2.0), e = S(0.0, 0.0);
    vec3 r = a * 0.125 + b * 0.03125 + c * 0.0625 + e * 0.125; if (uFirst > 0.5) { r = K(r); r *= smoothstep(0.35, 2.2, max(r.r, max(r.g, r.b))); } gl_FragColor = vec4(min(r, vec3(80.0)), 1.0); }`);
const bloomUp = fsPass({ tA: { value: null }, uPx: { value: new THREE.Vector2() }, uK: { value: 1 } }, `uniform sampler2D tA; uniform vec2 uPx; uniform float uK; varying vec2 vUv;
  void main(){ vec3 s = vec3(0.0); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) s += texture2D(tA, vUv + vec2(float(x), float(y)) * uPx).rgb * (x == 0 ? 2.0 : 1.0) * (y == 0 ? 2.0 : 1.0); gl_FragColor = vec4(s / 16.0 * uK, 1.0); }`, { transparent: true, blending: THREE.AdditiveBlending });
const streakMatP = fsPass({ tA: { value: null }, uPx: { value: new THREE.Vector2() }, uTh: { value: 0 } }, `uniform sampler2D tA; uniform vec2 uPx; uniform float uTh; varying vec2 vUv;
  void main(){ vec3 s = vec3(0.0); float w = 0.0; for (int i = -7; i <= 7; i++) { float f = float(i), k = exp(-abs(f) * 0.32); vec3 c = texture2D(tA, vUv + vec2(f * uPx.x, 0.0)).rgb; if (uTh > 0.0) c = max(c - uTh, 0.0); s += c * k; w += k; } gl_FragColor = vec4(s / w, 1.0); }`);

// The lens: rain on the glass, bloom, colour fringing, tone mapping, colour grade
const SHIM = { uN: { value: 0 }, uSrc: { value: [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()] } };
const grade = fsPass({ tC: { value: null }, tB: { value: null }, tS: { value: null }, uTime: { value: 0 }, uAspect: { value: 1.7 }, uCA: { value: 0 }, uExp: { value: 1.15 }, uVig: { value: 0.34 }, uLens: { value: 0 }, uBloom: { value: 0.075 }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uShad: { value: new THREE.Vector3(0.92, 1.0, 1.1) }, uFlashW: { value: 0 }, uSat: { value: 1.08 }, ...SHIM },
  `uniform sampler2D tC, tB, tS; uniform float uTime, uAspect, uCA, uExp, uVig, uLens, uBloom, uFlashW, uSat; uniform vec3 uTint, uShad; uniform int uN; uniform vec4 uSrc[4]; varying vec2 vUv; ${NOISE_GLSL}
  // beads and running drops on the lens: returns the refraction offset
  vec2 beads(vec2 uv, float t, float n, float amt){
    vec2 g = uv * n, id = floor(g), f = fract(g) - 0.5; float h = nz_h(id + n), k = step(1.0 - amt, h); if (k < 0.5) return vec2(0.0);
    vec2 o = (nz_h2(id + 3.7) - 0.5) * 0.55; float life = fract(h * 17.0 + t * (0.05 + 0.08 * nz_h(id + 9.1))), r = (0.1 + 0.2 * nz_h(id + 1.3)) * smoothstep(0.0, 0.05, life) * smoothstep(1.0, 0.7, life);
    vec2 d = f - o; d.y *= 0.85; float m = smoothstep(r, r * 0.55, length(d)); return d / max(r, 1e-3) * m; }
  vec2 runs(vec2 uv, float t, float n, float amt){
    vec2 g = vec2(uv.x * n, uv.y * n * 0.28); float cx = floor(g.x), h = nz_h(vec2(cx, n)); g.y += t * (0.06 + 0.1 * h) + h * 9.0; vec2 id = vec2(cx, floor(g.y)); if (nz_h(id + 0.7) > amt) return vec2(0.0);
    float y = fract(g.y), x = fract(g.x) - 0.5 + (nz_h(id) - 0.5) * 0.5 + sin(uv.y * 26.0 + h * 40.0) * 0.06, yy = (y - 0.18) * 3.4; vec2 d = vec2(x, yy) / 0.13;
    float m = smoothstep(1.0, 0.5, length(d)); vec2 o = d * m; float tr = smoothstep(0.05, 0.01, abs(x)) * smoothstep(0.2, 0.3, y) * smoothstep(1.0, 0.45, y); return o + vec2(x * 9.0, 0.0) * tr * 0.5; }
  vec3 aces(vec3 v){ v = mat3(0.59719, 0.076, 0.0284, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777) * v; vec3 a = v * (v + 0.0245786) - 0.000090537, b = v * (0.983729 * v + 0.4329510) + 0.238081; return clamp(mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602) * (a / b), 0.0, 1.0); }
  void main(){
    vec2 uv = vUv, q = vec2(uv.x * uAspect, uv.y);
    for (int i = 0; i < 4; i++) { if (i >= uN) break; vec2 d = vUv - uSrc[i].xy; d.x *= uAspect; float r = uSrc[i].z, m = smoothstep(1.0, 0.0, length(vec2(d.x / (r * 0.95), (d.y / r - 1.0) * 0.5))) * uSrc[i].w; uv += (vec2(nz_n(vec2(q.x * 40.0, q.y * 26.0 - uTime * 2.4)), nz_n(vec2(q.x * 75.0 + 9.0, q.y * 48.0 - uTime * 3.3))) - 0.5) * vec2(1.0, 0.6) * 0.0075 * m; }
    vec2 dr = vec2(0.0); if (uLens > 0.01) { dr = beads(q, uTime, 26.0, 0.16 * uLens) * 0.8 + beads(q + 3.1, uTime * 1.3, 48.0, 0.2 * uLens) * 0.5 + runs(q, uTime, 9.0, 0.42 * uLens); uv -= dr * 0.035; }
    vec2 d = vUv - 0.5; float r2 = dot(d, d), ca = (uCA + 0.0011) * (0.1 + r2 * 4.0);
    vec3 c = vec3(texture2D(tC, uv + d * ca).r, texture2D(tC, uv).g, texture2D(tC, uv - d * ca).b);
    vec3 b = texture2D(tB, uv).rgb; c += b * uBloom + texture2D(tS, uv).rgb * vec3(0.35, 0.6, 1.0) * 0.06;
    float lg = length(dr); c = mix(c, c * 0.85 + b * 0.02, clamp(lg, 0.0, 1.0) * 0.5);
    c *= uExp * (1.0 - uVig * smoothstep(0.08, 0.62, r2)) ; c += uFlashW;
    c = aces(c);
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = mix(vec3(l), c, uSat); c = mix(c * uShad, c * uTint, smoothstep(0.0, 0.55, l)); c = clamp(c, 0.0, 1.0);
    c = mix(c, c * c * (3.0 - 2.0 * c), 0.22);
    gl_FragColor = vec4(pow(c, vec3(1.0 / 2.2)), 1.0);
  }`);
// Edge smoothing, sharpening and film grain on the finished picture
const finMat = fsPass({ tC: { value: null }, uPx: { value: new THREE.Vector2() }, uTime: { value: 0 }, uGrain: { value: 0.018 } }, `uniform sampler2D tC; uniform vec2 uPx; uniform float uTime, uGrain; varying vec2 vUv;
  float L(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); } float h(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  void main(){
    vec3 m = texture2D(tC, vUv).rgb, n = texture2D(tC, vUv + vec2(0.0, uPx.y)).rgb, s = texture2D(tC, vUv - vec2(0.0, uPx.y)).rgb, e = texture2D(tC, vUv + vec2(uPx.x, 0.0)).rgb, w = texture2D(tC, vUv - vec2(uPx.x, 0.0)).rgb;
    float lm = L(m), ln = L(n), ls = L(s), le = L(e), lw = L(w), mn = min(lm, min(min(ln, ls), min(le, lw))), mx = max(lm, max(max(ln, ls), max(le, lw))), rg = mx - mn; vec3 c = m;
    if (rg > max(0.05, mx * 0.13)) { vec2 g = vec2(-(ln - ls), le - lw); g = vec2(ls - ln, le - lw); vec2 dir = normalize(vec2(g.x, g.y) + 1e-5) * uPx; vec3 a = 0.5 * (texture2D(tC, vUv + dir * 0.33).rgb + texture2D(tC, vUv - dir * 0.33).rgb), b = a * 0.5 + 0.25 * (texture2D(tC, vUv + dir).rgb + texture2D(tC, vUv - dir).rgb); float lb = L(b); c = (lb < mn || lb > mx) ? a : b; }
    else { vec3 k = m * 4.0 - n - s - e - w; c += clamp(k, -0.08, 0.08) * 0.38; }
    c += (h(gl_FragCoord.xy + fract(uTime) * 517.0) - 0.5) * uGrain * (1.0 - 0.6 * L(c)); gl_FragColor = vec4(c, 1.0);
  }`);

/* ------------------------------------------------------------------ mirror pass: the wet road's reflection */
const mirror = { cam: new THREE.PerspectiveCamera(), n: new THREE.Vector3(0, 1, 0), p: new THREE.Vector3(), scale: 0.5, on: true };
mirror.cam.layers.set(LAY.WORLD); mirror.cam.layers.enable(LAY.FX);
const _mv = new THREE.Vector3(), _mt = new THREE.Vector3(), _mpl = new THREE.Plane(), _mc = new THREE.Vector4(), _mq = new THREE.Vector4(), _mr = new THREE.Matrix4();
function mirrorPlane() { // the road surface under the point the camera is looking at: level downtown and uptown, tilted on the hill between
  camera.getWorldDirection(_mv); const ahead = 12; const x = camera.position.x + _mv.x * ahead, z = camera.position.z + _mv.z * ahead;
  if (z > HILL_TOP_Z && z < HILL_BOT_Z) mirror.n.set(0, 1, HILL_SLOPE).normalize(); else mirror.n.set(0, 1, 0);
  mirror.p.set(x, groundY(x, z), z);
}
function renderMirror() {
  mirrorPlane();
  const N = mirror.n, P = mirror.p, mc = mirror.cam;
  _mv.subVectors(P, camera.position); if (_mv.dot(N) > 0) { WET.uReflOn.value = 0; return; }
  _mv.reflect(N).negate().add(P); mc.position.copy(_mv);
  camera.getWorldDirection(_mt); _mt.add(camera.position); _mt.subVectors(P, _mt).reflect(N).negate().add(P);
  mc.up.set(0, 1, 0).applyQuaternion(camera.quaternion).reflect(N); mc.lookAt(_mt); mc.near = camera.near; mc.far = 900; mc.updateMatrixWorld(); mc.projectionMatrix.copy(camera.projectionMatrix); mc.matrixWorldInverse.copy(mc.matrixWorld).invert();
  WET.uReflM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(mc.projectionMatrix).multiply(mc.matrixWorldInverse);
  WET.uReflP.value.set(N.x, N.y, N.z, -P.dot(N));
  _mpl.setFromNormalAndCoplanarPoint(N, P); _mpl.applyMatrix4(mc.matrixWorldInverse); _mc.set(_mpl.normal.x, _mpl.normal.y, _mpl.normal.z, _mpl.constant);
  const pm = mc.projectionMatrix, e = pm.elements; _mq.set((Math.sign(_mc.x) + e[8]) / e[0], (Math.sign(_mc.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]); _mc.multiplyScalar(2 / _mc.dot(_mq));
  e[2] = _mc.x; e[6] = _mc.y; e[10] = _mc.z + 1 - 0.001; e[14] = _mc.w; mc.projectionMatrixInverse.copy(pm).invert();
  WET.uReflOn.value = 0; for (const o of mirrorHide) o.visible = false;
  // the reflection is soft: far vehicles and small fittings would cost hundreds of draws nobody can see
  mirrorCut.length = 0; const cut = (g, parts) => { if (!g || !g.visible) return; const dx = g.position.x - camera.position.x, dz = g.position.z - camera.position.z, d2 = dx * dx + dz * dz; if (d2 > 75 * 75) { g.visible = false; mirrorCut.push(g); } else if (parts) for (const o of parts.detail || []) if (o.visible) { o.visible = false; mirrorCut.push(o); } };
  for (const v of vehicles) if (v.state !== 'gone') cut(v.group, v.parts); for (const l of [ghostsIn.values(), ghostsOut]) for (const q of l) { cut(q.built.group, q.built.parts); if (q.built.trailer) cut(q.built.trailer.group, q.built.trailer.parts); }
  renderer.setRenderTarget(RT.mirror); renderer.clear(); renderer.render(scene, mc);
  for (const o of mirrorHide) o.visible = true; for (const o of mirrorCut) o.visible = true;
  WET.uReflOn.value = 1; WET.uRefl.value = RT.mirror.texture;
}
const mirrorCut = [], mirrorHide = []; // rain, splashes, streaks: too fine to matter in the reflection
const fxCam = new THREE.PerspectiveCamera(); fxCam.layers.set(LAY.FX); fxCam.matrixAutoUpdate = false;

/* ------------------------------------------------------------------ putting the frame together */
const Q = { ao: true, vol: true, mirror: true, probe: true, bloom: true, mblur: true }; // switched by the quality governor
const composer = { render: renderFrame, setPixelRatio() {}, setSize() {} };
const _pvp = new THREE.Matrix4(); let frameNo = 0, probeT = 0;
const FXU = { tSceneDepth: { value: null }, uScr: { value: new THREE.Vector2(1, 1) }, uFNF: { value: new THREE.Vector2(0.25, 2600) }, uSoft: { value: 0 } };
function renderFrame() {
  if (window.__noRender) { camera.updateMatrixWorld(); _pvp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse.copy(camera.matrixWorld).invert()); return; } // tests: run the game without drawing
  frameNo++; renderer.info.reset();
  camera.updateMatrixWorld(); camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
  buildLightGrid();
  WET.uWT.value = realClock % 3600;
  renderer.shadowMap.needsUpdate = true; renderer.autoClear = true; beam.shadow.autoUpdate = false; if (frameNo % 2 === 0 && beam.intensity > 0) beam.shadow.needsUpdate = true;
  FXU.uSoft.value = 0;
  if (Q.probe && frameNo % probe.every === 0) { _mv.copy(player && player.mesh && state === 'running' && !player.crashed ? player.mesh.position : cam.look); _mv.y = Math.max(_mv.y, groundY(_mv.x, _mv.z)) + 1.7; updateProbe(_mv); }
  if (Q.mirror) renderMirror(); else WET.uReflOn.value = 0;
  renderer.setRenderTarget(RT.main); renderer.clear(); renderer.render(scene, camera);
  const vp = CAMU.uVP.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  CAMU.tDepth.value = RT.main.depthTexture; CAMU.uPVP.value.copy(_pvp); CAMU.uIVP.value.copy(vp).invert(); CAMU.uCam.value.copy(camera.position); CAMU.uFr.value = frameNo % 64;
  const tn = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)); CAMU.uProj.value.set(tn * camera.aspect, tn, 0, 0); CAMU.uNF.value.set(camera.near, camera.far);
  if (Q.ao) { blit(aoMat, RT.ao); aoBlur.uniforms.tA.value = RT.ao.texture; blit(aoBlur, RT.ao2); }
  if (Q.vol) { blit(volMat, RT.vol); for (let i = 0; i < 2; i++) { blurSep.uniforms.tA.value = RT.vol.texture; blurSep.uniforms.uD.value.set((1 + i) / RT.vol.width, 0); blit(blurSep, RT.vol2); blurSep.uniforms.tA.value = RT.vol2.texture; blurSep.uniforms.uD.value.set(0, (1 + i) / RT.vol.height); blit(blurSep, RT.vol); } }
  compMat.uniforms.tC.value = RT.main.texture; compMat.uniforms.tAO.value = RT.ao2.texture; compMat.uniforms.tVol.value = RT.vol.texture; compMat.uniforms.uAO.value = Q.ao ? 0.95 : 0; compMat.uniforms.uVol.value = Q.vol ? 0.3 : 0;
  blit(compMat, RT.a);
  // particles, smoke, fire and rain: over the fogged picture, fading softly where they meet a surface
  FXU.tSceneDepth.value = RT.main.depthTexture; FXU.uScr.value.set(1 / RT.a.width, 1 / RT.a.height); FXU.uFNF.value.set(camera.near, camera.far); FXU.uSoft.value = 1;
  fxCam.projectionMatrix.copy(camera.projectionMatrix); fxCam.projectionMatrixInverse.copy(camera.projectionMatrixInverse); fxCam.matrixWorld.copy(camera.matrixWorld); fxCam.matrixWorldInverse.copy(camera.matrixWorldInverse); fxCam.matrix.copy(camera.matrixWorld); fxCam.near = camera.near; fxCam.far = camera.far; fxCam.fov = camera.fov; fxCam.aspect = camera.aspect;
  renderer.autoClear = false; renderer.shadowMap.needsUpdate = false; const bg = scene.background; scene.background = null; renderer.setRenderTarget(RT.a); renderer.render(scene, fxCam); scene.background = bg; FXU.uSoft.value = 0;
  let src = RT.a, dst = RT.b; const swap = () => { const t = src; src = dst; dst = t; };
  if (dofPass.enabled) { dofPass.uniforms.tC.value = src.texture; blit(dofPass, dst); swap(); }
  if (Q.mblur && CFG.blur && blurPass.uniforms.uShut.value + blurPass.uniforms.uAmt.value > 0.001) { blurPass.uniforms.tC.value = src.texture; blit(blurPass, dst); swap(); }
  if (Q.bloom) {
    let from = src;
    for (let i = 0; i < 7; i++) { bloomDown.uniforms.tA.value = from.texture; bloomDown.uniforms.uPx.value.set(1 / from.width, 1 / from.height); bloomDown.uniforms.uFirst.value = i === 0 ? 1 : 0; blit(bloomDown, RT.bloom[i]); from = RT.bloom[i]; }
    streakMatP.uniforms.tA.value = RT.bloom[2].texture; streakMatP.uniforms.uPx.value.set(1 / RT.streak.width, 0); streakMatP.uniforms.uTh.value = 2.2; blit(streakMatP, RT.streak);
    streakMatP.uniforms.tA.value = RT.streak.texture; streakMatP.uniforms.uPx.value.set(5 / RT.streak.width, 0); streakMatP.uniforms.uTh.value = 0; blit(streakMatP, RT.streak2);
    for (let i = 5; i >= 0; i--) { bloomUp.uniforms.tA.value = RT.bloom[i + 1].texture; bloomUp.uniforms.uPx.value.set(1 / RT.bloom[i + 1].width, 1 / RT.bloom[i + 1].height); bloomUp.uniforms.uK.value = [1, 1, 1, 0.95, 0.9, 0.8][i]; blit(bloomUp, RT.bloom[i]); }
  }
  const G = grade.uniforms; G.tC.value = src.texture; G.tB.value = RT.bloom[0].texture; G.tS.value = RT.streak2.texture; G.uTime.value = realClock % 600; G.uAspect.value = camera.aspect; if (!Q.bloom) G.uBloom.value = 0;
  blit(grade, RT.ldr);
  finMat.uniforms.tC.value = RT.ldr.texture; finMat.uniforms.uTime.value = realClock % 97; blit(finMat, null);
  renderer.autoClear = true; _pvp.copy(vp);
}
let pScale = 1, baseFov = 55, fovAdd = 0;
function sizeTargets(W, H) {
  const px = [W, H].map((v) => Math.max(4, Math.floor(v))), [w, h] = px;
  if (RT.main.width !== w || RT.main.height !== h) makeMain(RT.main.userSamples, w, h);
  RT.a.setSize(w, h); RT.b.setSize(w, h); RT.ldr.setSize(w, h);
  RT.mirror.setSize(Math.max(4, Math.floor(w * mirror.scale)), Math.max(4, Math.floor(h * mirror.scale))); WET.uReflPx.value.set(1 / RT.mirror.width, 1 / RT.mirror.height);
  const hw = Math.max(2, w >> 1), hh = Math.max(2, h >> 1); RT.ao.setSize(hw, hh); RT.ao2.setSize(hw, hh); RT.vol.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2)); RT.vol2.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2));
  let bw = hw, bh = hh; for (const t of RT.bloom) { t.setSize(Math.max(2, bw), Math.max(2, bh)); bw >>= 1; bh >>= 1; } RT.streak.setSize(Math.max(2, w >> 3), Math.max(2, h >> 3)); RT.streak2.setSize(Math.max(2, w >> 3), Math.max(2, h >> 3));
  aoMat.uniforms.uPx.value.set(1 / w, 1 / h); aoBlur.uniforms.uPx.value.set(1 / hw, 1 / hh); finMat.uniforms.uPx.value.set(1 / w, 1 / h);
}
function resize() {
  const w = window.innerWidth, h = window.innerHeight, pr = renderer.getPixelRatio();
  renderer.setSize(w, h, false); sizeTargets(w * pr, h * pr);
  camera.aspect = w / h; baseFov = w / h < 0.8 ? 70 : 55; camera.fov = baseFov + fovAdd; camera.updateProjectionMatrix();
  pScale = h * pr * 0.5 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
}
window.addEventListener('resize', resize);
function render() { if (particleSys) particleSys.setScale(pScale); composer.render(); }

/* ------------------------------------------------------------------ camera effects driven by play */
const blurState = { pulse: 0, cx: 0.5, cy: 0.5 };
function blurPulse(p, amt) {
  if (!CFG.blur) return;
  const v = p.clone().project(camera);
  if (runTime - (blurState.last ?? -9) < 1.2 && amt < 0.2) return; // no constant smearing in pile-ups
  blurState.cx = THREE.MathUtils.clamp(v.x * 0.5 + 0.5, 0.2, 0.8); blurState.cy = THREE.MathUtils.clamp(v.y * 0.5 + 0.5, 0.2, 0.8);
  blurState.last = runTime; blurState.pulse = Math.max(blurState.pulse, amt);
  fxState.ca = Math.max(fxState.ca, Math.min(0.02, amt * 0.09));
}
const fxState = { ca: 0, focus: 20, dof: 0, lens: 0, flash: 0, wantDof: 0 };
let _camPrev = new THREE.Vector3(1e9, 0, 0);
function updateBlur(dt) {
  blurState.pulse *= Math.exp(-dt * 4.5);
  let amt = blurState.pulse, cx = blurState.cx, cy = blurState.cy;
  const boost = state === 'running' && !player.crashed && !replay.on && player.boosting ? 0.05 : 0;
  if (boost > amt) { amt = boost; cx = 0.5; cy = 0.55; }
  const U = blurPass.uniforms; U.uAmt.value = CFG.blur ? amt * 0.55 : 0; U.uCenter.value.set(cx, cy);
  const jump = _camPrev.distanceTo(camera.position); _camPrev.copy(camera.position);
  U.uShut.value = jump > 5 || !CFG.blur || state === 'ready' ? 0 : THREE.MathUtils.clamp(0.55 * (1 / 60) / Math.max(dt, 1 / 240), 0.15, 1.2); // a cut never smears; the shutter stays the same length at any frame rate
  const own = state === 'running' && player.mesh && (!player.crashed || (replay.on && replay.mode === 'chase')); U.uKeep.value.set(own ? player.mesh.position.x : 0, own ? player.mesh.position.y + 0.1 : 0, own ? player.mesh.position.z : 0, own ? 2.75 : 0);
}
function updateFx(dt) {
  fxState.ca *= Math.exp(-dt * 6); grade.uniforms.uCA.value = fxState.ca;
  fxState.flash *= Math.exp(-dt * 7); grade.uniforms.uFlashW.value = fxState.flash;
  // rain on the lens: out in the open only, and more of it once the camera is standing at the crash
  const wet = sheltered(camera.position.x, camera.position.z) ? 0 : LOOKS[Math.max(0, lookIdx)].lens * (state === 'ready' ? 0.35 : player.crashed ? 0.75 : 0.5);
  fxState.lens += (wet - fxState.lens) * Math.min(1, dt * 1.6); grade.uniforms.uLens.value = fxState.lens;
  // focus: in replays, and on the moment of impact
  const u = replay.on ? (replay.mode === 'track' || replay.mode === 'chase' ? player.veh : replay.shot && replay.shot.u) : impactCam.on ? player.veh : null;
  const want = u && u.body && u.state !== 'gone' && CFG.dof && GFX.level < 2 ? 1 : 0;
  fxState.dof += (want - fxState.dof) * Math.min(1, dt * 5);
  if (want) { const b = u.body, dd = Math.hypot(b.position.x - camera.position.x, b.position.y - camera.position.y, b.position.z - camera.position.z); fxState.focus += (Math.max(4, dd) - fxState.focus) * Math.min(1, dt * 7); }
  dofPass.enabled = fxState.dof > 0.02; dofPass.uniforms.uFocus.value = fxState.focus; dofPass.uniforms.uAmt.value = fxState.dof; dofPass.uniforms.uAspect.value = camera.aspect;
  updateStorm(dt); updateBeam(dt); updateCity(dt);
}

/* ------------------------------------------------------------------ three nights, one per run */
const LOOKS = [
  { name: 'Midnight rain', lo: [0.058, 0.040, 0.066], hi: [0.011, 0.016, 0.034], glow: [0.150, 0.052, 0.092], fog: 0.0042, dens: 0.016, rain: 0.75, lens: 0.7, hemi: '#4a5678', gnd: '#2c1d28', hemiI: 0.5, sun: '#9fb2e6', sunI: 0.42, exp: 1.32, tint: [1.04, 0.99, 1.0], shad: [0.90, 0.99, 1.14], sat: 1.1, bolt: 0 },
  { name: 'Sodium fog', lo: [0.105, 0.060, 0.030], hi: [0.026, 0.021, 0.022], glow: [0.215, 0.105, 0.036], fog: 0.0070, dens: 0.023, rain: 0.22, lens: 0.35, hemi: '#6a5a4c', gnd: '#33241a', hemiI: 0.55, sun: '#ffd9a8', sunI: 0.36, exp: 1.16, tint: [1.07, 1.0, 0.90], shad: [0.96, 1.0, 1.05], sat: 1.04, bolt: 0 },
  { name: 'Electric storm', lo: [0.026, 0.044, 0.070], hi: [0.007, 0.013, 0.030], glow: [0.042, 0.078, 0.128], fog: 0.0056, dens: 0.021, rain: 1.0, lens: 1.0, hemi: '#4c6a8c', gnd: '#182028', hemiI: 0.6, sun: '#a8c8ff', sunI: 0.5, exp: 1.38, tint: [0.98, 1.0, 1.05], shad: [0.86, 1.0, 1.18], sat: 1.06, bolt: 1 },
];
let lookIdx = -1;
function applyLook(i) {
  i = ((i % LOOKS.length) + LOOKS.length) % LOOKS.length; if (i === lookIdx) return; lookIdx = i;
  const L = LOOKS[i];
  SKY.uHazeLo.value.setRGB(...L.lo); SKY.uHazeHi.value.setRGB(...L.hi); SKY.uGlow.value.setRGB(...L.glow); SKY.uFogD.value = L.fog; volMat.uniforms.uDens.value = L.dens;
  hemi.color.set(L.hemi); hemi.groundColor.set(L.gnd); hemi.intensity = L.hemiI; sun.color.set(L.sun); sun.intensity = L.sunI; storm.sunI = L.sunI;
  WET.uRain.value = L.rain; const G = grade.uniforms; G.uExp.value = L.exp; G.uTint.value.set(...L.tint); G.uShad.value.set(...L.shad); G.uSat.value = L.sat;
  storm.on = L.bolt; storm.next = realClock + 2.5; SKY.uBolt.value = 0;
  if (cityReady) { cityLook(i); buildEnv(); }
}
let cityReady = false;
// Lightning: a stuttering double flash that lights the clouds and the whole street, and thunder that follows
const storm = { on: 0, next: 0, t: 9, k: 0, sunI: 0.42 };
function updateStorm(dt) {
  if (storm.on && realClock > storm.next) { storm.next = realClock + 5 + Math.random() * 9; storm.t = 0; storm.k = 0.5 + Math.random() * 0.5; const a = Math.random() * 6.283; SKY.uBoltDir.value.set(Math.cos(a), 0.35, Math.sin(a)).normalize(); const kk = storm.k; setTimeout(() => sfxThunder(kk), 500 + Math.random() * 1600); }
  storm.t += dt; const t = storm.t, f = t < 0.9 ? storm.k * Math.max(Math.exp(-t * 16), t > 0.13 ? 0.85 * Math.exp(-(t - 0.13) * 9) : 0, t > 0.3 ? 0.4 * Math.exp(-(t - 0.3) * 6) : 0) : 0;
  SKY.uBolt.value = f; sun.intensity = storm.sunI + f * 5; hemi.intensity = LOOKS[Math.max(0, lookIdx)].hemiI * (1 + f * 3);
}
