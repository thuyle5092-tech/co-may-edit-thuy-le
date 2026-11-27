#!/usr/bin/env python3
"""Bộ cài tự kiểm tra của CỖ MÁY EDIT: máy đã có gì, còn thiếu gì, cần tải bao nhiêu — rồi tự đề xuất và cài.
Chỉ dùng thư viện chuẩn của Python (chạy được cả khi chưa cài gì). Chạy lại bao nhiêu lần cũng được: thứ gì có rồi thì bỏ qua.

  python cai_dat.py --kiem-tra          Chỉ kiểm tra và in kế hoạch (không cài gì). Mã thoát: 0 = đã sẵn sàng, 2 = còn thiếu, 3 = không cài được (xem lý do).
  python cai_dat.py --cai               Hỏi "Đồng ý cài?" rồi cài phần còn thiếu.
  python cai_dat.py --cai --yes         Cài luôn không hỏi (dành cho agent AI SAU KHI người dùng đã đồng ý).
  python cai_dat.py --kiem-tra --json   In kế hoạch dạng JSON (cho agent AI đọc).
"""
import argparse, importlib.util, json, os, platform, shutil, subprocess, sys, time, urllib.request
from pathlib import Path

try: sys.stdout.reconfigure(encoding="utf-8"); sys.stderr.reconfigure(encoding="utf-8")
except Exception: pass
ROOT = Path(__file__).resolve().parent
IS_WIN = os.name == "nt"
IS_MAC = sys.platform == "darwin"
VENV = ROOT / ".venv"
VPY = VENV / ("Scripts/python.exe" if IS_WIN else "bin/python")
BIN = ROOT / "bin"
FFMPEG = BIN / ("ffmpeg.exe" if IS_WIN else "ffmpeg")
FONT_DIR = ROOT / "app/web/fonts"
STATE = ROOT / "cache/cai_dat_trang_thai.json"
FONT_NAMES = [f"BeVietnamPro-{w}{s}" for w in ("Thin", "ExtraLight", "Light", "Regular", "Medium", "SemiBold", "Bold", "ExtraBold", "Black") for s in ("", "Italic")]
FONT_NAMES = [n.replace("RegularItalic", "Italic") if n.endswith("RegularItalic") else n for n in FONT_NAMES]
FONT_URL = "https://raw.githubusercontent.com/google/fonts/main/ofl/bevietnampro/{}.ttf"
DIRS = ["du_an", "nhap_vao", "media", "xuat_ra", "cache", "models", "bin", "thu_vien/nhac", "thu_vien/sfx"]
PY_IMPORTS = ["flask", "PIL", "numpy", "scipy", "imageio_ffmpeg", "huggingface_hub", "faster_whisper"] + (["mlx_whisper"] if IS_MAC and platform.machine() == "arm64" else [])


def say(*a): print(*a, flush=True)


def run(cmd, **kw):
    say("   $ " + " ".join(str(c) for c in cmd))
    return subprocess.run([str(c) for c in cmd], **kw)


# ---------------------------------------------------------------- thông tin máy
def ram_gb():
    try:
        if IS_WIN:
            import ctypes
            class MS(ctypes.Structure):
                _fields_ = [("l", ctypes.c_ulong), ("m", ctypes.c_ulong), ("tp", ctypes.c_ulonglong), ("ap", ctypes.c_ulonglong), ("a", ctypes.c_ulonglong), ("b", ctypes.c_ulonglong), ("c", ctypes.c_ulonglong), ("d", ctypes.c_ulonglong), ("e", ctypes.c_ulonglong)]
            m = MS(); m.l = ctypes.sizeof(MS); ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m)); return m.tp / 2 ** 30
        if IS_MAC: return int(subprocess.run(["sysctl", "-n", "hw.memsize"], capture_output=True, text=True).stdout) / 2 ** 30
        for l in open("/proc/meminfo"):
            if l.startswith("MemTotal"): return int(l.split()[1]) / 2 ** 20
    except Exception: pass
    return None


def has_nvidia():
    exe = shutil.which("nvidia-smi")
    if not exe: return None
    try:
        r = subprocess.run([exe, "--query-gpu=name", "--format=csv,noheader"], capture_output=True, text=True, timeout=15)
        return r.stdout.strip().splitlines()[0] if r.returncode == 0 and r.stdout.strip() else None
    except Exception: return None


def machine_info():
    free = shutil.disk_usage(ROOT).free / 2 ** 30
    return {"he_dieu_hanh": f"{platform.system()} {platform.release()} ({platform.machine()})", "ram_gb": round(ram_gb() or 0, 1), "o_dia_trong_gb": round(free, 1),
            "nvidia": has_nvidia(), "apple_silicon": IS_MAC and platform.machine() == "arm64", "python_dang_chay": sys.version.split()[0]}


def online(host):
    try: urllib.request.urlopen(host, timeout=10); return True
    except Exception: return False


# ---------------------------------------------------------------- tìm uv
def uv_cmd():
    u = shutil.which("uv")
    if u: return [u]
    for p in (Path.home() / ".local/bin" / ("uv.exe" if IS_WIN else "uv"), Path.home() / ".cargo/bin" / ("uv.exe" if IS_WIN else "uv")):
        if p.exists(): return [str(p)]
    if importlib.util.find_spec("uv") is not None: return [sys.executable, "-m", "uv"]
    return None


def install_uv():
    """uv = trình quản lý Python nhỏ (~20 MB, không cần quyền quản trị), tự tải Python 3.12 đúng bản."""
    r = subprocess.run([sys.executable, "-m", "pip", "install", "--user", "-q", "uv"], capture_output=True, text=True)
    if r.returncode == 0 and uv_cmd(): return True
    if IS_WIN: run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", "irm https://astral.sh/uv/install.ps1 | iex"])
    else: run(["sh", "-c", "curl -LsSf https://astral.sh/uv/install.sh | sh"])
    return uv_cmd() is not None


# ---------------------------------------------------------------- các bước
def venv_ok(): return VPY.exists() and subprocess.run([str(VPY), "-c", "import sys; assert (3, 9) <= sys.version_info[:2] <= (3, 13)"], capture_output=True).returncode == 0


def py_missing():
    if not venv_ok(): return list(PY_IMPORTS)
    code = "import importlib.util as u; print(' '.join(m for m in %r if u.find_spec(m) is None))" % (PY_IMPORTS,)
    r = subprocess.run([str(VPY), "-c", code], capture_output=True, text=True)
    return r.stdout.split() if r.returncode == 0 else list(PY_IMPORTS)


def ffmpeg_ok():
    try: return FFMPEG.exists() and subprocess.run([str(FFMPEG), "-version"], capture_output=True, timeout=20).returncode == 0
    except Exception: return False


def fonts_missing(): return [n for n in FONT_NAMES if not (FONT_DIR / f"{n}.ttf").exists() or (FONT_DIR / f"{n}.ttf").stat().st_size < 1000]


def whisper_plan():
    spec = importlib.util.spec_from_file_location("tai_mo_hinh", ROOT / "app/tools/tai_mo_hinh.py"); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
    c = m.choose()
    if c["engine"] == "mlx": return {"engine": "mlx", "ten": "Whisper large-v3-turbo (MLX, chạy trên chip Apple)", "size": "1,6 GB", "gb": 1.6, "dir": "whisper-large-v3-turbo-mlx"}
    repo, size = m.FASTER_REPOS[c["model"]]
    ten = {"large-v3-turbo": "Whisper large-v3-turbo (dùng card NVIDIA)", "small": "Whisper small (chạy bằng CPU, nhẹ)", "medium": "Whisper medium"}[c["model"]]
    return {"engine": "faster", "ten": ten, "size": size, "gb": float(size.split()[0].replace(",", ".")), "dir": f"faster-whisper-{c['model']}"}


def whisper_ok():
    cfg = ROOT / "models/whisper.json"
    if cfg.exists():
        try: return (ROOT / "models" / json.loads(cfg.read_text(encoding="utf-8"))["dir"]).exists()
        except Exception: return False
    return (ROOT / "models/whisper-large-v3-turbo-mlx").exists()     # bản cài cũ


def assets_ok():
    idx = ROOT / "thu_vien/index.json"
    if not idx.exists(): return False
    try:
        d = json.loads(idx.read_text(encoding="utf-8"))
        return all((ROOT / it["file"]).exists() for g in ("nhac", "sfx") for it in d.get(g, [])) and len(d.get("nhac", [])) > 0
    except Exception: return False


def build_steps():
    wp = whisper_plan()
    pm = py_missing()
    steps = [
        {"id": "python", "ten": "Python 3.12 và môi trường chạy riêng (.venv)", "ok": venv_ok(), "mb": 60 + (20 if uv_cmd() is None else 0),
         "chi_tiet": "tự tải Python 3.12 bằng 'uv' (không cần quyền quản trị)"},
        {"id": "thu_vien", "ten": "Thư viện Python của cỗ máy (Flask, Pillow, numpy, scipy, Whisper…)", "ok": venv_ok() and not pm, "mb": 450,
         "chi_tiet": "thiếu: " + ", ".join(pm) if pm else ""},
        {"id": "ffmpeg", "ten": "ffmpeg (cắt ghép và xuất video MP4)", "ok": ffmpeg_ok(), "mb": 80, "chi_tiet": "lấy bản đóng gói sẵn, không cần cài vào hệ thống"},
        {"id": "phong", "ten": "Phông Be Vietnam Pro (đủ dấu tiếng Việt)", "ok": not fonts_missing(), "mb": 5, "chi_tiet": f"thiếu {len(fonts_missing())} file" if fonts_missing() else ""},
        {"id": "whisper", "ten": f"Mô hình nhận diện giọng nói tiếng Việt: {wp['ten']}", "ok": whisper_ok(), "mb": int(wp["gb"] * 1024), "chi_tiet": f"khoảng {wp['size']}, chỉ tải một lần"},
        {"id": "thu_vien_nhac", "ten": "Nhạc và hiệu ứng âm thanh miễn phí bản quyền (tự tạo trên máy)", "ok": assets_ok(), "mb": 5, "chi_tiet": ""},
    ]
    return steps


# ---------------------------------------------------------------- thực hiện từng bước
def do_python():
    uv = uv_cmd()
    if uv is None:
        say("   Chưa có 'uv' — đang cài (khoảng 20 MB)…")
        if not install_uv(): raise RuntimeError("Không cài được 'uv'. Hãy cài Python 3.12 từ python.org rồi chạy lại.")
        uv = uv_cmd()
    r = run(uv + ["venv", "--python", "3.12", "--seed", "--allow-existing", str(VENV)])
    if r.returncode != 0 or not venv_ok():
        # dự phòng: dùng Python đang chạy nếu phù hợp
        if (3, 10) <= sys.version_info[:2] <= (3, 12): run([sys.executable, "-m", "venv", str(VENV)])
    if not venv_ok(): raise RuntimeError("Không tạo được môi trường Python 3.12.")


def do_thu_vien():
    uv = uv_cmd(); req = ROOT / "app/requirements.txt"
    if uv: r = run(uv + ["pip", "install", "--python", str(VPY), "-r", str(req)])
    else: r = run([str(VPY), "-m", "pip", "install", "-r", str(req)])
    if r.returncode != 0 or py_missing(): raise RuntimeError("Cài thư viện Python chưa thành công (xem thông báo lỗi phía trên).")


def do_ffmpeg():
    BIN.mkdir(exist_ok=True)
    exe = subprocess.run([str(VPY), "-c", "import imageio_ffmpeg;print(imageio_ffmpeg.get_ffmpeg_exe())"], capture_output=True, text=True).stdout.strip()
    if not exe or not Path(exe).exists(): raise RuntimeError("Gói ffmpeg (imageio-ffmpeg) chưa có file chạy.")
    if FFMPEG.exists() or FFMPEG.is_symlink(): FFMPEG.unlink()
    if IS_WIN: shutil.copy2(exe, FFMPEG)
    else: FFMPEG.symlink_to(exe)
    if not ffmpeg_ok(): raise RuntimeError("ffmpeg không chạy được trên máy này.")


def do_phong():
    FONT_DIR.mkdir(parents=True, exist_ok=True)
    for n in fonts_missing():
        try:
            data = urllib.request.urlopen(FONT_URL.format(n), timeout=60).read()
            if len(data) > 1000: (FONT_DIR / f"{n}.ttf").write_bytes(data)
        except Exception as e: say(f"   thiếu {n}: {e}")
    if len(fonts_missing()) > 6: raise RuntimeError("Không tải được phông Be Vietnam Pro (kiểm tra mạng).")


def do_whisper():
    r = run([str(VPY), str(ROOT / "app/tools/tai_mo_hinh.py")])
    if r.returncode != 0 or not whisper_ok(): raise RuntimeError("Tải mô hình giọng nói chưa thành công.")


def do_nhac():
    r = run([str(VPY), str(ROOT / "app/tools/make_assets.py")])
    if r.returncode != 0 or not assets_ok(): raise RuntimeError("Tạo nhạc và hiệu ứng âm thanh chưa thành công.")


DO = {"python": do_python, "thu_vien": do_thu_vien, "ffmpeg": do_ffmpeg, "phong": do_phong, "whisper": do_whisper, "thu_vien_nhac": do_nhac}


def chrome_path():
    """Đường dẫn Google Chrome nếu máy có (cần cho các skill dựng ảnh/hiệu ứng bằng Chrome), không thì None."""
    cands = []
    if IS_WIN:
        for env in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"):
            b = os.environ.get(env)
            if b: cands.append(Path(b) / "Google/Chrome/Application/chrome.exe")
    elif IS_MAC:
        cands += [Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"), Path.home() / "Applications/Google Chrome.app/Contents/MacOS/Google Chrome"]
    for n in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome"):
        w = shutil.which(n)
        if w: cands.append(Path(w))
    for c in cands:
        if c.exists(): return str(c)
    return None


# ---------------------------------------------------------------- báo cáo
def report(steps, info):
    say("\n=== KIỂM TRA MÁY ===")
    say(f"Máy: {info['he_dieu_hanh']} · RAM {info['ram_gb'] or '?'} GB · ổ đĩa còn trống {info['o_dia_trong_gb']} GB" + (f" · card NVIDIA: {info['nvidia']}" if info["nvidia"] else ""))
    say("\nCỗ máy cần:")
    for s in steps:
        say(f"  [{'✓' if s['ok'] else '✗'}] {s['ten']}" + ("" if s["ok"] else f" — cần cài (~{s['mb']} MB)") + (f"  ({s['chi_tiet']})" if s["chi_tiet"] and not s["ok"] else ""))
    todo = [s for s in steps if not s["ok"]]
    need = sum(s["mb"] for s in todo)
    say("\nCòn thiếu: " + (", ".join(s["ten"].split(" (")[0] for s in todo) if todo else "không thiếu gì — đã sẵn sàng."))
    if todo: say(f"Cần tải khoảng {need / 1024:.1f} GB (chỉ lần đầu), cần ổ đĩa trống khoảng {need / 1024 + 1.5:.1f} GB.")
    gpu_note = "Máy có card NVIDIA: nhận diện giọng nói chạy nhanh." if info["nvidia"] else ("Máy Mac chip Apple: nhận diện giọng nói chạy nhanh." if info["apple_silicon"] else "Máy không có card đồ hoạ phù hợp: nhận diện giọng nói chạy bằng CPU, chậm hơn (dùng mô hình nhẹ).")
    say(gpu_note)
    node = shutil.which("node")
    say("Tuỳ chọn: " + ("Node.js đã có (dùng được các skill hiệu ứng Remotion)." if node else "chưa có Node.js — chỉ cần khi dùng skill phong cách có hiệu ứng Remotion; khi đó cỗ máy sẽ đề xuất cài sau."))
    say("Tuỳ chọn: " + ("Google Chrome đã có (cần cho ảnh bìa PNG và hiệu ứng của skill phong cách)." if chrome_path() else "chưa có Google Chrome — hãy cài (miễn phí, google.com/chrome) nếu bạn dùng skill phong cách dựng ảnh bìa hoặc hiệu ứng; cài xong mở lại cỗ máy."))
    return todo, need


def preflight(todo, need, info):
    """Lý do không thể cài (đã nói rõ cho người dùng), hoặc None."""
    if not todo: return None
    if sys.version_info < (3, 8): return "Python quá cũ để chạy bộ cài. Hãy chạy cai_dat.bat / cai_dat.sh."
    if info["o_dia_trong_gb"] < need / 1024 + 1.0: return f"Ổ đĩa không đủ chỗ: còn {info['o_dia_trong_gb']} GB, cần khoảng {need / 1024 + 1.5:.1f} GB. Hãy dọn bớt hoặc chuyển cỗ máy sang ổ khác."
    if not (online("https://pypi.org") and online("https://huggingface.co")): return "Máy chưa kết nối được mạng (cần tải thư viện và mô hình). Hãy kiểm tra mạng rồi chạy lại."
    return None


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--kiem-tra", action="store_true"); ap.add_argument("--cai", action="store_true"); ap.add_argument("--yes", action="store_true"); ap.add_argument("--json", action="store_true")
    a = ap.parse_args()
    for d in DIRS: (ROOT / d).mkdir(parents=True, exist_ok=True)
    info = machine_info(); steps = build_steps()
    if a.json:
        todo = [s["id"] for s in steps if not s["ok"]]
        print(json.dumps({"may": info, "buoc": steps, "con_thieu": todo, "ssan_sang": not todo, "can_tai_mb": sum(s["mb"] for s in steps if not s["ok"])}, ensure_ascii=False, indent=1)); sys.exit(0 if not todo else 2)
    todo, need = report(steps, info)
    if not a.cai:
        if not todo: say("\nĐã sẵn sàng. Mở cỗ máy bằng: Mo-Co-May-Edit (bấm đúp) hoặc  python mo_co_may.py"); sys.exit(0)
        say("\nChưa cài gì cả. Để cài phần còn thiếu, chạy lại với --cai."); sys.exit(2)
    if not todo: say("\nĐã sẵn sàng, không cần cài thêm."); sys.exit(0)
    why = preflight(todo, need, info)
    if why: say("\n✗ " + why); sys.exit(3)
    if not a.yes:
        if input("\nBạn đồng ý cài các mục trên không? (g = đồng ý, phím khác = thôi): ").strip().lower() not in ("g", "y", "co", "có", "yes", "dong y", "đồng ý"):
            say("Đã huỷ, chưa cài gì."); sys.exit(2)
    t0 = time.time(); failed = None
    for s in steps:
        if s["ok"]: continue
        say(f"\n==> {s['ten']}")
        try: DO[s["id"]]()
        except Exception as e: failed = (s["ten"], str(e)); say(f"✗ Lỗi: {e}"); break
        say("   xong.")
    STATE.parent.mkdir(exist_ok=True)
    final = build_steps()
    STATE.write_text(json.dumps({"thoi_gian": time.strftime("%Y-%m-%d %H:%M:%S"), "may": info, "sẵn_sàng": all(s["ok"] for s in final), "loi": failed}, ensure_ascii=False, indent=1), encoding="utf-8")
    if failed or not all(s["ok"] for s in final):
        say(f"\n✗ Chưa cài xong ({failed[0] if failed else 'còn thiếu'}). Chạy lại lệnh cài để thử tiếp — phần đã xong sẽ được bỏ qua."); sys.exit(3)
    say(f"\n✓ CÀI XONG sau {int(time.time() - t0)} giây. Mở cỗ máy bằng: Mo-Co-May-Edit (bấm đúp) hoặc  python mo_co_may.py")


if __name__ == "__main__":
    main()
