#!/usr/bin/env python3
"""Mở CỖ MÁY EDIT trong trình duyệt (Windows / Mac / Linux). Chưa cài đủ thì chạy bộ cài trước.
  python mo_co_may.py            (hoặc bấm đúp Mo-Co-May-Edit.bat / Mo-Co-May-Edit.command)
"""
import json, os, subprocess, sys, time, urllib.request, webbrowser
from pathlib import Path

try: sys.stdout.reconfigure(encoding="utf-8")
except Exception: pass
ROOT = Path(__file__).resolve().parent
VPY = ROOT / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")


def status(port):
    try: return json.loads(urllib.request.urlopen(f"http://127.0.0.1:{port}/api/status", timeout=2).read().decode("utf-8"))
    except Exception: return None


def port_busy(port):
    import socket
    with socket.socket() as s: return s.connect_ex(("127.0.0.1", port)) == 0


def main():
    if not VPY.exists() or subprocess.run([sys.executable, str(ROOT / "cai_dat.py"), "--kiem-tra", "--json"], capture_output=True).returncode != 0:
        print("Cỗ máy chưa cài đủ — chạy bộ cài tự kiểm tra…")
        r = subprocess.run([sys.executable, str(ROOT / "cai_dat.py"), "--cai"])
        if r.returncode != 0: sys.exit(r.returncode)
    py = str(VPY) if VPY.exists() else sys.executable
    port = 8765
    while True:
        st = status(port)
        if st and "CỖ MÁY" in st.get("name", ""):
            print(f"Cỗ máy đã chạy sẵn: http://localhost:{port}"); webbrowser.open(f"http://localhost:{port}"); return
        if not port_busy(port): break
        port += 1
    env = dict(os.environ, PORT=str(port))
    srv = subprocess.Popen([py, str(ROOT / "app/server.py")], env=env, cwd=str(ROOT))
    for _ in range(60):
        if status(port): break
        time.sleep(0.5)
    print(f"\nCỖ MÁY EDIT đang chạy: http://localhost:{port}   (đóng cửa sổ này hoặc nhấn Ctrl+C để tắt)\n")
    webbrowser.open(f"http://localhost:{port}")
    try: srv.wait()
    except KeyboardInterrupt: srv.terminate()


if __name__ == "__main__":
    main()
