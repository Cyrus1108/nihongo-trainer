# -*- coding: utf-8 -*-
"""量「答完念一遍」的录音里有没有不该有的停顿（只读，不联网，不改文件）。

起因：2026-11-14 试录的「うんどうかい」中间停了 0.3 秒，多半被念成了「うん、どうかい」。
只交给配音假名时它不知道是哪个词，可能断错地方。主导会话听不了声音，所以量出来：
把每个文件解码成波形，每 10 毫秒算一次响度，找出夹在话中间的静音段。

用法：python tools/tts_pause.py <放录音的文件夹> [--min 毫秒] [--json 输出文件]
  文件夹里要有 index.json（{要念的文字: {file, said, kind}}）。默认把中间 200 毫秒以上的静音算作停顿。
  促音（っ、ッ）本来就有一小段没有声音，带促音的词放宽到 280 毫秒。
"""
import array
import io
import json
import math
import os
import subprocess
import sys

args = sys.argv[1:]
folder = args[0]
min_ms = int(args[args.index("--min") + 1]) if "--min" in args else 200
out_json = args[args.index("--json") + 1] if "--json" in args else ""
RATE, HOP = 16000, 160   # 每 10 毫秒一格
FLOOR = -38.0            # 比这个文件最响的一格低这么多分贝，就当作没有声音


def envelope(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-f", "s16le", "-ac", "1", "-ar", str(RATE), "-"], capture_output=True).stdout
    pcm = array.array("h"); pcm.frombytes(raw[: len(raw) // 2 * 2])
    db = []
    for i in range(0, len(pcm) - HOP + 1, HOP):
        s = sum(x * x for x in pcm[i:i + HOP]) / HOP
        db.append(10 * math.log10(s / (32768.0 ** 2)) if s > 0 else -120.0)
    return db


def pauses(db):
    """返回（开口的时刻，收声的时刻，中间的静音段列表 [(开始毫秒, 多长毫秒)]）"""
    if not db:
        return 0, 0, []
    thr = max(db) + FLOOR
    loud = [d > thr for d in db]
    if True not in loud:
        return 0, 0, []
    # 开头、结尾不到 50 毫秒的一小点声音（气声、收尾的杂音）不算话：不然它和话之间的那段静音会被当成「话中间的停顿」
    segs, i = [], 0
    while i < len(loud):
        if loud[i]:
            j = i
            while j < len(loud) and loud[j]:
                j += 1
            segs.append((i, j)); i = j
        else:
            i += 1
    while len(segs) > 1 and segs[-1][1] - segs[-1][0] < 5:
        segs.pop()
    while len(segs) > 1 and segs[0][1] - segs[0][0] < 5:
        segs.pop(0)
    a, b = segs[0][0], segs[-1][1] - 1
    gaps, i = [], a
    while i <= b:
        if not loud[i]:
            j = i
            while j <= b and not loud[j]:
                j += 1
            gaps.append((i * 10, (j - i) * 10)); i = j
        else:
            i += 1
    return a * 10, (b + 1) * 10, gaps


index = json.load(io.open(os.path.join(folder, "index.json"), encoding="utf-8"))
rows, flagged = [], []
for text in sorted(index):
    e = index[text]; path = os.path.join(folder, e["file"])
    if not os.path.exists(path):
        continue
    start, end, gaps = pauses(envelope(path))
    limit = 280 if ("っ" in text or "ッ" in text) else min_ms
    bad = [g for g in gaps if g[1] >= limit]
    row = {"text": text, "said": e.get("said", text), "kind": e.get("kind", ""), "file": e["file"], "start": start, "end": end,
           "gaps": [g for g in gaps if g[1] >= 100], "flag": bool(bad)}
    rows.append(row)
    if bad:
        flagged.append(row)

sys.stdout.reconfigure(encoding="utf-8")
words = [r for r in rows if r["kind"] == "word"]; sents = [r for r in rows if r["kind"] == "sentence"]
print("量了 %d 个文件：单词读法 %d 个，文法整句 %d 个。" % (len(rows), len(words), len(sents)))
print("中间有停顿的：单词读法 %d 个，文法整句 %d 个（整句里有逗号、句号的本来就会停，只看单词）。" % (len([r for r in flagged if r["kind"] == "word"]), len([r for r in flagged if r["kind"] == "sentence"])))
for r in flagged:
    if r["kind"] == "word":
        print("  %s  开口 %d，收声 %d，停顿 %s  %s" % (r["said"], r["start"], r["end"], "、".join("%d 起 %d 毫秒" % g for g in r["gaps"]), r["file"]))
late = [r for r in rows if r["start"] >= 400]
if late:
    print("开口前空了 0.4 秒以上的 %d 个：%s" % (len(late), "、".join(r["text"] for r in late[:20])))
if out_json:
    json.dump(rows, io.open(out_json, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
