// Tính năng tự động: Cắt khoảng lặng · Tạo phụ đề (Whisper) · Tự hạ nhạc khi nói
import { S, mutate, select, getMedia, emit } from './state.js';
import { makeTextClip, EPS } from './edit.js';
import { SUB_STYLE, SUB_Y, speechRanges } from './plan.js';
import { el, api, toast, modal, sleep, uid, clone, fmtDur } from './util.js';
import * as Player from './player.js';

function slider(label, min, max, step, val, unit, digits = 0) {
  const r = el('input', { type: 'range', min, max, step, value: val }); const v = el('span', { class: 'unit' }, '');
  const upd = () => { v.textContent = (+r.value).toFixed(digits) + ' ' + unit; }; r.addEventListener('input', upd); upd();
  return { el: el('div', { class: 'f-row' }, el('label', {}, label), el('div', { class: 'f-ctl' }, r, v)), get: () => +r.value };
}
function check(label, val = false) {
  const c = el('input', { type: 'checkbox' }); c.checked = val;
  return { el: el('label', { class: 'f-check' }, c, el('span', {}, label)), get: () => c.checked };
}

async function waitJob(id, onProg) {
  for (;;) {
    const j = await api('/api/job/' + id);
    onProg && onProg(j);
    if (j.state === 'done') return j.result;
    if (j.state === 'error') throw new Error(j.error || 'Lỗi không rõ');
    await sleep(500);
  }
}

// các clip video có tiếng nằm trên track chính/lớp phủ
function speechClips(onlySelected) {
  let cs = S.project.clips.filter(c => c.kind === 'video' && (c.track === 'main' || c.track === 'overlay') && getMedia(c.mediaId)?.hasAudio && !c.mute && (c.volume ?? 100) > 0 && !S.project.tracksMeta[c.track]?.mute);
  if (onlySelected && S.selection.length) { const s = cs.filter(c => S.selection.includes(c.id)); if (s.length) cs = s; }
  return cs.sort((a, b) => a.start - b.start);
}

// =================================================================== CẮT KHOẢNG LẶNG
const FILLER = /^(ừm|ừ|ờ|ờm|ưm|ừhm|hừm|ơ|à|ầ|ê|hm|hmm|ừmm|ừừ|ờờ|uh|um|uhm|er|erm|ah)+$/i;
export function cutSilenceDialog() {
  const targets = speechClips(true);
  if (!targets.length) { toast('Chưa có video có tiếng trên timeline. Hãy thêm video vào track Video chính trước.', 'info', 4500); return; }
  const noise = slider('Ngưỡng im lặng', -55, -20, 1, -35, 'dB'), mind = slider('Im lặng tối thiểu', 0.2, 2.5, 0.05, 0.5, 's', 2), pad = slider('Giữ đệm quanh lời nói', 0, 0.4, 0.01, 0.08, 's', 2);
  const fill = check('Bỏ cả "ừm, ờ, à…" (dùng Whisper nhận diện — chậm hơn)', true);
  const body = el('div', {}, el('p', { class: 'mdesc' }, `Sẽ xử lý ${targets.length} đoạn video (${S.selection.length && targets.some(c => S.selection.includes(c.id)) ? 'đang chọn' : 'toàn bộ track Video chính/Lớp phủ'}). Các khoảng lặng bị loại bỏ và các đoạn còn lại được dồn sát nhau.`), noise.el, mind.el, pad.el, fill.el,
    el('div', { class: 'hint' }, 'Mẹo: nên cắt khoảng lặng TRƯỚC khi tạo phụ đề và thêm chữ để mọi thứ khớp thời gian.'), el('div', { class: 'mprog', style: { display: 'none' } }, el('div', { class: 'bar' }, el('i')), el('span', { class: 'mmsg' })));
  const m = modal({ title: '✂ Cắt khoảng lặng', body, width: 500 });
  const prog = body.querySelector('.mprog'), bar = prog.querySelector('i'), msg = prog.querySelector('.mmsg');
  m.setButtons([{ label: 'Đóng', onClick: () => m.close() }, {
    label: 'Cắt khoảng lặng', kind: 'gold', onClick: async () => {
      m.setButtons([{ label: 'Đang xử lý…', disabled: true }]); prog.style.display = 'block';
      try {
        const res = await cutSilence(targets, { noise: noise.get(), minDur: mind.get(), pad: pad.get(), fillers: fill.get() }, (p, t) => { bar.style.width = (p * 100) + '%'; msg.textContent = t; });
        m.close();
        if (res.removed < 0.05) toast('Không tìm thấy khoảng lặng nào để cắt', 'info'); else toast(`Đã cắt ${res.removed.toFixed(1)} giây (${res.cuts} chỗ). Video còn ${fmtDur(S.duration)}.`, 'ok', 5000);
      } catch (e) { msg.textContent = 'Lỗi: ' + e.message; m.setButtons([{ label: 'Đóng', onClick: () => m.close() }]); }
    }
  }]);
}

function subtract(ranges, cuts) {
  let out = ranges;
  for (const [cs, ce] of cuts) {
    const nx = [];
    for (const [s, e] of out) { if (ce <= s || cs >= e) nx.push([s, e]); else { if (cs - s > 0.02) nx.push([s, cs]); if (e - ce > 0.02) nx.push([ce, e]); } }
    out = nx;
  }
  return out;
}

export async function cutSilence(targets, o, progress) {
  const mediaIds = [...new Set(targets.map(c => c.mediaId))];
  const speech = {}; const fillers = {};
  let i = 0;
  for (const mid of mediaIds) {
    const m = getMedia(mid);
    progress(i / mediaIds.length * 0.5, `Phân tích im lặng: ${m.name}`);
    const r = await api('/api/silence', { path: m.path, noise: o.noise, minDur: o.minDur });
    speech[mid] = r.speech;
    if (o.fillers) {
      progress((i + 0.3) / mediaIds.length * 0.9, `Whisper tìm "ừm, ờ": ${m.name}`);
      const { job } = await api('/api/transcribe', { path: m.path, fillers: true });
      const res = await waitJob(job, (j) => progress((i + 0.3 + 0.7 * j.progress) / mediaIds.length * 0.9, `Whisper: ${Math.round(j.progress * 100)}% — ${j.message || ''}`));
      const fr = [];
      for (const s of res.segments) for (const w of s.words) { const t = w.w.replace(/[.,!?…:;"'“”()\-–]/g, '').trim(); if (t && FILLER.test(t)) fr.push([Math.max(0, w.s - 0.03), w.e + 0.06]); }
      fillers[mid] = fr;
    }
    i++;
  }
  progress(0.95, 'Đang cắt…');
  let removed = 0, cuts = 0;
  mutate(p => {
    const list = targets.map(t => p.clips.find(c => c.id === t.id)).filter(Boolean).sort((a, b) => b.start - a.start);
    for (const c of list) {
      const sp = c.speed || 1; const w0 = c.in, w1 = c.in + c.dur * sp;
      let keep = speech[c.mediaId].map(([s, e]) => [Math.max(s, w0), Math.min(e, w1)]).filter(([s, e]) => e - s > 0.05);
      if (o.fillers && fillers[c.mediaId]) keep = subtract(keep, fillers[c.mediaId]);
      keep = keep.map(([s, e]) => [Math.max(w0, s - o.pad), Math.min(w1, e + o.pad)]);
      const merged = [];
      for (const r of keep.sort((a, b) => a[0] - b[0])) { const l = merged[merged.length - 1]; if (l && r[0] <= l[1] + 0.001) l[1] = Math.max(l[1], r[1]); else merged.push([...r]); }
      const pieces = merged.filter(([s, e]) => e - s >= 0.15);
      if (!pieces.length) continue;
      const total = pieces.reduce((a, [s, e]) => a + (e - s) / sp, 0);
      const delta = c.dur - total; if (delta < 0.05 && pieces.length === 1) continue;
      const oldEnd = c.start + c.dur;
      // dồn các clip sau trên cùng track
      for (const o2 of p.clips) if (o2.track === c.track && o2.id !== c.id && o2.start >= oldEnd - 1e-3) o2.start -= delta;
      // thay clip bằng các mảnh
      const base = clone(c); let cursor = c.start; const fresh = [];
      pieces.forEach(([s, e], k) => {
        const n = k === 0 ? c : clone(base); if (k > 0) n.id = uid('c');
        n.start = cursor; n.in = s; n.dur = (e - s) / sp; cursor += n.dur;
        if (k > 0) { n.trans = null; n.animIn = { type: 'none', dur: 0.5 }; n.fadeIn = 0; }
        if (k < pieces.length - 1) { n.animOut = { type: 'none', dur: 0.5 }; n.fadeOut = 0; }
        fresh.push(n);
      });
      for (const n of fresh.slice(1)) p.clips.push(n);
      removed += delta; cuts += pieces.length - 1 + (delta > 0 ? 1 : 0);
    }
  });
  progress(1, 'Xong');
  return { removed, cuts };
}

// =================================================================== TẠO PHỤ ĐỀ
export function subsDialog() {
  const targets = speechClips(true);
  if (!targets.length) { toast('Chưa có video có tiếng trên timeline. Hãy thêm video vào track Video chính trước.', 'info', 4500); return; }
  const maxc = slider('Tối đa ký tự mỗi phụ đề', 20, 120, 1, 72, 'ký tự');
  const clear = check('Xoá phụ đề cũ trước khi tạo', true);
  const body = el('div', {}, el('p', { class: 'mdesc' }, `Whisper sẽ chép lời tiếng Việt từ ${targets.length} đoạn video (${new Set(targets.map(c => c.mediaId)).size} file). Mỗi câu thành một đoạn trên track Phụ đề — bấm đúp để sửa chữ.`), maxc.el, clear.el,
    el('div', { class: 'mprog', style: { display: 'none' } }, el('div', { class: 'bar' }, el('i')), el('span', { class: 'mmsg' })));
  const m = modal({ title: '💬 Tạo phụ đề tự động', body, width: 500 });
  const prog = body.querySelector('.mprog'), bar = prog.querySelector('i'), msg = prog.querySelector('.mmsg');
  m.setButtons([{ label: 'Đóng', onClick: () => m.close() }, {
    label: 'Bắt đầu tạo phụ đề', kind: 'gold', onClick: async () => {
      m.setButtons([{ label: 'Đang chép lời…', disabled: true }]); prog.style.display = 'block';
      try {
        const n = await makeSubtitles(targets, { maxChars: maxc.get(), clear: clear.get() }, (p, t) => { bar.style.width = (p * 100) + '%'; msg.textContent = t; });
        m.close(); toast(`Đã tạo ${n} phụ đề. Bấm đúp vào phụ đề trên timeline để sửa chữ.`, 'ok', 5000);
      } catch (e) { msg.textContent = 'Lỗi: ' + e.message; m.setButtons([{ label: 'Đóng', onClick: () => m.close() }]); }
    }
  }]);
}

export async function makeSubtitles(targets, o, progress) {
  const mediaIds = [...new Set(targets.map(c => c.mediaId))];
  const trans = {}; let i = 0;
  for (const mid of mediaIds) {
    const m = getMedia(mid);
    progress(i / mediaIds.length, `Đang tách âm thanh: ${m.name}`);
    const { job } = await api('/api/transcribe', { path: m.path, fillers: false });
    trans[mid] = await waitJob(job, (j) => progress((i + j.progress) / mediaIds.length * 0.95, `Whisper: ${Math.round(j.progress * 100)}% — ${j.message || ''}`));
    i++;
  }
  progress(0.97, 'Đang xếp phụ đề lên timeline…');
  const chunks = [];
  for (const c of targets) {
    const sp = c.speed || 1, w0 = c.in, w1 = c.in + c.dur * sp; const tr = trans[c.mediaId];
    const map = (t) => c.start + (t - w0) / sp;
    for (const seg of tr.segments) {
      if (seg.e < w0 - 0.2 || seg.s > w1 + 0.2) continue;
      let words = seg.words.filter(w => (w.s + w.e) / 2 >= w0 && (w.s + w.e) / 2 <= w1);
      if (!words.length && seg.words.length === 0 && seg.e > w0 && seg.s < w1) words = [{ w: seg.text, s: Math.max(seg.s, w0), e: Math.min(seg.e, w1) }];
      if (!words.length) continue;
      let cur = null;
      const flush = () => { if (cur && cur.words.length) chunks.push(cur); cur = null; };
      for (const w of words) {
        const ts = map(Math.max(w.s, w0)), te = map(Math.min(w.e, w1));
        const text = cur ? cur.text + ' ' + w.w : w.w;
        if (cur && (text.length > o.maxChars || ts - cur.end > 0.9)) flush();
        if (!cur) cur = { text: w.w, start: ts, end: te, words: [w], track: c.track };
        else { cur.text += ' ' + w.w; cur.end = te; cur.words.push(w); }
        if (/[.?!…]$/.test(w.w) && cur.text.length > 12) flush();
      }
      flush();
    }
  }
  chunks.sort((a, b) => a.start - b.start);
  for (let k = 0; k < chunks.length; k++) {
    const ch = chunks[k]; const next = chunks[k + 1];
    ch.end = ch.end + 0.12; if (next) ch.end = Math.min(ch.end, next.start - 0.02);
    if (ch.end - ch.start < 0.25) ch.end = ch.start + 0.25;
  }
  const real = chunks.filter(c => c.text.trim());
  mutate(p => {
    if (o.clear) p.clips = p.clips.filter(c => c.track !== 'sub');
    for (const ch of real) {
      p.clips.push(makeTextClip('sub', { text: ch.text.trim(), y: SUB_Y, start: ch.start, dur: Math.max(0.25, ch.end - ch.start) }, SUB_STYLE));
    }
  });
  progress(1, 'Xong');
  select([]);
  return real.length;
}

// =================================================================== TỰ HẠ NHẠC KHI NÓI
export async function toggleDuck(forceOn) {
  const on = S.project.settings.duck.on;
  if (on && forceOn !== true) { mutate(p => { p.settings.duck.on = false; }); toast('Đã tắt tự hạ nhạc', 'info'); Player.invalidate(); return; }
  const targets = speechClips(false);
  if (!targets.length) { toast('Cần có video có tiếng nói trên timeline để nhận biết lúc nói', 'info', 4500); return; }
  const t = toast('Đang nhận biết đoạn có tiếng nói…', 'info', 60000);
  try {
    const res = {};
    for (const mid of new Set(targets.map(c => c.mediaId))) { const m = getMedia(mid); res[mid] = (await api('/api/silence', { path: m.path, noise: -35, minDur: 0.35 })).speech; }
    mutate(p => { for (const [mid, sp] of Object.entries(res)) p.media.find(m => m.id === mid).speech = sp; p.settings.duck.on = true; });
    t.remove();
    const hasMusic = S.project.clips.some(c => c.track === 'music');
    toast(hasMusic ? 'Đã bật tự hạ nhạc: nhạc sẽ nhỏ lại khi có người nói' : 'Đã bật tự hạ nhạc — hãy thêm nhạc vào track Nhạc để nghe hiệu quả', 'ok', 4500);
    Player.invalidate();
  } catch (e) { t.remove(); toast('Lỗi: ' + e.message, 'error'); }
}
