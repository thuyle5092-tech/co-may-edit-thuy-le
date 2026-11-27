"""Tạo nhạc nền và hiệu ứng âm thanh MIỄN PHÍ BẢN QUYỀN bằng cách tự tổng hợp (numpy).
Toàn bộ âm thanh do chương trình này tự sinh ra nên không dính bản quyền của ai.
Chạy:  .venv/bin/python app/tools/make_assets.py
"""
import json, subprocess, sys, pathlib
import numpy as np
from scipy.signal import lfilter, butter, fftconvolve

ROOT = pathlib.Path(__file__).resolve().parents[2]
FFMPEG = str(next((p for p in (ROOT / "bin" / "ffmpeg.exe", ROOT / "bin" / "ffmpeg") if p.exists()), ROOT / "bin" / "ffmpeg"))
SR = 44100
rng = np.random.default_rng(7)


def t_of(n): return np.arange(n) / SR
def midi(m): return 440.0 * 2 ** ((m - 69) / 12)


def adsr(n, a=0.01, d=0.1, s=0.7, r=0.1):
    a, d, r = int(a * SR), int(d * SR), int(r * SR)
    e = np.ones(n) * s
    a = min(a, n); e[:a] = np.linspace(0, 1, a, endpoint=False) if a else e[:a]
    d2 = min(d, n - a)
    if d2 > 0: e[a:a + d2] = np.linspace(1, s, d2)
    r = min(r, n)
    if r > 0: e[n - r:] *= np.linspace(1, 0, r)
    return e


def lp(x, fc, order=2):
    b, a = butter(order, min(fc, SR / 2 - 100) / (SR / 2), "low"); return lfilter(b, a, x)
def hp(x, fc, order=2):
    b, a = butter(order, fc / (SR / 2), "high"); return lfilter(b, a, x)
def bp(x, lo, hi, order=2):
    b, a = butter(order, [lo / (SR / 2), min(hi, SR / 2 - 100) / (SR / 2)], "band"); return lfilter(b, a, x)


def saw(f, n, harm=12):
    t = t_of(n); y = np.zeros(n)
    for k in range(1, harm + 1):
        if f * k > 9000: break
        y += np.sin(2 * np.pi * f * k * t) / k
    return y * 0.6


def epiano(f, dur, vel=1.0):
    n = int(dur * SR); t = t_of(n)
    mod = np.sin(2 * np.pi * f * 1.0 * t) * np.exp(-t * 5) * 1.8
    y = np.sin(2 * np.pi * f * t + mod) * np.exp(-t * 2.2) + 0.25 * np.sin(2 * np.pi * f * 2 * t) * np.exp(-t * 4)
    return y * adsr(n, 0.004, 0.05, 1.0, 0.08) * vel


def bell(f, dur, vel=1.0):
    n = int(dur * SR); t = t_of(n)
    y = np.sin(2 * np.pi * f * t + 3 * np.exp(-t * 7) * np.sin(2 * np.pi * f * 3.5 * t)) * np.exp(-t * 3.2)
    return y * adsr(n, 0.002, 0.05, 1.0, 0.1) * vel


def pluck(f, dur, vel=1.0):
    n = int(dur * SR); d = int(SR / f); buf = rng.uniform(-1, 1, d); out = np.zeros(n)
    for i in range(n):
        out[i] = buf[i % d]
        buf[i % d] = 0.4975 * (buf[i % d] + buf[(i + 1) % d])
    return out * vel * adsr(n, 0.001, 0.02, 1.0, 0.05)


def pad(freqs, dur, vel=1.0, cutoff=1400):
    n = int(dur * SR); y = np.zeros(n)
    for f in freqs:
        for det in (-0.004, 0.0, 0.004):
            y += saw(f * (1 + det), n, 8)
    y = lp(y, cutoff) * adsr(n, dur * 0.35, 0.1, 0.8, dur * 0.35) * vel / (len(freqs) * 2.2)
    return y


def kick(vel=1.0, dur=0.35):
    n = int(dur * SR); t = t_of(n)
    f = 45 + 110 * np.exp(-t * 28)
    ph = 2 * np.pi * np.cumsum(f) / SR
    return np.sin(ph) * np.exp(-t * 9) * vel


def snare(vel=1.0, dur=0.22):
    n = int(dur * SR); t = t_of(n)
    return (bp(rng.uniform(-1, 1, n), 1500, 7000) * np.exp(-t * 20) * 0.8 + np.sin(2 * np.pi * 190 * t) * np.exp(-t * 25) * 0.4) * vel


def clap(vel=1.0):
    n = int(0.25 * SR); t = t_of(n); y = np.zeros(n)
    for off in (0, 0.012, 0.026):
        o = int(off * SR); seg = bp(rng.uniform(-1, 1, n - o), 900, 4500) * np.exp(-t[: n - o] * 38); y[o:] += seg
    return y * vel * 0.7


def hat(vel=1.0, dur=0.06):
    n = int(dur * SR); t = t_of(n)
    return hp(rng.uniform(-1, 1, n), 7000) * np.exp(-t * 70) * vel * 0.5


def bass808(f, dur, vel=1.0):
    n = int(dur * SR); t = t_of(n)
    y = np.sin(2 * np.pi * f * t + 0.5 * np.sin(2 * np.pi * f * t) * np.exp(-t * 8)) * adsr(n, 0.003, 0.1, 0.85, 0.12)
    return np.tanh(y * 1.8) * 0.7 * vel


def bass_pluck(f, dur, vel=1.0):
    n = int(dur * SR)
    return lp(saw(f, n, 6), 500) * adsr(n, 0.005, 0.12, 0.5, 0.06) * vel


def reverb(x, wet=0.22, tau=0.5, length=1.6):
    n = int(length * SR); t = t_of(n)
    ir = rng.standard_normal(n) * np.exp(-t / tau); ir = lp(ir, 5000); ir /= np.sqrt(np.sum(ir ** 2))
    if x.ndim == 1: return x * (1 - wet) + fftconvolve(x, ir)[: len(x)] * wet * 0.5
    return np.stack([reverb(x[:, c], wet, tau, length) for c in range(x.shape[1])], axis=1)


class Mix:
    def __init__(self, secs):
        self.n = int(secs * SR); self.L = np.zeros(self.n); self.R = np.zeros(self.n)
    def add(self, at, sig, gain=1.0, pan=0.0):
        i = int(at * SR)
        if i >= self.n: return
        m = min(len(sig), self.n - i)
        self.L[i:i + m] += sig[:m] * gain * (1 - max(pan, 0))
        self.R[i:i + m] += sig[:m] * gain * (1 + min(pan, 0))
    def done(self, fade=1.5, wet=0.2, tau=0.5):
        x = np.stack([self.L, self.R], axis=1)
        x = reverb(x, wet, tau)
        x = np.tanh(x * 1.1)
        f = int(fade * SR); x[-f:] *= np.linspace(1, 0, f)[:, None]
        x[:int(0.01 * SR)] *= np.linspace(0, 1, int(0.01 * SR))[:, None]
        return x / max(1e-6, np.abs(x).max()) * 0.85


def save_mp3(x, path, bitrate="160k"):
    pcm = (np.clip(x, -1, 1) * 32767).astype("<i2").tobytes()
    subprocess.run([FFMPEG, "-y", "-loglevel", "error", "-f", "s16le", "-ar", str(SR), "-ac", str(x.shape[1] if x.ndim > 1 else 1),
                    "-i", "pipe:0", "-c:a", "libmp3lame", "-b:a", bitrate, str(path)], input=pcm, check=True)


# ---------- NHẠC ----------
def song_lofi(secs=48):
    bpm = 78; beat = 60 / bpm; m = Mix(secs)
    chords = [[57, 60, 64, 67], [53, 57, 60, 64], [48, 52, 55, 59], [55, 59, 62, 64]]  # Am7 Fmaj7 Cmaj7 G6
    bar = beat * 4; nb = int(secs / bar)
    for b in range(nb):
        ch = chords[b % 4]; t0 = b * bar
        for k, nt in enumerate(ch):
            m.add(t0 + k * beat * 0.5 * 0.0, epiano(midi(nt + 12), bar * 0.95), 0.18, pan=(k - 1.5) * 0.15)
        for q in range(8):
            if q % 2 == 0 or q == 5: m.add(t0 + q * beat * 0.5, epiano(midi(ch[(q // 2) % 4] + 24), beat * 0.9), 0.07, pan=0.3)
        m.add(t0, bass_pluck(midi(ch[0] - 12), beat * 1.8), 0.45); m.add(t0 + beat * 2.5, bass_pluck(midi(ch[0] - 12), beat * 1.2), 0.35)
        m.add(t0, kick(), 0.8); m.add(t0 + beat * 2.5, kick(), 0.6)
        m.add(t0 + beat, snare(), 0.45); m.add(t0 + beat * 3, snare(), 0.45)
        for q in range(8): m.add(t0 + q * beat * 0.5 + (0.03 if q % 2 else 0), hat(0.7 if q % 2 else 1.0), 0.4)
    noise = lp(rng.uniform(-1, 1, m.n), 3500) * 0.012
    m.L += noise; m.R += noise
    return m.done(fade=2.0, wet=0.25)


def song_fun(secs=44):
    bpm = 112; beat = 60 / bpm; m = Mix(secs)
    prog = [([48, 52, 55], 36), ([43, 47, 50], 31), ([45, 48, 52], 33), ([41, 45, 48], 29)]
    bar = beat * 4; nb = int(secs / bar)
    for b in range(nb):
        ch, bs = prog[b % 4]; t0 = b * bar
        arp = [ch[0] + 12, ch[1] + 12, ch[2] + 12, ch[1] + 12, ch[2] + 12, ch[1] + 12, ch[0] + 24, ch[1] + 12]
        for q in range(8): m.add(t0 + q * beat * 0.5, pluck(midi(arp[q]), beat * 0.9), 0.5, pan=-0.2 if q % 2 else 0.2)
        for q in (0, 1.5, 2, 3.5): m.add(t0 + q * beat, bass_pluck(midi(bs), beat * 0.7), 0.5)
        m.add(t0, kick(), 0.7); m.add(t0 + beat * 2, kick(), 0.7)
        m.add(t0 + beat, clap(), 0.5); m.add(t0 + beat * 3, clap(), 0.5)
        for q in range(8): m.add(t0 + q * beat * 0.5, hat(1.0 if q % 2 else 0.6), 0.35)
    return m.done(fade=2.0, wet=0.12, tau=0.3)


def song_cinematic(secs=50):
    m = Mix(secs); beat = 60 / 60
    prog = [[45, 52, 57, 60], [41, 48, 53, 57], [48, 55, 60, 64], [43, 50, 55, 59]]
    dur = 12.5
    for i in range(4):
        m.add(i * dur - 0.0 if i else 0, pad([midi(n) for n in prog[i]], dur + 3, 1.0, cutoff=1100), 0.7)
        m.add(i * dur, np.sin(2 * np.pi * midi(prog[i][0] - 12) * t_of(int((dur + 1) * SR))) * adsr(int((dur + 1) * SR), 3, 1, 0.8, 3), 0.35)
        for k in range(8): m.add(i * dur + k * 1.5 + 0.2, bell(midi(prog[i][(k * 3) % 4] + 24), 3.0), 0.07, pan=(-1) ** k * 0.4)
    for k in range(0, int(secs), 4): m.add(k, kick(1.0, 0.6) * 0.8, 0.35)
    return m.done(fade=3.0, wet=0.4, tau=1.1)


def song_hiphop(secs=44):
    bpm = 92; beat = 60 / bpm; m = Mix(secs); bar = beat * 4; nb = int(secs / bar)
    roots = [36, 36, 39, 34]
    for b in range(nb):
        t0 = b * bar; r = roots[b % 4]
        for q in (0, 1.75, 2.5): m.add(t0 + q * beat, kick(), 0.85)
        m.add(t0 + beat, snare(), 0.6); m.add(t0 + beat * 3, snare(), 0.6)
        m.add(t0, bass808(midi(r), beat * 1.6), 0.8); m.add(t0 + beat * 2.5, bass808(midi(r + 7), beat * 1.2), 0.6)
        for q in range(16): m.add(t0 + q * beat * 0.25, hat(0.5 + 0.5 * (q % 4 == 0)), 0.3 if q % 8 != 7 else 0.5)
        for k, nt in enumerate([r + 24, r + 27, r + 31, r + 34]): m.add(t0 + k * beat, bell(midi(nt), beat * 1.2), 0.14, pan=0.3 * (-1) ** k)
    return m.done(fade=2.0, wet=0.15, tau=0.4)


def song_focus(secs=46):
    bpm = 100; beat = 60 / bpm; m = Mix(secs); bar = beat * 4; nb = int(secs / bar)
    prog = [[60, 64, 67, 71], [57, 60, 64, 67], [53, 57, 60, 64], [55, 59, 62, 65]]
    for b in range(nb):
        ch = prog[b % 4]; t0 = b * bar
        m.add(t0, pad([midi(n - 12) for n in ch], bar + 1.0, 0.8, cutoff=900), 0.5)
        pat = [0, 1, 2, 3, 2, 1, 2, 3]
        for q in range(8): m.add(t0 + q * beat * 0.5, epiano(midi(ch[pat[q]] + 12), beat * 1.0), 0.2, pan=(q % 4 - 1.5) * 0.18)
        m.add(t0, bass_pluck(midi(ch[0] - 24), beat * 3.5), 0.4)
        if b % 2: m.add(t0 + beat * 2, kick(), 0.3)
    return m.done(fade=2.5, wet=0.3, tau=0.7)


MUSIC = [
    ("lofi-thu-gian", "Lo-fi Thư Giãn", song_lofi),
    ("vui-tuoi", "Vui Tươi Năng Lượng", song_fun),
    ("dien-anh", "Điện Ảnh Hùng Tráng", song_cinematic),
    ("hiphop-nang-dong", "Hip-hop Năng Động", song_hiphop),
    ("tap-trung", "Tập Trung Làm Việc", song_focus),
]


# ---------- HIỆU ỨNG ÂM THANH ----------
def sweep_noise(dur, f0, f1, q=0.25, rise=False):
    n = int(dur * SR); noise = rng.uniform(-1, 1, n); out = np.zeros(n); blk = 512
    zi = None
    for i in range(0, n, blk):
        fc = f0 * (f1 / f0) ** (i / n); lo = max(fc * (1 - q), 60); hi = min(fc * (1 + q) + 100, SR / 2 - 200)
        b, a = butter(2, [lo / (SR / 2), hi / (SR / 2)], "band")
        seg = noise[i:i + blk]
        if zi is None or len(zi) != max(len(a), len(b)) - 1: zi = np.zeros(max(len(a), len(b)) - 1)
        y, zi = lfilter(b, a, seg, zi=zi); out[i:i + blk] = y
    t = np.linspace(0, 1, n)
    env = (t ** 2 if rise else np.sin(np.pi * t) ** 1.5)
    return out * env


def sfx_whoosh(): x = sweep_noise(0.9, 300, 4500, 0.6); return x / np.abs(x).max() * 0.9
def sfx_swipe(): x = sweep_noise(0.4, 800, 6000, 0.7); return x / np.abs(x).max() * 0.8
def sfx_riser(): x = sweep_noise(2.5, 200, 7000, 0.5, rise=True); return x / np.abs(x).max() * 0.9
def sfx_pop():
    n = int(0.18 * SR); t = t_of(n); f = 200 + 700 * np.exp(-t * 40)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 28) * 0.9
def sfx_click():
    n = int(0.06 * SR); t = t_of(n)
    return (hp(rng.uniform(-1, 1, n), 2500) * np.exp(-t * 180) + np.sin(2 * np.pi * 1800 * t) * np.exp(-t * 120) * 0.5) * 0.8
def sfx_ting():
    a = bell(1568, 1.6); b = bell(2349, 1.2); a[:len(b)] += 0.4 * b
    return a / np.abs(a).max() * 0.8
def sfx_dingdong():
    a = bell(988, 1.0); b = bell(740, 1.6); y = np.zeros(int(2.4 * SR)); y[:len(a)] += a; y[int(0.55 * SR):int(0.55 * SR) + len(b)] += b
    return y / np.abs(y).max() * 0.8
def sfx_notify():
    y = np.zeros(int(1.0 * SR))
    for i, f in enumerate((659, 880)): s = pluck(f, 0.5) * 1.5; o = int(i * 0.14 * SR); y[o:o + len(s)] += s
    return y / np.abs(y).max() * 0.8
def sfx_boom():
    n = int(2.0 * SR); t = t_of(n); f = 28 + 90 * np.exp(-t * 6)
    y = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 2.2) + lp(rng.uniform(-1, 1, n), 400) * np.exp(-t * 6) * 0.8
    return np.tanh(y * 1.5) * 0.9
def sfx_camera():
    y = np.zeros(int(0.5 * SR))
    for off in (0.0, 0.09):
        c = sfx_click(); o = int(off * SR); y[o:o + len(c)] += c * 1.2
    y += hp(rng.uniform(-1, 1, len(y)), 4000) * np.exp(-t_of(len(y)) * 25) * 0.15
    return y / np.abs(y).max() * 0.8
def sfx_applause():
    n = int(3.0 * SR); y = np.zeros(n)
    for _ in range(260):
        o = int(rng.uniform(0, 2.6) * SR); m = int(rng.uniform(0.01, 0.04) * SR); seg = bp(rng.uniform(-1, 1, m + 200), 1000, 6000)[:m] * np.exp(-np.arange(m) / (m / 4))
        env = np.sin(np.pi * min(o / n * 1.0, 1.0)) ** 0.5
        y[o:o + m] += seg[:max(0, min(m, n - o))] * rng.uniform(0.3, 1.0)
    y = lp(y, 7000) * np.concatenate([np.linspace(0, 1, int(0.3 * SR)), np.ones(n - int(0.8 * SR)), np.linspace(1, 0, int(0.5 * SR))])
    return y / np.abs(y).max() * 0.85

SFX = [
    ("whoosh", "Vút (Whoosh)", sfx_whoosh), ("swipe", "Vuốt nhẹ", sfx_swipe), ("riser", "Tăng dần (Riser)", sfx_riser),
    ("pop", "Bóng nổ (Pop)", sfx_pop), ("click", "Cú nhấp", sfx_click), ("ting", "Chuông ting", sfx_ting),
    ("dingdong", "Ding-dong", sfx_dingdong), ("thong-bao", "Thông báo", sfx_notify), ("boom", "Tiếng nổ trầm", sfx_boom),
    ("may-anh", "Chụp ảnh", sfx_camera), ("vo-tay", "Vỗ tay", sfx_applause),
]


def main():
    mus_dir = ROOT / "thu_vien" / "nhac"; sfx_dir = ROOT / "thu_vien" / "sfx"
    mus_dir.mkdir(parents=True, exist_ok=True); sfx_dir.mkdir(parents=True, exist_ok=True)
    index = {"nhac": [], "sfx": []}
    for slug, name, fn in MUSIC:
        p = mus_dir / f"{slug}.mp3"
        if not p.exists():
            print("nhạc:", name, flush=True); x = fn(); save_mp3(x, p); dur = len(x) / SR
        else: dur = None
        index["nhac"].append({"id": slug, "name": name, "file": f"thu_vien/nhac/{slug}.mp3", "duration": dur})
    for slug, name, fn in SFX:
        p = sfx_dir / f"{slug}.mp3"
        y = fn()
        if not p.exists():
            print("sfx:", name, flush=True); save_mp3(np.stack([y, y], axis=1), p, "128k")
        index["sfx"].append({"id": slug, "name": name, "file": f"thu_vien/sfx/{slug}.mp3", "duration": len(y) / SR})
    (ROOT / "thu_vien" / "index.json").write_text(json.dumps(index, ensure_ascii=False, indent=1), encoding="utf-8")
    print("XONG")

if __name__ == "__main__":
    main()
