"""Chép lời tiếng Việt bằng Whisper. Engine do bộ cài chọn theo phần cứng và ghi ở models/whisper.json:
mlx (Mac chip Apple, large-v3-turbo) hoặc faster-whisper (Windows/Linux/Mac Intel; có NVIDIA thì CUDA, không thì CPU).
Chạy: python transcribe_worker.py <âm thanh.wav> <kết quả.json> <chế_độ: sach|um>
In ra stdout các dòng JSON {"progress":0..1}. Kết quả ghi vào file JSON.
"""
import sys, json, os, pathlib, time

ROOT = pathlib.Path(__file__).resolve().parents[1]
MODELS = ROOT / "models"


def load_cfg():
    f = MODELS / "whisper.json"
    if f.exists():
        try: return json.loads(f.read_text(encoding="utf-8"))
        except Exception: pass
    return {"engine": "mlx", "dir": "whisper-large-v3-turbo-mlx"}      # máy cài bản cũ (chỉ có mô hình MLX)


CFG = load_cfg()
MODEL_DIR = MODELS / CFG.get("dir", "whisper-large-v3-turbo-mlx")
PROMPT_UM = "Ừm... ờ... thì... à... ừ. Xin chào các bạn, hôm nay mình sẽ chia sẻ. Ờ, ừm, thì mình bắt đầu nhé."


def emit(p):
    print(json.dumps({"progress": round(float(p), 4)}), flush=True)


def run_mlx(wav, mode):
    import mlx_whisper
    tr = sys.modules['mlx_whisper.transcribe']

    class Bar:
        def __init__(self, total=None, **kw): self.total = total or 1; self.n = 0
        def update(self, k=1): self.n += k; emit(min(0.99, self.n / self.total))
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def close(self): pass
    tr.tqdm.tqdm = Bar
    kw = dict(path_or_hf_repo=str(MODEL_DIR), language="vi", word_timestamps=True, verbose=False,
              condition_on_previous_text=False, temperature=0.0, hallucination_silence_threshold=2.0)
    if mode == "um": kw["initial_prompt"] = PROMPT_UM
    return mlx_whisper.transcribe(wav, **kw)


def run_faster(wav, mode):
    from faster_whisper import WhisperModel
    src = str(MODEL_DIR) if CFG.get("engine") == "faster" and MODEL_DIR.exists() else "small"
    dev, comp = (CFG.get("device", "cpu"), CFG.get("compute", "int8")) if src != "small" else ("cpu", "int8")

    def go(device, compute):
        model = WhisperModel(src, device=device, compute_type=compute)
        segs, info = model.transcribe(wav, language="vi", word_timestamps=True, vad_filter=False,
                                      initial_prompt=PROMPT_UM if mode == "um" else None, condition_on_previous_text=False)
        out = []
        for s in segs:
            out.append({"start": s.start, "end": s.end, "text": s.text,
                        "words": [{"word": w.word, "start": w.start, "end": w.end} for w in (s.words or [])]})
            emit(min(0.99, s.end / max(info.duration, 1)))
        return {"segments": out}
    try:
        return go(dev, comp)
    except Exception as e:
        if dev == "cpu": raise
        # card NVIDIA nhưng thiếu thư viện CUDA (hay gặp trên Windows) → chạy lại bằng CPU, chậm hơn nhưng vẫn ra kết quả
        print(json.dumps({"log": f"Không dùng được card đồ hoạ ({str(e)[:120]}); chuyển sang CPU"}), flush=True)
        return go("cpu", "int8")


def main():
    wav, outp, mode = sys.argv[1], sys.argv[2], (sys.argv[3] if len(sys.argv) > 3 else "sach")
    t0 = time.time(); engine = CFG.get("engine", "mlx")
    if engine == "faster":
        engine = "faster-whisper"; res = run_faster(wav, mode)
    else:
        try:
            if not MODEL_DIR.exists(): raise RuntimeError("chưa có mô hình MLX")
            res = run_mlx(wav, mode)
        except Exception as e:  # dự phòng
            print(json.dumps({"log": f"MLX lỗi ({e}); chuyển sang faster-whisper"}), flush=True)
            engine = "faster-whisper"; res = run_faster(wav, mode)
    segs = []
    for s in res.get("segments", []):
        words = [{"w": w.get("word", "").strip(), "s": float(w["start"]), "e": float(w["end"])} for w in s.get("words", []) if w.get("word", "").strip()]
        txt = s.get("text", "").strip()
        if not txt: continue
        segs.append({"s": float(s["start"]), "e": float(s["end"]), "text": txt, "words": words})
    pathlib.Path(outp).write_text(json.dumps({"engine": engine, "mode": mode, "seconds": round(time.time() - t0, 1), "segments": segs}, ensure_ascii=False), encoding="utf-8")
    emit(1.0)


if __name__ == "__main__":
    main()
