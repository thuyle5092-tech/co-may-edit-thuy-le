// Khởi động & nối các phần của giao diện
import { S, on, emit, blankProject, setProject, mutate, undo, redo, saveProject, openProject, openProjectData, startAutosave, serializeForSave, selectedClips, select, setPlayhead } from './state.js';
import { loadFonts } from './textlayout.js';
import { initPlayer, play, pause, toggle, seek, setMuted, isMuted, invalidate, setRulers, getRulers, redraw } from './player.js';
import { initTimeline, fitZoom, setZoom, scrollToTime } from './timeline.js';
import { initInspector } from './inspector.js';
import { initLibrary, importFiles, showTab } from './library.js';
import { splitClips, deleteClips, duplicateClips, addMediaToTimeline } from './edit.js';
import { cutSilenceDialog, subsDialog, toggleDuck } from './auto.js';
import { exportDialog } from './exportui.js';
import { $, $$, el, icon, fmtTime, api, toast, modal, fmtSize, confirmBox } from './util.js';

let fileName = null;   // tên file dự án đang mở (để biết khi nào lưu sẽ ghi đè file khác)

function nowName() { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `Dự án ${p(d.getDate())}-${p(d.getMonth() + 1)} ${p(d.getHours())}.${p(d.getMinutes())}`; }

async function boot() {
  await loadFonts();
  for (const e of $$('.ico[data-i]')) e.append(icon(e.dataset.i, 16));
  setProject(blankProject(nowName()));
  initPlayer({ cv: $('#cv'), ovl: $('#ovl'), stage: $('#stage'), wrap: $('#canvasWrap') });
  initTimeline(); initInspector(); initLibrary();

  // mở dự án
  const q = new URLSearchParams(location.search).get('du_an');
  let opened = false;
  try {
    const name = q || (await api('/api/last')).name;
    if (name) { await openProject(name); fileName = name; opened = true; }
  } catch (e) { console.warn('không mở được dự án gần nhất', e); }
  wireUi(); wireWelcome();
  updateAll();
  startAutosave(30000);
  window.CME = { S, emit, mutate, seek, play, pause, setZoom, fitZoom, invalidate, importFiles, select, setPlayhead };
  setTimeout(() => fitZoom(), 50);
  document.title = 'CỖ MÁY EDIT THUỶ LÊ';
  // tham số URL (tiện cho chụp ảnh / mở nhanh): ?tab=chu&t=6&sel=text&dialog=export
  const qp = new URLSearchParams(location.search);
  if (qp.get('tab')) { setLeft('lib'); showTab(qp.get('tab')); }
  if (qp.get('max')) toggleMax(true);
  if (qp.get('t')) seek(parseFloat(qp.get('t')));
  if (qp.get('aspect')) mutate(p => { p.aspect = qp.get('aspect'); });
  if (qp.get('sel')) { const c = S.project.clips.filter(k => k.track === qp.get('sel')).sort((a, b) => a.start - b.start)[+(qp.get('nth') || 0)]; if (c) { select([c.id]); if (!qp.get('tab')) setLeft('insp'); } }
  if (qp.get('dialog') === 'export') setTimeout(exportDialog, 300);
  if (qp.get('dialog') === 'open') setTimeout(openDialog, 300);
}

// ------------------------------------------------------------------ giao diện
function setLeft(k) {
  $('#workspace').dataset.left = k;
  for (const b of $$('#left-tabs .ltab')) b.classList.toggle('on', b.dataset.left === k);
}
function toggleMax(force) {
  const pv = $('#preview'); const on_ = force === undefined ? !pv.classList.contains('max') : !!force;
  pv.classList.toggle('max', on_); invalidate();
}
// ---- công cụ bên khung xem trước (nhớ lựa chọn trong trình duyệt)
function lsGet(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch { } }
function setRulersUi(on_) { setRulers(on_); lsSet('cme.rulers', on_ ? '1' : '0'); $('#btnRulers').classList.toggle('on', on_); }
function wirePvTools() {
  $('#btnRulers').onclick = () => setRulersUi(!getRulers());
  $('#btnPvFull').onclick = () => toggleMax();
  setRulersUi(lsGet('cme.rulers', '1') === '1');
}
function updateAll() { updateMeta(); updateTime(); updatePlayBtn(); updateAspect(); updateDuckBtn(); }
function updateMeta() {
  const p = S.project; if (!p) return;
  const nm = $('#projName'); if (document.activeElement !== nm) nm.value = p.name;
  $('#btnUndo').disabled = !S.undo.length; $('#btnRedo').disabled = !S.redo.length;
  const st = $('#saveState'); const t = S.lastSaved ? S.lastSaved.toLocaleTimeString('vi-VN') : '';
  if (S.dirty) { st.textContent = '● Chưa lưu'; st.className = 'save-state dirty'; }
  else if (S.lastSaved) { st.textContent = '✓ Đã lưu ' + t; st.className = 'save-state ok'; }
  else { st.textContent = ''; st.className = 'save-state'; }
}
function updateTime() {
  const fps = S.project.fps || 30;
  $('#timeCur').textContent = fmtTime(S.playhead, true, fps); $('#timeTotal').textContent = fmtTime(S.duration, true, fps);
}
function updatePlayBtn() { const b = $('#btnPlay'); b.innerHTML = ''; b.append(icon(S.playing ? 'pause' : 'play', 20)); }
function updateAspect() {
  for (const b of $$('#aspectSeg .segb')) b.classList.toggle('on', b.dataset.aspect === S.project.aspect); $('#canvasWrap').classList.toggle('empty', !S.project.clips.length);
  // màn hình khởi đầu: dự án chưa có đoạn nào → hiện ô "Kéo video vào đây", bảng Bắt đầu nhanh, gợi ý trên timeline
  document.body.classList.toggle('is-empty', !S.project.clips.length); document.body.dataset.asp = S.project.aspect.replace(':', 'x');
  const d = { '9:16': [214, 380], '16:9': [400, 225], '1:1': [300, 300] }[S.project.aspect] || [214, 380]; const wd = $('#wlDrop'); if (wd) { wd.style.width = d[0] + 'px'; wd.style.height = d[1] + 'px'; }
}
// ô kéo thả ở giữa màn hình khởi đầu + dòng "đã sẵn sàng" (kiểm tra thật: ffmpeg, mô hình giọng nói, thư viện nhạc)
function wireWelcome() {
  const drop = $('#wlDrop'), fi = $('#wlFile'); if (!drop) return;
  const go = async (files) => {
    const done = await importFiles(files); const m = done.find(x => x.type === 'video') || done[0];
    if (m) { addMediaToTimeline(m.id); fitZoom(); }
  };
  drop.addEventListener('click', () => fi.click()); drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fi.click(); } });
  fi.addEventListener('change', () => { go([...fi.files]); fi.value = ''; });
  const st = $('#stage');
  st.addEventListener('dragover', (e) => { if (document.body.classList.contains('is-empty') && e.dataTransfer.types.includes('Files')) { e.preventDefault(); drop.classList.add('over'); } });
  st.addEventListener('dragleave', (e) => { if (e.target === st || e.target === drop) drop.classList.remove('over'); });
  st.addEventListener('drop', (e) => { drop.classList.remove('over'); if (document.body.classList.contains('is-empty') && e.dataTransfer.files.length) { e.preventDefault(); go([...e.dataTransfer.files]); } });
  (async () => {
    const chips = $('#wlChips'); const add = (ok, t) => chips.append(el('i', { class: ok ? 'ok' : 'warn' }, (ok ? '✓ ' : '⚠ ') + t));
    try { const s = await api('/api/status'); add(!!s.ffmpeg, 'ffmpeg'); add(!!s.whisper, s.whisper ? 'Nhận diện giọng nói tiếng Việt' : 'Chưa có mô hình giọng nói (chạy lại cai_dat.sh)'); } catch { add(false, 'Chưa kết nối máy chủ'); }
    try { const l = await api('/api/library'); add(l.nhac.length + l.sfx.length > 0, 'Thư viện nhạc'); } catch { }
  })();
}
function updateDuckBtn() { $('#btnDuck').classList.toggle('on', !!S.project.settings.duck.on); }
function updateSnapBtn() { $('#btnSnap').classList.toggle('on', !!S.project.settings.snap); }

async function doSave(manual = true) {
  const name = S.project.name;
  try {
    if (name !== fileName) {
      const list = await api('/api/projects');
      if (list.some(p => p.name === name) && manual && !(await confirmBox(`Đã có dự án tên "${name}". Ghi đè lên dự án đó?`, { ok: 'Ghi đè' }))) return;
    }
    await saveProject({ auto: !manual }); fileName = name;
    if (manual) toast('Đã lưu: du_an/' + name + '.timeline.json', 'ok', 2500);
  } catch (e) { toast('Không lưu được: ' + e.message, 'error'); }
}

async function openDialog() {
  let list = []; try { list = await api('/api/projects'); } catch { }
  const fi = el('input', { type: 'file', accept: '.json,.timeline.json', style: { display: 'none' } });
  fi.addEventListener('change', async () => {
    const f = fi.files[0]; if (!f) return;
    try { const data = JSON.parse(await f.text()); await openProjectData(data); fileName = null; m.close(); toast('Đã mở ' + f.name, 'ok'); } catch (e) { toast('File không hợp lệ: ' + e.message, 'error'); }
  });
  const items = list.length ? list.map(p => el('div', { class: 'proj-item', onclick: async () => {
    if (S.dirty) { try { await saveProject({ auto: true }); } catch { } }
    try { await openProject(p.name); fileName = p.name; m.close(); fitZoom(); toast('Đã mở "' + p.name + '"', 'ok'); } catch (e) { toast('Lỗi mở: ' + e.message, 'error'); }
  } }, el('div', { class: 'pn' }, p.name, el('small', {}, `${p.clips} đoạn · ${new Date(p.modified * 1000).toLocaleString('vi-VN')}`)), el('small', {}, fmtSize(p.size))))
    : [el('div', { class: 'empty' }, 'Chưa có dự án nào được lưu.')];
  const m = modal({ title: 'Mở dự án (.timeline.json)', width: 520, body: el('div', {}, el('div', { class: 'proj-list' }, items), fi, el('div', { class: 'hint' }, 'Các dự án nằm trong thư mục "du_an". Bạn cũng có thể mở file .timeline.json từ nơi khác.')) });
  m.setButtons([{ label: 'Đóng', onClick: () => m.close() }, { label: 'Mở file từ máy…', onClick: () => fi.click() }]);
}

async function newProject() {
  if (S.dirty) { try { await saveProject({ auto: true }); } catch { } }
  pause(); setProject(blankProject(nowName())); fileName = null; updateAll(); fitZoom();
}

function wireUi() {
  on('meta', updateMeta); on('autosaved', () => { updateMeta(); });
  on('time', updateTime); on('play', updatePlayBtn);
  on('project', () => { updateTime(); updateAspect(); updateDuckBtn(); updateSnapBtn(); });
  let lastPtr = 0;  // chọn đoạn bằng chuột trên timeline / khung xem trước → tự sang tab Thuộc tính
  for (const s of ['#timeline', '#ovl']) $(s).addEventListener('pointerdown', () => { lastPtr = Date.now(); }, true);
  on('select', () => {
    const n = S.selection.length; $('#ltabInspTxt').textContent = n ? `Thuộc tính (${n})` : 'Thuộc tính';
    if (n && Date.now() - lastPtr < 700) setLeft('insp');
  });
  // hai tab bên trái: Thư viện / Thuộc tính
  $('#left-tabs').addEventListener('click', (e) => { const b = e.target.closest('button[data-left]'); if (b) setLeft(b.dataset.left); });
  // menu Phép màu (thanh dọc bên trái) → bấm đúng các nút tự động ở timeline
  { const mb = $('#btnMagic'), mm = $('#magicMenu');
    mb.addEventListener('click', (e) => { e.stopPropagation(); mm.hidden = !mm.hidden; mb.classList.toggle('on', !mm.hidden); });
    mm.addEventListener('click', (e) => { const b = e.target.closest('button[data-go]'); if (!b) return; mm.hidden = true; mb.classList.remove('on'); document.getElementById(b.dataset.go).click(); });
    document.addEventListener('click', () => { mm.hidden = true; mb.classList.remove('on'); }); }
  // công cụ bên khung xem trước: vạch vị trí, phóng khung, toàn màn
  wirePvTools();
  // phóng to khung xem trước
  $('#btnMax').onclick = () => toggleMax(); $('#btnMaxClose').onclick = () => toggleMax(false);
  on('cmd', (c) => { if (c === 'duckOn') toggleDuck(true); if (c === 'duckOff') toggleDuck(false); if (c === 'subs') subsDialog(); });
  $('#btnUndo').onclick = undo; $('#btnRedo').onclick = redo;
  $('#btnSave').onclick = () => doSave(true); $('#btnOpen').onclick = openDialog; $('#btnNew').onclick = newProject;
  $('#btnExport').onclick = exportDialog;
  $('#projName').addEventListener('change', (e) => { const v = e.target.value.trim() || 'Dự án mới'; mutate(p => { p.name = v; }); });
  $('#projName').addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') e.target.blur(); });
  $('#btnPlay').onclick = toggle; $('#btnStart').onclick = () => seek(0); $('#btnEnd').onclick = () => seek(S.duration);
  const mb = $('#btnMute'); const upMute = () => { mb.innerHTML = ''; mb.append(icon(isMuted() ? 'mute' : 'vol', 17)); }; upMute();
  mb.onclick = () => { setMuted(!isMuted()); upMute(); };
  for (const b of $$('#aspectSeg .segb')) b.onclick = () => mutate(p => { p.aspect = b.dataset.aspect; });
  $('#btnSplit').onclick = () => splitClips(S.playhead, S.selection);
  $('#btnDelete').onclick = () => { if (S.selection.length) deleteClips(S.selection, true); else toast('Chọn một đoạn để xoá', 'info'); };
  $('#btnDup').onclick = () => { if (S.selection.length) duplicateClips(S.selection); else toast('Chọn một đoạn để nhân bản', 'info'); };
  $('#btnSnap').onclick = () => { mutate(p => { p.settings.snap = !p.settings.snap; }); updateSnapBtn(); };
  $('#btnSilence').onclick = cutSilenceDialog; $('#btnSubs').onclick = subsDialog; $('#btnDuck').onclick = () => toggleDuck();
  updateSnapBtn();

  // tách đôi trên/dưới
  const hs = $('#hsplit');
  hs.addEventListener('pointerdown', (e) => {
    hs.setPointerCapture(e.pointerId); hs.classList.add('drag');
    const mv = (ev) => { const h = Math.max(190, Math.min(window.innerHeight - 280, window.innerHeight - ev.clientY)); document.documentElement.style.setProperty('--tl-h', h + 'px'); };
    const up = () => { hs.classList.remove('drag'); hs.removeEventListener('pointermove', mv); hs.removeEventListener('pointerup', up); };
    hs.addEventListener('pointermove', mv); hs.addEventListener('pointerup', up);
  });

  // lưu khi đóng tab
  const flush = () => { if (S.dirty && S.project) { try { navigator.sendBeacon('/api/project', new Blob([JSON.stringify({ name: S.project.name, data: serializeForSave(), auto: true })], { type: 'application/json' })); } catch { } } };
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

  document.addEventListener('keydown', onKey);
}

function onKey(e) {
  const t = e.target; const typing = t && (t.tagName === 'INPUT' && !['range', 'checkbox', 'color'].includes(t.type) || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
  const mod = e.ctrlKey || e.metaKey; const k = e.key;
  if (mod && (k === 's' || k === 'S')) { e.preventDefault(); doSave(true); return; }
  if (document.querySelector('.modal-back')) return;
  if (typing) return;
  if (mod && (k === 'z' || k === 'Z')) { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && (k === 'y' || k === 'Y')) { e.preventDefault(); redo(); return; }
  if (mod && (k === 'd' || k === 'D')) { e.preventDefault(); if (S.selection.length) duplicateClips(S.selection); return; }
  if (mod) return;
  switch (k) {
    case ' ': e.preventDefault(); toggle(); break;
    case 's': case 'S': e.preventDefault(); splitClips(S.playhead, S.selection); break;
    case 'Delete': case 'Backspace': e.preventDefault(); if (S.selection.length) deleteClips(S.selection, !e.shiftKey); break;
    case 'ArrowLeft': e.preventDefault(); seek(S.playhead - (e.shiftKey ? 10 : 1) / S.project.fps); break;
    case 'ArrowRight': e.preventDefault(); seek(S.playhead + (e.shiftKey ? 10 : 1) / S.project.fps); break;
    case 'Home': e.preventDefault(); seek(0); scrollToTime(0); break;
    case 'End': e.preventDefault(); seek(S.duration); scrollToTime(S.duration); break;
    case '=': case '+': setZoom(S.project.view.zoom * 1.3); break;
    case '-': case '_': setZoom(S.project.view.zoom / 1.3); break;
    case 'Escape': if ($('#preview').classList.contains('max')) toggleMax(false); else select([]); break;
    case 'f': case 'F': toggleMax(); break;
    case 'g': case 'G': setRulersUi(!getRulers()); break;
  }
}

boot().catch(e => { console.error(e); document.body.insertAdjacentHTML('beforeend', `<pre style="position:fixed;inset:20px;background:#200;color:#fbb;padding:16px;z-index:9999;white-space:pre-wrap">Lỗi khởi động: ${e.stack || e}</pre>`); });
