"""In tóm tắt một file .timeline.json (track, đoạn, thời gian, chữ) — tiện để Claude đọc trước khi sửa.
Dùng:  .venv/bin/python app/tools/tl_tom_tat.py "du_an/Demo 20 giây.timeline.json"
"""
import json, sys
p = json.load(open(sys.argv[1], encoding="utf-8"))
media = {m["id"]: m for m in p["media"]}
print(f'Dự án: {p["name"]} | khung {p["aspect"]} | {p.get("fps",30)} fps | {len(p["clips"])} đoạn | hạ nhạc: {p["settings"]["duck"]["on"]}')
print("Media:", ", ".join(f'{m["id"]}={m["name"]}({m["type"]},{m.get("duration",0):.1f}s)' for m in p["media"]))
for tr in ["main", "overlay", "text", "text2", "text3", "text4", "text5", "sub", "music", "sfx"]:
    cs = sorted((c for c in p["clips"] if c["track"] == tr), key=lambda c: c["start"])
    if not cs: continue
    print(f"\n[{tr}]")
    for c in cs:
        what = (c.get("text") or "").replace("\n", " ⏎ ")[:60] if c["kind"] == "text" else media.get(c.get("mediaId"), {}).get("name", "?")
        extra = []
        if c.get("speed", 1) != 1: extra.append(f'x{c["speed"]}')
        if c.get("trans"): extra.append("chuyển cảnh:" + c["trans"]["type"])
        if c.get("filter", {}).get("id", "none") != "none": extra.append("lọc:" + c["filter"]["id"])
        print(f'  {c["start"]:7.2f}–{c["start"]+c["dur"]:7.2f}  ({c["dur"]:.2f}s) {c["kind"]:5} {what} {" ".join(extra)}  id={c["id"]}')
