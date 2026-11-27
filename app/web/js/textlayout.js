// Bố cục & vẽ chữ (dùng chung cho xem trước, ảnh mẫu và gửi sang máy chủ để xuất)
import { TEXT_DEFAULT } from './plan.js';

export let FONT_TABLE = {};
const mcanvas = document.createElement('canvas');
const mctx = mcanvas.getContext('2d');

export async function loadFonts() {
  const r = await fetch('/api/fonts'); FONT_TABLE = await r.json();
  const jobs = [];
  for (const [fam, ent] of Object.entries(FONT_TABLE)) {
    if (!ent.builtin) continue;
    for (const style of ['normal', 'italic']) {
      for (const [w, file] of Object.entries(ent[style])) {
        const ff = new FontFace(fam, `url(${ent.url}${file})`, { weight: String(w), style });
        document.fonts.add(ff); jobs.push(ff.load().catch(() => null));
      }
    }
  }
  await Promise.all(jobs);
  _cache.clear();
}

const _cache = new Map();
export function fontCss(c, size) {
  return `${c.italic ? 'italic ' : ''}${c.fontWeight || 400} ${size}px "${c.fontFamily || 'Be Vietnam Pro'}", "Be Vietnam Pro", sans-serif`;
}

const KEYS = ['text', 'fontFamily', 'fontWeight', 'italic', 'size', 'color', 'strokeW', 'strokeColor', 'shadowOn', 'shadowColor', 'shadowBlur', 'shadowX', 'shadowY', 'bgOn', 'bgColor', 'bgOpacity', 'bgPad', 'bgRadius', 'align', 'lineH', 'wrapW', 'upper'];

export function layoutText(c0, W, H) {
  const c = { ...TEXT_DEFAULT, ...c0 };
  const key = W + '|' + KEYS.map(k => c[k]).join('|');
  const hit = _cache.get(key); if (hit) return hit;
  const size = Math.max(4, c.size);
  mctx.font = fontCss(c, size);
  const pad = c.bgOn ? c.bgPad : 0;
  const maxW = Math.max(40, ((c.wrapW > 0 ? c.wrapW : 86) / 100) * W - 2 * pad);
  let src = (c.text ?? '') === '' ? ' ' : String(c.text);
  if (c.upper) src = src.toUpperCase();
  const lines = [];
  for (const para of src.split('\n')) {
    const words = para.split(/\s+/).filter(Boolean);
    if (!words.length) { lines.push(''); continue; }
    let cur = words[0];
    for (let i = 1; i < words.length; i++) {
      const t = cur + ' ' + words[i];
      if (mctx.measureText(t).width <= maxW) cur = t; else { lines.push(cur); cur = words[i]; }
    }
    lines.push(cur);
  }
  const widths = lines.map(l => mctx.measureText(l).width);
  const textW = Math.max(1, ...widths);
  const m = mctx.measureText('Hg');
  const asc = m.fontBoundingBoxAscent ?? size * 0.95, desc = m.fontBoundingBoxDescent ?? size * 0.25;
  const step = size * (c.lineH || 1.2);
  const textH = step * lines.length;
  const boxW = textW + 2 * pad, boxH = textH + 2 * pad;
  const sh = c.shadowOn ? { color: c.shadowColor, blur: c.shadowBlur, x: c.shadowX, y: c.shadowY } : null;
  const margin = Math.ceil(Math.max(c.strokeW || 0, 0) + (sh ? sh.blur * 1.6 + Math.max(Math.abs(sh.x), Math.abs(sh.y)) : 0)) + 6;
  const L = {
    w: Math.ceil(boxW + 2 * margin), h: Math.ceil(boxH + 2 * margin),
    fontFamily: c.fontFamily, fontWeight: c.fontWeight, italic: !!c.italic, size, color: c.color,
    stroke: { w: c.strokeW || 0, color: c.strokeColor }, shadow: sh,
    bg: c.bgOn ? { x: margin, y: margin, w: boxW, h: boxH, r: c.bgRadius, color: c.bgColor, alpha: (c.bgOpacity ?? 100) / 100 } : null,
    box: { x: margin, y: margin, w: boxW, h: boxH }, lines: [],
  };
  lines.forEach((t, i) => {
    let x = margin + pad;
    if (c.align === 'center') x += (textW - widths[i]) / 2; else if (c.align === 'right') x += textW - widths[i];
    L.lines.push({ t, x, y: margin + pad + i * step + (step - (asc + desc)) / 2 + asc });
  });
  if (_cache.size > 400) _cache.clear();
  _cache.set(key, L);
  return L;
}

// Vẽ bố cục chữ tại gốc (0,0) = góc trên trái của ảnh chữ; ctx đã được dịch/xoay/co dãn sẵn.
export function drawTextLayout(ctx, L) {
  ctx.save();
  const tr = ctx.getTransform(); const px = Math.hypot(tr.a, tr.b) || 1;
  if (L.bg) {
    ctx.globalAlpha *= L.bg.alpha; ctx.fillStyle = L.bg.color; ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(L.bg.x, L.bg.y, L.bg.w, L.bg.h, L.bg.r); else ctx.rect(L.bg.x, L.bg.y, L.bg.w, L.bg.h);
    ctx.fill(); ctx.globalAlpha /= L.bg.alpha;
  }
  ctx.font = fontCss(L, L.size); ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left'; ctx.lineJoin = 'round'; ctx.miterLimit = 2;
  const pass = (shadow) => {
    for (const ln of L.lines) {
      if (shadow) { ctx.shadowColor = shadow.color; ctx.shadowBlur = shadow.blur * px / 2 * 2; ctx.shadowOffsetX = shadow.x * px; ctx.shadowOffsetY = shadow.y * px; }
      if (L.stroke.w > 0) { ctx.lineWidth = L.stroke.w * 2; ctx.strokeStyle = L.stroke.color; ctx.strokeText(ln.t, ln.x, ln.y); }
      ctx.fillStyle = L.color; ctx.fillText(ln.t, ln.x, ln.y);
    }
  };
  if (L.shadow) { pass(L.shadow); if (L.shadow.blur >= 6) pass(L.shadow); ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetX = ctx.shadowOffsetY = 0; }
  pass(null);
  ctx.restore();
}
