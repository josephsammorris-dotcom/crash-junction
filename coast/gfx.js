// 0 Ultra: drawn at up to 1.5× the screen's own pixels; 1 High: a little over native; 2 Medium: native, no light shafts; 3 Low: native, no shading in corners; 4: small screens and very old machines
const MOBILE_FLOOR = TOUCH_DEVICE ? 4 : 3;
function setGfx(level) {
  level = Math.max(0, Math.min(4, level)); if (level === GFX.level) return; GFX.level = level;
  const dpr = window.devicePixelRatio || 1, area = innerWidth * innerHeight, cap = (mp) => Math.sqrt(mp * 1e6 / area), nat = Math.max(1, dpr);
  renderer.setPixelRatio([Math.min(nat * 1.5, cap(8.3)), Math.min(nat * 1.2, cap(5.6)), Math.min(nat, cap(3.8)), Math.min(nat, cap(2.4)), Math.min(0.9, cap(1.3))][level]);
  const sm = [4096, 4096, 2048, 2048, 1024][level]; if (sun.shadow.mapSize.x !== sm) { sun.shadow.mapSize.set(sm, sm); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
  Q.ao = level < 3; Q.vol = level < 2; Q.mirror = level < 4; Q.bloom = true; Q.mblur = level < 4; mirror.scale = [0.6, 0.5, 0.4, 0.3, 0.3][level]; probe.every = [1, 1, 2, 4, 6][level]; volMat.uniforms.uSteps.value = [16, 12, 8, 8, 8][level];
  finMat.uniforms.uAA.value = [0.35, 0.6, 0.8, 0.8, 0.8][level]; finMat.uniforms.uSharp.value = [0.13, 0.15, 0.16, 0.16, 0.12][level];
  const smp = [4, 4, 4, 2, 0][level]; if (RT.main.userSamples !== smp) makeMain(smp); resize();
}
try { const w = localStorage.getItem('cjr-gfx-want'); if (w && /^(auto|[0-3])$/.test(w)) GFX.want = w; } catch (_) {}
setGfx(TOUCH_DEVICE ? 3 : 1);
// How long the graphics card itself takes over a frame. If the frame rate dips but the card isn't the reason, blurring the picture wouldn't help, so it stays sharp.
const GPU = { gl: renderer.getContext(), ext: null, q: [], open: null, n: 0 }; GPU.ext = GPU.gl.getExtension('EXT_disjoint_timer_query_webgl2');
function gpuBegin() { if (!GPU.ext || GPU.open || GPU.q.length > 3 || GPU.n++ % 4) return; GPU.open = GPU.gl.createQuery(); GPU.gl.beginQuery(GPU.ext.TIME_ELAPSED_EXT, GPU.open); }
function gpuEnd() { if (!GPU.open) return; GPU.gl.endQuery(GPU.ext.TIME_ELAPSED_EXT); GPU.q.push(GPU.open); GPU.open = null; }
function gpuRead() {
  const { gl, ext, q } = GPU; let got = null;
  while (q.length && gl.getQueryParameter(q[0], gl.QUERY_RESULT_AVAILABLE)) { const bad = gl.getParameter(ext.GPU_DISJOINT_EXT), ns = gl.getQueryParameter(q[0], gl.QUERY_RESULT); gl.deleteQuery(q.shift()); if (!bad && ns > 0) got = ns / 1e6; }
  if (got !== null) GFX.ms = GFX.ms ? GFX.ms + (got - GFX.ms) * 0.15 : got; return got;
}
async function pickQuality() { // draws the busy junction at each level and keeps the best one that leaves room for a steady 60
  const gl = GPU.gl, raf = () => new Promise((r) => requestAnimationFrame(r)), floor = MOBILE_FLOOR; if (GFX.want !== 'auto') { setGfx(+GFX.want); GFX.best = 0; GFX.ready = true; return; }
  let lvl = TOUCH_DEVICE ? 3 : 0;
  for (; lvl < floor; lvl++) {
    setGfx(lvl); _flN = 0; updateVehicleFx(); let ms = [];
    for (let i = 0; i < 14; i++) { const t0 = performance.now(); GPU.n = 0; composer.render(); if (GPU.ext) { for (let k = 0; k < 30 && GPU.q.length; k++) { await raf(); const g = gpuRead(); if (g !== null && i > 2) ms.push(g); } } else { gl.finish(); if (i > 2) ms.push((performance.now() - t0) * 0.75); } if (ms.length > 1 && Math.min(...ms) > 24) break; }
    ms.sort((a, b) => a - b); GFX.benchMs = ms.length ? ms[ms.length >> 1] : 0; if (!ms.length || GFX.benchMs < 11.5) break; await loadStage('Checking graphics…');
  }
  setGfx(lvl); GFX.best = 0; GFX.ms = 0; GFX.ready = true;
}
function adaptQuality(dt) {
  if (GPU.ext) gpuRead(); if (GFX.fixed || GFX.want !== 'auto' || replay.on || document.hidden || !GFX.ready) { GFX.slowT = 0; GFX.warm = 0; return; }
  GFX.warm += dt; if (GFX.warm < 2) { if (GFX.warm < 1) GFX.ms = 0; return; } // let a change settle first
  const known = GPU.ext && GFX.ms > 0, slow = known ? GFX.ms > 15.5 && fpsAvg < 57 : fpsAvg < 42;
  GFX.slowT = slow ? GFX.slowT + dt : Math.max(0, GFX.slowT - dt * 2);
  if (GFX.slowT > 2 && GFX.level < MOBILE_FLOOR) { GFX.best = GFX.level + 1; setGfx(GFX.level + 1); GFX.slowT = GFX.warm = GFX.fastT = 0; return; }
  const room = known ? GFX.ms < 8 : fpsAvg > 58; GFX.fastT = room ? GFX.fastT + dt : 0;
  if (GFX.fastT > 10 && GFX.level > GFX.best) { setGfx(GFX.level - 1); GFX.fastT = GFX.warm = 0; }
}
