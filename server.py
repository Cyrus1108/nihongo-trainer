#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""本地服务：提供页面、读题库、把每次作答追加到进度记录。只监听本机，只用标准库。

进度记录不放在工作树里（工作树会被清理），固定放在主文件夹的 progress/ 下，
可以用 --data 或环境变量 NIHONGO_DATA 改到别处（测试时一定要改到临时文件夹）。
每天第一次用到时把进度记录复制一份到备份文件夹（默认在「文档」下，项目文件夹之外）。
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import webbrowser
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent
APP = ROOT / "app"
CONTENT = ROOT / "content"
PRIVATE = ROOT / "content-private"   # 用只限私人使用的素材做的题。只有指定了那些录音放在哪（privateAudio）才读，没指定时和没有这个文件夹一样
CLIP_ID = re.compile(r"^[A-Za-z0-9_-]+$")   # 私人录音按题目 id 取，id 只许这些字符
SAMPLE = ROOT / "style-sample"   # 样张：还没确认的做法先放这里给他看
CLIP_DIR = APP / "audio" / "items"   # 听力题录好的配音，一题一个文件，登记在 index.json
CLIP_TYPES = (".mp3", ".wav", ".ogg")
CONFIG = ROOT / "config.json"
DEFAULT_CONFIG = {"newPerDay": 20, "reviewCap": 80, "focus": 3, "examDate": "2027-12-05", "examDateTentative": True, "browser": "chrome"}
EDGE_PATHS = (r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe", r"C:\Program Files\Microsoft\Edge\Application\msedge.exe")
CHROME_PATHS = (r"C:\Program Files\Google\Chrome\Application\chrome.exe", r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
                os.path.join(os.environ.get("LOCALAPPDATA") or "C:\\", r"Google\Chrome\Application\chrome.exe"))
BROWSERS = {"chrome": ("Chrome", CHROME_PATHS), "edge": ("Edge", EDGE_PATHS)}
MIME = {
    ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8", ".mp3": "audio/mpeg", ".svg": "image/svg+xml", ".png": "image/png",
}
DAY = re.compile(r"^\d{4}-\d{2}-\d{2}$")
LOCK = threading.Lock()
LOG_NAME = "reviews.jsonl"
FLAG_NAME = "flags.jsonl"   # 他标出「这题有问题」的记录，和作答记录分开放
FLAG_KINDS = ("answer", "audio", "unclear")   # 答案不对、念错了、题目看不懂
BACKUP_NAME = re.compile(r"^reviews-\d{4}-\d{2}-\d{2}\.jsonl$")
BACKUP_FOLDER = "日语训练台备份"
KEEP_BACKUPS = 14
MIRROR_RETRY = 60            # 网盘那份没放成时，至少隔这么多秒再试
COUNTS = ("plays", "slow", "drill", "place")   # 听力题：答题前播放了几次、其中慢速几次；drill 是 1 表示这条是加练，place 是 1 表示这条是摸底，都不是正式课表里的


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


def browser_command(prefer, exists=os.path.isfile):
    """用哪个浏览器打开页面：config.json 的 browser 写 chrome 或 edge，就返回它的路径；
    没装、写 default、空着或别的值，返回 None，表示用系统默认的浏览器。
    他平时用 Chrome，所以默认是 Chrome（2026-11-13）。听力的声音靠录好的配音，不靠换浏览器。"""
    for p in BROWSERS.get(str(prefer or "").strip().lower(), ("", ()))[1]:
        if exists(p):
            return p
    return None


def open_page(url: str, prefer) -> None:
    exe = browser_command(prefer)
    if exe:
        try:
            subprocess.Popen([exe, url])
            return
        except OSError:
            pass
    webbrowser.open(url)


def read_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def read_config(errors=None) -> dict:
    config = dict(DEFAULT_CONFIG)
    if CONFIG.exists():
        try:
            got = read_json(CONFIG)
            if not isinstance(got, dict):
                raise ValueError("不是对象")
            config.update(got)
        except (OSError, ValueError) as e:
            if errors is not None:
                errors.append(f"config.json 读不了：{e}")
    return config


def backup_dir_for(data, backup_arg, config, home: Path):
    """备份放哪个文件夹；返回 None 表示不备份。
    明确指定的优先。用 --data 指定了测试进度时，不指定就不备份，免得测试记录盖掉真备份。
    平时用 config.json 的 backupDir，没写就放在「文档」下。"""
    if backup_arg:
        return Path(backup_arg).resolve()
    if data:
        return None
    custom = config.get("backupDir") if isinstance(config, dict) else None
    if isinstance(custom, str) and custom.strip():
        return Path(custom.strip()).expanduser().resolve()
    return home / "Documents" / BACKUP_FOLDER


def mirror_dir_for(data, mirror_arg, config):
    """第二份备份放哪（网盘的同步文件夹）；返回 None 表示不放。测试进度不明确指定就不放。"""
    if mirror_arg:
        return Path(mirror_arg).resolve()
    if data:
        return None
    custom = config.get("backupMirror") if isinstance(config, dict) else None
    if isinstance(custom, str) and custom.strip():
        return Path(custom.strip()).expanduser()
    return None


def continues(src: Path, old: Path) -> bool:
    """进度记录只追加，所以现在的文件应该以旧备份的内容开头。"""
    if src.stat().st_size < old.stat().st_size:
        return False
    with src.open("rb") as a, old.open("rb") as b:
        while True:
            chunk = b.read(1 << 16)
            if not chunk:
                return True
            if a.read(len(chunk)) != chunk:
                return False


class Backup:
    """一天一份的进度备份。调用 ensure 时要拿着 LOCK。出错只记下来给页面显示，不能影响答题。
    本机一份（dest）；还可以在网盘的同步文件夹再放一份（mirror），网盘没开就先跳过，之后自动补。"""

    def __init__(self, progress: Path, dest, mirror=None):
        self.progress, self.dest, self.day = progress, dest, None
        self.mirror = mirror if dest else None
        self.mirror_due, self.mirror_tried = False, 0.0
        self.status = {"dir": str(dest) if dest else None, "last": None, "error": None,
                       "mirror": str(self.mirror) if self.mirror else None, "mirrorLast": None, "mirrorError": None}

    @staticmethod
    def listing(folder: Path):
        if not folder.is_dir():
            return []
        return sorted((f for f in folder.iterdir() if f.is_file() and BACKUP_NAME.match(f.name)), key=lambda f: f.name)

    def snapshots(self):
        return self.listing(self.dest)

    def ensure(self, today=None):
        today = today or date.today().isoformat()
        if self.dest is None:
            return
        if today != self.day:
            self.day = today
            try:
                self.status["error"] = self.run(today)
            except Exception as e:   # 备份坏了也要让答题继续
                self.status["error"] = f"进度备份失败：{e}"
            self.mirror_due, self.mirror_tried = self.mirror is not None, 0.0
        if self.mirror_due and (not self.mirror_tried or time.monotonic() - self.mirror_tried >= MIRROR_RETRY):
            self.mirror_tried = time.monotonic()
            try:
                self.status["mirrorError"] = self.run_mirror()
            except Exception as e:
                self.status["mirrorError"] = f"网盘里的备份没更新：{e}。本机的备份正常。"
            self.mirror_due = self.status["mirrorError"] is not None

    def run_mirror(self):
        """把本机最新的一份备份再放一份到网盘文件夹。返回出错说明，成功返回 None。"""
        snaps = self.snapshots()
        if not snaps:
            return None
        newest = snaps[-1]
        if not self.mirror.parent.is_dir():   # 只建最后一层文件夹，上一层不在就当网盘没开
            return f"网盘里的备份没更新，找不到 {self.mirror.parent}，网盘可能没打开。本机的备份正常，网盘打开后会自动补上。"
        self.mirror.mkdir(exist_ok=True)
        target = self.mirror / newest.name
        size = newest.stat().st_size
        have = target.stat().st_size if target.is_file() else -1
        if have > size:
            return f"网盘里的 {newest.name} 比本机的长，没有覆盖。请检查 {self.mirror}。"
        if have != size:
            tmp = self.mirror / (newest.name + ".tmp")
            shutil.copyfile(newest, tmp)
            os.replace(tmp, target)
        self.status["mirrorLast"] = newest.name[8:18]
        for old in self.listing(self.mirror)[:-KEEP_BACKUPS]:
            try:
                old.unlink()
            except OSError:
                pass
        return None

    def run(self, today: str):
        src = self.progress / LOG_NAME
        snaps = self.snapshots()
        newest = snaps[-1] if snaps else None
        self.status["last"] = newest.name[8:18] if newest else None
        has_src = src.is_file() and src.stat().st_size > 0
        if newest is None and not has_src:
            return None   # 还没有任何记录
        if newest is not None and (not has_src or not continues(src, newest)):
            # 记录只该变长。变短、被改写或不见了，都先不动旧备份，留着恢复用
            return (f"进度记录和最近一份备份（{newest.name[8:18]}）对不上，记录本来只会增加。"
                    f"备份没有更新，旧备份都还在 {self.dest}。")
        self.dest.mkdir(parents=True, exist_ok=True)
        target = self.dest / f"reviews-{today}.jsonl"
        tmp = self.dest / f"reviews-{today}.jsonl.tmp"
        shutil.copyfile(src, tmp)
        os.replace(tmp, target)
        self.status["last"] = today
        for old in self.snapshots()[:-KEEP_BACKUPS]:
            try:
                old.unlink()
            except OSError:
                pass
        return None


def load_state(progress: Path, test_mode: bool = False, backup=None, private=None, private_note=None) -> dict:
    errors = []
    config = read_config(errors)
    packs = []
    for f in sorted(CONTENT.glob("*.json")):
        try:
            pack = read_json(f)
            pack.setdefault("pack", f.stem)
            packs.append(pack)
        except (OSError, ValueError) as e:
            errors.append(f"题库 {f.name} 读不了：{e}")
    # 用私人素材做的题：指定了录音的文件夹才读。录音按题目 id 给（/paudio/<id>），登记的文字就是题目现在的 audio，页面照老办法比对
    if private_note:
        errors.append(private_note)
    clips = read_clips()
    private_packs, private_clips = read_private(private, errors=errors)
    packs += private_packs
    for pack in private_packs:
        for it in pack.get("items") if isinstance(pack.get("items"), list) else []:
            if isinstance(it, dict) and it.get("id") in private_clips and isinstance(it.get("audio"), str):
                clips[it["id"]] = {"file": "paudio/" + it["id"], "text": it["audio"]}
    log, bad = [], 0
    path = progress / LOG_NAME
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
    return {"config": config, "packs": packs, "log": log, "errors": errors, "progressDir": str(progress), "testMode": test_mode,
            "backup": dict(backup.status) if backup else None, "flags": read_flags(progress), "clips": clips,
            "accepts": list(COUNTS)}   # 这个服务认得哪些可选字段：页面靠它知道服务是不是新的，旧服务会把不认得的字段丢掉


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
    for key in COUNTS:   # 可有可无的字段：不对就丢掉，不拒收整条记录（拒收的话页面会一直重试）
        n = body.get(key)
        if isinstance(n, int) and not isinstance(n, bool) and 0 <= n <= 999:
            rec[key] = n
    return rec


def clean_flag(body) -> dict:
    """「这题有问题」的一条记录：哪道题、哪一类问题、当时答了什么。"""
    if not isinstance(body, dict):
        raise ValueError("不是对象")
    item, day, t, kind = body.get("item"), body.get("d"), body.get("t"), body.get("kind")
    if not isinstance(item, str) or not 0 < len(item) <= 100:
        raise ValueError("item 不对")
    if not isinstance(day, str) or not DAY.match(day):
        raise ValueError("d 不对")
    if not isinstance(t, (int, float)) or isinstance(t, bool):
        raise ValueError("t 不对")
    if kind not in FLAG_KINDS:
        raise ValueError("kind 不对")
    rec = {"t": int(t), "d": day, "item": item, "kind": kind}
    if isinstance(body.get("ans"), str):
        rec["ans"] = body["ans"][:200]
    return rec


def append_flag(progress: Path, rec: dict) -> None:
    progress.mkdir(parents=True, exist_ok=True)
    with LOCK, (progress / FLAG_NAME).open("a", encoding="utf-8", newline="\n") as fh:
        fh.write(json.dumps(rec, ensure_ascii=False) + "\n")
        fh.flush()
        os.fsync(fh.fileno())


def read_clips(folder=None) -> dict:
    """听力题录好的配音。index.json 是 {题目 id: {"file": 文件名, "text": 录的时候念的那句话}}。
    只报文件真的在这个文件夹里的；text 一起给页面，页面拿它和题目现在的 audio 比，决定放不放（文字改过以后旧录音就不该再放）。"""
    folder = Path(folder) if folder else CLIP_DIR
    try:
        raw = read_json(folder / "index.json")
    except (OSError, ValueError):
        return {}
    out = {}
    if isinstance(raw, dict):
        for item_id, v in raw.items():
            if not (isinstance(v, dict) and isinstance(v.get("file"), str) and isinstance(v.get("text"), str)):
                continue
            f = folder / v["file"]
            try:
                inside = f.resolve().parent == folder.resolve()
            except OSError:
                inside = False
            if inside and f.suffix.lower() in CLIP_TYPES and f.is_file():
                out[str(item_id)] = {"file": "audio/items/" + f.name, "text": v["text"]}
    return out


def private_dir_for(data, private_arg, config):
    """只限私人使用的录音放在哪个文件夹（素材库里，在仓库外面）。返回 (文件夹或 None, 要告诉他的话或 None)。
    --private 优先；测试进度（--data）不指定就不用，配置里写了也不用；平时用 config.json 的 privateAudio。文件夹不在就不用，并说明。"""
    raw = private_arg or (None if data else (config or {}).get("privateAudio"))
    if not raw or not isinstance(raw, str):
        return None, None
    try:
        p = Path(raw).expanduser().resolve()
    except OSError:
        return None, f"私人录音的文件夹读不了：{raw}"
    if not p.is_dir():
        return None, f"私人录音的文件夹找不到：{raw}。用到它的听力题这次不出。"
    return p, None


def read_private(root, folder=None, errors=None):
    """用私人素材做的题库。返回 (题库列表, {题目 id: 录音文件})。root（录音的根文件夹）没有时两样都是空的。
    题目的 clip 是相对 root 的路径；只认解析以后还在 root 里面、是服务给得了的音频、文件真的在的。"""
    packs, clips = [], {}
    if not root:
        return packs, clips
    folder = Path(folder) if folder else PRIVATE
    for f in sorted(folder.glob("*.json")):
        try:
            pack = read_json(f)
            if not isinstance(pack, dict):
                raise ValueError("不是一个题库")
        except (OSError, ValueError) as e:
            if errors is not None:
                errors.append(f"题库 {f.name} 读不了：{e}")
            continue
        pack.setdefault("pack", f.stem)
        packs.append(pack)
        items = pack.get("items")
        for it in items if isinstance(items, list) else []:
            if not (isinstance(it, dict) and isinstance(it.get("id"), str) and CLIP_ID.match(it["id"]) and isinstance(it.get("clip"), str)):
                continue
            try:
                target = (root / it["clip"]).resolve()
            except OSError:
                continue
            if root in target.parents and target.suffix.lower() in MIME and target.suffix.lower() in CLIP_TYPES and target.is_file():
                clips[it["id"]] = target
    return packs, clips


def read_flags(progress: Path) -> list:
    path, out = progress / FLAG_NAME, []
    if path.exists():
        with path.open(encoding="utf-8") as fh:
            for line in fh:
                try:
                    rec = json.loads(line)
                except ValueError:
                    continue
                if isinstance(rec, dict) and isinstance(rec.get("item"), str) and rec.get("kind") in FLAG_KINDS:
                    out.append(rec)
    return out


def append_review(progress: Path, rec: dict, backup=None) -> None:
    progress.mkdir(parents=True, exist_ok=True)
    with LOCK:
        if backup:
            backup.ensure()   # 服务开着过了一天，写新的一天之前先备份
        with (progress / LOG_NAME).open("a", encoding="utf-8", newline="\n") as fh:
            fh.write(json.dumps(rec, ensure_ascii=False) + "\n")
            fh.flush()
            os.fsync(fh.fileno())


def make_handler(progress: Path, test_mode: bool = False, backup=None, private=None, private_note=None):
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
                if backup:
                    with LOCK:
                        backup.ensure()   # 打开页面时顺便看一眼：过了一天要备份，网盘那份没放成要再试
                return self.send_json(200, load_state(progress, test_mode, backup, private, private_note))
            if path.startswith("/paudio/"):      # 私人素材的录音：只按题目 id 给，路径由服务自己从题库里查，不接受外面传进来的路径
                clip = read_private(private)[1].get(path[len("/paudio/"):]) if private else None
                if not clip:
                    return self.send_json(404, {"error": "没有这个录音"})
                try:
                    return self.send(200, clip.read_bytes(), MIME[clip.suffix.lower()])
                except OSError:
                    return self.send_json(404, {"error": "没有这个录音"})
            base = APP
            if path.startswith("/sample/"):      # 样张，比如 /sample/home.html
                base, path = SAMPLE, path[len("/sample"):]
            elif path.startswith("/app/"):       # 样张里用 ../app/ 引用配音
                path = path[len("/app"):]
            rel = "index.html" if path in ("", "/") else path.lstrip("/")
            target = (base / rel).resolve()
            if base.resolve() not in target.parents or not target.is_file() or target.suffix not in MIME:
                return self.send_json(404, {"error": "没有这个文件"})
            self.send(200, target.read_bytes(), MIME[target.suffix])

        def do_POST(self):
            what = {"/api/review": "review", "/api/flag": "flag"}.get(urlparse(self.path).path)
            if not what:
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
                body = json.loads(self.rfile.read(size).decode("utf-8"))
                rec = clean_review(body) if what == "review" else clean_flag(body)
            except (ValueError, UnicodeDecodeError) as e:
                return self.send_json(400, {"error": f"记录格式不对：{e}"})
            try:
                if what == "review":
                    append_review(progress, rec, backup)
                else:
                    append_flag(progress, rec)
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
    ap.add_argument("--backup", help="进度备份放哪个文件夹（默认在「文档」下；用了 --data 时不指定就不备份）")
    ap.add_argument("--mirror", help="第二份备份放哪个文件夹（网盘的同步文件夹；用了 --data 时不指定就不放）")
    ap.add_argument("--private", help="只限私人使用的录音放在哪个文件夹（素材库里）；用了 --data 时不指定就不用")
    ap.add_argument("--no-open", action="store_true", help="不自动打开浏览器")
    args = ap.parse_args()

    data = args.data or os.environ.get("NIHONGO_DATA")
    progress = Path(data).resolve() if data else main_checkout(ROOT) / "progress"
    cfg = read_config()
    backup = Backup(progress, backup_dir_for(data, args.backup, cfg, Path.home()), mirror_dir_for(data, args.mirror, cfg))
    private, private_note = private_dir_for(data, args.private, cfg)
    with LOCK:
        backup.ensure()

    httpd = None
    for port in range(args.port, args.port + 10):
        try:
            httpd = ThreadingHTTPServer(("127.0.0.1", port), make_handler(progress, bool(data), backup, private, private_note))
            break
        except OSError:
            continue
    if httpd is None:
        print(f"端口 {args.port} 到 {args.port + 9} 都被占用了。")
        return 1
    url = f"http://127.0.0.1:{httpd.server_address[1]}/"
    print(f"训练台地址  {url}", flush=True)
    print(f"进度记录在  {progress}", flush=True)
    st = backup.status
    if st["error"]:
        print(f"备份有问题  {st['error']}", flush=True)
    elif st["dir"]:
        print(f"进度备份在  {st['dir']}" + (f"（最近一份 {st['last']}）" if st["last"] else "（还没有记录可备份）"), flush=True)
    if st["mirrorError"]:
        print(f"网盘备份    {st['mirrorError']}", flush=True)
    elif st["mirror"] and st["mirrorLast"]:
        print(f"网盘备份在  {st['mirror']}（最近一份 {st['mirrorLast']}）", flush=True)
    if private_note:
        print(f"私人录音    {private_note}", flush=True)
    elif private:
        print(f"私人录音在  {private}（{len(read_private(private)[1])} 道题有录音）", flush=True)
    print("关掉这个窗口就会停止。", flush=True)
    if not args.no_open:
        if browser_command(cfg.get("browser")):
            print(f"用 {BROWSERS[str(cfg.get('browser')).strip().lower()][0]} 打开。想换，把 config.json 里的 browser 改成 chrome、edge 或 default。", flush=True)
        threading.Timer(0.4, lambda: open_page(url, cfg.get("browser"))).start()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
