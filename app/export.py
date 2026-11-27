"""Biên dịch "kế hoạch xuất" (do trình duyệt tạo ra) thành lệnh ffmpeg và chạy.
Kế hoạch dùng chung một bộ logic với bản xem trước (web/js/plan.js) nên hình xuất ra giống hệt khi xem.
"""
import os
import json, math, pathlib, subprocess, wave
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont


# ------------------------------------------------------------------ biểu thức ffmpeg
def f4(x): return f"{x:.4f}".rstrip("0").rstrip(".") if "." in f"{x:.4f}" else f"{x:.4f}"


def seg_expr(sg, tvar, off=0.0):
    t0 = sg["t0"] - off; t1 = sg["t1"] - off; a = sg["a"]; b = sg["b"]
    d = max(t1 - t0, 1e-3)
    return f"({a:.5f}+({b - a:.5f})*clip(({tvar}-{t0:.4f})/{d:.4f},0,1))"


def sum_expr(segs, tvar, mult=1.0):
    return "+".join(f"({mult:.5f})*" + seg_expr(s, tvar) for s in segs) if segs else "0"


def cam_pw(keys, field, tvar, mult=1.0):
    """Biểu thức ffmpeg: nội suy smoothstep giữa các khoá camera (t tương đối đầu clip)."""
    vals = [(kk["t"], kk[field] * mult) for kk in keys]
    e = f"{vals[-1][1]:.5f}"
    for i in range(len(vals) - 2, -1, -1):
        ta, va = vals[i]; tb, vb = vals[i + 1]
        if abs(va - vb) < 1e-6: seg = f"{va:.5f}"
        else:
            u = f"clip(({tvar}-{ta:.4f})/{max(tb - ta, 1e-3):.4f},0,1)"
            seg = f"({va:.5f}+({vb - va:.5f})*({u}*{u}*(3-2*{u})))"
        e = f"if(lt({tvar},{tb:.4f}),{seg},{e})"
    return e


def cam_perspective(cam, v_start, k, fps):
    """Bộ lọc perspective: cắt vùng nhìn thấy (zoom z, lia dx/dy) rồi phóng về đủ khung, mỗi khung một giá trị."""
    keys = [{"t": kk["t"] - v_start, "z": kk["z"], "dx": kk["dx"], "dy": kk["dy"]} for kk in cam]
    T = f"(in/{fps})"
    pre = f"st(0,{cam_pw(keys, 'z', T)});st(1,{cam_pw(keys, 'dx', T, k)});st(2,{cam_pw(keys, 'dy', T, k)});"
    X0 = pre + "W/2+(-W/2-ld(1))/ld(0)"; X1 = pre + "W/2+(W/2-ld(1))/ld(0)"
    Y0 = pre + "H/2+(-H/2-ld(2))/ld(0)"; Y1 = pre + "H/2+(H/2-ld(2))/ld(0)"
    return (f"perspective=x0='{X0}':y0='{Y0}':x1='{X1}':y1='{Y0}':x2='{X0}':y2='{Y1}':x3='{X1}':y3='{Y1}'"
            ":sense=source:eval=frame:interpolation=cubic")


def prod_expr(segs, tvar, off=0.0):
    return "*".join(seg_expr(s, tvar, off) for s in segs) if segs else "1"


def atempo_chain(speed):
    out = []; s = speed
    while s > 2.0: out.append("atempo=2.0"); s /= 2.0
    while s < 0.5: out.append("atempo=0.5"); s /= 0.5
    if abs(s - 1.0) > 1e-4: out.append(f"atempo={s:.5f}")
    return out


def color_filter_chain(flt):
    """flt = {b,c,s,h,sep} — giống CSS: brightness contrast saturate hue-rotate sepia"""
    if not flt: return []
    out = []
    b, c, s, h, sep = flt.get("b", 1), flt.get("c", 1), flt.get("s", 1), flt.get("h", 0), flt.get("sep", 0)
    if abs(b - 1) > 1e-3: out.append(f"lutyuv=y='clip(val*{b:.4f},16,235)'")
    if abs(c - 1) > 1e-3 or abs(s - 1) > 1e-3: out.append(f"eq=contrast={c:.4f}:saturation={s:.4f}")
    if abs(h) > 0.1: out.append(f"hue=h={h:.2f}")
    if sep > 1e-3:
        a = sep
        m = [(0.393, 0.769, 0.189), (0.349, 0.686, 0.168), (0.272, 0.534, 0.131)]
        I = [(1, 0, 0), (0, 1, 0), (0, 0, 1)]
        vals = []
        for r in range(3):
            for k in range(3):
                vals.append(I[r][k] * (1 - a) + m[r][k] * a)
        out.append("format=rgb24,colorchannelmixer=" + ":".join(f"{n}={v:.4f}" for n, v in zip(["rr", "rg", "rb", "gr", "gg", "gb", "br", "bg", "bb"], vals)))
    return out



def eval_seg(sg, t):
    if t <= sg["t0"]: return sg["a"]
    if t >= sg["t1"]: return sg["b"]
    return sg["a"] + (sg["b"] - sg["a"]) * (t - sg["t0"]) / max(1e-6, sg["t1"] - sg["t0"])


def zoom_slices(v, fps, vdur):
    """Chia clip thành các lát (a, b, z) theo thời gian tương đối; z = hệ số phóng không đổi trong lát."""
    zs = v.get("segs", {}).get("zoom", [])
    if not zs: return [(0.0, vdur, 1.0)]
    off = v["vStart"]; step = 1.0 / fps
    cuts = {0.0, round(vdur, 4)}
    for sg in zs:
        t0 = max(0.0, sg["t0"] - off); t1 = min(vdur, sg["t1"] - off)
        if t1 <= t0: continue
        n = max(1, int(math.ceil((t1 - t0) / step)))
        for q in range(n + 1): cuts.add(round(t0 + (t1 - t0) * q / n, 4))
    cs = sorted(c for c in cuts if 0 <= c <= vdur + 1e-6)
    out = []
    for a, b in zip(cs, cs[1:]):
        if b - a < 1e-4: continue
        mid = (a + b) / 2 + off; z = 1.0
        for sg in zs: z *= eval_seg(sg, mid)
        if out and abs(out[-1][2] - z) < 1e-3 and abs(out[-1][1] - a) < 1e-4: out[-1] = (out[-1][0], b, z)
        else: out.append((a, b, z))
    return out or [(0.0, vdur, 1.0)]

# ------------------------------------------------------------------ chữ → PNG
def pick_font(fonts, fam, weight, italic):
    ent = fonts.get(fam) or fonts["Be Vietnam Pro"]
    table = ent["italic" if italic else "normal"]
    ws = sorted(int(w) for w in table)
    w = min(ws, key=lambda x: abs(x - weight))
    f = table[str(w)] if str(w) in table else table[w]
    return f if pathlib.Path(f).is_absolute() else str(pathlib.Path(__file__).parent / "web" / "fonts" / f)


def render_text_png(t, k, path, fonts):
    """t = layout từ trình duyệt (đơn vị px thiết kế). k = hệ số phóng ra độ phân giải xuất."""
    W = max(2, int(math.ceil(t["w"] * k))); H = max(2, int(math.ceil(t["h"] * k)))
    font = ImageFont.truetype(pick_font(fonts, t["fontFamily"], t["fontWeight"], t["italic"]), max(4, int(round(t["size"] * k))))
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    bg = t.get("bg")
    if bg:
        layer = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(layer)
        col = ImageColor(bg["color"], bg.get("alpha", 1))
        d.rounded_rectangle([bg["x"] * k, bg["y"] * k, (bg["x"] + bg["w"]) * k, (bg["y"] + bg["h"]) * k], radius=bg.get("r", 0) * k, fill=col)
        img = Image.alpha_composite(img, layer)
    sw = int(round(t["stroke"]["w"] * k)) if t.get("stroke") and t["stroke"]["w"] > 0 else 0
    sc = t["stroke"]["color"] if sw else None
    sh = t.get("shadow")
    if sh:
        layer = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(layer)
        for ln in t["lines"]:
            d.text(((ln["x"] + sh["x"]) * k, (ln["y"] + sh["y"]) * k), ln["t"], font=font, fill=ImageColor(sh["color"], 1), anchor="ls", stroke_width=sw, stroke_fill=ImageColor(sh["color"], 1) if sw else None)
        if sh["blur"] > 0: layer = layer.filter(ImageFilter.GaussianBlur(sh["blur"] * k / 2))
        img = Image.alpha_composite(img, layer)
        if sh["blur"] >= 6: img = Image.alpha_composite(img, layer)
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(layer)
    for ln in t["lines"]:
        d.text((ln["x"] * k, ln["y"] * k), ln["t"], font=font, fill=ImageColor(t["color"], 1), anchor="ls", stroke_width=sw, stroke_fill=sc)
    img = Image.alpha_composite(img, layer)
    img.save(path)
    return W, H


def ImageColor(hexs, alpha=1.0):
    h = hexs.lstrip("#")
    if len(h) == 3: h = "".join(c * 2 for c in h)
    r, g, b = int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
    a = int(h[6:8], 16) / 255 if len(h) == 8 else 1.0
    return (r, g, b, int(round(255 * a * alpha)))


# ------------------------------------------------------------------ hạ nhạc khi nói
def duck_wave(duck, dur, path, sr=8000):
    n = int(math.ceil((dur + 1) * sr)); t = np.arange(n) / sr; g = np.ones(n)
    ramp = max(duck.get("ramp", 0.25), 0.02); gain = duck.get("gain", 0.25)
    for a, b in duck.get("ranges", []):
        i0 = max(0, int((a - ramp) * sr)); i1 = min(n, int((b + ramp) * sr) + 1)
        if i1 <= i0: continue
        tt = t[i0:i1]
        k = np.minimum(np.clip((tt - (a - ramp)) / ramp, 0, 1), np.clip(((b + ramp) - tt) / ramp, 0, 1))
        g[i0:i1] = np.minimum(g[i0:i1], 1 - (1 - gain) * k)
    pcm = (np.clip(g, 0, 1) * 32767).astype("<i2")
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes(pcm.tobytes())


# ------------------------------------------------------------------ dựng lệnh
def _render_one(plan, out_path, work, root, ffmpeg, fonts, job, span=(0.0, 1.0)):
    vo = bool(plan.get("_video_only"))
    fps = int(plan["fps"]); dur = float(plan["duration"])
    OW, OH = int(plan["outW"]), int(plan["outH"]); k = OW / float(plan["W"])
    inputs, fc = [], []
    job["message"] = "Đang chuẩn bị hình ảnh…"

    n_in = 0
    fc.append(f"color=c=black:s={OW}x{OH}:r={fps}:d={dur:.3f},format=yuv420p[base]")
    cur = "base"
    lbl = 0

    # ---- hình ảnh
    for idx, v in enumerate(plan["visuals"]):
        kind = v["kind"]; segs = v.get("segs", {}); vdur = max(0.04, v["vEnd"] - v["vStart"])
        scale = float(v.get("scale", 1.0))
        if kind == "text":
            png = work / f"t{idx}.png"
            tw, th = render_text_png(v["text"], k * scale, png, fonts)
            inputs += ["-loop", "1", "-framerate", str(fps), "-t", f"{vdur:.3f}", "-i", str(png)]
            bw, bh = tw, th
            base = ["setpts=PTS-STARTPTS"]
        else:
            path = str(root / v["path"])
            if kind == "image":
                inputs += ["-loop", "1", "-framerate", str(fps), "-t", f"{vdur:.3f}", "-i", path]
                base = ["setpts=PTS-STARTPTS"]
            else:
                inputs += ["-ss", f"{max(v['srcStart'], 0):.3f}", "-t", f"{v['srcDur']:.3f}", "-i", path]
                sp = float(v.get("speed", 1.0))
                base = [f"setpts=(PTS-STARTPTS)/{sp:.5f}" if abs(sp - 1) > 1e-4 else "setpts=PTS-STARTPTS", f"fps={fps}"]
            bw = max(2, int(round(v["baseW"] * k * scale))); bh = max(2, int(round(v["baseH"] * k * scale)))
        i = n_in; n_in += 1
        if kind != "text": base += color_filter_chain(v.get("filter"))
        src = f"b{idx}"
        fc.append(f"[{i}:v]" + ",".join(base) + f"[{src}]")
        # Phóng to/thu nhỏ theo thời gian: ffmpeg overlay không nhận khung đổi kích thước giữa chừng,
        # nên cắt clip thành các lát theo từng khung hình, mỗi lát có kích thước cố định.
        cam = v.get("cam") if kind != "text" else None
        slices = [(0.0, vdur, 1.0)] if cam else zoom_slices(v, fps, vdur)
        if len(slices) > 1:
            outs = [f"{src}s{n}" for n in range(len(slices))]
            fc.append(f"[{src}]split={len(slices)}" + "".join(f"[{o}]" for o in outs))
        else:
            outs = [src]
        px = v.get("px", 0) * k; py = v.get("py", 0) * k
        dx = sum_expr(segs.get("dx", []), "t", k); dy = sum_expr(segs.get("dy", []), "t", k)
        for n, (ta, tb, z) in enumerate(slices):
            ch = []
            if len(slices) > 1: ch.append(f"trim=start={ta:.4f}:end={tb:.4f}")
            w2 = max(2, int(round(bw * z))); h2 = max(2, int(round(bh * z)))
            if kind != "text" or abs(z - 1) > 1e-3 or cam: ch.append(f"scale={w2}:{h2}:flags=bicubic")
            if cam: ch.append(cam_perspective(cam, v["vStart"], k, fps))
            ch.append("format=rgba")
            rot = float(v.get("rot", 0))
            if abs(rot) > 0.01:
                r = math.radians(rot)
                ch.append(f"rotate=a={r:.5f}:c=none:ow='rotw({r:.5f})':oh='roth({r:.5f})'")
            op = float(v.get("opacity", 1))
            if op < 0.999: ch.append(f"colorchannelmixer=aa={op:.4f}")
            for sg in segs.get("alpha", []):
                st = sg["t0"] - v["vStart"]; d = max(sg["t1"] - sg["t0"], 0.01)
                if st < 0: d += st; st = 0.0  # hoạt ảnh bắt đầu trước đoạn đang dựng: chỉ phần còn lại
                if d < 0.01: continue
                ch.append(f"fade=t={'in' if sg['a'] < sg['b'] else 'out'}:st={st:.4f}:d={d:.4f}:alpha=1")
            ch.append(f"setpts=PTS+{v['vStart']:.4f}/TB")
            vl = f"v{idx}_{n}"
            fc.append(f"[{outs[n]}]" + ",".join(ch) + f"[{vl}]")
            nxt = f"o{idx}_{n}"
            fc.append(f"[{cur}][{vl}]overlay=x='(W-w)/2+({px:.3f})+({dx})':y='(H-h)/2+({py:.3f})+({dy})':eof_action=pass:repeatlast=0[{nxt}]")
            cur = nxt
    fc.append(f"[{cur}]format=yuv420p[vout]")

    if not vo:
        # ---- âm thanh
        buses = {"main": [], "music": [], "sfx": []}
        for j, a in enumerate(plan["audios"]):
            inputs += ["-ss", f"{max(a['srcStart'], 0):.3f}", "-t", f"{a['srcDur']:.3f}", "-i", str(root / a["path"])]
            i = n_in; n_in += 1
            sp = float(a.get("speed", 1.0)); d_out = a["srcDur"] / sp
            chain = ["aresample=48000", "aformat=sample_fmts=fltp:channel_layouts=stereo", "asetpts=PTS-STARTPTS"] + atempo_chain(sp)
            vol = float(a.get("vol", 1.0))
            if abs(vol - 1) > 1e-3: chain.append(f"volume={vol:.4f}")
            if a.get("fadeIn", 0) > 0.01: chain.append(f"afade=t=in:st=0:d={a['fadeIn']:.3f}")
            if a.get("fadeOut", 0) > 0.01: chain.append(f"afade=t=out:st={max(0, d_out - a['fadeOut']):.3f}:d={a['fadeOut']:.3f}")
            ms = int(round(a["start"] * 1000))
            chain.append(f"adelay={ms}|{ms}")
            al = f"a{j}"
            fc.append(f"[{i}:a]" + ",".join(chain) + f"[{al}]")
            buses.get(a.get("bus", "main"), buses["main"]).append(al)

        def mix(labels, name):
            if not labels: return None
            if len(labels) == 1: fc.append(f"[{labels[0]}]anull[{name}]")
            else: fc.append("".join(f"[{l}]" for l in labels) + f"amix=inputs={len(labels)}:normalize=0:duration=longest[{name}]")
            return name
        parts = []
        m_main = mix(buses["main"], "bus_main"); m_sfx = mix(buses["sfx"], "bus_sfx"); m_mus = mix(buses["music"], "bus_music")
        duck = plan.get("duck") or {}
        if m_mus and duck.get("on") and duck.get("ranges"):
            wav = work / "duck.wav"; duck_wave(duck, dur, wav)
            inputs += ["-i", str(wav)]; i = n_in; n_in += 1
            fc.append(f"[{i}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo[env]")
            fc.append(f"[{m_mus}][env]amultiply[bus_music_d]"); m_mus = "bus_music_d"
        for m in (m_main, m_sfx, m_mus):
            if m: parts.append(m)
        inputs += ["-f", "lavfi", "-t", f"{dur:.3f}", "-i", "anullsrc=r=48000:cl=stereo"]; i = n_in; n_in += 1
        fc.append(f"[{i}:a]aformat=sample_fmts=fltp:channel_layouts=stereo[sil]"); parts.append("sil")
        fc.append("".join(f"[{p}]" for p in parts) + f"amix=inputs={len(parts)}:normalize=0:duration=longest,alimiter=limit=0.97,atrim=0:{dur:.3f}[aout]")


    graph = work / "graph.txt"; graph.write_text(";\n".join(fc), encoding="utf-8")
    preset = plan.get("preset", "1080p")
    crf = {"720p": "21", "1080p": "19", "4K": "20"}.get(preset, "20")
    x264 = "veryfast" if preset != "720p" else "faster"
    cmd = [ffmpeg, "-y", "-hide_banner", "-loglevel", "error", "-progress", "pipe:1", "-nostats", "-filter_complex_threads", ("2" if len(plan["visuals"]) > 30 else str(os.cpu_count() or 4))] + inputs + [
        "-/filter_complex", str(graph), "-map", "[vout]"] + (["-an"] if vo else ["-map", "[aout]"]) + ["-t", f"{dur:.3f}",
        "-c:v", "libx264", "-preset", x264, "-crf", crf, "-pix_fmt", "yuv420p", "-r", str(fps)] + ([] if vo else ["-c:a", "aac", "-b:a", "192k", "-ar", "48000"]) + ["-movflags", "+faststart", str(out_path)]
    (work / "cmd.txt").write_text(" ".join(json.dumps(c, ensure_ascii=False) for c in cmd), encoding="utf-8")
    job["message"] = "Đang mã hoá MP4 bằng ffmpeg…"
    err_log = work / "ffmpeg_err.txt"
    with open(err_log, "w") as ef:
        proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=ef, text=True, encoding="utf-8", errors="replace")
        job["proc"] = proc
        for line in proc.stdout:
            if line.startswith("out_time_us=") or line.startswith("out_time_ms="):
                try:
                    us = float(line.split("=")[1]); job["progress"] = max(job["progress"], span[0] + (span[1] - span[0]) * min(0.99, us / 1e6 / dur))
                except Exception: pass
            if job.get("cancel"): proc.kill(); break
        proc.wait()
    if job.get("cancel"): raise RuntimeError("Đã huỷ")
    if proc.returncode != 0:
        raise RuntimeError("ffmpeg lỗi: " + err_log.read_text(errors="replace")[-900:])


# ------------------------------------------------------------------ chia đoạn (dự án có rất nhiều clip chữ)
CHUNK_SEC = 12.0


def _chunk_bounds(plan, fps, dur):
    """Ranh giới đoạn ~12 s, chọn chỗ không có hoạt ảnh (mờ/trượt/phóng) đang chạy dở và khớp khung hình."""
    ivs = [(sg["t0"], sg["t1"]) for v in plan["visuals"] for kind in ("alpha", "dx", "dy", "zoom") for sg in v.get("segs", {}).get(kind, [])]
    n = max(1, int(round(dur / CHUNK_SEC))); out = [0.0]
    for i in range(1, n):
        target = dur * i / n; best, bs = target, 1e9
        for q in range(-60, 61):
            t = round((target + q * 0.05) * fps) / fps
            if t <= out[-1] + 3 or t >= dur - 3: continue
            sc = sum(1 for a, b in ivs if a - 0.02 < t < b + 0.02) * 100 + abs(q)
            if sc < bs: best, bs = t, sc
        if best > out[-1]: out.append(best)
    out.append(dur); return out


def _chunk_plan(plan, c0, c1):
    vs = []
    for v in plan["visuals"]:
        if v["vEnd"] <= c0 + 1e-6 or v["vStart"] >= c1 - 1e-6: continue
        w = dict(v); ns, ne = max(v["vStart"], c0), min(v["vEnd"], c1)
        if v["kind"] == "video":
            sp = float(v.get("speed", 1.0)); skip = (ns - v["vStart"]) * sp
            w["srcStart"] = v["srcStart"] + skip; w["srcDur"] = max(0.05, min(v["srcDur"] - skip, (ne - ns) * sp + 0.05))
        w["vStart"] = ns - c0; w["vEnd"] = ne - c0
        w["segs"] = {k: [{**sg, "t0": sg["t0"] - c0, "t1": sg["t1"] - c0} for sg in lst if not (k == "alpha" and sg["t1"] <= c0 + 1e-6)] for k, lst in (v.get("segs") or {}).items()}
        if v.get("cam"): w["cam"] = [{**k, "t": k["t"] - c0} for k in v["cam"]]
        vs.append(w)
    return {**plan, "visuals": vs, "duration": c1 - c0, "audios": [], "duck": None, "_video_only": True}


def render(plan, out_path, work, root, ffmpeg, fonts, job):
    fps = int(plan["fps"]); dur = float(plan["duration"])
    if len(plan["visuals"]) <= 40 or dur <= CHUNK_SEC * 1.6:
        return _render_one(plan, out_path, work, root, ffmpeg, fonts, job)
    bounds = _chunk_bounds(plan, fps, dur); n = len(bounds) - 1; total = n + 1
    parts = []
    for i in range(n):
        wd = work / f"c{i}"; wd.mkdir(parents=True, exist_ok=True); pth = work / f"chunk{i}.mp4"
        job["message"] = f"Đang dựng đoạn {i + 1}/{n}…"
        _render_one(_chunk_plan(plan, bounds[i], bounds[i + 1]), pth, wd, root, ffmpeg, fonts, job, span=(i / total, (i + 1) / total))
        parts.append(pth)
    wd = work / "audio"; wd.mkdir(parents=True, exist_ok=True); apath = work / "audio.mp4"
    job["message"] = "Đang trộn âm thanh…"
    _render_one({**plan, "visuals": []}, apath, wd, root, ffmpeg, fonts, job, span=(n / total, 1.0))
    lst = work / "list.txt"; lst.write_text("".join(f"file '{p.name}'\n" for p in parts), encoding="utf-8")
    job["message"] = "Đang ghép các đoạn…"
    r = subprocess.run([ffmpeg, "-y", "-hide_banner", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", str(lst), "-i", str(apath), "-map", "0:v", "-map", "1:a",
                        "-c", "copy", "-t", f"{dur:.3f}", "-movflags", "+faststart", str(out_path)], capture_output=True, text=True, encoding="utf-8", errors="replace", cwd=str(work))
    if r.returncode != 0: raise RuntimeError("Ghép đoạn lỗi: " + r.stderr[-600:])
