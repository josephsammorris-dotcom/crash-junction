/* ------------------------------------------------------------------ rain, and the lights every vehicle carries */
// Rain falls in a box around the camera and is lit by whatever it falls past: bright under the lamps, in headlight beams, red behind brake lights
const rainMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { ...LU, ...FXU, uWT: WET.uWT, uRain: WET.uRain, uBolt: SKY.uBolt, uCV: { value: new THREE.Vector3() } },
  vertexShader: `attribute vec4 iS; uniform float uWT, uRain, uBolt; uniform vec3 uCV; varying vec3 vC; varying vec2 vQ; varying float vZ; ${LIGHTS_GLSL}
    void main(){ vec3 B = vec3(34.0, 19.0, 34.0), v = vec3(1.6, -14.0 - iS.w * 4.0, 0.9); vec3 p = iS.xyz * B + v * uWT; p = mod(p - cameraPosition + B * 0.5, B) - B * 0.5 + cameraPosition; vC = vec3(0.0); vQ = position.xy;
      bool in_ = (p.x < ${(TUNNEL.x1).toFixed(1)} && abs(p.z - ${ROUTE_Z.toFixed(1)}) < ${(TUNNEL.w + 1).toFixed(1)}) || (abs(p.z - ${RAIL_Z.toFixed(1)}) < 3.0 && p.y < ${RAIL_Y.toFixed(1)});
      if (iS.w * 0.999 > uRain || in_) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
      vec3 a = (viewMatrix * vec4(p, 1.0)).xyz, d = mat3(viewMatrix) * (v - uCV) * 0.024; vec3 q = a - d * position.y; vec2 s = normalize(d.xy + 1e-4); float w = max(0.0035, -a.z * 0.0007); q.xy += vec2(-s.y, s.x) * position.x * w; vZ = -q.z; gl_Position = projectionMatrix * vec4(q, 1.0);
      vC = (min(lg_ambient(p), vec3(26.0)) * 0.052 + vec3(0.012, 0.014, 0.02) + vec3(0.5, 0.6, 0.9) * uBolt * 0.4) * smoothstep(0.5, 2.2, vZ) * (1.0 - smoothstep(12.0, 18.0, vZ)); }`,
  fragmentShader: `varying vec3 vC; varying vec2 vQ; varying float vZ; ${SOFT_GLSL} void main(){ float e = 1.0 - abs(vQ.x); gl_FragColor = vec4(vC * e * smoothstep(0.0, 0.3, vQ.y) * smoothstep(1.0, 0.6, vQ.y) * step(0.5, softK(vZ, 0.02)), 1.0); }` });
const splashMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...LU, ...FXU, uWT: WET.uWT, uRain: WET.uRain, uFw: { value: new THREE.Vector3() } },
  vertexShader: `attribute vec4 iS; uniform float uWT, uRain; uniform vec3 uFw; varying vec3 vC; varying vec2 vQ; varying float vK; ${LIGHTS_GLSL} ${NOISE_GLSL}
    void main(){ float T = uWT * (2.6 + iS.w) + iS.z * 7.0, c = floor(T); vK = fract(T); vec2 o = nz_h2(iS.xy * 91.7 + c * 1.37), ct = cameraPosition.xz + uFw.xz * 9.0, p = ct + (o - 0.5) * 26.0; vQ = position.xy; vC = vec3(0.0);
      float g = p.y < ${HILL_TOP_Z.toFixed(1)} ? ${HILL_H.toFixed(1)} : p.y < ${HILL_BOT_Z.toFixed(1)} ? (${HILL_BOT_Z.toFixed(1)} - p.y) * ${HILL_SLOPE.toFixed(4)} : 0.0; if (iS.w > uRain || (p.x < ${TUNNEL.x1.toFixed(1)} && abs(p.y - ${ROUTE_Z.toFixed(1)}) < ${TUNNEL.w.toFixed(1)})) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
      vec3 w = vec3(p.x, g + 0.03, p.y); vec4 mv = viewMatrix * vec4(w, 1.0); mv.xy += position.xy * vec2(0.045, 0.04) * (0.5 + 0.9 * vK) + vec2(0.0, 0.055 * vK); vC = (min(lg_ambient(w + vec3(0.0, 0.3, 0.0)), vec3(22.0)) * 0.06 + 0.004) * smoothstep(0.6, 2.0, -mv.z); gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `varying vec3 vC; varying vec2 vQ; varying float vK; void main(){ float r = length(vQ * vec2(1.0, 1.25)), crown = smoothstep(0.22, 0.0, abs(r - 0.62)) * step(-0.35, vQ.y), spk = step(0.55, fract(atan(vQ.y, vQ.x) * 2.3)); gl_FragColor = vec4(vC * crown * (0.35 + 0.65 * spk) * (1.0 - vK) * (1.0 - vK), 1.0); }` });
{ const mk = (n, mat, base) => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(base, 3)); g.setIndex([0, 1, 2, 0, 2, 3]); const a = new Float32Array(n * 4), r = rng(n); for (let i = 0; i < n * 4; i++) a[i] = r(); g.setAttribute('iS', new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = n; const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.renderOrder = 8; m.layers.set(LAY.FX); scene.add(m); mirrorHide.push(m); return m; };
  mk(9000, rainMat, [-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]); mk(1600, splashMat, [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]); }
const _rcam = new THREE.Vector3(1e9, 0, 0), _rv = new THREE.Vector3();
const windPool = { clear() {} };
function windDust(dt) { // the rain leans into the camera's own movement, so at speed it streams straight at the lens
  if (dt <= 0) return; _rv.subVectors(camera.position, _rcam).divideScalar(dt); _rcam.copy(camera.position); if (_rv.length() > 90) _rv.set(0, 0, 0); rainMat.uniforms.uCV.value.lerp(_rv, Math.min(1, dt * 12)); camera.getWorldDirection(splashMat.uniforms.uFw.value);
}
// Contact shadow: a soft dark patch under every vehicle, grounding it where the street lamps can't reach
const BLOB_MAX = 260;
const blobTex = canvasTex(64, 64, (g, w, h) => { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); const gr = g.createRadialGradient(32, 32, 3, 32, 32, 31); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.7)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); }, { linear: true });
const blobGeo = new THREE.PlaneGeometry(1, 1); blobGeo.rotateX(-Math.PI / 2); SHARED_GEO.add(blobGeo);
const blobMesh = new THREE.InstancedMesh(blobGeo, new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: blobTex, transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, fog: false }), BLOB_MAX);
blobMesh.frustumCulled = false; blobMesh.renderOrder = 2; blobMesh.count = 0; blobMesh.layers.set(LAY.GROUND); scene.add(blobMesh);
const _bm = new THREE.Matrix4(), _bq = new THREE.Quaternion(), _bq2 = new THREE.Quaternion(), _bs = new THREE.Vector3(), _bpos = new THREE.Vector3(), _bf = new THREE.Vector3(), _lpw = new THREE.Vector3(), _br = new THREE.Vector3();
let blobN = 0;
function addBlob(g, t) {
  if (blobN >= BLOB_MAX || !g.visible) return; const x = g.position.x, z = g.position.z, gy = groundY(x, z), lift = g.position.y - gy; if (lift > 2.6) return;
  _bf.set(0, 0, 1).applyQuaternion(g.quaternion); _bq.setFromAxisAngle(Y_AXIS, Math.atan2(_bf.x, _bf.z)); if (z > HILL_TOP_Z && z < HILL_BOT_Z) { _bq2.setFromAxisAngle(X_AXIS, HILL_ANGLE); _bq.premultiply(_bq2); }
  _bpos.set(x, gy + 0.035, z); _bs.set(t.W * 1.42, 1, t.L * 1.16); _bm.compose(_bpos, _bq, _bs); blobMesh.setMatrixAt(blobN++, _bm);
}
let lampN = 0;
function clearPools() { lampN = 0; lampPool.alpha.fill(0); lampPool.flush(); blobMesh.count = 0; }
function addFlare(x, y, z, r, g, b, size, alpha) { if (lampN >= 1190 || alpha < 0.01) return; const i = lampN++, j = i * 3; lampPool.pos[j] = x; lampPool.pos[j + 1] = y; lampPool.pos[j + 2] = z; lampPool.col[j] = r; lampPool.col[j + 1] = g; lampPool.col[j + 2] = b; lampPool.size[i] = size; lampPool.alpha[i] = alpha; lampPool.rot[i] = 0; }
const addLamp = addFlare;
function flushLamps() { for (let i = lampN; i < Math.min(1200, lampN + 200); i++) lampPool.alpha[i] = 0; lampPool.geo.setDrawRange(0, Math.max(1, lampN)); lampPool.points.visible = lampN > 0; lampPool.flush(); }
function lampsOf(g, inner, parts, v, cam, t) {
  if (!parts || !g.visible) return; const p = g.position, dx = p.x - cam.x, dz = p.z - cam.z, d = Math.hypot(dx, p.y - cam.y, dz); if (d > 420) return;
  t = t || (v && v.t) || TYPES.car; const isTrailer = v && v.tractor, dead = v && (v.burnt || v.gutted || v.fire && v.fire.age > 3), W = t.W, L = t.L;
  _bf.set(0, 0, 1).applyQuaternion(g.quaternion); _br.set(1, 0, 0).applyQuaternion(g.quaternion); const fc = -(_bf.x * dx + _bf.y * (p.y - cam.y) + _bf.z * dz) / d, own = v && v.isPlayer, ly = -t.H * 0.5 + (t.H > 2.5 ? 0.95 : 0.66) + t.H * COM_DROP, sz = 0.2 + d * 0.0105, crashedV = v && v.state === 'loose';
  const flick = crashedV && v.sev > 0.35 ? (Math.sin(realClock * 31 + p.x * 7) + Math.sin(realClock * 47 + p.z) > -0.6 ? 1 : 0.1) : 1;
  if (!isTrailer && !dead && !(own && !player.crashed)) {
    const broke = v && v.zone ? v.zone.front : 0, k = (broke > 1.1 ? 0 : 1) * flick; // smashed noses go dark
    if (k > 0) { const hx = p.x + _bf.x * (L * 0.5), hy = p.y + _bf.y * L * 0.5 + ly, hz = p.z + _bf.z * (L * 0.5), one = broke > 0.45;
      if (d < 135) { const s = one ? 0.55 : 1; dynLight(hx + _bf.x * 0.35, hy, hz + _bf.z * 0.35, 330 * s * k, 312 * s * k, 275 * s * k, 38, 1.5, 0.45, 0.25, _bf.x * 0.995, _bf.y - 0.075, _bf.z * 0.995, 0.86, 0.985); }
      if (fc > 0.12) { const a = THREE.MathUtils.smoothstep(fc, 0.12, 0.95) * k; for (const s of one ? [1] : [-1, 1]) addFlare(hx + _br.x * W * 0.36 * s + _bf.x * 0.06, hy + _br.y * W * 0.36 * s, hz + _br.z * W * 0.36 * s + _bf.z * 0.06, 8, 7.7, 6.9, sz * (1.1 + a * 1.3), 0.1 + a * 0.6); } }
  }
  if (!dead) { const br = v ? (own ? parts.tailMat && parts.tailMat.emissiveIntensity > 3 : v.state !== 'loose' && (v.braking || (v.panic && v.panic.brake))) : false, tr = v && v.zone ? v.zone.rear : 0; if (tr < 1.1 && !(v && v.trailer && !v.trailerOff)) { const k = (br ? 1 : 0.3) * flick, tx = p.x - _bf.x * L * 0.5, ty2 = p.y - _bf.y * L * 0.5 + ly + 0.12, tz = p.z - _bf.z * L * 0.5;
      if (d < 85) dynLight(tx - _bf.x * 0.4, ty2, tz - _bf.z * 0.4, 13 * k, 0.8 * k, 0.4 * k, 9, 0.9, 0.3, 0);
      if (fc < -0.05) { const a = THREE.MathUtils.smoothstep(-fc, 0.05, 0.8); for (const s of [-1, 1]) addFlare(tx + _br.x * W * 0.37 * s, ty2 + _br.y * W * 0.37 * s, tz + _br.z * W * 0.37 * s, 6.5 * k, 0.35 * k, 0.16 * k, sz * (br ? 1.7 : 1.05), a * (br ? 0.85 : 0.55)); } } }
  if (crashedV && !dead && v.sev > 0.2 && d < 90 && Math.sin(realClock * 8.2 + p.x) > 0) for (const e of [-1, 1]) for (const s of [-1, 1]) addFlare(p.x + _bf.x * L * 0.48 * e + _br.x * W * 0.45 * s, p.y + _bf.y * L * 0.48 * e + _br.y * W * 0.45 * s + ly, p.z + _bf.z * L * 0.48 * e + _br.z * W * 0.45 * s, 5, 1.9, 0.12, sz * 1.2, 0.6); // hazard lights on the wrecks
}
function ghostDetail(gh, cam) { const g = gh.built.group, dx = g.position.x - cam.x, dz = g.position.z - cam.z; setDetail(gh.built.parts, dx * dx + dz * dz); if (gh.built.trailer) setDetail(gh.built.trailer.parts, dx * dx + dz * dz); }
let sprayT = 0; const _spr = new THREE.Vector3(), _sv2 = new THREE.Vector3();
function sprayFrom(g, t, sp) { // water thrown up behind the back wheels
  _bf.set(0, 0, 1).applyQuaternion(g.quaternion); _br.set(1, 0, 0).applyQuaternion(g.quaternion); for (const s of [-1, 1]) { if (Math.random() > Math.min(1, sp / 26)) continue; _spr.set(g.position.x - _bf.x * t.L * 0.4 + _br.x * t.W * 0.4 * s, groundY(g.position.x, g.position.z) + 0.25, g.position.z - _bf.z * t.L * 0.4 + _br.z * t.W * 0.4 * s); _sv2.set(_bf.x * sp, 0, _bf.z * sp); puff(_spr, 'spray', _sv2); }
}
function updateVehicleFx() {
  blobN = 0; lampN = 0; _flN = 0; const cam = camera.position, spray = realClock - sprayT > 0.05; if (spray) sprayT = realClock;
  const wet = (g, t, sp) => { if (!spray || sp < 7) return; const dx = g.position.x - cam.x, dz = g.position.z - cam.z; if (dx * dx + dz * dz < 90 * 90 && !sheltered(g.position.x, g.position.z)) sprayFrom(g, t, sp); };
  for (const v of vehicles) { if (v.state === 'gone' || !v.group.visible) continue; addBlob(v.group, v.t); lampsOf(v.group, v.inner, v.parts, v, cam); wet(v.group, v.t, v.state === 'driven' ? (v.tractor ? v.tractor.v : v.v) || 0 : 0); }
  for (const list of [ghostsIn.values(), ghostsOut]) for (const gh of list) { const t = gh.t || TYPES[gh.type]; if (!t) continue; ghostDetail(gh, cam); addBlob(gh.built.group, t); lampsOf(gh.built.group, gh.built.inner, gh.built.parts, null, cam, t); if (gh.built.trailer) { addBlob(gh.built.trailer.group, t.trailer || t); } }
  if (player.veh && player.mesh && state !== 'ready') { addBlob(player.mesh, PT); lampsOf(player.mesh, player.veh.inner, player.veh.parts, player.veh, cam, PT); if (!player.crashed) wet(player.mesh, PT, Math.abs(player.speed)); }
  for (const c of lampPosts) { if (c.down) continue; const l = c.light, dx = l.x - cam.x, dz = l.z - cam.z, d = Math.hypot(dx, dz); if (d < 300) addFlare(l.x, l.y + 0.1, l.z, l.r * 0.009, l.g * 0.009, l.b * 0.009, 1.3 + d * 0.012, 0.42); }
  if (sparkGlow) { sparkGlow.k *= 0.86; if (sparkGlow.k > 0.03) dynLight(sparkGlow.x, sparkGlow.y, sparkGlow.z, 170 * sparkGlow.k, 82 * sparkGlow.k, 22 * sparkGlow.k, 16, 0.8, 0.5, 1); }
  blobMesh.count = blobN; blobMesh.instanceMatrix.needsUpdate = true;
}
