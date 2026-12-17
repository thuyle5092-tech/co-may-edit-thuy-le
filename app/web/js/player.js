// Bộ phát xem trước: vẽ khung hình lên canvas + đồng bộ video/âm thanh theo kim phát
import { S, on, emit, setPlayhead, live, begin, commit, select, getClip, mutate } from './state.js';
import { compilePlan, evalState, cssFilter, duckGainAt, fadeGain, dims } from './plan.js';
import { layoutText, drawTextLayout } from './textlayout.js';
import { clamp } from './util.js';

let cv, ctx, ovl, octx, stage, wrap;
let plan = null, planDirty = true, items = [], needsDraw = true, lastNow = 0, cssW = 0, cssH = 0, scr = 1;
const pools = { video: [], audio: [] };       // phần tử rảnh
const busy = new Map();                       // id clip -> handle
const imgCache = new Map();
let actx = null, master = null, muted = false;
let waitSince = 0;
let guides = { x: false, y: false };
let rulers = false;   // "Vạch vị trí": các đường y chuẩn của phong cách + chip toạ độ
// vạch chuẩn tính theo khung dọc 1080×1920 (px thiết kế); khung khác thì co theo chiều cao
export const RULER_LINES = [
  { y: 325, label: 'Hook 1', color: '#F07A0C' }, { y: 435, label: 'Hook 2', color: '#F07A0C' },
  { y: 1250, label: 'Đồ hoạ', color: '#58d49a' }, { y: 1370, label: 'Phụ đề', color: '#FFC72C' },
];
export const setRulers = (v) => { rulers = !!v; needsDraw = true; };
export const getRulers = () => rulers;

export function ensureAudio() {
  if (!actx) { actx = new (window.AudioContext || window.webkitAudioContext)(); master = actx.createGain(); master.connect(actx.destination); }
  if (actx.state === 'suspended') actx.resume();
}
export const setMuted = (m) => { muted = m; needsDraw = true; };
export const isMuted = () => muted;
export function getPlan() { if (planDirty || !plan) { plan = compilePlan(S.project, { layoutText }); planDirty = false; buildItems(); } return plan; }
export const invalidate = () => { planDirty = true; needsDraw = true; };
export const redraw = () => { needsDraw = true; };

function buildItems() {
  const m = new Map();
  for (const v of plan.visuals) if (v.kind === 'video') m.set(v.id, { id: v.id, clip: v.clip, url: v.url, tag: 'video', w0: v.vStart, w1: v.vEnd, mdur: v.mediaDuration });
  for (const a of plan.audios) {
    const clip = getClip(a.id); if (!clip) continue;
    const it = m.get(a.id);
    if (it) { it.w0 = Math.min(it.w0, a.start); it.w1 = Math.max(it.w1, a.end); it.a = a; }
    else m.set(a.id, { id: a.id, clip, url: a.url, tag: a.kind === 'audio' ? 'audio' : 'video', w0: a.start, w1: a.end, a, mdur: (S.project.media.find(x => x.id === clip.mediaId) || {}).duration });
  }
  items = [...m.values()];
}

function acquire(it) {
  const pool = pools[it.tag];
  let idx = pool.findIndex(h => h.url === it.url); if (idx < 0) idx = pool.length ? 0 : -1;
  let h = idx >= 0 ? pool.splice(idx, 1)[0] : null;
  if (!h) {
    const el = document.createElement(it.tag); el.preload = 'auto'; el.playsInline = true; el.crossOrigin = 'anonymous';
    h = { el, url: '', tag: it.tag, gain: null };
    ensureAudio();
    try { const src = actx.createMediaElementSource(el); h.gain = actx.createGain(); h.gain.gain.value = 0; src.connect(h.gain); h.gain.connect(master); } catch (e) { console.warn('webaudio', e); }
    for (const ev of ['seeked', 'loadeddata', 'canplay']) el.addEventListener(ev, () => { needsDraw = true; });
  }
  if (h.url !== it.url) { h.el.src = it.url; h.url = it.url; }
  busy.set(it.id, h); return h;
}
function release(id) {
  const h = busy.get(id); if (!h) return;
  try { h.el.pause(); } catch { }
  if (h.gain) h.gain.gain.value = 0;
  busy.delete(id); pools[h.tag].push(h);
  if (pools[h.tag].length > 4) { const old = pools[h.tag].shift(); old.el.removeAttribute('src'); old.el.load(); old.url = ''; pools[h.tag].push(old); }
}

function syncMedia(t, playing) {
  const seen = new Set();
  for (const it of items) {
    const near = t >= it.w0 - 1.3 && t <= it.w1 + 0.4;
    if (!near) continue;
    seen.add(it.id);
    let h = busy.get(it.id) || acquire(it);
    const el = h.el, rate = it.clip.speed || 1;
    if (Math.abs(el.playbackRate - rate) > 1e-3) el.playbackRate = rate;
    const maxT = (it.mdur || 1e9) - 0.001;
    const want = clamp(it.clip.in + (t - it.clip.start) * rate, 0, maxT);
    const active = t >= it.w0 - 1e-3 && t < it.w1;
    if (active) {
      if (playing) {
        if (el.paused) { try { el.currentTime = want; } catch { } el.play().catch(() => { }); }
        else if (Math.abs(el.currentTime - want) > 0.35) el.currentTime = want;
      } else {
        if (!el.paused) el.pause();
        if (Math.abs(el.currentTime - want) > 0.03) { try { el.currentTime = want; } catch { } }
      }
    } else {
      if (!el.paused) el.pause();
      const pre = clamp(it.clip.in + (it.w0 - it.clip.start) * rate, 0, maxT);
      if (t < it.w0 && Math.abs(el.currentTime - pre) > 0.1) { try { el.currentTime = pre; } catch { } }
    }
    if (h.gain && actx) {
      let g = 0;
      if (active && it.a && !muted) g = it.a.vol * fadeGain(it.a, t) * (it.a.bus === 'music' ? duckGainAt(t, plan.duck) : 1);
      h.gain.gain.setTargetAtTime(g, actx.currentTime, 0.02);
    }
  }
  for (const id of [...busy.keys()]) if (!seen.has(id)) release(id);
}

function getImage(url) {
  let e = imgCache.get(url);
  if (!e) { e = { img: new Image(), ok: false }; e.img.onload = () => { e.ok = true; needsDraw = true; }; e.img.src = url; imgCache.set(url, e); }
  return e.ok ? e.img : null;
}

function videoReady(v) {
  const h = busy.get(v.id); if (!h) return false;
  const el = h.el; return el.readyState >= 2 && !el.seeking && el.videoWidth > 0;
}

function draw(t) {
  const { W, H } = plan; const s0 = cv.width / W;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.filter = 'none';
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.setTransform(s0, 0, 0, s0, 0, 0);
  for (const v of plan.visuals) {
    if (t < v.vStart - 1e-6 || t >= v.vEnd) continue;
    const st = evalState(v, t); if (st.alpha <= 0.002) continue;
    ctx.save();
    ctx.globalAlpha = clamp(v.opacity * st.alpha, 0, 1);
    ctx.translate(W / 2 + v.px + st.dx, H / 2 + v.py + st.dy);
    ctx.rotate(v.rot * Math.PI / 180);
    const s = v.scale * st.zoom; ctx.scale(s, s);
    if (v.kind === 'text') { ctx.translate(-v.baseW / 2, -v.baseH / 2); drawTextLayout(ctx, v.text); }
    else {
      let src = null;
      if (v.kind === 'video') { const h = busy.get(v.id); if (h && h.el.readyState >= 2 && h.el.videoWidth > 0) src = h.el; }
      else src = getImage(v.url);
      if (src) { if (v.filter) ctx.filter = cssFilter(v.filter); ctx.drawImage(src, -v.baseW / 2, -v.baseH / 2, v.baseW, v.baseH); }
    }
    ctx.restore();
  }
}

// ---- khung chọn trên canvas
function rectOf(v, t) {
  const st = evalState(v, t); const s = v.scale * st.zoom;
  let bw = v.baseW, bh = v.baseH;
  if (v.kind === 'text') { bw = v.text.box.w; bh = v.text.box.h; }
  return { cx: plan.W / 2 + v.px + st.dx, cy: plan.H / 2 + v.py + st.dy, hw: bw * s / 2, hh: bh * s / 2, rot: v.rot * Math.PI / 180 };
}
function toLocal(r, x, y) { const dx = x - r.cx, dy = y - r.cy, c = Math.cos(-r.rot), s = Math.sin(-r.rot); return [dx * c - dy * s, dx * s + dy * c]; }
function drawRulers(k) {
  const f = plan.H / 1920; const px = 1 / k;   // 1 px màn hình theo đơn vị thiết kế
  octx.save(); octx.font = `800 ${12 * px}px "Be Vietnam Pro", sans-serif`; octx.textBaseline = 'middle';
  // đường giữa khung
  octx.setLineDash([6 * px, 6 * px]); octx.lineWidth = 1 * px; octx.strokeStyle = 'rgba(255,255,255,.28)';
  octx.beginPath(); octx.moveTo(plan.W / 2, 0); octx.lineTo(plan.W / 2, plan.H); octx.moveTo(0, plan.H / 2); octx.lineTo(plan.W, plan.H / 2); octx.stroke();
  for (const L of RULER_LINES) {
    const y = L.y * f; octx.strokeStyle = L.color; octx.globalAlpha = 1; octx.lineWidth = 2 * px; octx.setLineDash([10 * px, 7 * px]);
    octx.beginPath(); octx.moveTo(0, y); octx.lineTo(plan.W, y); octx.stroke(); octx.globalAlpha = 1; octx.setLineDash([]);
    const txt = `${L.label} · y ${L.y}`; const w = octx.measureText(txt).width + 12 * px, h = 17 * px;
    octx.fillStyle = 'rgba(10,9,8,.82)'; octx.beginPath(); octx.roundRect(6 * px, y - h - 2 * px, w, h, 5 * px); octx.fill();
    octx.fillStyle = L.color; octx.textAlign = 'left'; octx.fillText(txt, 12 * px, y - h / 2 - 2 * px);
  }
  // chip toạ độ của đoạn đang chọn
  const t = S.playhead; const v = S.selection.length === 1 ? plan.visuals.find(q => q.id === S.selection[0]) : null;
  if (v && t >= v.vStart && t < v.vEnd) {
    const r = rectOf(v, t); const dx = Math.round(r.cx - plan.W / 2), dy = Math.round(r.cy / f);
    const txt = `x ${dx} · y ${dy}`; const w = octx.measureText(txt).width + 14 * px, h = 20 * px;
    const cxp = clamp(r.cx - w / 2, 4 * px, plan.W - w - 4 * px); const cyp = clamp(r.cy - r.hh - 60 * px, 4 * px, plan.H - h - 4 * px);
    octx.fillStyle = '#FFC72C'; octx.beginPath(); octx.roundRect(cxp, cyp, w, h, 6 * px); octx.fill();
    octx.fillStyle = '#241800'; octx.textAlign = 'center'; octx.fillText(txt, cxp + w / 2, cyp + h / 2);
  }
  octx.restore();
}
function drawOverlay() {
  octx.setTransform(1, 0, 0, 1, 0, 0); octx.clearRect(0, 0, ovl.width, ovl.height);
  if (!plan) return;
  const k = ovl.width / plan.W; octx.setTransform(k, 0, 0, k, 0, 0);
  const t = S.playhead;
  if (guides.x) { octx.strokeStyle = '#FFC72C'; octx.lineWidth = 1.5 / k; octx.beginPath(); octx.moveTo(plan.W / 2, 0); octx.lineTo(plan.W / 2, plan.H); octx.stroke(); }
  if (guides.y) { octx.strokeStyle = '#FFC72C'; octx.lineWidth = 1.5 / k; octx.beginPath(); octx.moveTo(0, plan.H / 2); octx.lineTo(plan.W, plan.H / 2); octx.stroke(); }
  if (rulers) drawRulers(k);
  for (const id of S.selection) {
    const v = plan.visuals.find(x => x.id === id); if (!v || t < v.vStart || t >= v.vEnd) continue;
    const r = rectOf(v, t);
    octx.save(); octx.translate(r.cx, r.cy); octx.rotate(r.rot);
    octx.strokeStyle = '#FFC72C'; octx.lineWidth = 2 / k; octx.strokeRect(-r.hw, -r.hh, r.hw * 2, r.hh * 2);
    const hs = 7 / k; octx.fillStyle = '#FFC72C';
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) octx.fillRect(sx * r.hw - hs, sy * r.hh - hs, hs * 2, hs * 2);
    octx.beginPath(); octx.moveTo(0, -r.hh); octx.lineTo(0, -r.hh - 22 / k); octx.stroke();
    octx.beginPath(); octx.arc(0, -r.hh - 22 / k, 6 / k, 0, 7); octx.fill();
    octx.restore();
  }
}

function layoutStage() {
  if (!S.project || !stage) return;
  const { w: W, h: H } = dims(S.project.aspect);
  const pad = 14; const aw = stage.clientWidth - pad * 2, ah = stage.clientHeight - pad * 2;
  if (aw < 40 || ah < 40) return;
  const k = Math.min(aw / W, ah / H); cssW = Math.floor(W * k); cssH = Math.floor(H * k);
  wrap.style.width = cssW + 'px'; wrap.style.height = cssH + 'px';
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const pw = Math.min(Math.round(cssW * dpr), 1600);
  cv.width = pw; cv.height = Math.round(pw * H / W); ovl.width = cv.width; ovl.height = cv.height;
  scr = cssW / W; needsDraw = true;
}

// ---- tương tác trên canvas
let drag = null;
function pointerDesign(e) { const r = ovl.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * plan.W, (e.clientY - r.top) / r.height * plan.H]; }
function hitTest(x, y) {
  const t = S.playhead;
  for (let i = plan.visuals.length - 1; i >= 0; i--) {
    const v = plan.visuals[i]; if (t < v.vStart || t >= v.vEnd) continue;
    if (S.project.tracksMeta[v.clip.track]?.lock) continue;
    const r = rectOf(v, t); const [lx, ly] = toLocal(r, x, y);
    if (Math.abs(lx) <= r.hw && Math.abs(ly) <= r.hh) return v;
  }
  return null;
}
function onDown(e) {
  if (!plan) return; ensureAudio();
  const [x, y] = pointerDesign(e); const t = S.playhead;
  const pxPerDesign = ovl.getBoundingClientRect().width / plan.W; const tol = 12 / pxPerDesign;
  // tay nắm của clip đang chọn
  if (S.selection.length === 1) {
    const v = plan.visuals.find(q => q.id === S.selection[0]);
    if (v && t >= v.vStart && t < v.vEnd && !S.project.tracksMeta[v.clip.track]?.lock) {
      const r = rectOf(v, t); const [lx, ly] = toLocal(r, x, y);
      if (Math.hypot(lx, ly + r.hh + 22 / pxPerDesign) < tol) { begin(); drag = { mode: 'rot', id: v.id, r }; e.target.setPointerCapture(e.pointerId); return; }
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) if (Math.hypot(lx - sx * r.hw, ly - sy * r.hh) < tol) {
        begin(); drag = { mode: 'scale', id: v.id, r, d0: Math.hypot(lx, ly), s0: v.clip.scale }; e.target.setPointerCapture(e.pointerId); return;
      }
    }
  }
  const hit = hitTest(x, y);
  if (!hit) { select([]); return; }
  if (!S.selection.includes(hit.id)) select([hit.id], e.shiftKey);
  const c = getClip(hit.id);
  begin(); drag = { mode: 'move', id: hit.id, x0: x, y0: y, cx0: c.x, cy0: c.y };
  e.target.setPointerCapture(e.pointerId);
}
function onMove(e) {
  if (!plan) return;
  const [x, y] = pointerDesign(e);
  if (!drag) {
    const hit = hitTest(x, y); ovl.style.cursor = hit ? 'move' : 'default'; return;
  }
  const { W, H } = plan;
  if (drag.mode === 'move') {
    let nx = drag.cx0 + (x - drag.x0) / W * 100, ny = drag.cy0 + (y - drag.y0) / H * 100;
    const tol = 8 / scr;
    guides.x = Math.abs(nx / 100 * W) < tol; guides.y = Math.abs(ny / 100 * H) < tol;
    if (guides.x) nx = 0; if (guides.y) ny = 0;
    live(p => { const c = p.clips.find(k => k.id === drag.id); c.x = +nx.toFixed(2); c.y = +ny.toFixed(2); });
  } else if (drag.mode === 'scale') {
    const [lx, ly] = toLocal(drag.r, x, y); const f = Math.hypot(lx, ly) / Math.max(1, drag.d0);
    live(p => { const c = p.clips.find(k => k.id === drag.id); c.scale = +clamp(drag.s0 * f, 5, 800).toFixed(1); });
  } else if (drag.mode === 'rot') {
    let a = Math.atan2(y - drag.r.cy, x - drag.r.cx) * 180 / Math.PI + 90;
    if (a > 180) a -= 360; if (Math.abs(a) < 3) a = 0; if (Math.abs(Math.abs(a) - 90) < 3) a = Math.sign(a) * 90;
    live(p => { p.clips.find(k => k.id === drag.id).rot = +a.toFixed(1); });
  }
}
function onUp() { if (drag) { commit(); drag = null; guides = { x: false, y: false }; needsDraw = true; } }

export function initPlayer(els) {
  ({ cv, ovl, stage, wrap } = els); ctx = cv.getContext('2d'); octx = ovl.getContext('2d');
  ovl.addEventListener('pointerdown', onDown); ovl.addEventListener('pointermove', onMove); ovl.addEventListener('pointerup', onUp); ovl.addEventListener('pointercancel', onUp);
  new ResizeObserver(layoutStage).observe(stage);
  on('project', () => { planDirty = true; needsDraw = true; if (S.playing && S.playhead >= S.duration) pause(); });
  on('project', (d) => { if (d && d.reset) layoutStage(); });
  on('select', () => { needsDraw = true; });
  on('time', () => { needsDraw = true; });
  let lastAspect = null;
  on('project', () => { if (S.project && S.project.aspect !== lastAspect) { lastAspect = S.project.aspect; layoutStage(); } });
  document.addEventListener('pointerdown', ensureAudio, { once: false, capture: true });
  document.addEventListener('keydown', ensureAudio, { capture: true });
  requestAnimationFrame(loop);
}

function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(1.0, (now - lastNow) / 1000); lastNow = now;
  if (!S.project) return;
  if (S.playing) {
    let t = S.playhead + dt;
    if (t >= S.duration) { t = S.duration; pause(); }
    setPlayhead(t);
  }
  if (needsDraw || S.playing) {
    getPlan();
    syncMedia(S.playhead, S.playing);
    let ready = true;
    if (!S.playing) { for (const v of plan.visuals) if (v.kind === 'video' && S.playhead >= v.vStart && S.playhead < v.vEnd && !videoReady(v)) { ready = false; break; } }
    if (ready || performance.now() - waitSince > 500) { draw(S.playhead); drawOverlay(); needsDraw = false; waitSince = 0; }
    else if (!waitSince) waitSince = performance.now();
  }
}

export function play() {
  if (S.playing || !S.project) return; ensureAudio();
  if (S.playhead >= S.duration - 0.05) setPlayhead(0);
  S.playing = true; needsDraw = true; emit('play');
}
export function pause() { if (!S.playing) return; S.playing = false; needsDraw = true; emit('play'); }
export const toggle = () => (S.playing ? pause() : play());
export function seek(t) { setPlayhead(clamp(t, 0, Math.max(S.duration, 0.0001) + 3600)); needsDraw = true; }
export function snapshotCanvas(w = 160) {
  const c = document.createElement('canvas'); c.width = w; c.height = Math.round(w * cv.height / cv.width);
  c.getContext('2d').drawImage(cv, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', 0.7);
}

export const _dbg = () => ({ busy: [...busy.entries()].map(([k, h]) => ({ k, rs: h.el.readyState, ct: h.el.currentTime, err: h.el.error && h.el.error.message, src: h.el.src, paused: h.el.paused })), needsDraw, items: items.length, w: cv && cv.width, h: cv && cv.height, css: [cssW, cssH], ctxState: actx && actx.state });
