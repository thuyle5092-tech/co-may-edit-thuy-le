// Logic dùng chung cho xem trước và xuất video: hằng số + biên dịch dự án → "kế hoạch" (plan)
// File này thuần JS (không đụng DOM) nên dùng được cả ở trình duyệt lẫn Node.
export const ASPECTS = {
  '9:16': { w: 1080, h: 1920, name: '9:16 (dọc)' },
  '16:9': { w: 1920, h: 1080, name: '16:9 (ngang)' },
  '1:1': { w: 1080, h: 1080, name: '1:1 (vuông)' },
};
export const GOLD = '#FFC72C';

export const TRACKS = [
  { id: 'main', name: 'Video chính', group: 'visual', color: '#4D9BFF', h: 62 },
  { id: 'overlay', name: 'Lớp phủ', group: 'visual', color: '#B07CFF', h: 48 },
  { id: 'text', name: 'Chữ', group: 'text', color: '#FFC72C', h: 36 },
  { id: 'text2', name: 'Chữ 2', group: 'text', color: '#FFE08A', h: 36 },
  { id: 'text3', name: 'Chữ 3', group: 'text', color: '#FFEFB8', h: 36 },
  { id: 'text4', name: 'Chữ 4', group: 'text', color: '#FFF3CC', h: 36 },
  { id: 'text5', name: 'Chữ 5', group: 'text', color: '#FFF8DD', h: 36 },
  { id: 'sub', name: 'Phụ đề', group: 'text', color: '#FF8A3D', h: 36 },
  { id: 'music', name: 'Nhạc', group: 'audio', color: '#3DDC97', h: 48 },
  { id: 'sfx', name: 'Hiệu ứng âm thanh', group: 'audio', color: '#FF5C93', h: 38 },
];
export const TRACK_BY_ID = Object.fromEntries(TRACKS.map(t => [t.id, t]));
export const TRACK_ORDER = Object.fromEntries(TRACKS.map((t, i) => [t.id, i]));

export const PRESETS = { '720p': 720, '1080p': 1080, '4K': 2160 };

// ---- bộ lọc màu (giống CSS filter: brightness contrast saturate hue-rotate sepia)
export const FILTERS = [
  { id: 'none', name: 'Gốc', p: { b: 1, c: 1, s: 1, h: 0, sep: 0 } },
  { id: 'dienanh', name: 'Điện ảnh', p: { b: 0.96, c: 1.22, s: 1.12, h: -6, sep: 0.12 } },
  { id: 'am', name: 'Ấm áp', p: { b: 1.05, c: 1.05, s: 1.15, h: -10, sep: 0.22 } },
  { id: 'lanh', name: 'Lạnh', p: { b: 1.0, c: 1.06, s: 0.95, h: 18, sep: 0 } },
  { id: 'dentrang', name: 'Đen trắng', p: { b: 1.0, c: 1.12, s: 0, h: 0, sep: 0 } },
  { id: 'codien', name: 'Cổ điển', p: { b: 1.04, c: 0.95, s: 0.8, h: 0, sep: 0.6 } },
  { id: 'rucro', name: 'Rực rỡ', p: { b: 1.03, c: 1.1, s: 1.6, h: 0, sep: 0 } },
  { id: 'phai', name: 'Phai màu', p: { b: 1.08, c: 0.85, s: 0.6, h: 0, sep: 0 } },
  { id: 'tuongphan', name: 'Tương phản', p: { b: 0.98, c: 1.45, s: 1.1, h: 0, sep: 0 } },
  { id: 'hong', name: 'Hồng pastel', p: { b: 1.12, c: 0.9, s: 1.1, h: -28, sep: 0.05 } },
  { id: 'hoanghon', name: 'Hoàng hôn', p: { b: 1.0, c: 1.1, s: 1.3, h: -15, sep: 0.28 } },
  { id: 'matrung', name: 'Xanh mát', p: { b: 1.02, c: 1.05, s: 1.2, h: 38, sep: 0 } },
];
export const FILTER_BY_ID = Object.fromEntries(FILTERS.map(f => [f.id, f]));
const IDENT = { b: 1, c: 1, s: 1, h: 0, sep: 0 };
export function filterParams(f) {
  if (!f || !f.id || f.id === 'none') return null;
  const def = FILTER_BY_ID[f.id]; if (!def) return null;
  const a = Math.max(0, Math.min(1, (f.amount ?? 100) / 100));
  const o = {}; for (const k in IDENT) o[k] = IDENT[k] + (def.p[k] - IDENT[k]) * a;
  return o;
}
export function cssFilter(p) {
  if (!p) return 'none';
  return `brightness(${p.b.toFixed(3)}) contrast(${p.c.toFixed(3)}) saturate(${p.s.toFixed(3)}) hue-rotate(${p.h.toFixed(1)}deg) sepia(${p.sep.toFixed(3)})`;
}

// ---- hiệu ứng vào / ra, chuyển cảnh
export const ANIMS_IN = [
  { id: 'none', name: 'Không' }, { id: 'fade', name: 'Mờ dần hiện' }, { id: 'zoom', name: 'Phóng to vào' }, { id: 'pop', name: 'Bật ra' },
  { id: 'left', name: 'Trượt từ trái' }, { id: 'right', name: 'Trượt từ phải' }, { id: 'up', name: 'Trượt từ dưới lên' }, { id: 'down', name: 'Trượt từ trên xuống' },
  { id: 'drop', name: 'Rơi xuống (nảy)' }, { id: 'rise', name: 'Trồi lên chậm' },
];
export const ANIMS_OUT = [
  { id: 'none', name: 'Không' }, { id: 'fade', name: 'Mờ dần biến mất' }, { id: 'zoom', name: 'Thu nhỏ ra' }, { id: 'pop', name: 'Co lại' },
  { id: 'left', name: 'Trượt sang trái' }, { id: 'right', name: 'Trượt sang phải' }, { id: 'up', name: 'Trượt lên trên' }, { id: 'down', name: 'Trượt xuống dưới' },
];
export const TRANSITIONS = [
  { id: 'dissolve', name: 'Hòa trộn', desc: 'Cảnh sau hiện dần lên trên cảnh trước' },
  { id: 'dip', name: 'Mờ qua đen', desc: 'Tối dần rồi sáng lên cảnh mới' },
  { id: 'pushleft', name: 'Đẩy sang trái', desc: 'Cảnh mới đẩy cảnh cũ ra bên trái' },
  { id: 'pushright', name: 'Đẩy sang phải', desc: 'Cảnh mới đẩy cảnh cũ ra bên phải' },
  { id: 'pushup', name: 'Đẩy lên trên', desc: 'Cảnh mới trồi lên từ dưới' },
  { id: 'pushdown', name: 'Đẩy xuống dưới', desc: 'Cảnh mới rơi xuống từ trên' },
  { id: 'zoom', name: 'Phóng to', desc: 'Cảnh mới phóng to từ ngoài vào' },
];

// ---- chữ: mặc định & 10 mẫu
export const TEXT_DEFAULT = {
  text: 'Nhập chữ ở đây', fontFamily: 'Be Vietnam Pro', fontWeight: 700, italic: false, size: 72, color: '#FFFFFF',
  strokeW: 0, strokeColor: '#000000', shadowOn: false, shadowColor: '#000000', shadowBlur: 8, shadowX: 0, shadowY: 4,
  bgOn: false, bgColor: '#000000', bgOpacity: 80, bgPad: 24, bgRadius: 16, align: 'center', lineH: 1.2, wrapW: 0, upper: false,
};
export const TEXT_TEMPLATES = [
  { id: 'tieude', name: 'Tiêu đề lớn', text: 'TIÊU ĐỀ LỚN', y: -18, style: { size: 120, fontWeight: 900, color: '#FFFFFF', strokeW: 9, strokeColor: '#000000', shadowOn: true, shadowBlur: 10, shadowY: 8, shadowColor: '#00000099' } },
  { id: 'vang', name: 'Vàng nổi bật', text: 'Vàng nổi bật', y: -18, style: { size: 108, fontWeight: 900, color: '#FFC72C', strokeW: 9, strokeColor: '#1A1200', shadowOn: true, shadowBlur: 4, shadowX: 5, shadowY: 7, shadowColor: '#000000CC' } },
  { id: 'hopden', name: 'Hộp đen chữ vàng', text: 'Hộp đen chữ vàng', y: -10, style: { size: 70, fontWeight: 800, color: '#FFC72C', bgOn: true, bgColor: '#0B0B0B', bgOpacity: 88, bgPad: 30, bgRadius: 26 } },
  { id: 'tiktok', name: 'Phụ đề TikTok', text: 'Phụ đề kiểu TikTok', y: 30, style: { size: 62, fontWeight: 800, color: '#FFFFFF', strokeW: 8, strokeColor: '#000000' } },
  { id: 'hopvang', name: 'Hộp vàng chữ đen', text: 'Hộp vàng chữ đen', y: -10, style: { size: 68, fontWeight: 800, color: '#111111', bgOn: true, bgColor: '#FFC72C', bgOpacity: 100, bgPad: 26, bgRadius: 18 } },
  { id: 'neon', name: 'Neon hồng', text: 'NEON HỒNG', y: -14, style: { size: 96, fontWeight: 800, color: '#FFE6F1', strokeW: 0, shadowOn: true, shadowColor: '#FF2E88', shadowBlur: 26, shadowX: 0, shadowY: 0 } },
  { id: 'thanhlich', name: 'Viết thanh lịch', text: 'Thanh lịch & nhẹ nhàng', y: -10, style: { size: 82, fontWeight: 300, italic: true, color: '#FFFFFF', shadowOn: true, shadowBlur: 12, shadowY: 4, shadowColor: '#000000AA' } },
  { id: 'trichdan', name: 'Trích dẫn', text: '“Câu trích dẫn đáng nhớ”', y: 0, style: { size: 62, fontWeight: 600, italic: true, color: '#F7E7C4', bgOn: true, bgColor: '#000000', bgOpacity: 55, bgPad: 34, bgRadius: 14, lineH: 1.3 } },
  { id: 'cam', name: 'Cam bùng nổ', text: 'BÙNG NỔ', y: -16, style: { size: 112, fontWeight: 900, color: '#FF6A2B', strokeW: 9, strokeColor: '#FFFFFF', shadowOn: true, shadowBlur: 2, shadowX: 6, shadowY: 8, shadowColor: '#000000' } },
  { id: 'nhan', name: 'Nhãn xanh', text: 'Tên · Chức danh', y: 34, x: -2, style: { size: 54, fontWeight: 700, color: '#FFFFFF', bgOn: true, bgColor: '#14B8A6', bgOpacity: 100, bgPad: 24, bgRadius: 14, align: 'left' } },
];
export const SUB_STYLE = { size: 58, fontWeight: 800, color: '#FFFFFF', strokeW: 8, strokeColor: '#000000', wrapW: 0, lineH: 1.18 };
export const SUB_Y = 28; // % từ giữa khung (dương = xuống dưới)

// ---- tiện ích
const clamp01 = (v) => Math.max(0, Math.min(1, v));
export function dims(aspect) { return ASPECTS[aspect] || ASPECTS['9:16']; }
export function clipEnd(c) { return c.start + c.dur; }
export function dbToLin(db) { return Math.pow(10, db / 20); }

export function projectDuration(p) {
  let vis = 0, all = 0;
  for (const c of p.clips) {
    const e = c.start + c.dur; all = Math.max(all, e);
    if (c.track === 'main' || c.track === 'overlay' || c.track === 'text' || c.track === 'text2' || c.track === 'text3' || c.track === 'text4' || c.track === 'text5' || c.track === 'sub') vis = Math.max(vis, e);
  }
  return vis > 0 ? vis : all;
}

export function evalSeg(sg, t) {
  if (t <= sg.t0) return sg.a; if (t >= sg.t1) return sg.b;
  return sg.a + (sg.b - sg.a) * (t - sg.t0) / Math.max(1e-6, sg.t1 - sg.t0);
}
// Camera zoom/lia mượt (smoothstep) giữa các khoá: cam = [{t (giây timeline), z (hệ số), dx, dy (px thiết kế)}]
export function camEval(cam, t) {
  const n = cam.length;
  if (t <= cam[0].t) return { z: cam[0].z, dx: cam[0].dx, dy: cam[0].dy };
  if (t >= cam[n - 1].t) return { z: cam[n - 1].z, dx: cam[n - 1].dx, dy: cam[n - 1].dy };
  let i = 0; while (i < n - 2 && t >= cam[i + 1].t) i++;
  const a = cam[i], b = cam[i + 1];
  const u = Math.max(0, Math.min(1, (t - a.t) / Math.max(1e-6, b.t - a.t))), s = u * u * (3 - 2 * u);
  return { z: a.z + (b.z - a.z) * s, dx: a.dx + (b.dx - a.dx) * s, dy: a.dy + (b.dy - a.dy) * s };
}
export function evalState(v, t) {
  let alpha = 1, dx = 0, dy = 0, zoom = 1;
  if (v.cam && v.cam.length) { const q = camEval(v.cam, t); zoom = q.z; dx = q.dx; dy = q.dy; }
  const s = v.segs;
  for (const g of s.alpha) alpha *= evalSeg(g, t);
  for (const g of s.dx) dx += evalSeg(g, t);
  for (const g of s.dy) dy += evalSeg(g, t);
  for (const g of s.zoom) zoom *= evalSeg(g, t);
  return { alpha: clamp01(alpha), dx, dy, zoom };
}

function animSegs(type, t0, t1, isIn, W, H, segs, o = {}) {
  const a = isIn ? 0 : 1, b = isIn ? 1 : 0;
  const A = (x) => isIn ? x : x, rev = (v0, v1) => isIn ? [v0, v1] : [v1, v0];
  switch (type) {
    case 'drop': { if (!isIn) { segs.alpha.push({ t0, t1, a, b }); break; } const d = t1 - t0, h = H, dist = o.dist ?? 0.48;  // rơi từ trên xuống rồi nảy nhẹ (dist = quãng rơi, tỉ lệ chiều cao khung)
      segs.dy.push({ t0, t1: t0 + 0.7 * d, a: -dist * h, b: 0 }, { t0: t0 + 0.55 * d, t1: t0 + 0.75 * d, a: 0, b: 0.03 * h }, { t0: t0 + 0.75 * d, t1, a: 0, b: -0.03 * h });
      segs.alpha.push({ t0, t1: t0 + 0.25 * d, a: 0, b: 1 }); break; }
    case 'rise': { if (!isIn) { segs.alpha.push({ t0, t1, a, b }); break; } const d = t1 - t0, h = H;  // trồi từ dưới lên, chậm dần
      segs.dy.push({ t0, t1: t0 + 0.35 * d, a: 0.07 * h, b: 0 }, { t0, t1, a: 0.03 * h, b: 0 });
      segs.alpha.push({ t0, t1: t0 + 0.35 * d, a: 0, b: 1 }); break; }
    case 'fade': segs.alpha.push({ t0, t1, a, b }); break;
    case 'zoom': { const [z0, z1] = rev(0.6, 1); segs.zoom.push({ t0, t1, a: z0, b: z1 }); segs.alpha.push({ t0, t1, a, b }); break; }
    case 'pop': { const [z0, z1] = rev(0.25, 1); segs.zoom.push({ t0, t1, a: z0, b: z1 }); segs.alpha.push({ t0, t1, a, b }); break; }
    case 'left': { const [v0, v1] = rev(-0.5 * W, 0); segs.dx.push({ t0, t1, a: v0, b: v1 }); segs.alpha.push({ t0, t1, a, b }); break; }
    case 'right': { const [v0, v1] = rev(0.5 * W, 0); segs.dx.push({ t0, t1, a: v0, b: v1 }); segs.alpha.push({ t0, t1, a, b }); break; }
    case 'up': { const [v0, v1] = isIn ? [0.3 * H, 0] : [0, -0.3 * H]; segs.dy.push({ t0, t1, a: v0, b: v1 }); segs.alpha.push({ t0, t1, a, b }); break; }
    case 'down': { const [v0, v1] = isIn ? [-0.3 * H, 0] : [0, 0.3 * H]; segs.dy.push({ t0, t1, a: v0, b: v1 }); segs.alpha.push({ t0, t1, a, b }); break; }
  }
}

// ---- tốc độ chuyển cảnh: tìm clip kề trước (cùng track, liền mép)
export function prevAdjacent(p, c) {
  if (c.track !== 'main' && c.track !== 'overlay') return null;
  let best = null;
  for (const o of p.clips) {
    if (o.id === c.id || o.track !== c.track) continue;
    if (Math.abs(o.start + o.dur - c.start) < 0.05) best = o;
  }
  return best;
}

function mediaOf(p, c) { return p.media.find(m => m.id === c.mediaId); }

// ---- biên dịch dự án → kế hoạch hiển thị + âm thanh
export function compilePlan(p, opts = {}) {
  const { w: W, h: H } = dims(p.aspect);
  const layoutText = opts.layoutText;
  const T = p.tracksMeta || {};
  const mById = new Map(p.media.map(m => [m.id, m]));
  const duration = projectDuration(p);
  const vclips = p.clips.filter(c => (c.kind === 'video' || c.kind === 'image' || c.kind === 'text')).sort((a, b) => TRACK_ORDER[a.track] - TRACK_ORDER[b.track] || a.start - b.start);

  // 1) chuyển cảnh: tính phần mở rộng (handle) cho clip trước/sau
  const ext = new Map(); // id -> {pre, post}
  const extra = new Map(); // id -> danh sách segs bổ sung
  const getExt = (id) => { if (!ext.has(id)) ext.set(id, { pre: 0, post: 0 }); return ext.get(id); };
  const addSeg = (id, kind, sg) => { if (!extra.has(id)) extra.set(id, { alpha: [], dx: [], dy: [], zoom: [] }); extra.get(id)[kind].push(sg); };
  for (const c of vclips) {
    if (!c.trans || !c.trans.type || c.trans.type === 'none' || c.kind === 'text') continue;
    const pv = prevAdjacent(p, c); if (!pv || pv.kind === 'text') continue;
    const Tj = c.start; const d = Math.max(0.1, Math.min(c.trans.dur || 0.6, pv.dur * 0.9, c.dur * 0.9));
    const type = c.trans.type;
    if (type === 'dip') {
      addSeg(pv.id, 'alpha', { t0: Tj - d / 2, t1: Tj, a: 1, b: 0 });
      addSeg(c.id, 'alpha', { t0: Tj, t1: Tj + d / 2, a: 0, b: 1 });
      continue;
    }
    const pm = mById.get(pv.mediaId), cm = mById.get(c.mediaId);
    const preAvail = c.kind === 'image' ? 1e9 : c.in / c.speed;
    const postAvail = pv.kind === 'image' ? 1e9 : Math.max(0, ((pm?.duration || 0) - (pv.in + pv.dur * pv.speed)) / pv.speed - 0.05);
    const hw = Math.min(d / 2, preAvail, postAvail);
    if (hw < 0.04) { // không đủ "tay" để chồng cảnh: chỉ mờ vào ở đầu clip sau
      addSeg(c.id, 'alpha', { t0: Tj, t1: Tj + d / 2, a: 0, b: 1 });
      continue;
    }
    getExt(c.id).pre = hw; getExt(pv.id).post = hw;
    const t0 = Tj - hw, t1 = Tj + hw;
    switch (type) {
      case 'dissolve': addSeg(c.id, 'alpha', { t0, t1, a: 0, b: 1 }); break;
      case 'pushleft': addSeg(pv.id, 'dx', { t0, t1, a: 0, b: -W }); addSeg(c.id, 'dx', { t0, t1, a: W, b: 0 }); break;
      case 'pushright': addSeg(pv.id, 'dx', { t0, t1, a: 0, b: W }); addSeg(c.id, 'dx', { t0, t1, a: -W, b: 0 }); break;
      case 'pushup': addSeg(pv.id, 'dy', { t0, t1, a: 0, b: -H }); addSeg(c.id, 'dy', { t0, t1, a: H, b: 0 }); break;
      case 'pushdown': addSeg(pv.id, 'dy', { t0, t1, a: 0, b: H }); addSeg(c.id, 'dy', { t0, t1, a: -H, b: 0 }); break;
      case 'zoom': addSeg(c.id, 'zoom', { t0, t1, a: 1.5, b: 1 }); addSeg(c.id, 'alpha', { t0, t1, a: 0, b: 1 }); break;
    }
  }

  // 2) danh sách hình ảnh
  const visuals = [];
  for (const c of vclips) {
    if (T[c.track]?.hide) continue;
    const e = ext.get(c.id) || { pre: 0, post: 0 };
    const segs = { alpha: [], dx: [], dy: [], zoom: [] };
    const ai = c.animIn, ao = c.animOut;
    const cs = c.start, ce = c.start + c.dur;
    if (ai && ai.type && ai.type !== 'none') animSegs(ai.type, cs, cs + Math.min(ai.dur || 0.5, c.dur * 0.5), true, W, H, segs, ai);
    if (ao && ao.type && ao.type !== 'none') animSegs(ao.type, ce - Math.min(ao.dur || 0.5, c.dur * 0.5), ce, false, W, H, segs);
    const ex = extra.get(c.id); if (ex) for (const k of ['alpha', 'dx', 'dy', 'zoom']) segs[k].push(...ex[k]);
    const v = {
      id: c.id, kind: c.kind, clip: c, mediaId: c.mediaId, speed: c.speed || 1,
      vStart: cs - e.pre, vEnd: ce + e.post,
      srcStart: Math.max(0, c.in - e.pre * (c.speed || 1)), srcDur: c.dur * (c.speed || 1) + (e.pre + e.post) * (c.speed || 1),
      px: (c.x || 0) / 100 * W, py: (c.y || 0) / 100 * H, scale: (c.scale ?? 100) / 100, rot: c.rot || 0, opacity: (c.opacity ?? 100) / 100,
      segs, filter: null,
      cam: (c.cam && c.cam.length && c.kind !== 'text') ? c.cam.map(k => ({ t: cs + (k.t || 0), z: (k.z ?? 100) / 100, dx: (k.x || 0) / 100 * W, dy: (k.y || 0) / 100 * H })) : null,
    };
    if (c.kind === 'text') {
      if (!layoutText) continue;
      v.text = layoutText(c, W, H); v.baseW = v.text.w; v.baseH = v.text.h;
    } else {
      const m = mById.get(c.mediaId); if (!m) continue;
      v.path = m.path; v.url = (m.previewUrl && m.proxyReady) ? m.previewUrl : m.url; v.mediaDuration = m.duration;
      const mw = m.w || W, mh = m.h || H;
      const k = c.fit === 'cover' ? Math.max(W / mw, H / mh) : Math.min(W / mw, H / mh);
      v.baseW = mw * k; v.baseH = mh * k;
      v.filter = filterParams(c.filter);
      if (c.kind === 'video') {
        const lim = (m.duration || 1e9) - v.srcStart; if (v.srcDur > lim) v.srcDur = Math.max(0.05, lim);
      }
    }
    visuals.push(v);
  }

  // 3) âm thanh
  const audios = [];
  for (const c of p.clips) {
    if (T[c.track]?.mute) continue;
    const m = mById.get(c.mediaId);
    if (!(c.kind === 'audio' || (c.kind === 'video' && m?.hasAudio)) || !m) continue;
    if (c.mute) continue;
    const bus = c.track === 'music' ? 'music' : c.track === 'sfx' ? 'sfx' : 'main';
    let srcDur = c.dur * (c.speed || 1); const lim = (m.duration || 1e9) - c.in; if (srcDur > lim) srcDur = Math.max(0.05, lim);
    audios.push({
      id: c.id, path: m.path, url: (m.previewUrl && m.proxyReady) ? m.previewUrl : m.url, kind: c.kind, srcStart: c.in, srcDur, speed: c.speed || 1, start: c.start, end: c.start + c.dur,
      vol: (c.volume ?? 100) / 100, fadeIn: c.fadeIn || 0, fadeOut: c.fadeOut || 0, bus,
    });
  }

  // 4) hạ nhạc khi nói
  const d = p.settings?.duck || {};
  const duck = { on: !!d.on, gain: dbToLin(d.db ?? -14), ramp: d.ramp ?? 0.3, ranges: d.on ? speechRanges(p) : [] };
  return { W, H, duration, visuals, audios, duck };
}

export function speechRanges(p) {
  const T = p.tracksMeta || {}; const out = [];
  const mById = new Map(p.media.map(m => [m.id, m]));
  for (const c of p.clips) {
    if (c.kind !== 'video' || (c.track !== 'main' && c.track !== 'overlay') || c.mute || T[c.track]?.mute) continue;
    const m = mById.get(c.mediaId); if (!m || !m.speech) continue;
    const sp = c.speed || 1, i0 = c.in, i1 = c.in + c.dur * sp;
    for (const [s, e] of m.speech) {
      const a = Math.max(s, i0), b = Math.min(e, i1); if (b - a < 0.05) continue;
      out.push([c.start + (a - i0) / sp, c.start + (b - i0) / sp]);
    }
  }
  out.sort((x, y) => x[0] - y[0]);
  const merged = [];
  for (const r of out) { const l = merged[merged.length - 1]; if (l && r[0] - l[1] < 0.3) l[1] = Math.max(l[1], r[1]); else merged.push([r[0], r[1]]); }
  return merged;
}

export function duckGainAt(t, duck) {
  if (!duck || !duck.on || !duck.ranges.length) return 1;
  let g = 1; const ramp = Math.max(duck.ramp, 0.02);
  for (const [a, b] of duck.ranges) {
    if (t < a - ramp) break;
    if (t > b + ramp) continue;
    const k = Math.min(clamp01((t - (a - ramp)) / ramp), clamp01(((b + ramp) - t) / ramp));
    g = Math.min(g, 1 - (1 - duck.gain) * k);
  }
  return g;
}
export function fadeGain(a, t) {
  const rel = t - a.start, dur = a.end - a.start;
  const gi = a.fadeIn > 0 ? clamp01(rel / a.fadeIn) : 1;
  const go = a.fadeOut > 0 ? clamp01((dur - rel) / a.fadeOut) : 1;
  return gi * go;
}

// ---- kế hoạch gửi cho máy chủ xuất (không chứa tham chiếu DOM)
export function buildExportPlan(p, preset, opts) {
  const plan = compilePlan(p, opts);
  const short = PRESETS[preset] || 1080;
  const k = short / Math.min(plan.W, plan.H);
  const even = (v) => Math.max(2, Math.round(v / 2) * 2);
  return {
    name: p.name, preset, W: plan.W, H: plan.H, outW: even(plan.W * k), outH: even(plan.H * k), fps: p.fps || 30,
    duration: Math.max(0.1, plan.duration),
    visuals: plan.visuals.map(v => ({
      id: v.id, kind: v.kind, path: v.path, srcStart: v.srcStart, srcDur: v.srcDur, speed: v.speed, vStart: v.vStart, vEnd: v.vEnd,
      baseW: v.baseW, baseH: v.baseH, px: v.px, py: v.py, scale: v.scale, rot: v.rot, opacity: v.opacity, filter: v.filter, segs: v.segs, text: v.text, cam: v.cam,
    })),
    audios: plan.audios.map(a => ({ path: a.path, srcStart: a.srcStart, srcDur: a.srcDur, speed: a.speed, start: a.start, vol: a.vol, fadeIn: a.fadeIn, fadeOut: a.fadeOut, bus: a.bus })),
    duck: plan.duck,
  };
}
