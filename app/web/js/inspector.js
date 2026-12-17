// Bảng thuộc tính bên phải
import { S, on, emit, selectedClips, getMedia, mutate, select } from './state.js';
import { patchClips, setSpeed, splitClips, deleteClips, duplicateClips, applyTransition } from './edit.js';
import { dims, ASPECTS, FILTERS, ANIMS_IN, ANIMS_OUT, TRANSITIONS, TRACK_BY_ID, prevAdjacent, SUB_STYLE, TEXT_DEFAULT } from './plan.js';
import { FONT_TABLE } from './textlayout.js';
import { $, el, clamp, icon, toast, fmtTime } from './util.js';
import * as Player from './player.js';

let root; let controls = []; let curSig = '';

export function initInspector() {
  root = $('#inspector-body');
  on('select', () => build());
  on('project', (d) => { if (d && d.reset) build(); else sync(); });
  build();
}

const WEIGHTS = { 100: 'Rất mỏng', 200: 'Siêu mỏng', 300: 'Mỏng', 400: 'Thường', 500: 'Vừa', 600: 'Hơi đậm', 700: 'Đậm', 800: 'Rất đậm', 900: 'Đen' };

// ---- các ô điều khiển
function reg(c) { controls.push(c); return c.el; }
function row(label, ...kids) { return el('div', { class: 'f-row' }, label ? el('label', {}, label) : null, ...kids); }
function section(title, ...kids) { return el('details', { class: 'sec', open: true }, el('summary', {}, title), el('div', { class: 'sec-body' }, ...kids)); }

function num(label, { get, set, min, max, step = 1, unit = '', digits = 0, key }) {
  const range = el('input', { type: 'range', min, max, step });
  const box = el('input', { type: 'number', min, max, step, class: 'num' });
  const u = el('span', { class: 'unit' }, unit);
  const apply = (v) => { if (isNaN(v)) return; v = clamp(v, min, max); set(v, key); };
  range.addEventListener('input', () => apply(+range.value));
  box.addEventListener('change', () => apply(+box.value));
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter') box.blur(); e.stopPropagation(); });
  const upd = (c) => { const v = get(c); if (document.activeElement !== box) box.value = +(+v).toFixed(digits); range.value = v; };
  reg({ upd, el: null });
  return row(label, el('div', { class: 'f-ctl' }, range, box, u));
}
function toggle(label, { get, set }) {
  const cb = el('input', { type: 'checkbox' });
  cb.addEventListener('change', () => set(cb.checked));
  reg({ upd: (c) => { cb.checked = !!get(c); }, el: null });
  return el('label', { class: 'f-check' }, cb, el('span', {}, label));
}
function select_(label, options, { get, set }) {
  const s = el('select', {}, options.map(o => el('option', { value: o.id ?? o.value }, o.name ?? o.label)));
  s.addEventListener('change', () => set(s.value));
  s.addEventListener('keydown', (e) => e.stopPropagation());
  reg({ upd: (c) => { s.value = get(c); }, el: s });
  return row(label, el('div', { class: 'f-ctl' }, s));
}
function color(label, { get, set }) {
  const i = el('input', { type: 'color' }); const hex = el('span', { class: 'hex' });
  i.addEventListener('input', () => { hex.textContent = i.value.toUpperCase(); set(i.value); });
  reg({ upd: (c) => { const v = (get(c) || '#000000').slice(0, 7); i.value = v; hex.textContent = v.toUpperCase(); }, el: null });
  return row(label, el('div', { class: 'f-ctl' }, i, hex));
}

const ids = () => S.selection.slice();
const P = (patch, key) => patchClips(ids(), patch, key);
const prim = () => selectedClips()[0];

function build() {
  if (!S.project) return;
  controls = []; root.innerHTML = '';
  const cs = selectedClips();
  if (!cs.length) { root.append(projectPanel()); curSig = ''; return; }
  const c = cs[0]; const kind = c.kind; const visual = kind === 'video' || kind === 'image' || kind === 'text';
  const m = getMedia(c.mediaId); const tr = TRACK_BY_ID[c.track];
  curSig = cs.map(x => x.id).join(',');
  root.append(el('div', { class: 'insp-head', style: { '--tc': tr.color } },
    el('span', { class: 'dot' }),
    el('div', {}, el('div', { class: 'insp-title' }, cs.length > 1 ? `${cs.length} đoạn đã chọn` : (kind === 'text' ? (c.track === 'sub' ? 'Phụ đề' : 'Chữ') : m?.name || 'Đoạn')), el('div', { class: 'insp-sub' }, tr.name + ' · ' + (c.dur).toFixed(2) + 's'))));

  const quick = el('div', { class: 'quick' },
    el('button', { class: 'btn sm', onclick: () => splitClips(S.playhead, ids()) }, icon('scissors', 14), 'Tách'),
    el('button', { class: 'btn sm', onclick: () => duplicateClips(ids()) }, icon('dup', 14), 'Nhân bản'),
    el('button', { class: 'btn sm danger', onclick: () => deleteClips(ids(), true) }, icon('trash', 14), 'Xoá'));
  root.append(quick);

  if (kind === 'text') root.append(textSections(c));
  if (visual) {
    root.append(section('Vị trí · Kích thước · Xoay',
      posQuick(),
      num('Vị trí X', { get: c => c.x, set: (v, k) => P({ x: v }, 'x'), min: -150, max: 150, step: 0.5, unit: '%', digits: 1 }),
      num('Vị trí Y', { get: c => c.y, set: (v) => P({ y: v }, 'y'), min: -150, max: 150, step: 0.5, unit: '%', digits: 1 }),
      num('Kích thước', { get: c => c.scale, set: (v) => P({ scale: v }, 'scale'), min: 5, max: 400, step: 1, unit: '%' }),
      num('Xoay', { get: c => c.rot, set: (v) => P({ rot: v }, 'rot'), min: -180, max: 180, step: 1, unit: '°' }),
      num('Độ mờ', { get: c => c.opacity, set: (v) => P({ opacity: v }, 'op'), min: 0, max: 100, step: 1, unit: '%' }),
      kind !== 'text' ? select_('Khớp khung', [{ id: 'contain', name: 'Vừa khung (có viền đen)' }, { id: 'cover', name: 'Lấp đầy khung (cắt bớt)' }], { get: c => c.fit || 'contain', set: (v) => P({ fit: v }) }) : null,
      el('div', { class: 'f-row' }, el('button', { class: 'btn sm', onclick: () => P({ x: 0, y: 0, scale: 100, rot: 0 }) }, 'Đặt lại vị trí'))));
  }
  if (kind !== 'text' && kind !== 'audio' && c.cam && c.cam.length) {
    const mx = Math.max(...c.cam.map(k => k.z));
    root.append(section('Camera zoom (từ phong cách)',
      el('div', { class: 'f-row' }, el('span', { class: 'muted' }, `${c.cam.length} khoá · zoom tối đa ${Math.round(mx)}% · chuyển mượt`)),
      el('div', { class: 'f-row' },
        el('button', { class: 'btn sm', onclick: () => P({ cam: null }) }, 'Bỏ camera zoom đoạn này'),
        el('button', { class: 'btn sm', onclick: () => P(cc => ({ cam: cc.cam.map(k => ({ ...k, z: 100 + (k.z - 100) * 0.7 })) })) }, 'Giảm zoom 30%'))));
  }
  if (kind === 'video' || kind === 'audio') {
    root.append(section('Tốc độ',
      num('Tốc độ', { get: c => c.speed || 1, set: (v) => setSpeed(ids(), v), min: 0.25, max: 4, step: 0.05, unit: '×', digits: 2 }),
      el('div', { class: 'chips' }, [0.5, 0.75, 1, 1.5, 2, 3].map(v => el('button', { class: 'chip', onclick: () => setSpeed(ids(), v) }, v + '×')))));
    root.append(section('Âm thanh',
      num('Âm lượng', { get: c => c.volume ?? 100, set: (v) => P({ volume: v }, 'vol'), min: 0, max: 200, step: 1, unit: '%' }),
      toggle('Tắt tiếng đoạn này', { get: c => c.mute, set: (v) => P({ mute: v }) }),
      num('Mờ dần vào', { get: c => c.fadeIn || 0, set: (v) => P(cc => ({ fadeIn: Math.min(v, Math.max(0, cc.dur - (cc.fadeOut || 0) - 0.05)) }), 'fi'), min: 0, max: 10, step: 0.1, unit: 's', digits: 1 }),
      num('Mờ dần ra', { get: c => c.fadeOut || 0, set: (v) => P(cc => ({ fadeOut: Math.min(v, Math.max(0, cc.dur - (cc.fadeIn || 0) - 0.05)) }), 'fo'), min: 0, max: 10, step: 0.1, unit: 's', digits: 1 })));
  }
  if (visual) {
    root.append(section('Hiệu ứng vào · ra',
      select_('Hiệu ứng vào', ANIMS_IN, { get: c => c.animIn?.type || 'none', set: (v) => P(cc => ({ animIn: { type: v, dur: cc.animIn?.dur || 0.5 } })) }),
      num('Thời lượng vào', { get: c => c.animIn?.dur ?? 0.5, set: (v) => P(cc => ({ animIn: { type: cc.animIn?.type || 'none', dur: v } }), 'aid'), min: 0.1, max: 3, step: 0.1, unit: 's', digits: 1 }),
      select_('Hiệu ứng ra', ANIMS_OUT, { get: c => c.animOut?.type || 'none', set: (v) => P(cc => ({ animOut: { type: v, dur: cc.animOut?.dur || 0.5 } })) }),
      num('Thời lượng ra', { get: c => c.animOut?.dur ?? 0.5, set: (v) => P(cc => ({ animOut: { type: cc.animOut?.type || 'none', dur: v } }), 'aod'), min: 0.1, max: 3, step: 0.1, unit: 's', digits: 1 })));
  }
  if (kind === 'video' || kind === 'image') {
    root.append(section('Bộ lọc màu',
      select_('Bộ lọc', FILTERS, { get: c => c.filter?.id || 'none', set: (v) => P(cc => ({ filter: { id: v, amount: cc.filter?.amount ?? 100 } })) }),
      num('Cường độ', { get: c => c.filter?.amount ?? 100, set: (v) => P(cc => ({ filter: { id: cc.filter?.id || 'none', amount: v } }), 'fa'), min: 0, max: 100, step: 1, unit: '%' })));
    if (c.track === 'main' || c.track === 'overlay') {
      const hasPrev = !!prevAdjacent(S.project, c);
      const opts = [{ id: 'none', name: 'Không' }, ...TRANSITIONS];
      root.append(section('Chuyển cảnh (vào clip này)',
        hasPrev ? null : el('div', { class: 'hint' }, 'Cần có đoạn khác nằm sát phía trước trên cùng track mới dùng được chuyển cảnh.'),
        select_('Kiểu', opts, { get: c => c.trans?.type || 'none', set: (v) => { const cc = prim(); applyTransition(cc.id, v, cc.trans?.dur || 0.6); } }),
        num('Thời lượng', { get: c => c.trans?.dur ?? 0.6, set: (v) => { const cc = prim(); if (cc && cc.trans) applyTransition(cc.id, cc.trans.type, v); }, min: 0.2, max: 2.5, step: 0.1, unit: 's', digits: 1 })));
    }
  }
  sync();
}

// vị trí nhanh: y tính theo khung dọc 1080×1920 (các mốc của phong cách), tự đổi ra % cho mọi khung
const POS_PRESETS = [['Hook', 325, 'y 325'], ['Trên đầu', 480, 'y 480'], ['Giữa', 960, 'y 960'], ['Đồ hoạ', 1250, 'y 1250'], ['Phụ đề', 1370, 'y 1370']];
function posQuick() {
  const read = el('div', { class: 'pos-read' });
  reg({ upd: (c) => { const { w } = dims(S.project.aspect); read.replaceChildren('Đang ở: ', el('b', {}, `x ${Math.round(c.x / 100 * w)}`), ' · ', el('b', {}, `y ${Math.round((c.y / 100 + 0.5) * 1920)}`), ' (px khung 1080×1920)'); } });
  const btns = el('div', { class: 'pos-quick' }, POS_PRESETS.map(([n, y, hint]) => el('button', { title: `Đặt tâm đoạn ở ${hint}`, onclick: () => P({ x: 0, y: +((y / 1920 - 0.5) * 100).toFixed(2) }) }, n, el('small', {}, hint))));
  return el('div', {}, btns, read);
}

function textSections(c) {
  const fams = Object.keys(FONT_TABLE);
  const ta = el('textarea', { rows: 3, class: 'txt' }); ta.value = c.text || '';
  ta.addEventListener('input', () => P({ text: ta.value }, 'text'));
  ta.addEventListener('keydown', (e) => e.stopPropagation());
  reg({ upd: (cc) => { if (document.activeElement !== ta) ta.value = cc.text || ''; } });
  const fam = select_('Font', fams.map(f => ({ id: f, name: f })), {
    get: c => c.fontFamily || 'Be Vietnam Pro',
    set: (v) => P(cc => { const ent = FONT_TABLE[v]; const ws = Object.keys(ent.normal).map(Number); const w = ws.reduce((a, b) => Math.abs(b - cc.fontWeight) < Math.abs(a - cc.fontWeight) ? b : a); return { fontFamily: v, fontWeight: w }; }),
  });
  const weight = select_('Độ đậm', Object.entries(WEIGHTS).map(([k, v]) => ({ id: k, name: `${v} (${k})` })), { get: c => String(c.fontWeight || 400), set: (v) => P({ fontWeight: +v }) });
  const secs = [
    section('Nội dung chữ', ta, c.track === 'sub' ? el('button', { class: 'btn sm', onclick: () => applyStyleToAllSubs(prim()) }, 'Áp dụng kiểu này cho TẤT CẢ phụ đề') : null),
    section('Font · Màu',
      fam, weight,
      toggle('Chữ nghiêng', { get: c => c.italic, set: (v) => P({ italic: v }) }),
      toggle('VIẾT HOA', { get: c => c.upper, set: (v) => P({ upper: v }) }),
      num('Cỡ chữ', { get: c => c.size, set: (v) => P({ size: v }, 'size'), min: 16, max: 320, step: 1, unit: 'px' }),
      color('Màu chữ', { get: c => c.color, set: (v) => P({ color: v }, 'color') }),
      row('Căn lề', el('div', { class: 'seg' }, ['left', 'center', 'right'].map((a, i) => { const b = el('button', { class: 'segb', 'data-a': a, onclick: () => P({ align: a }) }, ['Trái', 'Giữa', 'Phải'][i]); return b; }))),
      num('Độ rộng khung chữ', { get: c => c.wrapW || 86, set: (v) => P({ wrapW: v }, 'wrap'), min: 20, max: 100, step: 1, unit: '%' }),
      num('Giãn dòng', { get: c => c.lineH || 1.2, set: (v) => P({ lineH: v }, 'lh'), min: 0.8, max: 2, step: 0.05, digits: 2 })),
    section('Viền chữ',
      num('Độ dày viền', { get: c => c.strokeW || 0, set: (v) => P({ strokeW: v }, 'sw'), min: 0, max: 30, step: 1, unit: 'px' }),
      color('Màu viền', { get: c => c.strokeColor, set: (v) => P({ strokeColor: v }, 'sc') })),
    section('Bóng đổ / phát sáng',
      toggle('Bật bóng', { get: c => c.shadowOn, set: (v) => P({ shadowOn: v }) }),
      color('Màu bóng', { get: c => c.shadowColor, set: (v) => P({ shadowColor: v }, 'shc') }),
      num('Độ nhoè', { get: c => c.shadowBlur, set: (v) => P({ shadowBlur: v }, 'shb'), min: 0, max: 60, step: 1, unit: 'px' }),
      num('Lệch ngang', { get: c => c.shadowX, set: (v) => P({ shadowX: v }, 'shx'), min: -40, max: 40, step: 1, unit: 'px' }),
      num('Lệch dọc', { get: c => c.shadowY, set: (v) => P({ shadowY: v }, 'shy'), min: -40, max: 40, step: 1, unit: 'px' })),
    section('Nền chữ',
      toggle('Bật nền', { get: c => c.bgOn, set: (v) => P({ bgOn: v }) }),
      color('Màu nền', { get: c => c.bgColor, set: (v) => P({ bgColor: v }, 'bgc') }),
      num('Độ đậm nền', { get: c => c.bgOpacity, set: (v) => P({ bgOpacity: v }, 'bgo'), min: 0, max: 100, step: 1, unit: '%' }),
      num('Đệm quanh chữ', { get: c => c.bgPad, set: (v) => P({ bgPad: v }, 'bgp'), min: 0, max: 100, step: 1, unit: 'px' }),
      num('Bo góc', { get: c => c.bgRadius, set: (v) => P({ bgRadius: v }, 'bgr'), min: 0, max: 80, step: 1, unit: 'px' })),
  ];
  const frag = document.createDocumentFragment(); secs.forEach(s => frag.append(s));
  reg({ upd: (cc) => { for (const b of root.querySelectorAll('.segb')) b.classList.toggle('on', b.dataset.a === (cc.align || 'center')); } });
  return frag;
}

function applyStyleToAllSubs(src) {
  if (!src) return;
  const keys = ['fontFamily', 'fontWeight', 'italic', 'size', 'color', 'strokeW', 'strokeColor', 'shadowOn', 'shadowColor', 'shadowBlur', 'shadowX', 'shadowY', 'bgOn', 'bgColor', 'bgOpacity', 'bgPad', 'bgRadius', 'align', 'lineH', 'wrapW', 'upper', 'x', 'y', 'scale'];
  const subs = S.project.clips.filter(c => c.track === 'sub' && c.id !== src.id).map(c => c.id);
  patchClips(subs, () => Object.fromEntries(keys.map(k => [k, src[k]])));
  toast(`Đã áp dụng kiểu cho ${subs.length + 1} phụ đề`, 'ok');
}

function sync() {
  const cs = selectedClips();
  if (S.selection.length && !cs.length) return;
  if (cs.length === 0 && curSig !== '') { build(); return; }
  if (cs.length && cs.map(x => x.id).join(',') !== curSig) { build(); return; }
  if (!cs.length) { syncProject(); return; }
  const c = cs[0];
  for (const ct of controls) ct.upd && ct.upd(c);
  const sub = root.querySelector('.insp-sub'); if (sub) sub.textContent = TRACK_BY_ID[c.track].name + ' · ' + c.dur.toFixed(2) + 's';
}

// ---- khi chưa chọn gì: cài đặt dự án
let projUpd = null;
function projectPanel() {
  const p = S.project;
  const name = el('input', { type: 'text', class: 'name', value: p.name }); name.addEventListener('change', () => { mutate(pp => { pp.name = name.value.trim() || 'Dự án mới'; }); });
  name.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') name.blur(); });
  const asp = el('div', { class: 'seg' }, Object.entries(ASPECTS).map(([k, v]) => el('button', { class: 'segb', 'data-asp': k, onclick: () => mutate(pp => { pp.aspect = k; }) }, k)));
  const fps = el('select', {}, [24, 25, 30, 60].map(f => el('option', { value: f }, f + ' khung/giây'))); fps.value = p.fps; fps.addEventListener('change', () => mutate(pp => { pp.fps = +fps.value; }));
  const duck = p.settings.duck;
  const dcb = el('input', { type: 'checkbox' }); dcb.checked = duck.on; dcb.addEventListener('change', () => emit('cmd', dcb.checked ? 'duckOn' : 'duckOff'));
  const db = el('input', { type: 'range', min: -30, max: -3, step: 1, value: duck.db }); const dbv = el('span', { class: 'unit' }, duck.db + ' dB');
  db.addEventListener('input', () => { dbv.textContent = db.value + ' dB'; mutate(pp => { pp.settings.duck.db = +db.value; }, 'duckdb'); });
  projUpd = () => { for (const b of root.querySelectorAll('[data-asp]')) b.classList.toggle('on', b.dataset.asp === S.project.aspect); fps.value = S.project.fps; dcb.checked = S.project.settings.duck.on; if (document.activeElement !== name) name.value = S.project.name; };
  const qsStep = (n, t, s, now, go) => el('div', { class: 'qs-step' + (now ? ' now' : ''), onclick: go }, el('div', { class: 'n' }, String(n)), el('div', {}, el('b', {}, t), el('small', {}, s)));
  const quick = el('div', { class: 'qs-card' }, el('div', { class: 'qs-title' }, 'BẮT ĐẦU NHANH'),
    qsStep(1, 'Nhập video', 'Kéo thả hoặc bấm Nhập file', true, () => document.getElementById('wlFile')?.click()),
    qsStep(2, 'Cắt khoảng lặng', '✦ Phép màu · bỏ ừm, ờ, im lặng'), qsStep(3, 'Tạo phụ đề', 'Chép lời tiếng Việt, sửa tay được'),
    qsStep(4, 'Thêm chữ, nhạc, hiệu ứng', 'Chọn từ thư viện bên trái'), qsStep(5, 'Xuất video MP4', '720p · 1080p · 4K'));
  const wrap = el('div', {}, quick,
    el('div', { class: 'insp-head' }, el('div', {}, el('div', { class: 'insp-title' }, 'Cài đặt dự án'), el('div', { class: 'insp-sub' }, 'Chọn một đoạn trên timeline để chỉnh thuộc tính'))),
    section('Dự án', row('Tên', name), row('Khung hình', asp), row('Tốc độ khung', fps)),
    section('Tự hạ nhạc khi nói', el('label', { class: 'f-check' }, dcb, el('span', {}, 'Bật tự hạ nhạc khi có tiếng nói')), row('Mức hạ', el('div', { class: 'f-ctl' }, db, dbv)),
      el('div', { class: 'hint' }, 'Nhạc ở track "Nhạc" sẽ nhỏ lại khi video chính có tiếng nói, rồi to trở lại lúc im lặng.')),
    section('Phím tắt',
      el('div', { class: 'keys' }, [['Space', 'Phát / dừng'], ['S', 'Tách tại kim phát'], ['Delete', 'Xoá & dồn khoảng trống'], ['Shift+Delete', 'Xoá, giữ chỗ trống'], ['Ctrl/⌘+D', 'Nhân bản'], ['Ctrl/⌘+Z', 'Hoàn tác'], ['Ctrl/⌘+Shift+Z', 'Làm lại'], ['Ctrl/⌘+S', 'Lưu dự án'], ['← →', 'Lùi/tiến 1 khung'], ['Ctrl+cuộn', 'Phóng to/thu nhỏ timeline']].map(([k, v]) => el('div', { class: 'key' }, el('kbd', {}, k), el('span', {}, v))))));
  setTimeout(syncProject, 0);
  return wrap;
}
function syncProject() { projUpd && projUpd(); }
