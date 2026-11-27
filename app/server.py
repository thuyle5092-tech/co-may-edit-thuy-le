"""CỖ MÁY EDIT THUỶ LÊ — máy chủ cục bộ (localhost).
Chạy:  .venv/bin/python app/server.py   rồi mở  http://localhost:8765
"""
import base64, hashlib, json, mimetypes, os, pathlib, re, shutil, subprocess, sys, threading, time, uuid, urllib.parse
from concurrent.futures import ThreadPoolExecutor
from flask import Flask, jsonify, request, send_from_directory, send_file, abort, Response

APP_DIR = pathlib.Path(__file__).resolve().parent
ROOT = APP_DIR.parent
WEB = APP_DIR / "web"
DU_AN = ROOT / "du_an"; XUAT = ROOT / "xuat_ra"; MEDIA = ROOT / "media"; CACHE = ROOT / "cache"
NHAP = ROOT / "nhap_vao"; THUVIEN = ROOT / "thu_vien"
def find_ffmpeg():
    """bin/ffmpeg(.exe) do bộ cài tạo; dự phòng: gói imageio-ffmpeg, rồi ffmpeg có sẵn trong PATH."""
    for n in ("ffmpeg.exe", "ffmpeg"):
        if (ROOT / "bin" / n).exists(): return str(ROOT / "bin" / n)
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return shutil.which("ffmpeg") or str(ROOT / "bin" / "ffmpeg")


FFMPEG = find_ffmpeg()
for d in (DU_AN, XUAT, MEDIA, CACHE, NHAP, THUVIEN, CACHE / "thumbs", CACHE / "wave", CACHE / "proxy", CACHE / "stt", CACHE / "export", DU_AN / ".sao_luu"):
    d.mkdir(parents=True, exist_ok=True)
sys.path.insert(0, str(APP_DIR))
import export as exporter  # noqa: E402

app = Flask(__name__, static_folder=None)
app.config["MAX_CONTENT_LENGTH"] = None

VIDEO_EXT = {".mp4", ".mov", ".m4v", ".mkv", ".webm", ".avi", ".mts", ".m2ts", ".mpg", ".mpeg", ".3gp", ".flv", ".wmv", ".ts"}
AUDIO_EXT = {".mp3", ".wav", ".m4a", ".aac", ".flac", ".ogg", ".opus", ".wma", ".aiff", ".aif"}
IMAGE_EXT = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".gif"}
BROWSER_OK_CONTAINER = {".mp4", ".m4v", ".mov", ".webm"}
BROWSER_OK_CODEC = {"h264", "vp8", "vp9", "av1"}
SAFE_DIRS = ("media", "nhap_vao", "thu_vien", "xuat_ra", "cache", "du_an")

# ---------------------------------------------------------------- tiện ích
JOBS = {}
SAVE_LOCK = threading.Lock()
POOL = ThreadPoolExecutor(max_workers=6)


def rel(p):
    return pathlib.Path(p).resolve().relative_to(ROOT).as_posix()


def safe_path(r):
    """Đổi đường dẫn tương đối (từ trình duyệt) thành đường dẫn thật, chỉ cho phép trong thư mục dự án."""
    r = urllib.parse.unquote(r).lstrip("/")
    p = (ROOT / r).resolve()
    try:
        sub = p.relative_to(ROOT)
    except ValueError:
        abort(403)
    top = sub.parts[0] if sub.parts else ""
    if top not in SAFE_DIRS and not (len(sub.parts) == 1 and p.suffix.lower() in VIDEO_EXT | AUDIO_EXT | IMAGE_EXT):
        abort(403)
    return p


def sig(p):
    st = pathlib.Path(p).stat()
    return hashlib.sha1(f"{p}|{st.st_size}|{int(st.st_mtime)}".encode()).hexdigest()[:16]


def media_type(p):
    e = pathlib.Path(p).suffix.lower()
    if e in VIDEO_EXT: return "video"
    if e in AUDIO_EXT: return "audio"
    if e in IMAGE_EXT: return "image"
    return None


def run_ffmpeg_info(path):
    r = subprocess.run([FFMPEG, "-hide_banner", "-i", str(path)], capture_output=True, text=True, encoding="utf-8", errors="replace")
    return r.stderr


def probe(path):
    path = pathlib.Path(path)
    txt = run_ffmpeg_info(path)
    kind = media_type(path) or "video"
    info = {"name": path.name, "path": rel(path), "type": kind, "duration": 0, "w": 0, "h": 0, "fps": 30, "hasAudio": False, "codec": ""}
    m = re.search(r"Duration: (\d+):(\d+):([\d.]+)", txt)
    if m: info["duration"] = int(m[1]) * 3600 + int(m[2]) * 60 + float(m[3])
    has_v = False
    for line in txt.splitlines():
        if "Stream #" not in line: continue
        if " Video:" in line and "attached pic" not in line and not has_v:
            has_v = True
            cm = re.search(r"Video: (\w+)", line); info["codec"] = cm[1] if cm else ""
            sm = re.search(r", (\d{2,5})x(\d{2,5})", line)
            if sm: info["w"], info["h"] = int(sm[1]), int(sm[2])
            fm = re.search(r"([\d.]+) fps", line)
            if fm: info["fps"] = float(fm[1])
        elif " Audio:" in line:
            info["hasAudio"] = True
    rm = re.search(r"rotation of (-?[\d.]+) degrees", txt)
    if rm and abs(abs(float(rm[1])) - 90) < 1:
        info["w"], info["h"] = info["h"], info["w"]
    if kind == "video" and not has_v and info["hasAudio"]: info["type"] = "audio"
    if kind == "image":
        info["duration"] = 5.0; info["hasAudio"] = False
    if info["type"] == "audio": info["w"] = info["h"] = 0
    return info


def needs_proxy(info, path):
    if info["type"] != "video": return False
    return pathlib.Path(path).suffix.lower() not in BROWSER_OK_CONTAINER or info["codec"] not in BROWSER_OK_CODEC


def proxy_path(path):
    return CACHE / "proxy" / (sig(path) + ".mp4")


def new_job(kind):
    jid = uuid.uuid4().hex[:10]
    JOBS[jid] = {"id": jid, "kind": kind, "state": "running", "progress": 0.0, "message": "", "result": None, "error": None, "t0": time.time(), "cancel": False, "proc": None}
    return JOBS[jid]


# ---------------------------------------------------------------- trang & tệp tĩnh
@app.after_request
def no_cache(resp):
    if request.path.startswith(("/js/", "/css/", "/api/")) or request.path == "/":
        resp.headers["Cache-Control"] = "no-store"
    return resp


@app.route("/")
def index():
    return send_from_directory(WEB, "index.html")


@app.route("/js/<path:p>")
def js(p): return send_from_directory(WEB / "js", p)
@app.route("/css/<path:p>")
def css(p): return send_from_directory(WEB / "css", p)
@app.route("/fonts/<path:p>")
def fonts_static(p): return send_from_directory(WEB / "fonts", p)
@app.route("/favicon.svg")
def favicon(): return send_from_directory(WEB, "favicon.svg")


@app.route("/files/<path:r>")
def files(r):
    p = safe_path(r)
    if not p.exists() or not p.is_file(): abort(404)
    resp = send_file(p, conditional=True, mimetype=mimetypes.guess_type(str(p))[0] or "application/octet-stream")
    resp.headers["Cache-Control"] = "private, max-age=3600"
    return resp


# ---------------------------------------------------------------- trạng thái, font, thư viện
def font_table():
    """Bảng font: tên → {normal:{weight:file}, italic:{...}, web:'...'}"""
    be = {}
    names = {100: "Thin", 200: "ExtraLight", 300: "Light", 400: "Regular", 500: "Medium", 600: "SemiBold", 700: "Bold", 800: "ExtraBold", 900: "Black"}
    normal, italic = {}, {}
    for w, n in names.items():
        normal[w] = f"BeVietnamPro-{n}.ttf"
        italic[w] = "BeVietnamPro-Italic.ttf" if w == 400 else f"BeVietnamPro-{n}Italic.ttf"
    fonts = {"Be Vietnam Pro": {"normal": normal, "italic": italic, "url": "/fonts/", "builtin": True}}
    sysdir = pathlib.Path("/System/Library/Fonts/Supplemental")
    for fam, base in [("Georgia", "Georgia"), ("Times New Roman", "Times New Roman"), ("Arial", "Arial"), ("Verdana", "Verdana"),
                      ("Trebuchet MS", "Trebuchet MS"), ("Courier New", "Courier New")]:
        reg, bold = sysdir / f"{base}.ttf", sysdir / f"{base} Bold.ttf"
        if reg.exists():
            ital, bital = sysdir / f"{base} Italic.ttf", sysdir / f"{base} Bold Italic.ttf"
            fonts[fam] = {"normal": {400: str(reg), 700: str(bold if bold.exists() else reg)},
                          "italic": {400: str(ital if ital.exists() else reg), 700: str(bital if bital.exists() else reg)}, "builtin": False}
    if os.name == "nt":   # Windows: C:\Windows\Fonts (tên file dạng rút gọn)
        wd = pathlib.Path(os.environ.get("WINDIR", r"C:\Windows")) / "Fonts"
        for fam, (r_, b_, i_, bi_) in {"Georgia": ("georgia", "georgiab", "georgiai", "georgiaz"), "Times New Roman": ("times", "timesbd", "timesi", "timesbi"),
                                       "Arial": ("arial", "arialbd", "ariali", "arialbi"), "Verdana": ("verdana", "verdanab", "verdanai", "verdanaz"),
                                       "Trebuchet MS": ("trebuc", "trebucbd", "trebucit", "trebucbi"), "Courier New": ("cour", "courbd", "couri", "courbi")}.items():
            f_ = lambda n, alt: str(wd / f"{n}.ttf") if (wd / f"{n}.ttf").exists() else alt
            reg = f_(r_, None)
            if reg:
                bold = f_(b_, reg); ital = f_(i_, reg); bital = f_(bi_, bold)
                fonts[fam] = {"normal": {400: reg, 700: bold}, "italic": {400: ital, 700: bital}, "builtin": False}
    return fonts


@app.route("/api/fonts")
def api_fonts(): return jsonify(font_table())


def whisper_ready():
    """Bộ cài ghi models/whisper.json (engine + thư mục mô hình); bản cũ chỉ có thư mục MLX."""
    cfg = ROOT / "models" / "whisper.json"
    if cfg.exists():
        try: return (ROOT / "models" / json.loads(cfg.read_text(encoding="utf-8"))["dir"]).exists()
        except Exception: return False
    return (ROOT / "models" / "whisper-large-v3-turbo-mlx").exists()


@app.route("/api/status")
def api_status():
    v = subprocess.run([FFMPEG, "-version"], capture_output=True, text=True, encoding="utf-8", errors="replace").stdout.splitlines()[0]
    return jsonify({"ffmpeg": v, "whisper": whisper_ready(), "root": str(ROOT), "name": "CỖ MÁY EDIT THUỶ LÊ"})


@app.route("/api/library")
def api_library():
    idx = THUVIEN / "index.json"
    data = json.loads(idx.read_text(encoding="utf-8")) if idx.exists() else {"nhac": [], "sfx": []}
    changed = False
    for grp in ("nhac", "sfx"):
        for it in data[grp]:
            if not it.get("duration"):
                it["duration"] = probe(ROOT / it["file"])["duration"]; changed = True
    if changed: idx.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    return jsonify(data)


@app.route("/api/inbox")
def api_inbox():
    out = []
    for folder in (NHAP, ROOT, MEDIA):
        for p in sorted(folder.iterdir()):
            if p.is_file() and not p.name.startswith(".") and media_type(p):
                out.append({"name": p.name, "path": rel(p), "type": media_type(p), "size": p.stat().st_size, "folder": folder.name if folder != ROOT else "thư mục dự án"})
    return jsonify(out)


# ---------------------------------------------------------------- nhập file
def unique_dest(name):
    name = re.sub(r"[\\/\0:*?\"<>|]", "_", name).strip() or "file"
    p = MEDIA / name
    stem, suf, i = p.stem, p.suffix, 2
    while p.exists():
        p = MEDIA / f"{stem}_{i}{suf}"; i += 1
    return p


def start_proxy(info, path):
    """Tạo bản xem trước H.264 cho định dạng trình duyệt không phát được (chạy nền)."""
    out = proxy_path(path)
    if out.exists(): return None
    job = new_job("proxy")

    def work():
        try:
            tmp = out.with_suffix(".tmp.mp4")
            cmd = [FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", str(path), "-vf", "scale=-2:720:force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2",
                   "-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-pix_fmt", "yuv420p", "-g", "30", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", str(tmp)]
            r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
            if r.returncode: raise RuntimeError(r.stderr[-400:])
            tmp.rename(out); job["state"] = "done"; job["progress"] = 1
        except Exception as e:
            job["state"] = "error"; job["error"] = str(e)
    POOL.submit(work)
    return job["id"]


def media_response(path):
    info = probe(path)
    info["url"] = "/files/" + urllib.parse.quote(rel(path))
    info["proxyJob"] = None
    if needs_proxy(info, path):
        pp = proxy_path(path)
        info["proxyJob"] = start_proxy(info, path)
        info["previewUrl"] = "/files/" + urllib.parse.quote(rel(pp))
        info["proxyReady"] = pp.exists()
    return info


@app.route("/api/import", methods=["POST"])
def api_import():
    name = urllib.parse.unquote(request.headers.get("X-Filename", "file"))
    if not media_type(name): return jsonify({"error": "Định dạng không hỗ trợ"}), 400
    dest = unique_dest(name)
    with open(dest, "wb") as f:
        while True:
            chunk = request.stream.read(1 << 20)
            if not chunk: break
            f.write(chunk)
    return jsonify(media_response(dest))


@app.route("/api/probe", methods=["POST"])
def api_probe():
    p = safe_path(request.json["path"])
    if not p.exists(): return jsonify({"error": "Không tìm thấy file"}), 404
    return jsonify(media_response(p))


@app.route("/api/reveal", methods=["POST"])
def api_reveal():
    p = safe_path(request.json["path"])
    if sys.platform == "darwin": subprocess.Popen(["open", "-R", str(p)])
    elif os.name == "nt": subprocess.Popen(["explorer", "/select,", str(p)])
    else: subprocess.Popen(["xdg-open", str(p.parent)])
    return jsonify({"ok": True})


# ---------------------------------------------------------------- hình thu nhỏ, sóng âm
THUMB_H = 72


def thumbs_meta_path(key): return CACHE / "thumbs" / f"{key}.json"


def gen_thumbs(path, info, key):
    from PIL import Image
    import io
    dur = max(info["duration"], 0.1)
    interval = max(0.5, dur / 200.0)
    n = max(1, int(dur / interval + 0.999))
    aspect = (info["w"] / info["h"]) if info["h"] else 16 / 9
    tw = max(24, int(round(THUMB_H * aspect)))
    strip = Image.new("RGB", (tw * n, THUMB_H), (20, 20, 20))
    src = path
    pp = proxy_path(path)
    def one(i):
        t = min(dur - 0.05, (i + 0.5) * interval)
        cmd = [FFMPEG, "-hide_banner", "-loglevel", "error", "-ss", f"{max(t,0):.3f}", "-i", str(src), "-frames:v", "1",
               "-vf", f"scale={tw}:{THUMB_H}:force_original_aspect_ratio=increase,crop={tw}:{THUMB_H}", "-f", "image2pipe", "-vcodec", "mjpeg", "-q:v", "5", "-"]
        r = subprocess.run(cmd, capture_output=True)
        if r.stdout:
            try:
                strip.paste(Image.open(io.BytesIO(r.stdout)).convert("RGB"), (i * tw, 0))
            except Exception: pass
    with ThreadPoolExecutor(max_workers=6) as ex:
        list(ex.map(one, range(n)))
    out = CACHE / "thumbs" / f"{key}.jpg"
    strip.save(out, quality=78)
    thumbs_meta_path(key).write_text(json.dumps({"url": "/files/" + urllib.parse.quote(rel(out)), "count": n, "interval": interval, "tw": tw, "th": THUMB_H}))


THUMB_RUN = set()


@app.route("/api/thumbs")
def api_thumbs():
    p = safe_path(request.args["path"])
    key = sig(p)
    mp = thumbs_meta_path(key)
    if mp.exists(): return jsonify({"state": "ready", **json.loads(mp.read_text())})
    if key not in THUMB_RUN:
        THUMB_RUN.add(key)
        info = probe(p)
        def work():
            try: gen_thumbs(p, info, key)
            finally: THUMB_RUN.discard(key)
        POOL.submit(work)
    return jsonify({"state": "pending"})


@app.route("/api/wave")
def api_wave():
    import numpy as np
    p = safe_path(request.args["path"])
    key = sig(p); cp = CACHE / "wave" / f"{key}.json"
    if cp.exists(): return Response(cp.read_text(), mimetype="application/json")
    dur = max(probe(p)["duration"], 0.1)
    sr = 8000
    r = subprocess.run([FFMPEG, "-hide_banner", "-loglevel", "error", "-i", str(p), "-vn", "-ac", "1", "-ar", str(sr), "-f", "s16le", "-"], capture_output=True)
    x = np.frombuffer(r.stdout, dtype="<i2").astype("float32") / 32768.0
    pps = max(5.0, min(100.0, 24000.0 / dur))
    blk = max(1, int(sr / pps))
    n = len(x) // blk
    if n == 0: data = []
    else:
        peaks = np.abs(x[: n * blk]).reshape(n, blk).max(axis=1)
        peaks = np.sqrt(np.clip(peaks, 0, 1))
        data = (peaks * 255).astype("uint8")
    out = {"pps": sr / blk, "n": int(n), "data": base64.b64encode(bytes(data)).decode() if n else ""}
    cp.write_text(json.dumps(out))
    return jsonify(out)


# ---------------------------------------------------------------- phân tích im lặng
@app.route("/api/silence", methods=["POST"])
def api_silence():
    b = request.json; p = safe_path(b["path"])
    noise = float(b.get("noise", -35)); mind = float(b.get("minDur", 0.5))
    key = sig(p) + f"_{noise}_{mind}"
    cp = CACHE / "stt" / f"sil_{key}.json"
    if cp.exists(): return Response(cp.read_text(), mimetype="application/json")
    dur = probe(p)["duration"]
    r = subprocess.run([FFMPEG, "-hide_banner", "-nostats", "-i", str(p), "-vn", "-af", f"silencedetect=noise={noise}dB:d={mind}", "-f", "null", "-"], capture_output=True, text=True, encoding="utf-8", errors="replace")
    sil, start = [], None
    for line in r.stderr.splitlines():
        m = re.search(r"silence_start: (-?[\d.]+)", line)
        if m: start = max(0.0, float(m[1])); continue
        m = re.search(r"silence_end: ([\d.]+)", line)
        if m and start is not None: sil.append([start, float(m[1])]); start = None
    if start is not None: sil.append([start, dur])
    speech, cur = [], 0.0
    for s, e in sil:
        if s - cur > 0.05: speech.append([cur, s])
        cur = e
    if dur - cur > 0.05: speech.append([cur, dur])
    out = {"duration": dur, "silences": sil, "speech": speech}
    cp.write_text(json.dumps(out))
    return jsonify(out)


# ---------------------------------------------------------------- Whisper
@app.route("/api/transcribe", methods=["POST"])
def api_transcribe():
    b = request.json; p = safe_path(b["path"]); mode = "um" if b.get("fillers") else "sach"
    cp = CACHE / "stt" / f"stt_{sig(p)}_{mode}.json"
    job = new_job("transcribe")
    if cp.exists():
        job["state"] = "done"; job["progress"] = 1; job["result"] = json.loads(cp.read_text(encoding="utf-8")); job["message"] = "Lấy từ bộ nhớ đệm"
        return jsonify({"job": job["id"]})

    def work():
        try:
            wav = CACHE / "stt" / f"{sig(p)}.wav"
            job["message"] = "Đang tách âm thanh…"
            r = subprocess.run([FFMPEG, "-y", "-hide_banner", "-loglevel", "error", "-i", str(p), "-vn", "-ac", "1", "-ar", "16000", str(wav)], capture_output=True, text=True, encoding="utf-8", errors="replace")
            if r.returncode or not wav.exists(): raise RuntimeError("Không tách được âm thanh: " + r.stderr[-300:])
            job["message"] = "Whisper đang chép lời…"
            outp = CACHE / "stt" / f"out_{uuid.uuid4().hex[:6]}.json"
            env = dict(os.environ); env["PATH"] = str(ROOT / "bin") + os.pathsep + env.get("PATH", "")
            proc = subprocess.Popen([sys.executable, str(APP_DIR / "transcribe_worker.py"), str(wav), str(outp), mode], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="replace", env=env)
            job["proc"] = proc
            for line in proc.stdout:
                try:
                    d = json.loads(line)
                    if "progress" in d: job["progress"] = d["progress"]
                    if "log" in d: job["message"] = d["log"]
                except Exception: pass
                if job["cancel"]: proc.kill(); raise RuntimeError("Đã huỷ")
            proc.wait()
            if proc.returncode or not outp.exists(): raise RuntimeError("Whisper lỗi: " + (proc.stderr.read() or "")[-500:])
            res = json.loads(outp.read_text(encoding="utf-8"))
            cp.write_text(json.dumps(res, ensure_ascii=False), encoding="utf-8")
            outp.unlink(missing_ok=True); wav.unlink(missing_ok=True)
            job["result"] = res; job["state"] = "done"; job["progress"] = 1
        except Exception as e:
            job["state"] = "error"; job["error"] = str(e)
    POOL.submit(work)
    return jsonify({"job": job["id"]})


# ---------------------------------------------------------------- xuất video
@app.route("/api/export", methods=["POST"])
def api_export():
    plan = request.json
    job = new_job("export")
    name = re.sub(r"[\\/\0:*?\"<>|]", "_", plan.get("name") or "video").strip() or "video"
    out = XUAT / f"{name}_{plan['preset']}.mp4"
    i = 2
    while out.exists():
        out = XUAT / f"{name}_{plan['preset']}_{i}.mp4"; i += 1

    def work():
        try:
            work_dir = CACHE / "export" / job["id"]; work_dir.mkdir(parents=True, exist_ok=True)
            exporter.render(plan, out, work_dir, ROOT, FFMPEG, font_table(), job)
            if job["cancel"]: raise RuntimeError("Đã huỷ")
            job["state"] = "done"; job["progress"] = 1
            job["result"] = {"path": rel(out), "url": "/files/" + urllib.parse.quote(rel(out)), "size": out.stat().st_size, "seconds": round(time.time() - job["t0"], 1)}
            shutil.rmtree(work_dir, ignore_errors=True)
        except Exception as e:
            job["state"] = "error"; job["error"] = str(e)
            if out.exists() and job["cancel"]: out.unlink(missing_ok=True)
    POOL.submit(work)
    return jsonify({"job": job["id"]})


@app.route("/api/job/<jid>")
def api_job(jid):
    j = JOBS.get(jid)
    if not j: return jsonify({"error": "không có job"}), 404
    return jsonify({k: v for k, v in j.items() if k not in ("proc",)})


@app.route("/api/job/<jid>/cancel", methods=["POST"])
def api_job_cancel(jid):
    j = JOBS.get(jid)
    if j:
        j["cancel"] = True
        if j.get("proc"):
            try: j["proc"].kill()
            except Exception: pass
    return jsonify({"ok": True})


# ---------------------------------------------------------------- dự án
def slug(name):
    s = re.sub(r"[\\/\0:*?\"<>|]", "_", name or "Dự án mới").strip().strip(".")
    return s or "Dự án mới"


def pfile(name): return DU_AN / f"{slug(name)}.timeline.json"


@app.route("/api/projects")
def api_projects():
    out = []
    for p in DU_AN.glob("*.timeline.json"):
        st = p.stat()
        try: d = json.loads(p.read_text(encoding="utf-8"))
        except Exception: d = {}
        out.append({"name": p.name[: -len(".timeline.json")], "modified": st.st_mtime, "size": st.st_size, "clips": len(d.get("clips", [])), "duration": d.get("_duration", 0)})
    out.sort(key=lambda x: -x["modified"])
    return jsonify(out)


@app.route("/api/project", methods=["GET"])
def api_project_get():
    p = pfile(request.args["name"])
    if not p.exists(): return jsonify({"error": "Không tìm thấy dự án"}), 404
    return Response(p.read_text(encoding="utf-8"), mimetype="application/json")


@app.route("/api/project", methods=["POST"])
def api_project_save():
    b = request.json; name = slug(b["name"]); p = pfile(name)
    if p.exists() and not b.get("auto"):
        shutil.copy2(p, DU_AN / ".sao_luu" / f"{name}.{time.strftime('%Y%m%d-%H%M%S')}.timeline.json")
        olds = sorted((DU_AN / ".sao_luu").glob(f"{name}.*.timeline.json"))
        for o in olds[:-10]: o.unlink(missing_ok=True)
    text = json.dumps(b["data"], ensure_ascii=False, indent=1)
    with SAVE_LOCK:   # tránh hai lần lưu cùng lúc (tự lưu + lưu khi đóng tab) dẫm lên nhau
        tmp = p.with_name(f".{p.name}.{uuid.uuid4().hex[:6]}.tmp")
        tmp.write_text(text, encoding="utf-8"); tmp.replace(p)
        (DU_AN / ".gan_nhat").write_text(name, encoding="utf-8")
    return jsonify({"ok": True, "name": name, "file": p.name, "time": time.time()})


@app.route("/api/project/delete", methods=["POST"])
def api_project_delete():
    p = pfile(request.json["name"])
    if p.exists():
        shutil.move(str(p), str(DU_AN / ".sao_luu" / f"{p.stem}.da_xoa.{int(time.time())}.json"))
    return jsonify({"ok": True})


@app.route("/api/last")
def api_last():
    f = DU_AN / ".gan_nhat"
    return jsonify({"name": f.read_text(encoding="utf-8").strip() if f.exists() else None})


def free_port(start=8765):
    import socket
    for port in range(start, start + 20):
        with socket.socket() as s:
            if s.connect_ex(("127.0.0.1", port)) != 0: return port
    return start


if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8765))
    print(f"\n  CỖ MÁY EDIT THUỶ LÊ đang chạy:  http://localhost:{port}\n", flush=True)
    app.run(host="127.0.0.1", port=port, threaded=True, debug=False)
