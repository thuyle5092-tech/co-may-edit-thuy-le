// Thư viện bên trái: Nhập file, Chữ, Phụ đề, Nhạc, Hiệu ứng âm thanh, Chuyển cảnh, Bộ lọc màu
import { S, on, emit, mutate, select, getMedia, selectedClips, trackClips, registerMedia } from './state.js';
import { TEXT_TEMPLATES, TEXT_DEFAULT, TRANSITIONS, FILTERS, filterParams, cssFilter, prevAdjacent } from './plan.js';
import { addMediaToTimeline, addTextFromTemplate, addAudioAsset, patchClips, applyTransition, deleteClips } from './edit.js';
import { layoutText, drawTextLayout } from './textlayout.js';
import { $, el, api, toast, icon, fmtDur, fmtSize, fmtTime, clamp, confirmBox } from './util.js';
import * as Player from './player.js';
import { getThumb } from './timeline.js';

const TABS = [
  { id: 'nhap', name: 'Nhập file', ico: '⬇', title: 'Nhập file: video, ảnh, nhạc' },
  { id: 'chu', name: 'Chữ', ico: 'T', title: 'Chữ — 10 mẫu có sẵn' },
  { id: 'phude', name: 'Phụ đề', ico: '▭', title: 'Phụ đề' },
  { id: 'nhac', name: 'Nhạc', ico: '♪', title: 'Nhạc miễn phí bản quyền' },
  { id: 'sfx', name: 'Âm thanh', ico: '◔', title: 'Hiệu ứng âm thanh' },
  { id: 'chuyen', name: 'Chuyển cảnh', ico: '⇄', title: 'Chuyển cảnh' },
  { id: 'loc', name: 'Bộ lọc', ico: '◐', title: 'Bộ lọc màu' },
];
let cur = 'nhap', body, rail, libData = null, inbox = [], uploads = [];
let previewAudio = null, previewId = null;

export function initLibrary() {
  rail = $('#lib-rail'); body = $('#lib-body');
  for (const t of TABS) rail.append(el('button', { class: 'rail-btn', dataset: { tab: t.id }, title: t.title, onclick: () => showTab(t.id) }, el('span', { class: 'ri' }, t.ico), el('span', { class: 'rl' }, t.name)));
  on('project', (d) => { if (cur === 'nhap') { if (d && d.live) return; renderMediaGrid(); renderInbox(); } if (cur === 'phude' && !(d && d.live)) renderSubsList(); });
  on('thumbs', () => { if (cur === 'nhap') renderMediaGrid(); if (cur === 'loc') {} });
  on('select', () => { if (cur === 'phude') markActiveSub(); });
  on('time', () => { if (cur === 'phude') markActiveSub(); });
  on('cmd', (c) => { if (c === 'openTrans') showTab('chuyen'); });
  on('openTrans', () => showTab('chuyen'));
  showTab('nhap');
  const dz = $('#lib-panel');
  dz.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); dz.classList.add('filedrop'); } });
  dz.addEventListener('dragleave', (e) => { if (e.target === dz) dz.classList.remove('filedrop'); });
  dz.addEventListener('drop', (e) => { dz.classList.remove('filedrop'); if (e.dataTransfer.files.length) { e.preventDefault(); showTab('nhap'); importFiles([...e.dataTransfer.files]); } });
}

export function showTab(id) {
  cur = id;
  for (const b of rail.children) b.classList.toggle('on', b.dataset.tab === id);
  { const t = TABS.find(x => x.id === id), lt = document.getElementById('libTitle'); if (lt && t) lt.textContent = 'THƯ VIỆN · ' + t.name.toUpperCase(); }
  body.innerHTML = '';
  ({ nhap: tabImport, chu: tabText, phude: tabSubs, nhac: () => tabAudio('nhac'), sfx: () => tabAudio('sfx'), chuyen: tabTrans, loc: tabFilters })[id]();
}

// ------------------------------------------------------------------ NHẬP FILE
// Khi dự án còn trống: cho thấy cỗ máy có sẵn gì (nhạc, hiệu ứng âm thanh, mẫu chữ, bộ lọc — số đếm thật)
async function renderFreeTiles() {
  if (!freeEl) return;
  if (!libData) { try { libData = await api('/api/library'); } catch { libData = { nhac: [], sfx: [] }; } }
  if (!freeEl || S.project.media.some(m => !m.builtin)) return;
  freeEl.innerHTML = '';
  const tile = (n, label, tab) => el('button', { class: 'free-tile', onclick: () => showTab(tab) }, el('b', {}, String(n)), el('span', {}, label));
  freeEl.append(el('h4', { class: 'sub-h' }, 'Có sẵn, miễn phí bản quyền'), el('div', { class: 'free-grid' },
    tile(libData.nhac.length, 'bài nhạc nền', 'nhac'), tile(libData.sfx.length, 'hiệu ứng âm thanh', 'sfx'),
    tile(TEXT_TEMPLATES.length, 'mẫu chữ', 'chu'), tile(FILTERS.filter(f => f.id !== 'none').length, 'bộ lọc màu', 'loc')));
}
const EXT_OK = /\.(mp4|mov|m4v|mkv|webm|avi|mts|m2ts|mpg|mpeg|3gp|flv|wmv|ts|mp3|wav|m4a|aac|flac|ogg|opus|wma|aiff?|jpe?g|png|webp|bmp|gif)$/i;
let gridEl, inboxEl, upEl, freeEl;
function tabImport() {
  const fi = el('input', { type: 'file', multiple: true, accept: 'video/*,image/*,audio/*,.mkv,.mov,.avi,.mts,.m2ts,.flac,.opus', style: { display: 'none' } });
  fi.addEventListener('change', () => { importFiles([...fi.files]); fi.value = ''; });
  body.append(
    el('button', { class: 'btn big gold', onclick: () => fi.click() }, icon('upload', 18), 'Nhập file (video, ảnh, nhạc)'),
    fi, el('div', { class: 'hint c' }, 'hoặc kéo thả file vào đây'),
    upEl = el('div', { class: 'uploads' }),
    el('h4', { class: 'sub-h' }, 'Thư viện dự án'),
    gridEl = el('div', { class: 'media-grid' }),
    freeEl = el('div', { class: 'free-wrap' }),
    el('h4', { class: 'sub-h' }, 'File có sẵn trong thư mục dự án'),
    inboxEl = el('div', { class: 'inbox' }),
  );
  renderUploads(); renderMediaGrid(); loadInbox();
}

async function loadInbox() {
  try { inbox = await api('/api/inbox'); } catch { inbox = []; }
  renderInbox();
}
function renderInbox() {
  if (!inboxEl) return; inboxEl.innerHTML = '';
  const used = new Set(S.project.media.map(m => m.path));
  const list = inbox.filter(f => !used.has(f.path));
  if (!list.length) { inboxEl.append(el('div', { class: 'hint' }, 'Chưa có file nào. Bỏ video vào thư mục "nhap_vao" rồi mở lại tab này.')); return; }
  for (const f of list) {
    inboxEl.append(el('div', { class: 'inbox-row' }, el('span', { class: 'ib-ic' }, f.type === 'video' ? '🎞' : f.type === 'audio' ? '🎵' : '🖼'),
      el('div', { class: 'ib-name', title: f.path }, f.name, el('small', {}, ` ${fmtSize(f.size)} · ${f.folder}`)),
      el('button', { class: 'btn sm', onclick: async (e) => { e.target.disabled = true; try { const info = await api('/api/probe', { path: f.path }); registerMedia(info); toast('Đã thêm ' + f.name, 'ok'); } catch (err) { toast('Lỗi: ' + err.message, 'error'); } renderInbox(); } }, 'Thêm')));
  }
}

function renderUploads() {
  if (!upEl) return; upEl.innerHTML = '';
  for (const u of uploads) upEl.append(el('div', { class: 'up-row' }, el('span', {}, u.name), el('div', { class: 'bar' }, el('i', { style: { width: (u.p * 100) + '%' } })), el('span', { class: 'pc' }, u.err ? 'Lỗi' : Math.round(u.p * 100) + '%')));
}

export async function importFiles(files) {
  files = files.filter(f => EXT_OK.test(f.name));
  if (!files.length) { toast('Không có file hợp lệ (video, ảnh, nhạc)', 'error'); return []; }
  const done = [];
  for (const f of files) {
    const u = { name: f.name, p: 0 }; uploads.push(u); renderUploads();
    try {
      const info = await new Promise((resolve, reject) => {
        const x = new XMLHttpRequest(); x.open('POST', '/api/import'); x.setRequestHeader('X-Filename', encodeURIComponent(f.name));
        x.upload.onprogress = (e) => { if (e.lengthComputable) { u.p = e.loaded / e.total; renderUploads(); } };
        x.onload = () => { try { const r = JSON.parse(x.responseText); x.status < 300 ? resolve(r) : reject(new Error(r.error || x.status)); } catch (e) { reject(e); } };
        x.onerror = () => reject(new Error('Mất kết nối máy chủ'));
        x.send(f);
      });
      u.p = 1; done.push(registerMedia(info));
    } catch (e) { u.err = true; toast(`Không nhập được ${f.name}: ${e.message}`, 'error'); }
    renderUploads();
  }
  setTimeout(() => { uploads = uploads.filter(u => u.err); renderUploads(); }, 1500);
  return done;
}

function renderMediaGrid() {
  if (!gridEl) return; gridEl.innerHTML = ''; if (freeEl) freeEl.innerHTML = '';
  const ms = S.project.media.filter(m => !m.builtin);
  if (!ms.length) { gridEl.append(el('div', { class: 'empty' }, 'Chưa có file nào.', el('br'), 'Bấm "Nhập file" để bắt đầu.')); renderFreeTiles(); return; }
  for (const m of ms) {
    const thumb = el('div', { class: 'mthumb ' + m.type });
    if (m.type === 'image') thumb.style.backgroundImage = `url("${m.url}")`;
    else if (m.type === 'video') {
      const th = getThumb(m);
      if (th && th.state === 'ready') { thumb.style.backgroundImage = `url("${th.url}")`; thumb.style.backgroundSize = `${th.count * 100}% 100%`; thumb.style.backgroundPosition = '0 0'; }
      else thumb.append(el('span', { class: 'spin' }));
    } else thumb.append(el('span', { class: 'big-ic' }, '🎵'));
    const card = el('div', { class: 'mcard', draggable: 'true', title: 'Kéo vào timeline, hoặc bấm dấu + để thêm' },
      thumb,
      el('span', { class: 'mdur' }, m.type === 'image' ? 'Ảnh' : fmtDur(m.duration || 0)),
      el('button', { class: 'madd', title: 'Thêm vào timeline', onclick: (e) => { e.stopPropagation(); addMediaToTimeline(m.id); } }, '+'),
      el('button', { class: 'mdel', title: 'Gỡ khỏi dự án', onclick: (e) => { e.stopPropagation(); removeMedia(m); } }, '✕'),
      el('div', { class: 'mname' }, m.name));
    if (m.missing) card.classList.add('missing');
    card.addEventListener('dblclick', () => addMediaToTimeline(m.id));
    card.addEventListener('dragstart', (e) => { e.dataTransfer.setData('application/x-cme', JSON.stringify({ type: 'media', id: m.id })); e.dataTransfer.effectAllowed = 'copy'; });
    gridEl.append(card);
  }
}
async function removeMedia(m) {
  const used = S.project.clips.some(c => c.mediaId === m.id);
  if (used && !(await confirmBox(`"${m.name}" đang được dùng trên timeline. Gỡ cả các đoạn đó?`, { ok: 'Gỡ' }))) return;
  mutate(p => { p.clips = p.clips.filter(c => c.mediaId !== m.id); p.media = p.media.filter(x => x.id !== m.id); });
}

// ------------------------------------------------------------------ CHỮ
function tabText() {
  body.append(el('div', { class: 'hint' }, '10 mẫu chữ có sẵn — bấm để thêm vào track Chữ tại kim phát, rồi chỉnh ở bảng bên phải.'));
  const grid = el('div', { class: 'tpl-grid' });
  for (const t of TEXT_TEMPLATES) {
    const cv = el('canvas', { width: 280, height: 120 });
    const card = el('button', { class: 'tpl', title: 'Thêm "' + t.name + '"', onclick: () => addTextFromTemplate(t) }, cv, el('span', {}, t.name));
    grid.append(card);
    drawTplPreview(cv, t);
  }
  body.append(grid, el('button', { class: 'btn', style: { marginTop: '10px', width: '100%' }, onclick: () => addTextFromTemplate({ text: 'Nhập chữ ở đây', y: 0, style: {} }) }, icon('plus', 14), 'Thêm chữ trống'));
}
function drawTplPreview(cv, t) {
  const g = cv.getContext('2d'); g.clearRect(0, 0, cv.width, cv.height);
  const grd = g.createLinearGradient(0, 0, cv.width, cv.height); grd.addColorStop(0, '#2a2a33'); grd.addColorStop(1, '#14141a'); g.fillStyle = grd; g.fillRect(0, 0, cv.width, cv.height);
  const L = layoutText({ ...TEXT_DEFAULT, ...t.style, text: t.text }, 1080, 1920);
  const s = Math.min((cv.width - 20) / L.w, (cv.height - 12) / L.h, 0.62);
  g.save(); g.translate((cv.width - L.w * s) / 2, (cv.height - L.h * s) / 2); g.scale(s, s); drawTextLayout(g, L); g.restore();
}

// ------------------------------------------------------------------ PHỤ ĐỀ
let subsList;
function tabSubs() {
  body.append(
    el('button', { class: 'btn big gold', onclick: () => emit('cmd', 'subs') }, icon('mic', 18), 'Tạo phụ đề tự động (Whisper)'),
    el('div', { class: 'hint' }, 'Chép lời tiếng Việt từ video, mỗi câu thành một đoạn trên track Phụ đề. Sửa chữ trực tiếp ở danh sách dưới đây hoặc bấm đúp vào đoạn trên timeline.'),
    el('button', { class: 'btn sm', style: { marginBottom: '8px' }, onclick: addManualSub }, icon('plus', 14), 'Thêm phụ đề tại kim phát'),
    subsList = el('div', { class: 'subs-list' }));
  renderSubsList();
}
async function addManualSub() {
  const { makeTextClip, placeClip } = await import('./edit.js');
  const { SUB_STYLE, SUB_Y } = await import('./plan.js');
  mutate(p => { const c = makeTextClip('sub', { text: 'Phụ đề mới', y: SUB_Y, dur: 2.5 }, SUB_STYLE); placeClip(p, c, 'sub', S.playhead); p.clips.push(c); });
}
function renderSubsList() {
  if (!subsList) return;
  const subs = trackClips('sub');
  if (subsList.dataset.sig === subs.map(c => c.id + c.start.toFixed(2) + c.dur.toFixed(2) + c.text).join('|') && subsList.children.length) return;
  const focusId = document.activeElement?.dataset?.sid; const caret = document.activeElement?.selectionStart;
  subsList.dataset.sig = subs.map(c => c.id + c.start.toFixed(2) + c.dur.toFixed(2) + c.text).join('|');
  subsList.innerHTML = '';
  if (!subs.length) { subsList.append(el('div', { class: 'empty' }, 'Chưa có phụ đề.')); return; }
  subs.forEach((c, i) => {
    const ta = el('textarea', { rows: 2, dataset: { sid: c.id } }); ta.value = c.text;
    ta.addEventListener('input', () => { patchClips([c.id], { text: ta.value }, 'sub-' + c.id); });
    ta.addEventListener('keydown', (e) => e.stopPropagation());
    ta.addEventListener('focus', () => { select([c.id]); Player.seek(c.start + 0.01); });
    subsList.append(el('div', { class: 'sub-row', dataset: { id: c.id } },
      el('div', { class: 'sub-t', onclick: () => { select([c.id]); Player.seek(c.start + 0.01); } }, `${i + 1} · ${fmtTime(c.start, true, S.project.fps)}`),
      ta, el('button', { class: 'icon-btn', title: 'Xoá phụ đề', onclick: () => deleteClips([c.id], false) }, icon('trash', 14))));
  });
  if (focusId) { const f = subsList.querySelector(`[data-sid="${focusId}"]`); if (f) { f.focus(); try { f.setSelectionRange(caret, caret); } catch { } } }
  markActiveSub();
}
function markActiveSub() {
  if (!subsList) return;
  for (const r of subsList.querySelectorAll('.sub-row')) {
    const c = S.project.clips.find(x => x.id === r.dataset.id); if (!c) continue;
    const act = S.playhead >= c.start && S.playhead < c.start + c.dur;
    r.classList.toggle('now', act); r.classList.toggle('sel', S.selection.includes(c.id));
  }
}

// ------------------------------------------------------------------ NHẠC / ÂM THANH
async function tabAudio(kind) {
  if (!libData) { try { libData = await api('/api/library'); } catch { libData = { nhac: [], sfx: [] }; } }
  const list = libData[kind];
  body.append(el('div', { class: 'hint' }, kind === 'nhac'
    ? 'Nhạc do Cỗ Máy tự tổng hợp — miễn phí bản quyền, dùng thoải mái. Bấm ▶ để nghe thử, bấm + hoặc kéo vào track Nhạc.'
    : 'Hiệu ứng âm thanh tự tạo, miễn phí bản quyền. Bấm + hoặc kéo vào track Hiệu ứng âm thanh.'));
  const wrap = el('div', { class: 'audio-list' });
  for (const a of list) {
    const play = el('button', { class: 'play-btn', title: 'Nghe thử' }, '▶');
    play.addEventListener('click', () => togglePreview(a, play));
    const row = el('div', { class: 'audio-row', draggable: 'true' }, play,
      el('div', { class: 'a-name' }, a.name, el('small', {}, fmtDur(a.duration || 0))),
      el('button', { class: 'madd static', title: 'Thêm vào timeline', onclick: () => addAudioAsset(a, kind === 'nhac' ? 'music' : 'sfx') }, '+'));
    row.dataset.id = a.id;
    row.addEventListener('dragstart', (e) => { e.dataTransfer.setData('application/x-cme', JSON.stringify({ type: 'asset', asset: a })); e.dataTransfer.effectAllowed = 'copy'; });
    wrap.append(row);
  }
  body.append(wrap);
}
function togglePreview(a, btn) {
  if (!previewAudio) previewAudio = new Audio();
  const all = body.querySelectorAll('.play-btn'); all.forEach(b => b.textContent = '▶');
  if (previewId === a.id && !previewAudio.paused) { previewAudio.pause(); previewId = null; return; }
  Player.pause(); previewAudio.src = '/files/' + encodeURI(a.file); previewId = a.id; previewAudio.play().catch(() => { });
  btn.textContent = '■'; previewAudio.onended = () => { btn.textContent = '▶'; previewId = null; };
}

// ------------------------------------------------------------------ CHUYỂN CẢNH
function targetForTransition() {
  const sel = selectedClips().filter(c => c.kind === 'video' || c.kind === 'image');
  if (sel.length) return sel;
  // clip gần kim phát nhất có đoạn kề trước
  let best = null, bd = 1e9;
  for (const c of S.project.clips) {
    if ((c.track !== 'main' && c.track !== 'overlay') || c.kind === 'text') continue;
    if (!prevAdjacent(S.project, c)) continue;
    const d = Math.abs(c.start - S.playhead); if (d < bd) { bd = d; best = c; }
  }
  return best ? [best] : [];
}
function tabTrans() {
  body.append(el('div', { class: 'hint' }, 'Chọn một đoạn video/ảnh (đang nằm sát sau đoạn khác), rồi bấm kiểu chuyển cảnh. Nếu chưa chọn, sẽ áp dụng cho chỗ nối gần kim phát nhất.'));
  const grid = el('div', { class: 'tr-grid' });
  const mk = (t) => {
    const demo = el('div', { class: 'tr-demo ' + t.id }, el('i', {}), el('b', {}));
    return el('button', { class: 'tr-card', title: t.desc || '', onclick: () => {
      const targets = targetForTransition();
      if (!targets.length) { toast('Cần 2 đoạn nằm sát nhau trên cùng track (ví dụ sau khi tách video)', 'info', 4500); return; }
      for (const c of targets) { if (!prevAdjacent(S.project, c) && t.id !== 'none') { toast('Đoạn này chưa có đoạn nào nằm sát phía trước', 'info'); continue; } applyTransition(c.id, t.id, c.trans?.dur || 0.7); }
      Player.invalidate(); if (t.id !== 'none') toast('Đã áp dụng "' + t.name + '"', 'ok');
    } }, demo, el('span', {}, t.name));
  };
  grid.append(mk({ id: 'none', name: 'Không' }));
  for (const t of TRANSITIONS) grid.append(mk(t));
  body.append(grid);
}

// ------------------------------------------------------------------ BỘ LỌC
function sampleImage() {
  // ảnh mẫu nhiều màu để xem trước bộ lọc khi khung hình đang trống
  const c = document.createElement('canvas'); c.width = 240; c.height = 150; const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 240, 150); gr.addColorStop(0, '#4D9BFF'); gr.addColorStop(0.5, '#FFC72C'); gr.addColorStop(1, '#FF4D8D'); g.fillStyle = gr; g.fillRect(0, 0, 240, 150);
  g.fillStyle = 'rgba(255,255,255,.85)'; g.beginPath(); g.arc(70, 62, 26, 0, 7); g.fill(); g.fillStyle = '#1a1a1a'; g.fillRect(120, 90, 90, 40);
  return c.toDataURL('image/jpeg', 0.8);
}
function frameSnapshot() {
  const url = Player.snapshotCanvas(240);
  const im = new Image(); im.src = url;
  return new Promise(res => im.onload = () => {
    const c = document.createElement('canvas'); c.width = 16; c.height = 16; const g = c.getContext('2d'); g.drawImage(im, 0, 0, 16, 16);
    const d = g.getImageData(0, 0, 16, 16).data; let sum = 0; for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2];
    res(sum / (256 * 3) > 14 ? url : sampleImage());
  });
}
function tabFilters() {
  body.append(el('div', { class: 'hint' }, 'Bấm bộ lọc để áp dụng cho đoạn đang chọn (hoặc đoạn video ở kim phát). Chỉnh cường độ ở bảng bên phải.'));
  const grid = el('div', { class: 'flt-grid' });
  const imgs = [];
  for (const f of FILTERS) {
    const img = el('img', { src: sampleImage(), style: { filter: cssFilter(filterParams({ id: f.id, amount: 100 })) } }); imgs.push(img);
    grid.append(el('button', { class: 'flt', onclick: () => {
      let targets = selectedClips().filter(c => c.kind === 'video' || c.kind === 'image').map(c => c.id);
      if (!targets.length) targets = S.project.clips.filter(c => (c.kind === 'video' || c.kind === 'image') && S.playhead >= c.start && S.playhead < c.start + c.dur).map(c => c.id);
      if (!targets.length) { toast('Chọn một đoạn video hoặc ảnh trước', 'info'); return; }
      patchClips(targets, cc => ({ filter: { id: f.id, amount: cc.filter?.amount ?? 100 } }));
      toast('Bộ lọc "' + f.name + '"', 'ok', 1500);
    } }, img, el('span', {}, f.name)));
  }
  body.append(grid);
  // dùng khung hình hiện tại làm ảnh xem trước (sau khi canvas đã vẽ xong)
  setTimeout(async () => { if (cur !== 'loc') return; const url = await frameSnapshot(); for (const im of imgs) im.src = url; }, 700);
}
