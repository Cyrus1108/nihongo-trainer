#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""本地服务：提供页面、读题库、把每次作答追加到进度记录。只监听本机，只用标准库。

进度记录不放在工作树里（工作树会被清理），固定放在主文件夹的 progress/ 下，
可以用 --data 或环境变量 NIHONGO_DATA 改到别处（测试时一定要改到临时文件夹）。
"""
import argparse
import json
import os
import re
import sys
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent
APP = ROOT / "app"
CONTENT = ROOT / "content"
CONFIG = ROOT / "config.json"
DEFAULT_CONFIG = {"newPerDay": 20, "reviewCap": 80, "focus": 3, "examDate": "2027-12-05", "examDateTentative": True}
MIME = {
    ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8", ".mp3": "audio/mpeg", ".svg": "image/svg+xml", ".png": "image/png",
}
DAY = re.compile(r"^\d{4}-\d{2}-\d{2}$")
LOCK = threading.Lock()


def main_checkout(root: Path) -> Path:
    """工作树里的 .git 是一个文件，里面写着主仓库的位置；不是工作树就返回自己。"""
    git = root / ".git"
    if git.is_file():
        try:
            text = git.read_text(encoding="utf-8").strip()
        except OSError:
            return root
        if text.startswith("gitdir:"):
            p = text[len("gitdir:"):].strip().replace("\\", "/")
            if "/.git/worktrees/" in p:
                return Path(p.split("/.git/worktrees/")[0])
    return root


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def load_state(progress: Path, test_mode: bool = False) -> dict:
    errors = []
    config = dict(DEFAULT_CONFIG)
    if CONFIG.exists():
        try:
            config.update(read_json(CONFIG))
        except (OSError, ValueError) as e:
            errors.append(f"config.json 读不了：{e}")
    packs = []
    for f in sorted(CONTENT.glob("*.json")):
        try:
            pack = read_json(f)
            pack.setdefault("pack", f.stem)
            packs.append(pack)
        except (OSError, ValueError) as e:
            errors.append(f"题库 {f.name} 读不了：{e}")
    log, bad = [], 0
    path = progress / "reviews.jsonl"
    if path.exists():
        with path.open(encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if not line:
                    continue
                try:
                    rec = json.loads(line)
                    if isinstance(rec, dict) and isinstance(rec.get("item"), str) and DAY.match(str(rec.get("d", ""))):
                        log.append(rec)
                    else:
                        bad += 1
                except ValueError:
                    bad += 1
    if bad:
        errors.append(f"进度记录里有 {bad} 行读不了，已跳过")
    # testMode：进度文件夹是手动指定的（测试用），页面的自动自检只在这种时候才允许运行
    return {"config": config, "packs": packs, "log": log, "errors": errors, "progressDir": str(progress), "testMode": test_mode}


def clean_review(body) -> dict:
    """只收认识的字段，类型不对就拒绝。"""
    if not isinstance(body, dict):
        raise ValueError("不是对象")
    item, day, ok, t = body.get("item"), body.get("d"), body.get("ok"), body.get("t")
    if not isinstance(item, str) or not 0 < len(item) <= 100:
        raise ValueError("item 不对")
    if not isinstance(day, str) or not DAY.match(day):
        raise ValueError("d 不对")
    if not isinstance(ok, bool):
        raise ValueError("ok 不对")
    if not isinstance(t, (int, float)) or isinstance(t, bool):
        raise ValueError("t 不对")
    rec = {"t": int(t), "d": day, "item": item, "ok": ok}
    ans, ms = body.get("ans"), body.get("ms")
    if isinstance(ans, str):
        rec["ans"] = ans[:200]
    if isinstance(ms, (int, float)) and not isinstance(ms, bool):
        rec["ms"] = int(ms)
    return rec


def append_review(progress: Path, rec: dict) -> None:
    progress.mkdir(parents=True, exist_ok=True)
    with LOCK, (progress / "reviews.jsonl").open("a", encoding="utf-8", newline="\n") as fh:
        fh.write(json.dumps(rec, ensure_ascii=False) + "\n")
        fh.flush()
        os.fsync(fh.fileno())


def make_handler(progress: Path, test_mode: bool = False):
    class Handler(BaseHTTPRequestHandler):
        server_version = "Nihongo/1"

        def log_message(self, fmt, *args):  # 不刷屏
            pass

        def send(self, code: int, body: bytes, ctype: str):
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            self.wfile.write(body)

        def send_json(self, code: int, obj):
            self.send(code, json.dumps(obj, ensure_ascii=False).encode("utf-8"), MIME[".json"])

        def do_GET(self):
            path = urlparse(self.path).path
            if path == "/api/state":
                return self.send_json(200, load_state(progress, test_mode))
            rel = "index.html" if path in ("", "/") else path.lstrip("/")
            target = (APP / rel).resolve()
            if APP.resolve() not in target.parents or not target.is_file() or target.suffix not in MIME:
                return self.send_json(404, {"error": "没有这个文件"})
            self.send(200, target.read_bytes(), MIME[target.suffix])

        def do_POST(self):
            if urlparse(self.path).path != "/api/review":
                return self.send_json(404, {"error": "没有这个接口"})
            origin = self.headers.get("Origin")
            host = self.headers.get("Host", "")
            if origin and urlparse(origin).netloc != host:   # 别的网站不能替你写进度
                return self.send_json(403, {"error": "来源不对"})
            try:
                size = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                size = -1
            if not 0 < size <= 8192:
                return self.send_json(400, {"error": "内容大小不对"})
            try:
                rec = clean_review(json.loads(self.rfile.read(size).decode("utf-8")))
            except (ValueError, UnicodeDecodeError) as e:
                return self.send_json(400, {"error": f"记录格式不对：{e}"})
            try:
                append_review(progress, rec)
            except OSError as e:
                return self.send_json(500, {"error": f"写不进文件：{e}"})
            self.send_json(200, {"ok": True})

    return Handler


def main():
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass
    ap = argparse.ArgumentParser(description="日语训练台的本地服务")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--data", help="进度记录放哪个文件夹（默认是主文件夹的 progress）")
    ap.add_argument("--no-open", action="store_true", help="不自动打开浏览器")
    args = ap.parse_args()

    data = args.data or os.environ.get("NIHONGO_DATA")
    progress = Path(data).resolve() if data else main_checkout(ROOT) / "progress"

    httpd = None
    for port in range(args.port, args.port + 10):
        try:
            httpd = ThreadingHTTPServer(("127.0.0.1", port), make_handler(progress, bool(data)))
            break
        except OSError:
            continue
    if httpd is None:
        print(f"端口 {args.port} 到 {args.port + 9} 都被占用了。")
        return 1
    url = f"http://127.0.0.1:{httpd.server_address[1]}/"
    print(f"训练台地址  {url}", flush=True)
    print(f"进度记录在  {progress}", flush=True)
    print("关掉这个窗口就会停止。", flush=True)
    if not args.no_open:
        threading.Timer(0.4, lambda: webbrowser.open(url)).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
