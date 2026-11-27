"""Tải mô hình Whisper về thư mục models/ và ghi models/whisper.json (engine + thư mục) cho máy chủ biết dùng cái nào.

  python tai_mo_hinh.py                       # mặc định: Mac chip Apple -> mlx large-v3-turbo; máy khác -> faster-whisper theo phần cứng
  python tai_mo_hinh.py --engine mlx
  python tai_mo_hinh.py --engine faster --model large-v3-turbo|medium|small
  python tai_mo_hinh.py --dry-run             # chỉ in ra sẽ tải gì (dung lượng ước tính), không tải
"""
import argparse, json, pathlib, platform, shutil, subprocess, sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
MODELS = ROOT / "models"
FASTER_REPOS = {"large-v3-turbo": ("deepdml/faster-whisper-large-v3-turbo-ct2", "1,6 GB"), "medium": ("Systran/faster-whisper-medium", "1,5 GB"),
                "small": ("Systran/faster-whisper-small", "0,5 GB")}
MLX = ("mlx-community/whisper-large-v3-turbo", "whisper-large-v3-turbo-mlx", "1,6 GB")


def apple_silicon(): return sys.platform == "darwin" and platform.machine() == "arm64"


def has_cuda():
    exe = shutil.which("nvidia-smi")
    if not exe: return False
    try: return subprocess.run([exe, "-L"], capture_output=True, text=True, timeout=15).returncode == 0
    except Exception: return False


def choose():
    """Chọn engine/mô hình theo phần cứng: Mac chip Apple -> MLX turbo; có NVIDIA -> faster turbo (CUDA); còn lại -> faster small (CPU, int8)."""
    if apple_silicon(): return {"engine": "mlx", "model": "large-v3-turbo"}
    if has_cuda(): return {"engine": "faster", "model": "large-v3-turbo", "device": "cuda", "compute": "float16"}
    return {"engine": "faster", "model": "small", "device": "cpu", "compute": "int8"}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--engine", choices=["mlx", "faster"]); ap.add_argument("--model", choices=list(FASTER_REPOS)); ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    cfg = choose()
    if a.engine: cfg["engine"] = a.engine
    if a.model: cfg["model"] = a.model
    if cfg["engine"] == "mlx": cfg = {"engine": "mlx", "model": "large-v3-turbo", "dir": MLX[1], "repo": MLX[0], "size": MLX[2]}
    else:
        cfg.setdefault("device", "cpu"); cfg.setdefault("compute", "int8")
        repo, size = FASTER_REPOS[cfg["model"]]; cfg.update({"dir": f"faster-whisper-{cfg['model']}", "repo": repo, "size": size})
    print(json.dumps(cfg, ensure_ascii=False))
    if a.dry_run: return
    from huggingface_hub import snapshot_download
    MODELS.mkdir(exist_ok=True)
    snapshot_download(repo_id=cfg["repo"], local_dir=str(MODELS / cfg["dir"]))
    (MODELS / "whisper.json").write_text(json.dumps(cfg, ensure_ascii=False, indent=1), encoding="utf-8")
    print("OK", MODELS / cfg["dir"])


if __name__ == "__main__":
    main()
