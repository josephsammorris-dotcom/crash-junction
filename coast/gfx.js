// 0 Ultra: drawn at up to 1.5× the screen's own pixels; 1 High: a little over native; 2 Medium: native, no light shafts; 3 Low: native, no shading in corners; 4: small screens and very old machines
// Phones have their own four steps. The first is the screen's full resolution with the costly extras left out; a phone's glow, reflections and shadows matter less than a sharp picture
const MOBILE_FLOOR = 3;
function setGfx(level) {
  level = Math.max(0, Math.min(3, level)); if (level === GFX.level) return; GFX.level = level;
  const T = TOUCH_DEVICE, dpr = window.devicePixelRatio || 1, area = innerWidth * innerHeight, cap = (mp) => Math.sqrt(mp * 1e6 / area), nat = Math.max(1, dpr);
  renderer.setPixelRatio((T ? [Math.min(nat, cap(2.8)), Math.min(nat * 0.84, cap(2.0)), Math.min(nat * 0.72, cap(1.5)), Math.min(nat * 0.62, cap(1.1))] : [Math.min(nat * 1.5, cap(8.3)), Math.min(nat * 1.2, cap(5.6)), Math.min(nat, cap(3.8)), Math.min(nat, cap(2.4))])[level]);
  const sm = (T ? [2048, 2048, 1024, 1024] : [4096, 4096, 2048, 2048])[level]; if (sun.shadow.mapSize.x !== sm) { sun.shadow.mapSize.set(sm, sm); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  Q.ao = T ? level === 0 : level < 3; Q.vol = !T && level < 2; Q.mirror = !T || level < 3; Q.bloom = true; Q.mblur = !T; Q.dof = !T && level < 2; mirror.scale = (T ? [0.35, 0.3, 0.25, 0.25] : [0.6, 0.5, 0.4, 0.3])[level]; probe.every = (T ? [2, 3, 4, 6] : [1, 1, 2, 4])[level]; volMat.uniforms.uSteps.value = [16, 12, 8, 8][level];
  finMat.uniforms.uAA.value = T ? 0.9 : [0.35, 0.6, 0.8, 0.8][level]; finMat.uniforms.uSharp.value = T ? 0.17 : [0.13, 0.15, 0.16, 0.16][level];
  const smp = (T ? [0, 0, 0, 0] : [4, 4, 4, 2])[level]; if (RT.main.userSamples !== smp) makeMain(smp); resize();
}
try { const w = localStorage.getItem('cjr-gfx-want'); if (w && /^(auto|[0-3])$/.test(w)) GFX.want = w; } catch (_) {}
setGfx(TOUCH_DEVICE ? 0 : 1);
// How long the graphics card itself takes over a frame. If the frame rate dips but the card isn't the reason, blurring the picture wouldn't help, so it stays sharp.
const GPU = { gl: renderer.getContext(), ext: null, q: [], open: null, n: 0 }; GPU.ext = GPU.gl.getExtension('EXT_disjoint_timer_query_webgl2');
function gpuBegin() { if (!GPU.ext || GPU.open || GPU.q.length > 3 || GPU.n++ % 4) return; GPU.open = GPU.gl.createQuery(); GPU.gl.beginQuery(GPU.ext.TIME_ELAPSED_EXT, GPU.open); }
function gpuEnd() { if (!GPU.open) return; GPU.gl.endQuery(GPU.ext.TIME_ELAPSED_EXT); GPU.q.push(GPU.open); GPU.open = null; }
function gpuRead() {
  const { gl, ext, q } = GPU; let got = null;
  while (q.length && gl.getQueryParameter(q[0], gl.QUERY_RESULT_AVAILABLE)) { const bad = gl.getParameter(ext.GPU_DISJOINT_EXT), ns = gl.getQueryParameter(q[0], gl.QUERY_RESULT); gl.deleteQuery(q.shift()); if (!bad && ns > 0) got = ns / 1e6; }
  if (got !== null) GFX.ms = GFX.ms ? GFX.ms + (got - GFX.ms) * 0.15 : got; return got;
}
// A phone's screen refreshes at a fixed beat. Finishing some frames in one beat and others in two is what feels jerky, even when the average is high,
// so every frame is shown for the same number of beats. If 60 can't be held: first a slightly smaller picture, then a steady 30 at full sharpness.
const PACE = { on: TOUCH_DEVICE, per: 1000 / 60, prev: 0, last: 0, n: 1, raw: [], miss: 0, cnt: 0, bad: 0, good: 0, half: false, cap: 0 };
const paceMin = () => Math.max(1, Math.round(16.67 / PACE.per)) * (PACE.half ? 2 : 1);
function pace(now) { // true when it's time to draw
  const P = PACE, d = now - P.prev; P.prev = now; if (d > 3 && d < 60) { P.raw.push(d); if (P.raw.length >= 90) { P.raw.sort((a, b) => a - b); P.per = Math.max(6, Math.min(1000 / 60, P.raw[18])); P.raw.length = 0; } }
  P.n = paceMin(); const el = now - P.last; if (el < P.n * P.per - P.per * 0.4) return false;
  if (el < 250) { P.cnt++; if (el > (P.n + 0.35) * P.per) P.miss++; } P.last = now; return true;
}
function paceCheck(dt) {
  const P = PACE; if (state !== 'running') { P.cnt = P.miss = 0; return; } GFX.warm += dt; if (GFX.warm < 1.2) { P.cnt = P.miss = 0; return; } // let a change settle
  if (P.cnt < 60) return; const m = P.miss / P.cnt; P.cnt = P.miss = 0;
  if (m > 0.12) { P.good = 0; P.bad += m > 0.35 ? 2 : 1; } else { P.bad = Math.max(0, P.bad - 1); P.good++; }
  if (P.bad >= 3) { P.bad = 0; GFX.warm = 0; if (P.trial) { P.cap++; P.trial = false; }
    if (GFX.want !== 'auto') P.half = true; // a picture size chosen by hand is never touched, only the beat
    else if (!P.half && GFX.level < 2) setGfx(GFX.level + 1); else if (!P.half) { P.half = true; setGfx(0); } else if (GFX.level < MOBILE_FLOOR) setGfx(GFX.level + 1); }
  else if (P.good >= 25 && P.cap < 2 && !P.half && GFX.want === 'auto' && GFX.level > 0) { P.good = 0; P.trial = true; GFX.warm = 0; setGfx(GFX.level - 1); } // plenty in hand for a while: try the sharper picture again
}
const raf2 = () => new Promise((r) => requestAnimationFrame(r));
async function pickQuality() { // draws the busy junction at each level and keeps the best one that leaves room for a steady 60
  const gl = GPU.gl, raf = () => new Promise((r) => requestAnimationFrame(r)), floor = MOBILE_FLOOR; if (GFX.want !== 'auto') { setGfx(+GFX.want); GFX.best = 0; GFX.ready = true; return; }
  let lvl = 0;
  if (TOUCH_DEVICE) { // a phone's own timer can't be trusted, so time real frames on the screen instead
    for (; lvl < floor; lvl++) { setGfx(lvl); _flN = 0; updateVehicleFx(); const ms = []; let t = 0; for (let i = 0; i < 22; i++) { composer.render(); const n = await raf2(); if (i > 7) ms.push(n - t); t = n; if (i > 3 && i < 9 && n - t > 200) break; } ms.sort((a, b) => a - b); GFX.benchMs = ms[ms.length >> 1]; if (GFX.benchMs < 23) break; await loadStage('Checking graphics…'); }
    setGfx(lvl); GFX.best = 0; GFX.ready = true; return;
  }
  for (; lvl < floor; lvl++) {
    setGfx(lvl); _flN = 0; updateVehicleFx(); let ms = [];
    for (let i = 0; i < 14; i++) { const t0 = performance.now(); GPU.n = 0; composer.render(); if (GPU.ext) { for (let k = 0; k < 30 && GPU.q.length; k++) { await raf(); const g = gpuRead(); if (g !== null && i > 2) ms.push(g); } } else { gl.finish(); if (i > 2) ms.push((performance.now() - t0) * 0.75); } if (ms.length > 1 && Math.min(...ms) > 24) break; }
    ms.sort((a, b) => a - b); GFX.benchMs = ms.length ? ms[ms.length >> 1] : 0; if (!ms.length || GFX.benchMs < 11.5) break; await loadStage('Checking graphics…');
  }
  setGfx(lvl); GFX.best = 0; GFX.ms = 0; GFX.ready = true;
}
function adaptQuality(dt) {
  if (GPU.ext) gpuRead(); if (GFX.fixed || (GFX.want !== 'auto' && !TOUCH_DEVICE) || replay.on || document.hidden || !GFX.ready) { GFX.slowT = 0; GFX.warm = 0; return; }
  if (TOUCH_DEVICE) { paceCheck(dt); return; }
  GFX.warm += dt; if (GFX.warm < 2) { if (GFX.warm < 1) GFX.ms = 0; return; } // let a change settle first
  const known = GPU.ext && GFX.ms > 0, slow = known ? GFX.ms > 15.5 && fpsAvg < 57 : fpsAvg < 42;
  GFX.slowT = slow ? GFX.slowT + dt : Math.max(0, GFX.slowT - dt * 2);
  if (GFX.slowT > 2 && GFX.level < MOBILE_FLOOR) { GFX.best = GFX.level + 1; setGfx(GFX.level + 1); GFX.slowT = GFX.warm = GFX.fastT = 0; return; }
  const room = known ? GFX.ms < 8 : fpsAvg > 58; GFX.fastT = room ? GFX.fastT + dt : 0;
  if (GFX.fastT > 10 && GFX.level > GFX.best) { setGfx(GFX.level - 1); GFX.fastT = GFX.warm = 0; }
}
