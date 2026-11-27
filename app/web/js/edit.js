// Các thao tác chỉnh sửa trên timeline
import { S, mutate, getClip, getMedia, trackClips, select, emit } from './state.js';
import { TRACK_BY_ID, TEXT_DEFAULT, TEXT_TEMPLATES, SUB_STYLE, SUB_Y, ASPECTS } from './plan.js';
import { uid, clone, toast, clamp } from './util.js';

export const EPS = 1e-4;
const IMG_DUR = 5;

export function makeClip(kind, track, o = {}) {
  const base = {
    id: uid('c'), track, kind, mediaId: null, start: 0, dur: 3, in: 0, speed: 1,
    x: 0, y: 0, scale: 100, rot: 0, opacity: 100, fit: 'contain',
    volume: 100, fadeIn: 0, fadeOut: 0, mute: false,
    filter: { id: 'none', amount: 100 }, animIn: { type: 'none', dur: 0.5 }, animOut: { type: 'none', dur: 0.5 }, trans: null,
  };
  return Object.assign(base, o);
}
export function makeTextClip(track, o = {}, style = {}) {
  return makeClip('text', track, { ...clone(TEXT_DEFAULT), ...style, dur: 3, ...o });
}

// ---- tìm chỗ trống gần nhất trên track để đặt đoạn dài dur
export function freeStart(p, trackId, dur, desired, excludeIds = []) {
  const ex = new Set(excludeIds);
  const others = p.clips.filter(c => c.track === trackId && !ex.has(c.id)).sort((a, b) => a.start - b.start);
  const gaps = []; let cur = 0;
  for (const c of others) { if (c.start - cur > EPS) gaps.push([cur, c.start]); cur = Math.max(cur, c.start + c.dur); }
  gaps.push([cur, Infinity]);
  let best = null, bc = Infinity;
  for (const [g0, g1] of gaps) {
    if (g1 - g0 < dur - 1e-3) continue;
    const s = clamp(desired, g0, g1 - dur); const cost = Math.abs(s - desired);
    if (cost < bc) { bc = cost; best = s; }
  }
  return best ?? cur;
}

// ---- chèn vào track chính theo kiểu "đẩy" các đoạn sau sang phải
export function insertRipple(p, clip, desired, excludeIds = []) {
  const ex = new Set([clip.id, ...excludeIds]);
  const others = p.clips.filter(c => c.track === clip.track && !ex.has(c.id)).sort((a, b) => a.start - b.start);
  const overl = others.filter(c => c.start < desired + clip.dur - 1e-3 && c.start + c.dur > desired + 1e-3);
  if (!overl.length) return desired;
  const first = overl[0];
  const center = desired + clip.dur / 2;
  let pos;
  if (center < first.start + first.dur / 2) pos = first.start; else pos = first.start + first.dur;
  const shift = Math.max(0, pos + clip.dur - (others.find(c => c.start >= pos - 1e-3)?.start ?? Infinity));
  if (shift > 0) for (const c of others) if (c.start >= pos - 1e-3) c.start += shift;
  return pos;
}

export function placeClip(p, clip, trackId, desired) {
  clip.track = trackId;
  const overl = p.clips.some(c => c.id !== clip.id && c.track === trackId && c.start < desired + clip.dur - 1e-3 && c.start + c.dur > desired + 1e-3);
  if (!overl) { clip.start = Math.max(0, desired); return; }
  if (trackId === 'main') clip.start = insertRipple(p, clip, Math.max(0, desired));
  else clip.start = freeStart(p, trackId, clip.dur, Math.max(0, desired), [clip.id]);
}

// ---- thêm media vào timeline
export function addMediaToTimeline(mediaId, { track, start, select: sel = true } = {}) {
  const m = getMedia(mediaId); if (!m) return null;
  let clip, autoAspect = false;
  const wasEmpty = !S.project.clips.some(c => c.track === 'main' || c.track === 'overlay');
  mutate(p => {
    if (m.type === 'audio') {
      const tr = track || 'music';
      clip = makeClip('audio', tr, { mediaId, dur: m.duration || 10, volume: tr === 'music' ? 70 : 100 });
    } else if (m.type === 'image') {
      const tr = track || (p.clips.some(c => c.track === 'main') ? 'overlay' : 'main');
      clip = makeClip('image', tr, { mediaId, dur: IMG_DUR, fit: tr === 'main' ? 'contain' : 'contain', scale: tr === 'overlay' ? 60 : 100 });
    } else {
      const tr = track || 'main';
      clip = makeClip('video', tr, { mediaId, dur: m.duration || 5, scale: tr === 'overlay' ? 50 : 100 });
    }
    let desired = start;
    if (desired == null) {
      if (clip.track === 'main') { const arr = trackClips('main', p); desired = arr.length ? arr[arr.length - 1].start + arr[arr.length - 1].dur : 0; }
      else desired = S.playhead;
    }
    placeClip(p, clip, clip.track, desired);
    p.clips.push(clip);
    if (wasEmpty && m.w && m.h && (m.type === 'video' || m.type === 'image')) {
      p.aspect = m.w > m.h * 1.15 ? '16:9' : m.h > m.w * 1.15 ? '9:16' : '1:1';
      autoAspect = true;
    }
  });
  if (autoAspect) toast('Đã chọn khung ' + S.project.aspect + ' theo video đầu tiên (đổi ở trên khung xem trước)', 'info', 4200);
  if (sel && clip) select([clip.id]);
  return clip;
}

export function addTextFromTemplate(tpl, { track = 'text', start } = {}) {
  let clip;
  mutate(p => {
    clip = makeTextClip(track, { text: tpl.text, y: tpl.y ?? 0, x: tpl.x ?? 0 }, tpl.style);
    placeClip(p, clip, track, start ?? S.playhead);
    p.clips.push(clip);
  });
  select([clip.id]); return clip;
}

export function addAudioAsset(asset, track) {
  // asset: {file, name, duration}
  let m = S.project.media.find(x => x.path === asset.file);
  if (!m) {
    m = { id: uid('m'), name: asset.name, type: 'audio', path: asset.file, url: '/files/' + encodeURI(asset.file), duration: asset.duration, w: 0, h: 0, hasAudio: true, builtin: true };
    mutate(p => { p.media.push(m); });
  }
  return addMediaToTimeline(m.id, { track, start: S.playhead });
}

// ---- tách
// trạng thái camera (z, x, y theo %) của clip tại thời điểm t (giây, tính từ đầu clip); nội suy smoothstep như plan.js
function camAt(ks, t) {
  const n = ks.length;
  if (t <= ks[0].t) return { z: ks[0].z, x: ks[0].x, y: ks[0].y };
  if (t >= ks[n - 1].t) return { z: ks[n - 1].z, x: ks[n - 1].x, y: ks[n - 1].y };
  let i = 0; while (i < n - 2 && t >= ks[i + 1].t) i++;
  const a = ks[i], b = ks[i + 1], u = Math.max(0, Math.min(1, (t - a.t) / Math.max(1e-6, b.t - a.t))), s = u * u * (3 - 2 * u);
  return { z: a.z + (b.z - a.z) * s, x: a.x + (b.x - a.x) * s, y: a.y + (b.y - a.y) * s };
}

export function splitClips(t, ids) {
  const p0 = S.project;
  let targets = (ids && ids.length ? ids.map(getClip) : p0.clips.filter(c => c.start < t - 0.04 && c.start + c.dur > t + 0.04)).filter(Boolean);
  targets = targets.filter(c => c.start + 0.04 < t && c.start + c.dur - 0.04 > t && !S.project.tracksMeta[c.track]?.lock);
  if (!targets.length) { toast('Đặt kim phát vào giữa một đoạn để tách', 'info'); return []; }
  const created = [];
  mutate(p => {
    for (const c0 of targets) {
      const c = p.clips.find(x => x.id === c0.id);
      const b = clone(c); b.id = uid('c');
      const d1 = t - c.start;
      b.start = t; b.dur = c.dur - d1; c.dur = d1;
      if (c.kind === 'video' || c.kind === 'audio') b.in = c.in + d1 * (c.speed || 1);
      b.trans = null; b.animIn = { type: 'none', dur: 0.5 }; c.animOut = { type: 'none', dur: 0.5 };
      b.fadeIn = 0; const fo = c.fadeOut; c.fadeOut = 0; b.fadeOut = fo;
      if (c.cam && c.cam.length) { // chia khoá camera theo điểm tách
        const st = camAt(c.cam, d1), ks = c.cam;
        c.cam = [...ks.filter(k => k.t < d1 - 1e-6), { ...st, t: d1 }];
        b.cam = [{ ...st, t: 0 }, ...ks.filter(k => k.t > d1 + 1e-6).map(k => ({ ...k, t: k.t - d1 }))];
      }
      p.clips.push(b); created.push(b.id);
    }
  });
  select(created.length ? [...S.selection.filter(id => !targets.some(t => t.id === id)), ...created] : S.selection);
  return created;
}

// ---- xoá (tự dồn khoảng trống trên cùng track)
export function deleteClips(ids, ripple = true) {
  const set = new Set(ids); if (!set.size) return;
  mutate(p => {
    const byTrack = {};
    for (const c of p.clips) if (set.has(c.id)) { if (p.tracksMeta[c.track]?.lock) { set.delete(c.id); continue; } (byTrack[c.track] ||= []).push(c); }
    for (const [tr, arr] of Object.entries(byTrack)) {
      arr.sort((a, b) => b.start - a.start);
      for (const r of arr) {
        if (!ripple) continue;
        for (const c of p.clips) if (c.track === tr && !set.has(c.id) && c.start >= r.start + r.dur - 1e-3) c.start = Math.max(0, c.start - r.dur);
      }
    }
    p.clips = p.clips.filter(c => !set.has(c.id));
  });
  select([]);
}

export function duplicateClips(ids) {
  const created = [];
  mutate(p => {
    for (const id of ids) {
      const c = p.clips.find(x => x.id === id); if (!c) continue;
      const d = clone(c); d.id = uid('c'); d.trans = null;
      placeClip(p, d, c.track, c.start + c.dur);
      p.clips.push(d); created.push(d.id);
    }
  });
  if (created.length) select(created);
  return created;
}

// ---- tốc độ: giữ nguyên đoạn nguồn, đổi độ dài; đẩy các đoạn sau nếu chồng
export function setSpeed(ids, speed) {
  speed = clamp(speed, 0.25, 4);
  mutate(p => {
    for (const id of ids) {
      const c = p.clips.find(x => x.id === id); if (!c || (c.kind !== 'video' && c.kind !== 'audio')) continue;
      const oldEnd = c.start + c.dur;
      const src = c.dur * (c.speed || 1);
      c.speed = speed; c.dur = src / speed;
      const delta = c.start + c.dur - oldEnd;
      if (delta !== 0) for (const o of p.clips) if (o.id !== c.id && o.track === c.track && o.start >= oldEnd - 1e-3) o.start = Math.max(0, o.start + delta);
    }
  }, 'speed');
}

// ---- thuộc tính hàng loạt
export function patchClips(ids, patch, key) {
  mutate(p => {
    for (const id of ids) {
      const c = p.clips.find(x => x.id === id); if (!c) continue;
      const pt = typeof patch === 'function' ? patch(c) : patch;
      for (const [k, v] of Object.entries(pt || {})) {
        if (v && typeof v === 'object' && !Array.isArray(v) && c[k] && typeof c[k] === 'object') c[k] = { ...c[k], ...v }; else c[k] = v;
      }
    }
  }, key);
}

// ---- khoảng trống để gom (xoá khoảng hở trên 1 track)
export function closeGaps(trackId) {
  mutate(p => {
    let cur = 0;
    for (const c of trackClips(trackId, p)) { c.start = cur; cur += c.dur; }
  });
}

export function applyTransition(clipId, type, dur = 0.6) {
  const c = getClip(clipId); if (!c) return;
  mutate(p => { const x = p.clips.find(k => k.id === clipId); x.trans = type === 'none' ? null : { type, dur }; });
}
