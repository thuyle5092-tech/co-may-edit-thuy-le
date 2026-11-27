// Timeline: nhiều track xếp chồng, thước thời gian, kim phát, kéo thả, cắt mép, hút dính, sóng âm, hình thu nhỏ
import { S, on, emit, getClip, getMedia, select, begin, live, commit, mutate, setPlayhead, trackClips } from './state.js';
import { TRACKS, TRACK_BY_ID } from './plan.js';
import { placeClip, addMediaToTimeline, addAudioAsset, patchClips } from './edit.js';
import { $, el, clamp, fmtTime, api, raf, icon, toast } from './util.js';
import * as Player from './player.js';

export const LABEL_W = 124;
const MIN_ZOOM = 3, MAX_ZOOM = 900;
let scroll, inner, rulerRow, rulerCv, rctx, phLine, phHead, snapLine, tipEl;
const lanes = {};
const thumbs = new Map();   // mediaId -> {state,img,count,interval,tw,th}
const waves = new Map();    // mediaId -> {state,pps,peaks}
let drag = null;

const zoom = () => S.project.view.zoom;
const t2x = (t) => LABEL_W + t * zoom();
export function setZoom(z, anchorTime) {
  z = clamp(z, MIN_ZOOM, MAX_ZOOM); const old = zoom(); if (Math.abs(z - old) < 1e-6) return;
  const anchor = anchorTime ?? S.playhead;
  const ax = t2x(anchor) - scroll.scrollLeft;
  S.project.view.zoom = z; render();
  scroll.scrollLeft = t2x(anchor) - ax; syncZoomUi(); drawRuler(); paintAll();
}
export function fitZoom() {
  const total = Math.max(S.duration, 1); const avail = scroll.clientWidth - LABEL_W - 60;
  S.project.view.zoom = clamp(avail / total, MIN_ZOOM, MAX_ZOOM); render(); scroll.scrollLeft = 0; syncZoomUi();
}
function syncZoomUi() { const s = $('#zoomRange'); if (s) s.value = Math.log(zoom() / MIN_ZOOM) / Math.log(MAX_ZOOM / MIN_ZOOM) * 100; }

// ------------------------------------------------------------------ khởi tạo
export function initTimeline() {
  scroll = $('#tl-scroll'); inner = $('#tl-inner');
  rulerRow = el('div', { class: 'ruler-row' });
  rulerCv = el('canvas', { id: 'ruler' }); rulerRow.append(rulerCv);
  phHead = el('div', { class: 'ph-head', title: 'Kéo để tua' }); rulerRow.append(phHead);
  inner.append(rulerRow);
  const GROUP_NAME = { visual: 'HÌNH', text: 'CHỮ', audio: 'ÂM THANH' }; let lastGroup = null;
  for (const tr of TRACKS) {
    if (tr.group !== lastGroup) { inner.append(el('div', { class: 'tl-grp' }, el('span', {}, GROUP_NAME[tr.group] || tr.group.toUpperCase()))); lastGroup = tr.group; }
    const lane = el('div', { class: 'tl-lane', dataset: { track: tr.id }, style: { height: tr.h + 'px' } });
    const label = trackLabel(tr);
    const row = el('div', { class: 'tl-row', dataset: { track: tr.id }, style: { height: tr.h + 'px', '--tc': tr.color } }, label, lane);
    inner.append(row); lanes[tr.id] = lane;
    lane.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('application/x-cme')) { e.preventDefault(); lane.classList.add('dropping'); } });
    lane.addEventListener('dragleave', () => lane.classList.remove('dropping'));
    lane.addEventListener('drop', (e) => onDropLane(e, tr.id, lane));
  }
  phLine = el('div', { class: 'ph-line' }); inner.append(phLine);
  snapLine = el('div', { class: 'snap-line' }); inner.append(snapLine);
  rctx = rulerCv.getContext('2d');
  tipEl = el('div', { class: 'tl-tip' }); document.body.append(tipEl);

  scroll.addEventListener('pointerdown', onPointerDown);
  scroll.addEventListener('dblclick', onDblClick);
  scroll.addEventListener('scroll', raf(() => { drawRuler(); paintAll(); }));
  scroll.addEventListener('wheel', (e) => {
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); const r = inner.getBoundingClientRect(); const t = (e.clientX - r.left - LABEL_W) / zoom(); setZoom(zoom() * Math.exp(-e.deltaY * 0.01), t); }
  }, { passive: false });
  new ResizeObserver(() => { sizeRuler(); drawRuler(); paintAll(); }).observe(scroll);
  window.addEventListener('pointermove', onPointerMove); window.addEventListener('pointerup', onPointerUp); window.addEventListener('pointercancel', onPointerUp);

  const zr = $('#zoomRange');
  if (zr) zr.addEventListener('input', () => setZoom(MIN_ZOOM * Math.pow(MAX_ZOOM / MIN_ZOOM, zr.value / 100)));
  $('#btnZoomIn')?.addEventListener('click', () => setZoom(zoom() * 1.5));
  $('#btnZoomOut')?.addEventListener('click', () => setZoom(zoom() / 1.5));
  $('#btnFit')?.addEventListener('click', fitZoom);

  on('project', (d) => { render(); });
  on('select', () => { render(); });
  on('time', () => { updatePlayhead(); });
  on('project', (d) => { if (d && d.reset) { scroll.scrollLeft = S.project.view.scroll || 0; syncZoomUi(); } });
  syncZoomUi();
}

function trackLabel(tr) {
  const meta = () => S.project.tracksMeta[tr.id] || {};
  const btn = (ic, title, key, onIcon) => {
    const b = el('button', { class: 'tl-ico', title, onclick: (e) => { e.stopPropagation(); mutate(p => { p.tracksMeta[tr.id][key] = !p.tracksMeta[tr.id][key]; }); } }, icon(ic, 14));
    b.dataset.key = key; return b;
  };
  const buttons = [];
  if (tr.group === 'visual' || tr.group === 'text') buttons.push(btn('eye', 'Ẩn/hiện track', 'hide'));
  if (tr.group === 'visual' || tr.group === 'audio') buttons.push(btn('vol', 'Tắt/bật tiếng track', 'mute'));
  buttons.push(btn('lock', 'Khoá/mở khoá track', 'lock'));
  return el('div', { class: 'tl-label' }, el('span', { class: 'dot' }), el('span', { class: 'tl-name' }, tr.name), el('span', { class: 'tl-btns' }, buttons));
}
function syncLabels() {
  for (const tr of TRACKS) {
    const row = inner.querySelector(`.tl-row[data-track="${tr.id}"]`); const meta = S.project.tracksMeta[tr.id] || {};
    row.classList.toggle('t-hidden', !!meta.hide); row.classList.toggle('t-muted', !!meta.mute); row.classList.toggle('t-locked', !!meta.lock);
    for (const b of row.querySelectorAll('.tl-ico')) {
      const k = b.dataset.key; b.classList.toggle('on', !!meta[k]);
      b.innerHTML = ''; b.append(icon(k === 'hide' ? (meta.hide ? 'eyeoff' : 'eye') : k === 'mute' ? (meta.mute ? 'mute' : 'vol') : (meta.lock ? 'lock' : 'unlock'), 14));
    }
  }
}

// ------------------------------------------------------------------ vẽ
export function render() {
  if (!S.project) return;
  const total = Math.max(S.duration, 1);
  const w = LABEL_W + Math.max(total * zoom() + 600, scroll.clientWidth - 2);
  inner.style.width = w + 'px'; rulerRow.style.width = w + 'px';
  syncLabels();
  for (const tr of TRACKS) {
    const lane = lanes[tr.id]; lane.innerHTML = '';
    lane.style.width = (w - LABEL_W) + 'px';
    for (const c of trackClips(tr.id)) lane.append(clipEl(c, tr));
  }
  sizeRuler(); updatePlayhead(); drawRuler(); paintAll();
}

function clipEl(c, tr) {
  const m = getMedia(c.mediaId); const z = zoom();
  const sel = S.selection.includes(c.id);
  const e = el('div', { class: `clip k-${c.kind}` + (sel ? ' sel' : '') + (c.trans ? ' has-trans' : ''), dataset: { id: c.id }, style: { left: (c.start * z) + 'px', width: Math.max(3, c.dur * z) + 'px' } });
  if (c.kind === 'video' || c.kind === 'image' || c.kind === 'audio') e.append(el('canvas', { class: 'vis' }));
  let label = c.kind === 'text' ? (c.text || '').replace(/\n/g, ' ⏎ ') : (m ? m.name : '');
  const lab = el('div', { class: 'clip-label' }, label);
  if (c.speed && Math.abs(c.speed - 1) > 0.01) lab.append(el('span', { class: 'badge' }, '×' + (+c.speed.toFixed(2))));
  if (c.kind === 'video' && m && !m.hasAudio) lab.append(el('span', { class: 'badge dim' }, 'không tiếng'));
  if (c.mute) lab.append(el('span', { class: 'badge dim' }, 'tắt tiếng'));
  e.append(lab);
  if (c.kind === 'audio' || c.kind === 'video') {
    if (c.fadeIn > 0.01) e.append(el('div', { class: 'fade-shade fi', style: { width: c.fadeIn * z + 'px' } }));
    if (c.fadeOut > 0.01) e.append(el('div', { class: 'fade-shade fo', style: { width: c.fadeOut * z + 'px' } }));
    if (c.kind === 'audio') {
      e.append(el('div', { class: 'fh fh-in', title: 'Kéo để mờ dần vào', style: { left: Math.max(0, c.fadeIn * z - 5) + 'px' } }));
      e.append(el('div', { class: 'fh fh-out', title: 'Kéo để mờ dần ra', style: { right: Math.max(0, c.fadeOut * z - 5) + 'px' } }));
    }
  }
  e.append(el('div', { class: 'h h-l', title: 'Kéo để cắt đầu' }), el('div', { class: 'h h-r', title: 'Kéo để cắt cuối' }));
  if (c.trans) e.append(el('div', { class: 'trans-badge', title: 'Chuyển cảnh (bấm để sửa)' }, '◆'));
  return e;
}

function sizeRuler() {
  const w = Math.max(100, scroll.clientWidth); const dpr = window.devicePixelRatio || 1;
  if (rulerCv.width !== Math.round(w * dpr)) { rulerCv.width = Math.round(w * dpr); rulerCv.height = Math.round(28 * dpr); rulerCv.style.width = w + 'px'; rulerCv.style.height = '28px'; }
}
function drawRuler() {
  if (!S.project) return;
  const dpr = window.devicePixelRatio || 1; const w = rulerCv.width / dpr; const z = zoom(); const sl = scroll.scrollLeft;
  rctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  rctx.clearRect(0, 0, w, 28); rctx.fillStyle = '#121212'; rctx.fillRect(0, 0, w, 28);
  rctx.fillStyle = '#0c0c0c'; rctx.fillRect(0, 0, LABEL_W, 28);
  const steps = [0.04, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800];
  const major = steps.find(s => s * z >= 90) || 1800;
  const minor = major / (major >= 5 ? 5 : major >= 1 ? 5 : 4) ;
  rctx.font = '10px "Be Vietnam Pro", sans-serif'; rctx.textBaseline = 'middle';
  const t0 = Math.max(0, (sl - LABEL_W) / z), t1 = t0 + w / z + 1;
  rctx.save(); rctx.beginPath(); rctx.rect(LABEL_W, 0, w - LABEL_W, 28); rctx.clip();
  for (let t = Math.floor(t0 / minor) * minor; t <= t1; t += minor) {
    const x = LABEL_W + t * z - sl; const isMajor = Math.abs(t / major - Math.round(t / major)) < 1e-6;
    rctx.fillStyle = isMajor ? '#8a8a8a' : '#4a4a4a';
    rctx.fillRect(Math.round(x), isMajor ? 14 : 20, 1, isMajor ? 14 : 8);
    if (isMajor) { rctx.fillStyle = '#b5b5b5'; rctx.fillText(major < 1 ? fmtTime(t, true, S.project.fps) : fmtTime(t), x + 4, 9); }
  }
  rctx.restore();
  rctx.fillStyle = '#6f6f6f'; rctx.fillText('⏱ Thời gian', 12, 14);
  rctx.fillStyle = '#2a2a2a'; rctx.fillRect(0, 27, w, 1);
}
function updatePlayhead() {
  if (!S.project) return;
  const x = t2x(S.playhead);
  phLine.style.transform = `translateX(${x}px)`; phHead.style.transform = `translateX(${x - 7}px)`;
  if (S.playing) { const r = scroll.scrollLeft, vw = scroll.clientWidth; if (x > r + vw - 60 || x < r + LABEL_W) scroll.scrollLeft = x - LABEL_W - 40; }
}
export function scrollToTime(t) {
  const x = t2x(t); if (x < scroll.scrollLeft + LABEL_W + 20 || x > scroll.scrollLeft + scroll.clientWidth - 40) scroll.scrollLeft = Math.max(0, x - LABEL_W - 80);
}

// ------------------------------------------------------------------ dữ liệu hình thu nhỏ / sóng âm
function ensureVisuals(m) {
  if (!m) return null;
  if ((m.type === 'video') && !thumbs.has(m.id)) {
    const rec = { state: 'loading' }; thumbs.set(m.id, rec);
    (async () => {
      for (let i = 0; i < 400; i++) {
        try {
          const r = await api('/api/thumbs?path=' + encodeURIComponent(m.path));
          if (r.state === 'ready') { const img = new Image(); img.onload = () => { Object.assign(rec, r, { img, state: 'ready' }); repaintMedia(m.id); }; img.src = r.url; return; }
        } catch (e) { rec.state = 'error'; return; }
        await new Promise(r => setTimeout(r, 700));
      }
    })();
  }
  if ((m.type === 'audio' || m.type === 'video') && m.hasAudio && !waves.has(m.id)) {
    const rec = { state: 'loading' }; waves.set(m.id, rec);
    api('/api/wave?path=' + encodeURIComponent(m.path)).then(r => {
      const bin = atob(r.data || ''); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
      Object.assign(rec, { state: 'ready', pps: r.pps, peaks: a }); repaintMedia(m.id);
    }).catch(() => { rec.state = 'error'; });
  }
}
export const getWave = (id) => waves.get(id);
export function getThumb(m) { ensureVisuals(m); return thumbs.get(m.id); }
function repaintMedia(mid) { emit('thumbs', mid); for (const e of inner.querySelectorAll('.clip')) { const c = getClip(e.dataset.id); if (c && c.mediaId === mid) paintClip(e, c); } }
const imageCache = new Map();
function paintAll() {
  if (!S.project) return;
  for (const e of inner.querySelectorAll('.clip')) { const c = getClip(e.dataset.id); if (c) paintClip(e, c); }
}
function paintClip(e, c) {
  const cv = e.querySelector('canvas.vis'); if (!cv) return;
  const m = getMedia(c.mediaId); if (!m) return;
  ensureVisuals(m);
  const z = zoom(); const x0 = c.start * z, w = Math.max(3, c.dur * z);
  const vl = scroll.scrollLeft - LABEL_W, vr = vl + scroll.clientWidth;
  const a = Math.max(0, vl - 150 - x0), b = Math.min(w, vr + 150 - x0);
  if (b <= a + 1) { cv.width = 1; cv.style.display = 'none'; return; }
  cv.style.display = 'block'; const H = e.clientHeight || 40;
  cv.style.left = a + 'px'; cv.width = Math.ceil(b - a); cv.height = H; cv.style.width = cv.width + 'px'; cv.style.height = H + 'px';
  const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, H);
  const sp = c.speed || 1;
  if (c.kind === 'video') {
    const th = thumbs.get(m.id);
    if (th && th.state === 'ready') {
      const tileH = H, tileW = Math.max(20, Math.round(th.tw * H / th.th));
      for (let x = Math.floor(a / tileW) * tileW; x < b; x += tileW) {
        const srcT = c.in + ((x + tileW / 2) / z) * sp; const idx = clamp(Math.floor(srcT / th.interval), 0, th.count - 1);
        g.drawImage(th.img, idx * th.tw, 0, th.tw, th.th, x - a, 0, tileW, tileH);
      }
      g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(0, 0, cv.width, H);
    } else { g.fillStyle = '#1b2a44'; g.fillRect(0, 0, cv.width, H); }
    drawWave(g, m, c, a, b, H, true);
  } else if (c.kind === 'image') {
    let img = imageCache.get(m.url);
    if (!img) { img = new Image(); img.onload = () => repaintMedia(m.id); img.src = m.url; imageCache.set(m.url, img); }
    if (img.complete && img.naturalWidth) {
      const tileW = Math.max(20, Math.round(H * img.naturalWidth / img.naturalHeight));
      for (let x = Math.floor(a / tileW) * tileW; x < b; x += tileW) g.drawImage(img, x - a, 0, tileW, H);
      g.fillStyle = 'rgba(0,0,0,.15)'; g.fillRect(0, 0, cv.width, H);
    }
  } else if (c.kind === 'audio') {
    drawWave(g, m, c, a, b, H, false);
  }
}
function drawWave(g, m, c, a, b, H, mini) {
  const wv = waves.get(m.id); if (!wv || wv.state !== 'ready' || !wv.peaks.length) return;
  const z = zoom(), sp = c.speed || 1; const mid = mini ? H : H / 2; const maxH = mini ? H * 0.34 : H * 0.44;
  g.fillStyle = mini ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.82)';
  for (let x = 0; x < b - a; x++) {
    const t0 = c.in + ((a + x) / z) * sp, t1 = c.in + ((a + x + 1) / z) * sp;
    let i0 = Math.floor(t0 * wv.pps), i1 = Math.max(i0 + 1, Math.ceil(t1 * wv.pps)); let pk = 0;
    for (let i = i0; i < i1 && i < wv.peaks.length; i++) if (wv.peaks[i] > pk) pk = wv.peaks[i];
    const h = Math.max(1, pk / 255 * maxH);
    if (mini) g.fillRect(x, H - h * 2, 1, h * 2); else g.fillRect(x, mid - h, 1, h * 2);
  }
}

// ------------------------------------------------------------------ chuột / kéo thả
const timeAtX = (cx) => (cx - inner.getBoundingClientRect().left - LABEL_W) / zoom();
function trackAtY(cy) {
  for (const tr of TRACKS) { const r = lanes[tr.id].getBoundingClientRect(); if (cy >= r.top && cy < r.bottom) return tr.id; }
  return null;
}
function snapPoints(excludeIds) {
  const pts = [0, S.playhead]; const ex = new Set(excludeIds);
  for (const c of S.project.clips) if (!ex.has(c.id)) { pts.push(c.start, c.start + c.dur); }
  return pts;
}
function snapTime(t, pts, dur = 0) {
  if (!S.project.settings.snap) { hideSnap(); return t; }
  const thr = 9 / zoom(); let best = t, bd = thr, line = null;
  for (const p of pts) {
    let d = Math.abs(p - t); if (d < bd) { bd = d; best = p; line = p; }
    if (dur) { d = Math.abs(p - (t + dur)); if (d < bd) { bd = d; best = p - dur; line = p; } }
  }
  if (line == null) hideSnap(); else { snapLine.style.display = 'block'; snapLine.style.transform = `translateX(${t2x(line)}px)`; }
  return best;
}
function hideSnap() { snapLine.style.display = 'none'; }

function onPointerDown(e) {
  if (e.button !== 0 || !S.project) return;
  const t = e.target;
  Player.ensureAudio();
  if (t.closest('.tl-label')) return;
  if (t.closest('.ruler-row')) { drag = { mode: 'scrub' }; scrubTo(e); e.preventDefault(); return; }
  const ce = t.closest('.clip');
  if (!ce) {
    if (t.closest('.tl-lane')) { select([]); Player.seek(Math.max(0, timeAtX(e.clientX))); }
    return;
  }
  const c = getClip(ce.dataset.id); if (!c) return;
  const locked = S.project.tracksMeta[c.track]?.lock;
  if (t.closest('.trans-badge')) { select([c.id]); emit('openTrans'); return; }
  if (e.shiftKey || e.metaKey || e.ctrlKey) { select([c.id], true); return; }
  if (!S.selection.includes(c.id)) select([c.id]);
  if (locked) { toast('Track đang khoá — bấm biểu tượng ổ khoá để mở', 'info'); return; }
  const h = t.closest('.h');
  const fh = t.closest('.fh');
  begin();
  if (h) drag = { mode: h.classList.contains('h-l') ? 'trimL' : 'trimR', id: c.id, x0: e.clientX, o: { ...c }, pts: snapPoints([c.id]) };
  else if (fh) drag = { mode: fh.classList.contains('fh-in') ? 'fadeIn' : 'fadeOut', id: c.id, x0: e.clientX, o: { ...c } };
  else {
    const ids = S.selection.includes(c.id) ? [...S.selection] : [c.id];
    const orig = new Map(ids.map(id => { const k = getClip(id); return [id, { start: k.start, track: k.track }]; }));
    drag = { mode: 'move', id: c.id, ids, orig, x0: e.clientX, y0: e.clientY, moved: false, pts: snapPoints(ids), dur: c.dur };
  }
  e.preventDefault();
}
function scrubTo(e) { Player.seek(Math.max(0, timeAtX(e.clientX))); }

function onPointerMove(e) {
  if (!drag) return;
  if (drag.mode === 'scrub') { scrubTo(e); return; }
  const z = zoom(); const dt = (e.clientX - drag.x0) / z;
  if (drag.mode === 'move') {
    if (!drag.moved && Math.abs(e.clientX - drag.x0) < 3 && Math.abs(e.clientY - drag.y0) < 3) return;
    drag.moved = true;
    const prim = drag.orig.get(drag.id);
    let ns = Math.max(0, prim.start + dt);
    ns = snapTime(ns, drag.pts, drag.dur);
    const delta = ns - prim.start;
    let newTrack = null;
    if (drag.ids.length === 1) {
      const ty = trackAtY(e.clientY);
      if (ty && TRACK_BY_ID[ty].group === TRACK_BY_ID[prim.track].group) newTrack = ty;
    }
    live(p => {
      for (const id of drag.ids) {
        const k = p.clips.find(x => x.id === id); const o = drag.orig.get(id);
        k.start = Math.max(0, o.start + delta); if (id === drag.id && newTrack) k.track = newTrack;
      }
    });
    showTip(e, fmtTime(Math.max(0, prim.start + delta), true, S.project.fps));
  } else if (drag.mode === 'trimL' || drag.mode === 'trimR') {
    const o = drag.o; const m = getMedia(o.mediaId); const sp = o.speed || 1;
    const others = S.project.clips.filter(k => k.track === o.track && k.id !== o.id);
    if (drag.mode === 'trimL') {
      let ns = o.start + dt; ns = snapTime(ns, drag.pts);
      const prevEnd = Math.max(0, ...others.filter(k => k.start + k.dur <= o.start + 1e-3).map(k => k.start + k.dur));
      let minS = prevEnd; if (o.kind === 'video' || o.kind === 'audio') minS = Math.max(minS, o.start - o.in / sp);
      ns = clamp(ns, minS, o.start + o.dur - 0.1);
      const d = ns - o.start;
      live(p => { const k = p.clips.find(x => x.id === o.id); k.start = ns; k.dur = o.dur - d; if (o.kind === 'video' || o.kind === 'audio') k.in = o.in + d * sp; });
      showTip(e, 'Độ dài ' + (o.dur - d).toFixed(2) + 's');
    } else {
      let ne = o.start + o.dur + dt; ne = snapTime(ne, drag.pts);
      const nextStart = Math.min(Infinity, ...others.filter(k => k.start >= o.start + o.dur - 1e-3).map(k => k.start));
      let maxE = nextStart; if ((o.kind === 'video' || o.kind === 'audio') && m) maxE = Math.min(maxE, o.start + (m.duration - o.in) / sp);
      ne = clamp(ne, o.start + 0.1, maxE);
      live(p => { p.clips.find(x => x.id === o.id).dur = ne - o.start; });
      showTip(e, 'Độ dài ' + (ne - o.start).toFixed(2) + 's');
    }
  } else if (drag.mode === 'fadeIn' || drag.mode === 'fadeOut') {
    const o = drag.o;
    if (drag.mode === 'fadeIn') { const v = clamp(o.fadeIn + dt, 0, o.dur - (o.fadeOut || 0) - 0.05); live(p => { p.clips.find(x => x.id === o.id).fadeIn = +v.toFixed(2); }); showTip(e, 'Mờ vào ' + v.toFixed(1) + 's'); }
    else { const v = clamp(o.fadeOut - dt, 0, o.dur - (o.fadeIn || 0) - 0.05); live(p => { p.clips.find(x => x.id === o.id).fadeOut = +v.toFixed(2); }); showTip(e, 'Mờ ra ' + v.toFixed(1) + 's'); }
  }
}
function onPointerUp(e) {
  if (!drag) return;
  const d = drag; drag = null; hideSnap(); tipEl.style.display = 'none';
  if (d.mode === 'scrub') return;
  if (d.mode === 'move' && d.moved) {
    // giải quyết chồng lấn khi thả
    live(p => {
      const ids = d.ids.slice().sort((a, b) => p.clips.find(x => x.id === a).start - p.clips.find(x => x.id === b).start);
      for (const id of ids) { const k = p.clips.find(x => x.id === id); placeClip(p, k, k.track, k.start); }
    });
  }
  commit();
}
function showTip(e, text) { tipEl.textContent = text; tipEl.style.display = 'block'; tipEl.style.left = e.clientX + 14 + 'px'; tipEl.style.top = e.clientY - 34 + 'px'; }

function onDblClick(e) {
  const ce = e.target.closest('.clip'); if (!ce) return;
  const c = getClip(ce.dataset.id); if (!c) return;
  if (c.kind === 'text') editInline(ce, c);
}
function editInline(ce, c) {
  const r = ce.getBoundingClientRect();
  const ta = el('textarea', { class: 'inline-edit', rows: 1 }); ta.value = c.text || '';
  Object.assign(ta.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: Math.max(220, r.width) + 'px', minHeight: r.height + 'px', zIndex: 9999 });
  document.body.append(ta); ta.focus(); ta.select();
  let done = false;
  const finish = (ok) => { if (done) return; done = true; if (ok) patchClips([c.id], { text: ta.value }); ta.remove(); };
  ta.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); finish(true); } if (ev.key === 'Escape') finish(false); });
  ta.addEventListener('blur', () => finish(true));
}

// ---- thả từ thư viện
function onDropLane(e, trackId, lane) {
  lane.classList.remove('dropping');
  const raw = e.dataTransfer.getData('application/x-cme'); if (!raw) return; e.preventDefault();
  const d = JSON.parse(raw); const t = Math.max(0, timeAtX(e.clientX));
  if (d.type === 'media') {
    const m = getMedia(d.id); if (!m) return;
    const g = TRACK_BY_ID[trackId].group;
    const ok = (m.type === 'audio' && g === 'audio') || ((m.type === 'video' || m.type === 'image') && g === 'visual');
    if (!ok) { toast('Loại file này không thả được vào track này', 'info'); return; }
    addMediaToTimeline(m.id, { track: trackId, start: t });
  } else if (d.type === 'asset') {
    if (TRACK_BY_ID[trackId].group !== 'audio') { toast('Âm thanh chỉ thả được vào track Nhạc hoặc Hiệu ứng âm thanh', 'info'); return; }
    const prev = S.playhead; S.playhead = t; addAudioAsset(d.asset, trackId); S.playhead = prev;
  }
}
