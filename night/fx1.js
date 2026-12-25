/* ------------------------------------------------------------------ particles: smoke and steam lit by the street, HDR fire, spark streaks, rain */
// Smoke puff: colour = soft density, with a fake rounded normal in rg so light from one side shapes it
const softTex = (() => {
  const S = 256, d = new Float32Array(S * S), r = rng(5), blobs = []; for (let i = 0; i < 46; i++) { const a = r() * 6.283, q = Math.sqrt(r()) * 0.27; blobs.push([0.5 + Math.cos(a) * q, 0.5 + Math.sin(a) * q, 0.08 + r() * 0.13]); }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const u = x / S, v = y / S; let h = 0; for (const [bx, by, br] of blobs) { const q = 1 - ((u - bx) ** 2 + (v - by) ** 2) / (br * br); if (q > 0) h = Math.max(h, Math.sqrt(q) * br * 5 + 0.12 * h); } const e = Math.hypot(u - 0.5, v - 0.5) * 2; d[y * S + x] = h * Math.max(0, 1 - e * e) * (0.72 + 0.6 * fbm(u * 9, v * 9, 4)); }
  return canvasTex(S, S, (g) => { const img = g.createImageData(S, S); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const i = y * S + x, k = i * 4, dx = d[y * S + Math.min(S - 1, x + 1)] - d[y * S + Math.max(0, x - 1)], dy = d[Math.min(S - 1, y + 1) * S + x] - d[Math.max(0, y - 1) * S + x]; img.data[k] = THREE.MathUtils.clamp(128 - dx * 900, 0, 255); img.data[k + 1] = THREE.MathUtils.clamp(128 + dy * 900, 0, 255); img.data[k + 2] = Math.min(255, d[i] * 330); img.data[k + 3] = 255; } g.putImageData(img, 0, 0); }, { linear: true });
})();
const sparkTex = canvasTex(64, 64, (g) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.12, 'rgba(255,255,255,0.7)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.16)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); }, { linear: true });
const SOFT_GLSL = 'uniform highp sampler2D tSceneDepth; uniform vec2 uScr, uFNF; uniform float uSoft; float softK(float z, float w){ if (uSoft < 0.5) return 1.0; float d = texelFetch(tSceneDepth, ivec2(gl_FragCoord.xy), 0).x, s = uFNF.x * uFNF.y / (uFNF.y - (uFNF.y - uFNF.x) * d); return clamp((s - z) / w, 0.0, 1.0); }';
const FOGV_GLSL = `${SKY_GLSL} float fogK(vec3 w){ float l = length(w); return 1.0 - exp(-uFogD * l * 0.8); }`;
class SpritePool {
  constructor(max, kind) { // kind: smoke | spark | fire | glare
    this.max = max; this.head = 0; this.kind = kind; const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 3); this.alpha = new Float32Array(max); this.size = new Float32Array(max); this.rot = new Float32Array(max); this.k = new Float32Array(max); this.vel = kind === 'spark' ? new Float32Array(max * 3) : null;
    const add = kind !== 'smoke', U = { ...LU, ...FXU, uTex: { value: add ? sparkTex : softTex }, uScale: { value: 800 }, uTime: { value: 0 }, uHazeLo: SKY.uHazeLo, uHazeHi: SKY.uHazeHi, uGlow: SKY.uGlow, uBolt: SKY.uBolt, uBoltDir: SKY.uBoltDir, uFogD: SKY.uFogD };
    const opt = { uniforms: U, transparent: true, depthWrite: false, depthTest: true, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending };
    if (kind === 'spark') { // hot streaks: a quad stretched along the spark's flight
      const q = new THREE.InstancedBufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); q.setIndex([0, 1, 2, 0, 2, 3]); const ia = (n, a, s) => q.setAttribute(n, new THREE.InstancedBufferAttribute(a, s)); ia('iPos', this.pos, 3); ia('iVel', this.vel, 3); ia('aColor', this.col, 3); ia('aAlpha', this.alpha, 1); ia('aSize', this.size, 1); q.instanceCount = max; this.geo = q;
      this.mat = new THREE.ShaderMaterial({ ...opt, side: THREE.DoubleSide, vertexShader: `attribute vec3 iPos, iVel, aColor; attribute float aAlpha, aSize; varying vec3 vC; varying float vA, vZ; varying vec2 vQ;
        void main(){ vec3 a = (viewMatrix * vec4(iPos, 1.0)).xyz, v = mat3(viewMatrix) * iVel; float sp = length(v); vec3 b = a - v * min(0.035, 0.9 / max(sp, 0.01)) - vec3(0.0, 0.012, 0.0); vec2 d = b.xy - a.xy; d = length(d) > 1e-4 ? normalize(d) : vec2(0.0, 1.0); vec3 p = mix(a, b, position.y); float w = max(aSize * 0.42, -p.z * 0.0011); p.xy += vec2(-d.y, d.x) * position.x * w + d * (position.y - 0.5) * w * 2.0; vC = aColor; vA = aAlpha; vZ = -p.z; vQ = position.xy; gl_Position = aAlpha <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * vec4(p, 1.0); }`,
        fragmentShader: `varying vec3 vC; varying float vA, vZ; varying vec2 vQ; ${SOFT_GLSL} void main(){ float e = 1.0 - abs(vQ.x), t = 1.0 - vQ.y; gl_FragColor = vec4(vC * vA * e * e * (0.25 + t) * step(0.01, softK(vZ, 0.1)) * 1.6, 1.0); }` });
      this.points = new THREE.Mesh(q, this.mat);
    } else {
      const at = (n, a, s) => g.setAttribute(n, new THREE.BufferAttribute(a, s)); at('position', this.pos, 3); at('aColor', this.col, 3); at('aAlpha', this.alpha, 1); at('aSize', this.size, 1); at('aRot', this.rot, 1); at('aK', this.k, 1); this.geo = g;
      this.mat = new THREE.ShaderMaterial({ ...opt,
        vertexShader: `attribute vec3 aColor; attribute float aAlpha, aSize, aRot, aK; uniform float uScale; varying vec3 vC, vL, vD; varying float vA, vR, vK, vZ, vF, vS; ${LIGHTS_GLSL} ${FOGV_GLSL}
          void main(){ vec4 mv = viewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; vZ = -mv.z; vS = aSize; gl_PointSize = min(aSize * uScale / max(0.4, vZ), 1400.0); vC = aColor; vA = aAlpha * smoothstep(0.35, 1.6, vZ); vR = aRot; vK = aK; vec3 w = position - cameraPosition; vF = fogK(w); vL = vec3(0.0); vD = vec3(0.0, 1.0, 0.0);
            ${kind === 'smoke' ? `vec3 amb = cityHaze(vec3(0.0, 0.35, 0.94)) * 1.5 + vec3(0.02), dir = vec3(0.0, 0.02, 0.0), L; ivec2 c = lg_cell(position); if (c.x >= 0) { bool e = false; for (int k = 0; k < 4 && !e; k++) { ivec4 id = ivec4(texelFetch(uLG, ivec2(c.x * 4 + k, c.y), 0) * 255.0 + 0.5); for (int j = 0; j < 4; j++) { if (id[j] == 0) { e = true; break; } vec3 q = lg_light(id[j], position, L); q *= 2.4 / (2.4 + max(q.r, max(q.g, q.b))); amb += q; dir += L * (q.r + q.g + q.b); } } } vL = amb * 2.2 / (2.2 + dot(amb, vec3(0.3, 0.5, 0.2))); vD = normalize(mat3(viewMatrix) * dir);` : ''}
            if (aAlpha <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`,
        fragmentShader: kind === 'fire' ? `uniform float uTime; varying vec3 vC, vL, vD; varying float vA, vR, vK, vZ, vF, vS; ${SOFT_GLSL} ${NOISE_GLSL}
          void main(){ // a torn tongue of flame: scrolling noise eats the edge and a heat ramp runs from white through orange to deep red
            vec2 c = gl_PointCoord; float h = 1.0 - c.y, u = c.x - 0.5, seed = vR * 3.0, n = nz_n(vec2(c.x * 3.6 + seed, h * 3.4 - uTime * 2.7 + seed)) * 0.6 + nz_n(vec2(c.x * 9.0 - seed, h * 8.0 - uTime * 5.2)) * 0.3 + nz_n(vec2(c.x * 21.0 + seed, h * 17.0 - uTime * 8.0)) * 0.1;
            float w = mix(0.42, 0.05, pow(h, 0.8)) * (0.6 + 0.8 * n), d = abs(u + (n - 0.5) * 0.36 * h), body = smoothstep(w, w * 0.15, d) * smoothstep(0.0, 0.18, h) * (1.0 - smoothstep(0.55, 1.0, h + (n - 0.5) * 0.5));
            if (vS > 2.6) { vec2 q = c - 0.5; float r = length(q) * 2.0, m = nz_f(q * 5.0 + seed + vec2(0.0, uTime * 0.7)); body = smoothstep(1.0, 0.25, r + (m - 0.4) * 1.3 + vK * 0.4) * smoothstep(0.98, 0.72, r); n = m; h = r * 0.6; } // big billows of an explosion
            float heat = clamp(vC.g / max(vC.r, 0.01) * 2.05 + 0.06 - vK * 0.7 - h * 0.34 + (n - 0.5) * 0.85, 0.0, 1.0);
            vec3 col = vC.b > vC.r ? vec3(0.25, 0.5, 1.6) : mix(mix(vec3(0.10, 0.008, 0.002), vec3(1.0, 0.13, 0.015), smoothstep(0.0, 0.35, heat)), mix(vec3(1.0, 0.42, 0.06), vec3(1.0, 0.86, 0.5), smoothstep(0.55, 1.0, heat)), smoothstep(0.3, 0.7, heat));
            gl_FragColor = vec4(col * (0.7 + heat * heat * 4.2) * body * vA * softK(vZ, 0.5) * (1.0 - vF * 0.4) * (vS > 2.6 ? 0.85 : 1.0), 1.0); }`
          : kind === 'glare' ? `uniform sampler2D uTex; varying vec3 vC, vL, vD; varying float vA, vR, vK, vZ, vF, vS; ${SOFT_GLSL} void main(){ vec2 c = gl_PointCoord - 0.5; float r = length(c) * 2.0, g = pow(max(0.0, 1.0 - r), 3.0) + 0.35 * exp(-r * 14.0) * 3.0; float st = exp(-abs(c.y) * 90.0) * pow(max(0.0, 1.0 - abs(c.x) * 2.0), 2.0) * 0.5; gl_FragColor = vec4(vC * (g + st) * vA * softK(vZ, 0.35) * (1.0 - vF * 0.4), 1.0); }`
          : `uniform sampler2D uTex; varying vec3 vC, vL, vD; varying float vA, vR, vK, vZ, vF, vS; ${SOFT_GLSL} ${FOGV_GLSL}
          void main(){ vec2 c = gl_PointCoord - 0.5; float s = sin(vR), k = cos(vR); vec2 q = mat2(k, -s, s, k) * c; vec4 t = texture2D(uTex, q + 0.5); vec2 nn = (t.rg * 2.0 - 1.0) * mat2(k, -s, s, k); vec3 n = normalize(vec3(nn + c * vec2(1.0, -1.0) * 1.5, 0.75));
            float a = smoothstep(vK * 0.28, 0.75 + vK * 0.25, t.b) * vA * softK(vZ, 0.4 + vS * 0.25); if (a < 0.003) discard;
            float lit = 0.42 + 0.85 * max(0.0, dot(n, vD) * 0.75 + 0.25); vec3 col = vC * vL * lit * 0.6; col = mix(col, cityHaze(vec3(0.0, 0.05, 1.0)), vF * 0.6); gl_FragColor = vec4(col, a); }` });
      this.points = new THREE.Points(g, this.mat);
    }
    this.points.frustumCulled = false; this.points.renderOrder = kind === 'smoke' ? 5 : kind === 'fire' ? 6 : 7; this.points.layers.set(LAY.FX); scene.add(this.points);
    this.p = []; for (let i = 0; i < max; i++) this.p.push({ life: 0 });
  }
  emit(o) { const p = this.p[this.head]; this.head = (this.head + 1) % this.max; Object.assign(p, o); p.age = 0; p.rot = Math.random() * 6.28; p.spin = (Math.random() - 0.5) * 0.8; }
  update(dt) {
    let live = 0, top = 0;
    for (let i = 0; i < this.max; i++) {
      const p = this.p[i]; if (p.life <= 0) { if (this.alpha[i]) { this.alpha[i] = 0; this.size[i] = 0; } continue; }
      p.age += dt; if (p.age >= p.life) { p.life = 0; this.alpha[i] = 0; continue; } live++; top = i;
      const k = p.age / p.life, j = i * 3; p.vy += (p.g || 0) * dt; p.vx *= 1 - p.drag * dt; p.vz *= 1 - p.drag * dt; p.vy *= 1 - p.drag * 0.5 * dt; p.x += (p.vx + (p.wind || 0)) * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.g && p.y < groundY(p.x, p.z) + 0.03) { p.y = groundY(p.x, p.z) + 0.03; p.vy *= -0.38; p.vx *= 0.6; p.vz *= 0.6; } p.rot += p.spin * dt;
      this.pos[j] = p.x; this.pos[j + 1] = p.y; this.pos[j + 2] = p.z; this.col[j] = p.r; this.col[j + 1] = p.gC; this.col[j + 2] = p.b; if (this.vel) { this.vel[j] = p.vx; this.vel[j + 1] = p.vy; this.vel[j + 2] = p.vz; }
      this.size[i] = p.s0 + (p.s1 - p.s0) * Math.sqrt(k); this.alpha[i] = p.a * (k < 0.1 ? k / 0.1 : 1) * Math.pow(1 - k, this.vel ? 0.7 : 1.3); this.rot[i] = p.rot; this.k[i] = k;
    }
    this.mat.uniforms.uTime.value = realClock % 1000; this.points.visible = live > 0 || this.wasLive > 0; this.wasLive = live; if (this.points.visible) this.flush(); return live;
  }
  flush() { const A = this.geo.attributes; for (const a in A) if (a !== 'position' || !this.vel) A[a].needsUpdate = true; }
  clear() { for (const p of this.p) p.life = 0; }
  setScale(s) { this.mat.uniforms.uScale.value = s; }
}
const softPool = new SpritePool(3200, 'smoke'), sparkPool = new SpritePool(2600, 'spark'), firePool = new SpritePool(3600, 'fire'), lampPool = new SpritePool(1200, 'glare');
const particleSys = { setScale(s) { softPool.setScale(s); sparkPool.setScale(s); firePool.setScale(s); lampPool.setScale(s); flushLamps(); } };
const lin = (hex) => new THREE.Color(hex);
const PUFF = { // colours are how much light the puff reflects: the street does the lighting
  black: { c: lin('#4b4745'), s0: 1.0, s1: 6.8, a: 0.42, life: 3.6, vy: 2.6, drag: 0.6, wind: 1.1 }, grey: { c: lin('#8d8c8a'), s0: 1.0, s1: 5.5, a: 0.5, life: 2.8, vy: 1.8, drag: 0.6, wind: 1.0 }, steam: { c: lin('#e9ecef'), s0: 0.5, s1: 3.6, a: 0.45, life: 1.7, vy: 2.6, drag: 1.0, wind: 0.8 },
  tyre: { c: lin('#c3c8cf'), s0: 0.6, s1: 4.2, a: 0.34, life: 1.4, vy: 0.9, drag: 1.4, wind: 0.6 }, dust: { c: lin('#a9adb4'), s0: 0.9, s1: 6, a: 0.36, life: 1.8, vy: 0.9, drag: 1.5, wind: 0.8 }, spray: { c: lin('#c8d2dc'), s0: 0.4, s1: 2.2, a: 0.1, life: 0.6, vy: 0.9, drag: 1.6, wind: 0.3 },
};
function puff(pos, kind, vel) {
  const P = PUFF[kind] || PUFF.grey, j = () => (Math.random() - 0.5), shade = 0.85 + Math.random() * 0.3, V = kind === 'spray' ? 0.62 : 0.3;
  softPool.emit({ x: pos.x + j() * 0.4, y: pos.y + j() * 0.2, z: pos.z + j() * 0.4, vx: (vel ? vel.x * V : 0) + j() * 1.2, vy: P.vy * (0.6 + Math.random() * 0.6), vz: (vel ? vel.z * V : 0) + j() * 1.2, r: P.c.r * shade, gC: P.c.g * shade, b: P.c.b * shade, s0: P.s0, s1: P.s1 * (0.8 + Math.random() * 0.4), a: P.a, life: P.life * (0.8 + Math.random() * 0.4), drag: P.drag, wind: P.wind, g: 0 });
}
function dustCloud(pos, n, spread = 1, vel) { for (let i = 0; i < n; i++) puff(new THREE.Vector3(pos.x + (Math.random() - 0.5) * spread, pos.y, pos.z + (Math.random() - 0.5) * spread), 'dust', vel); }
let sparkGlow = null; // a shower of sparks lights up what's around it
function sparks(point, n, speed) {
  if (!sparkGlow || sparkGlow.k < 0.4) sparkGlow = { x: point.x, y: point.y + 0.4, z: point.z, k: Math.min(1.4, n / 30) };
  for (let i = 0; i < n * 1.6; i++) {
    const a = Math.random() * 6.283, up = 0.1 + Math.random() * 0.9, sp = speed * (0.3 + Math.random() * 1.2), hot = 5 + Math.random() * 14;
    sparkPool.emit({ x: point.x, y: point.y, z: point.z, vx: Math.cos(a) * sp, vy: up * sp * 0.8, vz: Math.sin(a) * sp, r: hot, gC: hot * (0.35 + Math.random() * 0.2), b: hot * 0.09, s0: 0.055, s1: 0.025, a: 1, life: 0.35 + Math.random() * 0.75, drag: 0.7, wind: 0, g: -11 });
  }
}
