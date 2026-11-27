// Hộp thoại xuất video MP4 (ffmpeg)
import { S } from './state.js';
import { buildExportPlan, PRESETS, dims } from './plan.js';
import { layoutText } from './textlayout.js';
import { el, api, modal, toast, sleep, fmtSize, fmtDur } from './util.js';
import * as Player from './player.js';

let busy = null;

export function exportDialog() {
  if (!S.project.clips.length) { toast('Timeline đang trống — hãy thêm video trước khi xuất', 'info'); return; }
  Player.pause();
  const { w, h } = dims(S.project.aspect);
  const sizeOf = (p) => { const k = PRESETS[p] / Math.min(w, h); return `${Math.round(w * k / 2) * 2}×${Math.round(h * k / 2) * 2}`; };
  let preset = '1080p';
  const cards = Object.keys(PRESETS).map(p => {
    const c = el('button', { class: 'preset' + (p === preset ? ' on' : ''), onclick: () => { preset = p; for (const x of cards) x.classList.toggle('on', x === c); } },
      el('b', {}, p), el('span', {}, sizeOf(p)), el('small', {}, p === '720p' ? 'Nhẹ, nhanh' : p === '1080p' ? 'Khuyên dùng' : 'Nét nhất, lâu hơn'));
    return c;
  });
  const info = el('div', { class: 'hint' }, `Độ dài ${fmtDur(S.duration)} · ${S.project.fps} khung/giây · khung ${S.project.aspect} · MP4 (H.264 + AAC) bằng ffmpeg.`);
  const prog = el('div', { class: 'mprog', style: { display: 'none' } }, el('div', { class: 'bar' }, el('i')), el('span', { class: 'mmsg' }));
  const result = el('div', { class: 'exp-result' });
  const body = el('div', {}, el('div', { class: 'presets' }, cards), info, prog, result);
  const m = modal({ title: '⬆ Xuất video', body, width: 540, dismissible: true });
  const bar = prog.querySelector('i'), msg = prog.querySelector('.mmsg');
  const startBtn = { label: 'Bắt đầu xuất MP4', kind: 'gold', onClick: start };
  m.setButtons([{ label: 'Đóng', onClick: () => m.close() }, startBtn]);

  async function start() {
    cards.forEach(c => c.disabled = true); prog.style.display = 'block'; bar.style.width = '0%'; msg.textContent = 'Đang chuẩn bị…';
    let jobId = null;
    m.setButtons([{ label: 'Huỷ xuất', kind: 'danger', onClick: async () => { if (jobId) await api('/api/job/' + jobId + '/cancel', {}); m.close(); toast('Đã huỷ xuất video', 'info'); } }]);
    try {
      const plan = buildExportPlan(S.project, preset, { layoutText });
      const r = await api('/api/export', plan); jobId = r.job;
      for (;;) {
        const j = await api('/api/job/' + jobId);
        bar.style.width = (j.progress * 100).toFixed(1) + '%';
        msg.textContent = `${Math.round(j.progress * 100)}% — ${j.message || ''} (${Math.round((Date.now() / 1000 - j.t0))}s)`;
        if (j.state === 'done') { finish(j.result); return; }
        if (j.state === 'error') throw new Error(j.error);
        await sleep(400);
      }
    } catch (e) {
      msg.textContent = 'Lỗi: ' + e.message; cards.forEach(c => c.disabled = false);
      m.setButtons([{ label: 'Đóng', onClick: () => m.close() }, { label: 'Thử lại', kind: 'gold', onClick: start }]);
    }
  }
  function finish(res) {
    bar.style.width = '100%'; msg.textContent = `Xong! ${fmtSize(res.size)} · mất ${res.seconds}s`;
    const v = el('video', { controls: true, src: res.url, class: 'exp-video' });
    result.append(v, el('div', { class: 'hint' }, 'Đã lưu tại: ' + res.path));
    m.setButtons([
      { label: 'Đóng', onClick: () => m.close() },
      { label: 'Hiện trong Finder', onClick: () => api('/api/reveal', { path: res.path }) },
      { label: 'Tải về', kind: 'gold', onClick: () => { const a = el('a', { href: res.url, download: res.path.split('/').pop() }); document.body.append(a); a.click(); a.remove(); } },
    ]);
  }
}
