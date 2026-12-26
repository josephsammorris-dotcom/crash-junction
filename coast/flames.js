/* ------------------------------------------------------------------ fire: played back from a 3D simulation of burning fuel (tools/fire_sim), on a few big sheets instead of hundreds of small sparks */
const FLAME = { max: 200, n: 0, t: 0, on: false, list: [], blasts: [], tex: [0, 1, 2].map(() => ({ value: null })) };
const flameMesh = (() => {
  const q = new THREE.InstancedBufferGeometry(), M = FLAME.max; q.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3)); q.setIndex([0, 1, 2, 0, 2, 3]);
  const at = (n, k) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(M * k), k); a.setUsage(THREE.DynamicDrawUsage); q.setAttribute(n, a); return a; }; FLAME.a = at('iA', 4); FLAME.b = at('iB', 4); FLAME.c = at('iC', 4); q.instanceCount = 0;
  const blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); blank.needsUpdate = true; for (const t of FLAME.tex) t.value = blank;
  const m = new THREE.Mesh(q, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, side: THREE.DoubleSide,
    uniforms: { ...LU, ...FXU, uS0: FLAME.tex[0], uS1: FLAME.tex[1], uS2: FLAME.tex[2], uTime: { value: 0 }, uPx: { value: 800 }, uHazeLo: SKY.uHazeLo, uHazeHi: SKY.uHazeHi, uGlow: SKY.uGlow, uBolt: SKY.uBolt, uBoltDir: SKY.uBoltDir, uFogD: SKY.uFogD },
    // iA: foot of the flames, height · iB: width (minus = mirrored), frame, sheet, strength · iC: lean, smoke, brightness, how far it turns up to face a high camera
    vertexShader: `attribute vec4 iA, iB, iC; uniform float uPx; varying vec2 vU; varying vec3 vAmb, vSun; varying float vZ, vF, vLod, vNear; flat varying vec4 vI; flat varying vec3 vJ; ${LIGHTS_GLSL} ${FOGV_GLSL}
      void main(){ vec3 R = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), C = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]), U = normalize(mix(vec3(0.0, 1.0, 0.0), C, iC.w));
        vec3 w = iA.xyz + R * position.x * abs(iB.x) + U * position.y * iA.w; w.x += iC.x * position.y * position.y * iA.w; vec4 mv = viewMatrix * vec4(w, 1.0); gl_Position = projectionMatrix * mv; vZ = -mv.z; vNear = smoothstep(0.8, 3.0, vZ);
        vU = vec2(iB.x < 0.0 ? 0.5 - position.x : 0.5 + position.x, position.y); vI = vec4(iB.yzw, iC.y); vJ = vec3(iC.z, iA.x * 0.37 + iA.z * 0.61, iB.x); vLod = max(0.0, log2(256.0 * max(0.5, vZ) / (abs(iB.x) * uPx)));
        vec3 d = w - cameraPosition; vF = fogK(d); vAmb = cityHaze(vec3(0.0, 0.35, 0.94)) * 0.9; vSun = uSunC * 0.55; }`,
    fragmentShader: `precision highp sampler2D; uniform sampler2D uS0, uS1, uS2; uniform float uTime; varying vec2 vU; varying vec3 vAmb, vSun; varying float vZ, vF, vLod, vNear; flat varying vec4 vI; flat varying vec3 vJ; ${SOFT_GLSL} ${NOISE_GLSL}
      vec3 grab(vec2 u, float f, float l){ f = mod(f, 64.0); vec2 c = (vec2(mod(f, 8.0), floor(f / 8.0)) + vec2(clamp(u.x, 0.01, 0.99), 1.0 - clamp(u.y, 0.01, 0.99))) / 8.0; return vI.y < 0.5 ? textureLod(uS0, c, l).rgb : vI.y < 1.5 ? textureLod(uS1, c, l).rgb : textureLod(uS2, c, l).rgb; }
      void main(){ vec2 u = vU; float blast = step(1.5, vI.y), n1 = nz_n(vec2(u.x * 5.0 + vJ.y, u.y * 4.0 - uTime * 1.3)) - 0.5, n2 = nz_n(vec2(u.x * 17.0 - vJ.y, u.y * 11.0 - uTime * 2.3)) - 0.5; u.x += (n1 * 0.07 + n2 * 0.022) * mix(u.y, 0.35, blast); u.y += n2 * 0.02 * u.y; float n3 = 0.0; if (blast > 0.5) { n3 = nz_f(u * 11.0 + vec2(vJ.y, -uTime * 0.6)) - 0.45; u += vec2(n3, n3 * n3 * 2.0 - n1 * 0.3) * 0.075; } // no two fires lick the same way
        float f = floor(vI.x), k = vI.x - f; vec3 a = grab(u, f, vLod), t = mix(a, grab(u, blast > 0.5 ? min(f + 1.0, 63.0) : f + 1.0, vLod), k);
        float peak = blast > 0.5 ? 7.0 : vI.y < 0.5 ? 2.6 : 2.2, E = t.r * t.r * peak, in0 = grab(u, f, 4.5).r; E *= vI.z; E *= 0.8 + n2 * 0.7; if (blast < 0.5) { float ft = smoothstep(0.0, 0.17, vU.y + n1 * 0.16 - 0.02) * smoothstep(0.0, 0.12, min(vU.x, 1.0 - vU.x)); E *= ft; t.g *= ft; }
        float e = blast > 0.5 ? E * 0.42 * clamp(1.0 + n3 * 3.2, 0.12, 2.4) : E; vec3 fire = pow(vec3(e), vec3(1.2, 1.62, 2.5)) * vec3(5.2, 1.75, 0.34) / (1.0 + e * vec3(0.32, 0.2, 0.12)); // thin flame is deep orange, thick flame runs to yellow and white
        float s = softK(vZ, blast > 0.5 ? 1.6 : 0.55) * vNear, A = t.g * vI.w; vec3 soot = vec3(0.045, 0.041, 0.038) * (vAmb + vSun * t.b * 1.6) * 1.5 + vec3(1.0, 0.36, 0.09) * in0 * in0 * peak * 0.10 * vI.z;
        A = max(A, min(0.72, E * 0.62)); vec3 col = fire * vJ.x * (1.0 - vF * 0.4) + soot * A * (1.0 - vF * 0.3); gl_FragColor = vec4(col, A) * s; }` }));
  m.frustumCulled = false; m.renderOrder = 5.5; m.layers.set(PHONE ? LAY.SOFT : LAY.FX); m.visible = false; scene.add(m); return m;
})();
async function loadFlames() {
  try { const L = await Promise.all(['burn', 'pool', 'blast'].map(async (n) => { const r = await fetch(new URL(`models/fx/${n}.jpg`, document.baseURI)); if (!r.ok) throw new Error(n); return createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); }));
    L.forEach((im, i) => { const t = new THREE.Texture(im); t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true; renderer.initTexture(t); FLAME.tex[i].value = t; im.close?.(); }); FLAME.on = true; }
  catch (e) { console.warn('fire sheets', e.message); }
}
const _h1 = (x) => { const s = Math.sin(x * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };
const _fl = new THREE.Vector3(), _flq = new THREE.Quaternion(); let _fid = 1;
function flameCard(x, y, z, h, w, frame, sheet, I, lean, smoke, bright, turn) {
  const dx = x - camera.position.x, dy = y - camera.position.y, dz = z - camera.position.z, d = dx * dx + dy * dy + dz * dz; if (d > 62500) return;
  const k = FLAME.n++, L = FLAME.list, o = L[k] || (L[k] = { v: new Float32Array(12), d: 0 }), v = o.v; o.d = d; v[0] = x; v[1] = y; v[2] = z; v[3] = h; v[4] = w; v[5] = frame; v[6] = sheet; v[7] = I; v[8] = lean; v[9] = smoke; v[10] = bright; v[11] = turn;
}
function syncFlames(dt) {
  FLAME.n = 0; FLAME.t += dt; const T = FLAME.t;
  if (FLAME.on) {
    for (const u of burning) {
      if (!u.fire || u.burnt || u.state === 'gone' || u.sunk) continue; const I = u.fire.I, t = u.t, id = u.flId || (u.flId = _fid++), b = u.group ? u.group.position : u.body.position, q = u.group ? u.group.quaternion : u.body.quaternion, big = t.mass > 4000, n = Math.max(2, Math.min(PHONE ? 5 : 7, Math.round(t.L / (PHONE ? 1.9 : 1.5)))); if (I < 0.02) continue;
      for (let i = 0; i < n; i++) { const r = _h1(id * 9.1 + i * 3.7), r2 = _h1(id * 5.3 + i * 7.9), come = THREE.MathUtils.clamp(I * 1.9 - (i * 0.618 + id * 0.37) % 1 * 0.85, 0, 1); if (come <= 0) continue; // catches in one place, then runs along the body
        _fl.set((r - 0.5) * t.W * 0.55, t.H * (COM_DROP - 0.08 + r2 * 0.22), ((i + 0.5) / n - 0.5) * t.L * 0.86).applyQuaternion(q); const h = (3.1 + r2 * 1.7) * (big ? 1.4 : 1) * (0.42 + 0.58 * come);
        flameCard(b.x + _fl.x, b.y + _fl.y - 0.25, b.z + _fl.z, h, h * 0.86 * (r > 0.5 ? 1 : -1), T * (big ? 17 : 20) * (0.92 + 0.16 * r2) + r * 64, 0, 0.45 + 0.55 * come, 0.10, 0.9, 1, 0.3); }
      const gy = groundY(b.x, b.z), low = Math.min(1, I * 1.4) * (b.y - gy < t.H ? 1 : 0); if (low > 0.1) for (let i = 0; i < 2; i++) { const r = _h1(id * 3.3 + i), s = i ? 1 : -1; _fl.set(s * t.W * 0.42, 0, (r - 0.5) * t.L * 0.4).applyQuaternion(q); const w = Math.min(5.2, t.L * 0.75) * (0.6 + 0.4 * low); flameCard(b.x + _fl.x, gy - 0.02, b.z + _fl.z, w * 0.42, w * s, T * 18 + r * 64, 1, 0.8 * low, 0.05, 0.5, 0.9, 0.3); }
    }
    for (const m of puddles) if (m && m.visible && m.userData.fire) { const u = m.userData, F = u.fire, I = Math.max(0, Math.min(1, F.t / 0.8, (F.life - F.t) / 1.5)), R = spillRadius(m), n = Math.max(1, Math.min(3, Math.round(R * 1.1))), id = u.flId || (u.flId = _fid++); if (I <= 0) continue;
      for (let i = 0; i < n; i++) { const r = _h1(id * 4.7 + i * 2.3), a = i / n * 6.283 + r * 3, rr = n > 1 ? R * 0.42 : 0, w = (R * 1.5 + 1.3) * (0.8 + r * 0.45); flameCard(m.position.x + Math.cos(a) * rr, m.position.y - 0.05, m.position.z + Math.sin(a) * rr * u.stretch, w * (0.5 + 0.14 * r) * (0.5 + 0.5 * I), w * (r > 0.5 ? 1 : -1), T * (17 + 3 * r) + r * 64, 1, I, 0.07, 0.6, 1, 0.34); } }
    for (let i = FLAME.blasts.length - 1; i >= 0; i--) { const B = FLAME.blasts[i]; B.t += dt; const f = B.t * 17 * B.sp; if (f > 63) { FLAME.blasts.splice(i, 1); continue; } if (f < 0) continue; const late = Math.max(0, (f - 40) / 23), S = B.s * (1 + f * 0.0035); flameCard(B.x + B.t * 0.7, B.y - S * 0.02, B.z, S, S * B.m, f, 2, 1, 0.05, (1 - late * late) * 0.96, 1, 0.55); }
  }
  const n = Math.min(FLAME.n, FLAME.max), L = FLAME.list; for (let i = FLAME.n; i < L.length; i++) L[i].d = -1; if (FLAME.n > 1) L.sort((a, b) => b.d - a.d);
  const s = FLAME.n - n; for (let i = 0; i < n; i++) { const v = L[s + i].v; for (let j = 0; j < 4; j++) { FLAME.a.array[i * 4 + j] = v[j]; FLAME.b.array[i * 4 + j] = v[4 + j]; FLAME.c.array[i * 4 + j] = v[8 + j]; } } // furthest first
  flameMesh.geometry.instanceCount = n; flameMesh.visible = n > 0; if (n) for (const a of [FLAME.a, FLAME.b, FLAME.c]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 4); a.needsUpdate = true; } flameMesh.material.uniforms.uTime.value = T % 500;
}
function flameBlast(c, sc) { // one big rolling fireball with smaller ones breaking out of its sides
  const g = groundY(c.x, c.z), add = (x, z, s, dl, m, sp) => FLAME.blasts.push({ x: c.x + x, y: g, z: c.z + z, s, t: -dl, m, sp }), S = 8 + 11 * sc; add(0, 0, S, 0, 1, 1);
  for (let i = 0; i < 3; i++) { const a = i * 2.1 + c.x, r = S * (0.13 + 0.05 * Math.random()); add(Math.cos(a) * r, Math.sin(a) * r, S * (0.5 + 0.2 * Math.random()), 0.04 + i * 0.09, i % 2 ? 1 : -1, 1.1 + Math.random() * 0.25); }
}
