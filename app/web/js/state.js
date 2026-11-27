// Kho trạng thái trung tâm: dự án, lựa chọn, kim phát, lịch sử hoàn tác, lưu/mở
import { clone, api, toast, uid, sleep } from './util.js';
import { TRACKS } from './plan.js';

export const S = {
  project: null, selection: [], playhead: 0, playing: false, dirty: false, lastSaved: null,
  undo: [], redo: [], tx: null, duration: 0, ui: { zoomRatio: 1 },
};
const L = {};
export const on = (e, f) => { (L[e] ||= []).push(f); return () => { L[e] = L[e].filter(x => x !== f); }; };
export const emit = (e, d) => { (L[e] || []).slice().forEach(f => { try { f(d); } catch (err) { console.error('[' + e + ']', err); } }); };

export function blankProject(name = 'Dự án mới') {
  return {
    app: 'co-may-edit-thuy-le', version: 1, name, aspect: '9:16', fps: 30,
    media: [], clips: [],
    tracksMeta: Object.fromEntries(TRACKS.map(t => [t.id, { mute: false, hide: false, lock: false }])),
    settings: { duck: { on: false, db: -14, ramp: 0.3 }, snap: true },
    view: { zoom: 80, scroll: 0, playhead: 0 },
  };
}

export function normalize(p) {
  const b = blankProject(p.name);
  const o = { ...b, ...p };
  o.tracksMeta = { ...b.tracksMeta, ...(p.tracksMeta || {}) };
  o.settings = { ...b.settings, ...(p.settings || {}), duck: { ...b.settings.duck, ...((p.settings || {}).duck || {}) } };
  o.view = { ...b.view, ...(p.view || {}) };
  o.media = (p.media || []).map(m => ({ ...m }));
  o.clips = (p.clips || []).map(c => ({ speed: 1, in: 0, x: 0, y: 0, scale: 100, rot: 0, opacity: 100, volume: 100, fadeIn: 0, fadeOut: 0, ...c }));
  return o;
}

const ser = () => JSON.stringify({ ...S.project, view: undefined });

export function setProject(p, { keepSaved = false } = {}) {
  S.project = normalize(p); S.undo = []; S.redo = []; S.selection = [];
  S.playhead = S.project.view.playhead || 0; S.dirty = false; if (!keepSaved) S.lastSaved = null;
  recalcDuration(); emit('project', { reset: true }); emit('select'); emit('time'); emit('meta');
}

export function recalcDuration() {
  let vis = 0, all = 0;
  for (const c of S.project.clips) {
    const e = c.start + c.dur; all = Math.max(all, e);
    if (c.track === 'main' || c.track === 'overlay' || c.track === 'text' || c.track === 'text2' || c.track === 'text3' || c.track === 'text4' || c.track === 'text5' || c.track === 'sub') vis = Math.max(vis, e);
  }
  S.duration = vis > 0 ? vis : all;
}

let lastKey = null, lastT = 0;
export function mutate(fn, key = null) {
  const snap = ser(); const now = performance.now();
  fn(S.project);
  if (ser() === snap) return false;
  if (!(key && key === lastKey && now - lastT < 1200)) { S.undo.push(snap); if (S.undo.length > 150) S.undo.shift(); S.redo.length = 0; }
  lastKey = key; lastT = now; afterChange(); return true;
}
function afterChange() { S.dirty = true; recalcDuration(); S.selection = S.selection.filter(id => S.project.clips.some(c => c.id === id)); emit('project'); emit('meta'); }

// giao dịch (kéo thả liên tục): begin → live... → commit
export function begin() { S.tx = ser(); }
export function live(fn) { fn(S.project); S.dirty = true; recalcDuration(); emit('project', { live: true }); }
export function commit() {
  if (S.tx == null) return;
  if (S.tx !== ser()) { S.undo.push(S.tx); if (S.undo.length > 150) S.undo.shift(); S.redo.length = 0; afterChange(); }
  S.tx = null; lastKey = null;
}
export function cancelTx() { if (S.tx != null) { restore(S.tx); S.tx = null; } }

function restore(snap) {
  const view = S.project.view; const p = JSON.parse(snap); p.view = view; S.project = normalize(p); afterChange();
}
export function undo() { if (!S.undo.length) return; S.redo.push(ser()); restore(S.undo.pop()); lastKey = null; }
export function redo() { if (!S.redo.length) return; S.undo.push(ser()); restore(S.redo.pop()); lastKey = null; }

export function setPlayhead(t, { silent = false } = {}) {
  S.playhead = Math.max(0, t); S.project.view.playhead = S.playhead; if (!silent) emit('time');
}
export function select(ids, additive = false) {
  ids = Array.isArray(ids) ? ids : ids ? [ids] : [];
  if (additive) { const s = new Set(S.selection); for (const i of ids) s.has(i) ? s.delete(i) : s.add(i); S.selection = [...s]; } else S.selection = ids;
  emit('select');
}
export const getClip = (id) => S.project.clips.find(c => c.id === id);
export const getMedia = (id) => S.project.media.find(m => m.id === id);
export const selectedClips = () => S.selection.map(getClip).filter(Boolean);
export const trackClips = (tid, p = S.project) => p.clips.filter(c => c.track === tid).sort((a, b) => a.start - b.start);
export function markDirty() { S.dirty = true; emit('meta'); }

// ---------------------------------------------------------------- lưu / mở
export function serializeForSave() {
  const p = clone(S.project);
  p.media = p.media.map(m => { const { url, previewUrl, proxyReady, proxyJob, missing, ...rest } = m; return rest; });
  p._duration = S.duration; p._savedAt = new Date().toISOString();
  p.view = { ...p.view, playhead: S.playhead };
  return p;
}
export async function saveProject({ auto = false } = {}) {
  const data = serializeForSave();
  const r = await api('/api/project', { name: S.project.name, data, auto });
  S.dirty = false; S.lastSaved = new Date(); emit('meta');
  return r;
}
export async function refreshMedia(m) {
  try {
    const info = await api('/api/probe', { path: m.path });
    Object.assign(m, { url: info.url, previewUrl: info.previewUrl, proxyReady: info.proxyReady, proxyJob: info.proxyJob, missing: false });
    if (!m.duration) m.duration = info.duration;
    if (!m.w && info.w) { m.w = info.w; m.h = info.h; }
    watchProxy(m);
  } catch (e) { m.missing = true; m.url = '/files/' + encodeURI(m.path); }
}
export function watchProxy(m) {
  if (!m.proxyJob || m.proxyReady) return;
  toast('Đang tạo bản xem trước cho "' + m.name + '" (định dạng trình duyệt không phát trực tiếp)…', 'info', 5000);
  (async () => {
    for (let i = 0; i < 2000; i++) {
      await sleep(1500);
      try {
        const j = await api('/api/job/' + m.proxyJob);
        if (j.state === 'done') { m.proxyReady = true; emit('project', { media: true }); toast('Bản xem trước "' + m.name + '" đã sẵn sàng', 'ok'); return; }
        if (j.state === 'error') { toast('Không tạo được bản xem trước: ' + j.error, 'error'); return; }
      } catch { return; }
    }
  })();
}
export function registerMedia(info) {
  const m = { id: uid('m'), name: info.name, type: info.type, path: info.path, url: info.url, previewUrl: info.previewUrl, proxyReady: info.proxyReady, proxyJob: info.proxyJob, duration: info.duration, w: info.w, h: info.h, hasAudio: info.hasAudio, fps: info.fps, codec: info.codec };
  mutate(p => { p.media.push(m); });
  watchProxy(m);
  return m;
}
export async function openProject(name) {
  const p = await api('/api/project?name=' + encodeURIComponent(name));
  await openProjectData(p);
}
export async function openProjectData(p) {
  const np = normalize(p);
  await Promise.all(np.media.map(refreshMedia));
  S.project = np; setProject(np, { keepSaved: false });
  S.lastSaved = new Date(); emit('meta');
  const miss = np.media.filter(m => m.missing);
  if (miss.length) toast('Thiếu file: ' + miss.map(m => m.name).join(', '), 'error', 6000);
}
export function startAutosave(ms = 30000) {
  setInterval(async () => {
    if (!S.project || !S.dirty) return;
    try { await saveProject({ auto: true }); emit('autosaved'); } catch (e) { console.warn('autosave', e); }
  }, ms);
}
