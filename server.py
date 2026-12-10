#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""本地服务：提供页面、读题库、把每次作答追加到进度记录。只监听本机，只用标准库。

进度记录不放在工作树里（工作树会被清理），固定放在主文件夹的 progress/ 下，
可以用 --data 或环境变量 NIHONGO_DATA 改到别处（测试时一定要改到临时文件夹）。
每天第一次用到时把进度记录复制一份到备份文件夹（默认在「文档」下，项目文件夹之外）。
"""
import argparse
import copy
import hashlib
import http.client
import json
import math
import os
import re
import shutil
import socket
import ssl
import subprocess
import sys
import tempfile
import threading
import time
import traceback
import urllib.error
import urllib.request
import webbrowser
from datetime import date, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

ROOT = Path(__file__).resolve().parent
APP = ROOT / "app"
CONTENT = ROOT / "content"
PRIVATE = ROOT / "content-private"   # 用只限私人使用的素材做的题。只有指定了那些录音放在哪（privateAudio）才读，没指定时和没有这个文件夹一样
CLIP_ID = re.compile(r"^[A-Za-z0-9_-]+$")   # 私人录音按题目 id 取，id 只许这些字符
SAMPLE = ROOT / "style-sample"   # 样张：还没确认的做法先放这里给他看
CLIP_DIR = APP / "audio" / "items"   # 听力题录好的配音，一题一个文件，登记在 index.json
CLIP_TYPES = (".mp3", ".wav", ".ogg")
CONFIG = Path(os.environ["NIHONGO_CONFIG"]) if os.environ.get("NIHONGO_CONFIG") else ROOT / "config.json"   # 环境变量只给测试用
# 正常启动（不带 --data）时把真的进度文件夹的完整路径写在这里，只写这一行路径。带 --data 起时拿它再比一次：
# 从导出的副本、别处的克隆起服务时 main_checkout 找不到主文件夹，靠它认。不放 AppData（从桌面版里起的进程读写 AppData 可能被重定向）
REAL_RECORD = Path(os.environ["NIHONGO_REAL_RECORD"]) if os.environ.get("NIHONGO_REAL_RECORD") else Path.home() / ".nihongo-trainer" / "real-progress.txt"   # 环境变量只给测试用
DEFAULT_CONFIG = {"newPerDay": 20, "reviewCap": 80, "focus": 3, "examDate": "2027-12-05", "examDateTentative": True, "browser": "chrome"}
EDGE_PATHS = (r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe", r"C:\Program Files\Microsoft\Edge\Application\msedge.exe")
CHROME_PATHS = (r"C:\Program Files\Google\Chrome\Application\chrome.exe", r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
                os.path.join(os.environ.get("LOCALAPPDATA") or "C:\\", r"Google\Chrome\Application\chrome.exe"))
BROWSERS = {"chrome": ("Chrome", CHROME_PATHS), "edge": ("Edge", EDGE_PATHS)}
MIME = {
    ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8", ".mp3": "audio/mpeg", ".svg": "image/svg+xml", ".png": "image/png",
    # 全面升级的字体和图（字体放 app/assets/fonts/，图放 app/assets/img/）；.wav、.ogg 是录音登记表认的（CLIP_TYPES）
    ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".otf": "font/otf",
    ".webp": "image/webp", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".avif": "image/avif", ".ico": "image/x-icon",
    ".wav": "audio/wav", ".ogg": "audio/ogg",
}   # 查的时候扩展名一律先转小写
DAY = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}\Z")   # 不用 \d 和 $：\d 会收全角数字，$ 会放过末尾的换行
LOCK = threading.Lock()
LOG_NAME = "reviews.jsonl"
FLAG_NAME = "flags.jsonl"   # 他标出「这题有问题」的记录，和作答记录分开放
FLAG_KINDS = ("answer", "audio", "unclear")   # 答案不对、念错了、题目看不懂
BACKUP_NAME = re.compile(r"^reviews-([0-9]{4}-[0-9]{2}-[0-9]{2})\.jsonl\Z")   # \Z 不放过末尾的换行，日期还要是真的、不晚于今天（is_backup_name）
DAY_MS = 86400000
T_MIN = 1577836800000        # 2020-01-01（UTC）的毫秒数；记录的 t 不能比它早
T_SHAPE_MAX = 253402300799999   # 9999-12-31 末（UTC）的毫秒数：读文件里的记录时 t 只查形状，上限是它（几百位的整数照旧算坏行）
MAX_DEPTH = 32               # 收到的 JSON 最多嵌套几层；真的记录只有两层
REVIEW_MAX = 8192            # 一条作答、一条标记的正文上限
MERGE_MAX = 2 * 1024 * 1024  # /api/merge 的正文上限
MERGE_RECS = 20000           # /api/merge 一次最多几条
MERGE_WHY = 50               # /api/merge 的回应里最多列几条没收的（第几条、为什么）
BACKUP_FOLDER = "日语训练台备份"
KEEP_BACKUPS = 14
MIRROR_RETRY = 60            # 网盘那份没放成时，至少隔这么多秒再试
MIRROR_SLOW = 10             # 网盘那份复制了这么多秒还没完，页面顶上（errors）也说一句
BACKUP_RETRY = 600           # 本机那份备份临时失败（文件被占着）时，隔这么多秒再试
COUNTS = ("plays", "slow", "drill", "place", "dk", "near")   # 听力题：答题前播放了几次、其中慢速几次；drill 是 1 表示这条是加练，place 是 1 表示这条是摸底，都不是正式课表里的；dk 是 1 表示点了「不知道」；near 是 1 表示这道输入题先「差一点」、用过第二次（CYR-81）

# 同步（docs/同步的约定.md）。进度文件夹里没有 sync.json 时，这一整套都不起作用
SYNC_NAME = "sync.json"
SYNC_WAIT = 5            # 页面最多等几秒；每个请求也最多等这么久
SYNC_EVERY = float(os.environ.get("NIHONGO_SYNC_EVERY") or 60)   # 页面来要状态时，离上一轮开始超过这么多秒才先同步（环境变量只给测试用）
SYNC_SETTLE = 300        # 拉取的游标只挪到「到达时间比服务器现在早这么多秒」的行（登录的人语句超时几秒、管理员两分钟，见约定第 6 节）
SYNC_PAGE = 1000         # 拉取一页要多少行（Supabase 默认最多给 1000）
SECRETS_KEEP = 6         # 现在用着的密钥、令牌之外，再记最近见过的几个（印出来的话里遮掉它们）
SYNC_BATCH = 500         # 推的时候一批最多几行
SYNC_PAGES_MAX = 2000    # 一轮最多翻几页，防止后端出毛病时一直翻下去
SYNC_EARLY = 60          # 访问令牌离过期不到这么多秒就先续期
SYNC_READ_MAX = 32 * 1024 * 1024   # 后端一个回应最多读这么多字节
SYNC_HARD = SYNC_WAIT + 1   # 一个请求连同域名解析最多占多久（秒）。urllib 的超时管不到域名解析，到点就不等它了
# 卡住了怎么看出来（2026-11-15 真的服务上一个进程开着三个多小时一轮都没做、状态里什么都没留）。环境变量只给测试用
SYNC_STUCK = float(os.environ.get("NIHONGO_SYNC_STUCK") or 60)          # 一轮开始、一轮排着、等锁、拿着锁超过这么多秒算卡住
SYNC_TICK = float(os.environ.get("NIHONGO_SYNC_TICK") or 15)            # 定时自查多久看一眼卡没卡住
SYNC_SELFCHECK = float(os.environ.get("NIHONGO_SYNC_SELFCHECK") or 60)  # 定时自查多久看一眼记录文件里有没有没推的
SYNC_REPRINT = 300       # 同一次卡住，隔这么多秒才在窗口里再印一次
SYNC_SELFCHECK_MAX = 1800   # 定时自查连着失败时间隔翻倍，最多隔这么多秒
SERVER_VERSION = 6       # 同步做法的版本：/api/whoami 交出去（每次改了 server.py 里同步的做法就加一）。认不认得出「开着的是旧代码」看下面的 SERVER_BUILD
SYNC_TABLES = (("reviews", "sync_reviews", LOG_NAME), ("flags", "sync_flags", FLAG_NAME))
# 发布内容给安卓 App（docs/同步的约定.md 第 15 节）：桶里按内容的 sha256 存文件，表里每发布一次插一行清单
CONTENT_BUCKET = "content"
CONTENT_TABLE = "content_releases"
CONTENT_FILE_MAX = 10 * 1024 * 1024   # 一个文件最多这么大（和建桶时的 file_size_limit 一样）
# 一行发布记录的清单最多这么多字节：和后端的约束一样，tools/sync/content.sql 的
# content_releases_manifest_size：octet_length(manifest::text) <= 262144。两边要一起改
CONTENT_MANIFEST_MAX = 262144
UPLOAD_WAIT_BASE = 6          # 传一个文件最多等的秒数：6 秒起，每 256KB 多等 1 秒（10MB 的文件 46 秒）
UPLOAD_WAIT_CHUNK = 256 * 1024
# 发布的清单里绝不许有的：只限私人使用的素材、作答记录、同步设置和令牌。查到就整次不发
CONTENT_FORBID = re.compile(r"(^|/)(content-private|paudio|_ab)(/|$)|いろどり|irodori|(^|/)(sync\.json|sync\.json\.tmp|sync\.lock|sync-config\.json|reviews[^/]*\.jsonl|flags[^/]*\.jsonl)$", re.I)
# 真的发布之前查的四样（代码审查 C1-sync-2）：前三样查仓库（publish_repo_problem，做网页之前），第四样查做出来的页面（page_script_problem，上传之前）
PUBLISH_UNTRACKED = ("app", "content", "android/web", "android/make_web.mjs", "config.json")   # 这些底下有没跟踪的文件就不发（别处的不管）
PUBLISH_CMD_TIMEOUT = 120   # git、node 一条命令最多等多少秒
SCRIPT_TAG = re.compile(r"<script\b([^>]*)>(.*?)</script\s*>", re.I | re.S)
# 属性名前面要是开头或空白：data-type=、data-src= 不算 type、src（\b 会把 - 后面也当成词的开头）
SCRIPT_TYPE = re.compile(r"""(?:^|\s)type\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))""", re.I)
SCRIPT_SRC = re.compile(r"(?:^|\s)src\s*=", re.I)
JS_TYPES = ("", "text/javascript", "application/javascript", "application/x-javascript", "text/ecmascript", "application/ecmascript")
# 内联脚本的语法检查：普通的脚本用 vm.Script 编译（和浏览器同一套规矩，只编译不运行），type="module" 的用 node --check
JS_CHECKER = r"""
const fs = require('fs'), vm = require('vm'), {execFileSync} = require('child_process');
const out = [];
for (let i = 2; i < process.argv.length; i += 2) {
  const kind = process.argv[i], f = process.argv[i + 1];
  try {
    if (kind === 'module') execFileSync(process.execPath, ['--check', f], {stdio: 'pipe'});
    else new vm.Script(fs.readFileSync(f, 'utf8'), {filename: f});
    out.push({f, ok: true});
  } catch (e) {
    const msg = e.stderr ? (String(e.stderr).split('\n').find(l => /Error/.test(l)) || String(e.stderr)) : `${e && e.name}: ${e && e.message}`;
    out.push({f, ok: false, why: msg.trim().slice(0, 200)});
  }
}
process.stdout.write(JSON.stringify(out));
"""
# 续期时后端回这些，说明续期令牌没了或作废，要重新登录（docs/同步的约定.md 第 4 节）。别的错都当暂时的
SYNC_RELOGIN = {"refresh_token_not_found", "refresh_token_already_used", "session_expired", "session_not_found",
                "user_not_found", "bad_jwt", "invalid_grant"}


def build_of(data: bytes) -> str:
    """一份 server.py 的内容哈希（前 12 位）。先把 CRLF 换成 LF 再算（只为算哈希，文件不动）：
    仓库是 core.autocrlf=true，同一个提交在不同的检出里换行不一样，不能因为换行就说「不是这一份」。"""
    return hashlib.sha256(data.replace(b"\r\n", b"\n")).hexdigest()[:12]


def _build_of_this_file() -> str:
    """这一份 server.py 的 build。启动时算一次：开着的进程报的是它启动那一刻的代码，换了文件也不变。"""
    try:
        return build_of(Path(__file__).read_bytes())
    except OSError:
        return ""


# 代码的版本：/api/whoami 交出去。新起的服务认出同一个文件夹、对方的 build 和自己的不一样（或者对方不报），就照实说开着的不是这一份代码。
# 和 SERVER_VERSION 的分别：VERSION 只跟同步的做法走（手动加一），BUILD 跟着 server.py 的每一个字走（自动算）
SERVER_BUILD = _build_of_this_file()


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


def same_folder(a, b) -> bool:
    """两个路径是不是同一个文件夹。两边都在时按文件系统认（大小写、斜杠方向、末尾的斜杠、目录联接、符号链接都认得出）；
    有一边不在时比解析过的绝对路径（不分大小写）。"""
    try:
        if os.path.isdir(a) and os.path.isdir(b):
            return os.path.samefile(a, b)
    except OSError:
        pass
    try:
        return os.path.normcase(os.path.realpath(a)) == os.path.normcase(os.path.realpath(b))
    except (OSError, ValueError):
        return False


REAL_KEEP = 20   # REAL_RECORD 最多记几个进度文件夹，多了丢最早的


def read_real_record(record=None) -> list:
    """REAL_RECORD 里记的进度文件夹，一行一个（第 3 批只记一行，照样认得）。文件不在是空的一列；
    读不了（不是 UTF-8、有 NUL 这类乱码）抛 ValueError，打不开抛 OSError。"""
    text = Path(record or REAL_RECORD).read_bytes().decode("utf-8")   # UnicodeDecodeError 是 ValueError
    if "\x00" in text:
        raise ValueError("文件里有 NUL")
    return [x.strip() for x in text.splitlines() if x.strip()]


def remember_real_progress(progress, record=None):
    """正常启动时把真的进度文件夹解析后的完整路径记进 REAL_RECORD：一行一个文件夹，只追加；已经记着的同一个文件夹（按文件系统认）不再写；
    最多 REAL_KEEP 行，多了丢最早的。原来只记一行，谁从别的克隆、导出的一份正常启动一次就被换掉，真的那个又认不出了。
    记录文件读不了（乱码）：改名留着（原名.坏了-时分秒），再重新写一份；原来读和写在同一个 try 里，读抛错就整个放弃、以后每次都只印「没记下」。
    写不进回原因，写进了（或者本来就记着）回 None。"""
    record = Path(record or REAL_RECORD)
    try:
        record.parent.mkdir(parents=True, exist_ok=True)
        text = str(Path(progress).resolve())
        try:
            noted = read_real_record(record)
        except FileNotFoundError:
            noted = []
        except ValueError:
            record.rename(record.with_name(f"{record.name}.坏了-{time.strftime('%H%M%S')}"))
            noted = []
        if any(same_folder(text, x) for x in noted):
            return None
        noted.append(text)
        if len(noted) <= REAL_KEEP and record.is_file():
            with record.open("rb+") as fh:   # 只追加：原来最后一行没有换行就先补一个
                fh.seek(0, os.SEEK_END)
                if fh.tell():
                    fh.seek(-1, os.SEEK_END)
                    if fh.read(1) not in (b"\n", b"\r"):
                        fh.write(b"\n")
                fh.write(text.encode("utf-8") + b"\n")
        else:   # 新文件，或者超过 REAL_KEEP 行要丢最早的：整份重写（先写临时文件再改名）
            tmp = record.with_name(record.name + ".tmp")
            tmp.write_bytes("".join(x + "\n" for x in noted[-REAL_KEEP:]).encode("utf-8"))
            os.replace(tmp, record)
    except (OSError, ValueError) as e:
        return f"{type(e).__name__}：{getattr(e, 'strerror', None) or e}"
    return None


def real_progress_hit(data, root=None, record=None):
    """--data（或 NIHONGO_DATA）指的是不是真的进度文件夹：和主文件夹的 progress 是同一个，或者和 REAL_RECORD 里记的任何一个是同一个。
    是就回那个真的进度文件夹，不是回 None。REAL_RECORD 不在、读不了，就只看第一种。只认「同一个文件夹」，不看里面有什么。"""
    real = main_checkout(Path(root or ROOT)) / "progress"
    if same_folder(data, real):
        return real
    try:
        noted = read_real_record(record)
    except (OSError, ValueError):
        return None
    for x in noted:
        if same_folder(data, x):
            return Path(x)
    return None


def static_rel(raw: str):
    """静态文件的请求路径（原样的 self.path）→ ("app" 或 "sample", 文件夹里的相对路径)；不该去找的回 None。
    只看字符串，不碰文件系统：先百分号解码一次（文件名带空格、中文时浏览器发的是 %E6%B5%B7.webp），
    再拒掉带反斜杠、冒号（盘符、备用数据流）、NUL 的，以 // 开头的，有 .. 段的。指向别的电脑的路径（\\\\host\\share）
    在 Windows 上一碰文件系统就会去连那台主机，所以这些都要在碰文件系统之前拒掉；「必须在文件夹里」的检查在这之后另做。"""
    if not raw.startswith("/"):              # 带主机名的写法（GET http://127.0.0.1:端口/x）照旧只取路径
        u = urlparse(raw)
        raw = u.path if u.scheme in ("http", "https") and u.netloc else ""
    raw = raw.split("#", 1)[0].split("?", 1)[0]
    # 原样以 // 开头的：Python 3.11 起 http.server 在交给这里之前就把请求行开头的几个 / 并成一个（gh-87389），线上走不到这一句；
    # 留着是防别处直接调这个函数、或以后换了服务框架。解码以后才出现的 //（/%2F…、/app//…）在下面另拦，线上走得到
    if not raw.startswith("/") or raw.startswith("//"):
        return None
    try:
        path = unquote(raw, errors="strict")
    except UnicodeDecodeError:
        return None
    if any(c in path for c in ("\\", ":", "\x00")) or path.startswith("//"):
        return None
    if any(seg and not seg.strip(". ") for seg in path.split("/")):   # ..（还有 Windows 会当成同一个的「... 」这类只有点和空格的段）
        return None
    where = "app"
    if path.startswith("/sample/"):          # 样张，比如 /sample/home.html
        where, path = "sample", path[len("/sample"):]
    elif path.startswith("/app/"):           # 样张里用 ../app/ 引用配音
        path = path[len("/app"):]
    if path.startswith("//"):
        return None
    return where, ("index.html" if path in ("", "/") else path.lstrip("/"))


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


def read_problem(e) -> str:
    """一个 JSON 文件读不了的原因，给他看的半句话。"""
    if isinstance(e, json.JSONDecodeError):
        return f"第 {e.lineno} 行第 {e.colno} 个字附近写法不对"
    if isinstance(e, UnicodeDecodeError):
        return "文件不是 UTF-8 编码"
    if isinstance(e, FileNotFoundError):
        return "文件不在"
    if isinstance(e, OSError):
        return "打不开，可能正被别的程序占着"
    return str(e)


def config_problem(e) -> str:
    """启动时 config.json 读不了（这个进程里还没读成功过），印在黑窗口里的一句话。页面那边由 /api/state 回 503。"""
    why = read_problem(e)
    return (f"设置文件 config.json 读不了（{why}）。改好之前页面不出课表（不拿默认设置排）；改好后刷新页面就会用上。"
            f"备份放哪、私人录音这几项这次先用默认的，改好后要重启服务才生效。")


_CONFIG_GOOD = {}   # 这个进程里每个 config.json 上一次读成功的那一份：{路径: (设置, "时:分")}


def read_config(errors=None, need=False) -> dict:
    """读 config.json，和默认设置合起来。从没读成功过、又没有这个文件，就全用默认的（照旧）。
    读不了时：这个进程里读成功过，就接着用上次那一份，errors 里说一句；从没读成功过，need 为真（给页面出课表）就抛 ConfigUnreadable
    （接口回 503，不拿默认设置排课表），need 为假（启动时取备份位置这些）照旧用默认的、errors 里说一句。
    读成功过以后文件整个不见了（被删、被改名、编辑器先删后建），和写坏了一样算读不了：不悄悄换成默认的（每天的题量、开关都不一样）"""
    config = dict(DEFAULT_CONFIG)
    key = str(CONFIG)
    if CONFIG.exists() or key in _CONFIG_GOOD:   # 读成功过的不看在不在：不在就由下面读的时候抛「文件不在」
        try:
            got = read_json(CONFIG)
            if not isinstance(got, dict):
                raise ValueError("里面不是一组设置")
            config.update(got)
            _CONFIG_GOOD[key] = (copy.deepcopy(config), time.strftime("%H:%M"))
        except (OSError, ValueError) as e:
            last = _CONFIG_GOOD.get(key)
            if last:
                if errors is not None:
                    errors.append(f"config.json 现在读不了（{read_problem(e)}），先用 {last[1]} 读到的那一份")
                return copy.deepcopy(last[0])   # 交出去的是副本：调用的人改了也不动记下的那一份
            if need:
                raise ConfigUnreadable(f"config.json 读不了（{read_problem(e)}）。改好它再刷新页面")
            if errors is not None:
                errors.append(config_problem(e))
    return config


# ---------- 收进来的 JSON 和记录的校验 ----------

def _no_constant(name):
    raise ValueError(f"不收 {name}")


# 一个字符串（没有收尾的引号就一直算到末尾，所以不会回头重试）或一个括号。占有式的写法不回溯，2MB 的正文也只扫一遍
_DEPTH_TOKENS = re.compile(r'"(?:[^"\\]++|\\.)*+(?:"|\Z)|[\[\]{}]', re.S)


def json_depth(text: str) -> int:
    """数 JSON 最深嵌套几层（字符串里的括号不算）。json 模块遇到很深的嵌套会抛 RecursionError，先数一遍挡在外面。"""
    depth = top = 0
    for m in _DEPTH_TOKENS.finditer(text):
        tok = m.group()
        if tok[0] == '"':
            continue
        if tok in "[{":
            depth += 1
            if depth > top:
                top = depth
                if top > MAX_DEPTH:
                    return top
        elif tok in "]}":
            depth -= 1
    return top


def parse_body(raw: bytes):
    """把收到的正文解成 JSON：必须是 UTF-8，不收 Infinity、NaN，嵌套不能太深。出错一律 ValueError。"""
    text = raw.decode("utf-8")   # UnicodeDecodeError 也是 ValueError
    if json_depth(text) > MAX_DEPTH:
        raise ValueError("嵌套太深")
    return json.loads(text, parse_constant=_no_constant)


def is_day(s) -> bool:
    """正好十个 ASCII 字符的 YYYY-MM-DD，并且是真的日期。"""
    if not isinstance(s, str) or len(s) != 10 or not DAY.fullmatch(s):
        return False
    try:
        date(int(s[:4]), int(s[5:7]), int(s[8:]))
    except ValueError:
        return False
    return True


def is_num(x) -> bool:
    """有限的数。很长的整数（几百位）转不成浮点数，math.isfinite 会抛 OverflowError，所以整数不交给它，后面的范围比较照样能挡住。"""
    if isinstance(x, bool):
        return False
    if isinstance(x, int):
        return True
    return isinstance(x, float) and math.isfinite(x)


def good_t(t) -> bool:
    """时间戳：有限的数，毫秒，在 2020-01-01 到现在加一天之间。新收进来的（存作答、合并、同步拉下来的）和推出去的用它。"""
    return is_num(t) and T_MIN <= t <= time.time() * 1000 + DAY_MS


def stored_t(t) -> bool:
    """文件里已经存着的记录的时间戳：只查形状（有限的数，毫秒，2020-01-01 到 9999 年底），不拿「现在」比。
    系统时钟往回调了以后，最近的记录不该从页面上消失；比今天晚的由页面的 tidyLog 先不算。"""
    return is_num(t) and T_MIN <= t <= T_SHAPE_MAX


def encode_line(rec: dict) -> bytes:
    """一条记录写进文件的样子。字符串里有孤立的代理字符（存不成 UTF-8）就抛 ValueError。"""
    try:
        return (json.dumps(rec, ensure_ascii=False) + "\n").encode("utf-8")
    except UnicodeEncodeError:
        raise ValueError("里面有存不成 UTF-8 的字符") from None


def append_bytes(path: Path, data: bytes) -> None:
    """追加到文件末尾。文件最后一个字节不是换行（上次写到一半留下的半行），先补一个，免得把这一条也拖坏。调用时要拿着 LOCK。"""
    with path.open("a+b") as fh:
        fh.seek(0, os.SEEK_END)
        if fh.tell() > 0:
            fh.seek(-1, os.SEEK_END)
            if fh.read(1) != b"\n":
                data = b"\n" + data
        fh.seek(0, os.SEEK_END)
        fh.write(data)
        fh.flush()
        os.fsync(fh.fileno())


class Unreadable(Exception):
    """记录文件在，但读不了（多半是被别的程序锁住了）。"""


class ConfigUnreadable(Unreadable):
    """config.json 读不了，而且这个进程里从没读成功过：/api/state 同样回 503。"""


def read_records(path: Path, clean):
    """二进制逐行读，每行单独解码、单独校验。返回 (合格的记录, 坏行数)。坏一行只跳过这一行。
    文件读不了抛 Unreadable，不当作「没有记录」。"""
    out, bad = [], 0
    if not path.exists():
        return out, bad
    try:
        with path.open("rb") as fh:
            for raw in fh:
                if not raw.strip():
                    continue
                try:
                    rec = clean(parse_body(raw.strip()))
                    encode_line(rec)
                    out.append(rec)
                except Exception:   # 一行坏了只算这一行
                    bad += 1
    except OSError as e:
        raise Unreadable(f"{path.name} 现在读不了，多半是被别的程序（网盘同步、杀毒软件、编辑器）占着。"
                         f"什么都没丢，关掉那个程序后刷新页面。") from None
    return out, bad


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


def is_backup_name(name: str, today=None) -> bool:
    m = BACKUP_NAME.fullmatch(name)
    return bool(m) and is_day(m.group(1)) and m.group(1) <= (today or date.today().isoformat())


def file_hash(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 16), b""):
            h.update(chunk)
    return h.hexdigest()


def copy_synced(src: Path, dst: Path, must_sync: bool = True) -> None:
    """复制一份并刷到盘上（flush 加 fsync）。改名之前要这样：没刷盘就改名，断电后可能留下长度对、内容是零的文件。
    must_sync 为假（网盘那份）：只有 fsync 抛的 OSError 不算失败，写入和 flush 出错照旧抛。"""
    with src.open("rb") as a, dst.open("wb") as b:
        shutil.copyfileobj(a, b, 1 << 20)
        b.flush()
        try:
            os.fsync(b.fileno())
        except OSError:
            if must_sync:
                raise


def mirror_copy(src: Path, dst: Path) -> None:
    """往网盘文件夹放一份（后台线程里跑；网盘卡住时会很久）。单独一个函数，测试拿慢的换掉它。
    网盘的盘（Google Drive 桌面版挂出来的 G 盘）可能不支持 fsync：抛错时照样改名，不然网盘那份从此更新不了。
    它只是第二份，本机那份照旧刷不到盘就算失败"""
    copy_synced(src, dst, must_sync=False)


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
        self.mlock = threading.Lock()   # 管网盘那份的几个字段（后台复制线程也改它们）
        self.mirror_thread, self.mirror_started, self.mirror_gen = None, 0.0, 0
        self.retry_at = 0.0   # 上次临时失败以后，单调时钟到这里之前不再试
        self.status = {"dir": str(dest) if dest else None, "last": None, "error": None,
                       "mirror": str(self.mirror) if self.mirror else None, "mirrorLast": None, "mirrorError": None}

    @staticmethod
    def listing(folder: Path, today=None):
        """备份文件夹里算作备份的文件：名字正好是 reviews-YYYY-MM-DD.jsonl、日期是真的、不晚于今天。别的文件不比也不删。"""
        if not folder.is_dir():
            return []
        return sorted((f for f in folder.iterdir() if f.is_file() and is_backup_name(f.name, today)), key=lambda f: f.name)

    def snapshots(self, today=None):
        return self.listing(self.dest, today or self.day)

    def ensure(self, today=None):
        today = today or date.today().isoformat()
        if self.dest is None:
            return
        if today != self.day and time.monotonic() >= self.retry_at:
            try:
                self.status["error"] = self.run(today)
                self.day = today   # 做成了（或者照规矩不做）才算今天看过；临时失败（文件被占着）隔一段再试
                with self.mlock:
                    self.mirror_due, self.mirror_tried = self.mirror is not None, 0.0
                    self.mirror_gen += 1
            except Exception as e:   # 备份坏了也要让答题继续
                self.retry_at = time.monotonic() + BACKUP_RETRY
                self.status["error"] = f"进度备份失败：{e}。{BACKUP_RETRY // 60} 分钟后再试"
        with self.mlock:
            if not self.mirror_due or self.mirror_thread is not None:   # 同一时间只有一个复制线程
                return
            if self.mirror_tried and time.monotonic() - self.mirror_tried < MIRROR_RETRY:
                return
            self.mirror_tried = time.monotonic()
            snaps = self.snapshots()
            if not snaps:
                self.status["mirrorError"], self.mirror_due = None, False
                return
            # 网盘那份在后台线程里复制（复制的是本机已经做好的那一份），不在 LOCK 里：网盘卡住时存作答、读状态都不用等它
            t = threading.Thread(target=self._mirror_job, args=(snaps[-1], self.day, self.mirror_gen), name="网盘备份", daemon=True)
            self.mirror_thread, self.mirror_started = t, time.monotonic()
        t.start()

    def _mirror_job(self, newest: Path, day, gen):
        try:
            err = self.run_mirror(newest, day)
        except Exception as e:
            err = f"网盘里的备份没更新：{e}。本机的备份正常。"
        with self.mlock:
            self.status["mirrorError"] = err
            if gen == self.mirror_gen:   # 复制的时候过了一天、又要放新的一份：那一份还要放，不清掉
                self.mirror_due = err is not None
            self.mirror_thread = None

    def mirror_busy(self):
        """网盘那份正在复制时给页面的一句话，没在复制是 None。"""
        with self.mlock:
            if self.mirror_thread is None:
                return None, 0
            took = int(time.monotonic() - self.mirror_started)
        return f"网盘那份正在复制（已经 {took} 秒）", took

    def view(self) -> dict:
        """给页面的样子：status 加上网盘那份是不是正在复制。"""
        with self.mlock:
            out = dict(self.status)
        out["mirrorBusy"] = self.mirror_busy()[0]
        return out

    def wait_mirror(self, timeout=30.0) -> bool:
        """等网盘那份复制完（测试用）。返回是不是等到了。"""
        with self.mlock:
            t = self.mirror_thread
        if t is not None:
            t.join(timeout)
        return not (t is not None and t.is_alive())

    def run_mirror(self, newest: Path = None, day=None):
        """把本机最新的一份备份（newest）再放一份到网盘文件夹。返回出错说明，成功返回 None。在后台线程里跑。"""
        if newest is None:
            snaps = self.snapshots()
            if not snaps:
                return None
            newest = snaps[-1]
        day = day or self.day
        if not self.mirror.parent.is_dir():   # 只建最后一层文件夹，上一层不在就当网盘没开
            return f"网盘里的备份没更新，找不到 {self.mirror.parent}，网盘可能没打开。本机的备份正常，网盘打开后会自动补上。"
        self.mirror.mkdir(exist_ok=True)
        target = self.mirror / newest.name
        size = newest.stat().st_size
        have = target.stat().st_size if target.is_file() else -1
        if have > size:
            return f"网盘里的 {newest.name} 比本机的长，没有覆盖。请检查 {self.mirror}。"
        if have != size or file_hash(target) != file_hash(newest):   # 一样长不等于一样，比内容
            tmp = self.mirror / (newest.name + ".tmp")
            mirror_copy(newest, tmp)
            os.replace(tmp, target)
        with self.mlock:
            self.status["mirrorLast"] = newest.name[8:18]
        for old in self.listing(self.mirror, day)[:-KEEP_BACKUPS]:
            try:
                old.unlink()
            except OSError:
                pass
        return None

    def run(self, today: str):
        src = self.progress / LOG_NAME
        snaps = self.snapshots(today)
        newest = snaps[-1] if snaps else None
        self.status["last"] = newest.name[8:18] if newest else None
        has_src = src.is_file() and src.stat().st_size > 0
        if newest is None and not has_src:
            return None   # 还没有任何记录
        note = None
        if newest is not None and (not has_src or not continues(src, newest)):
            # 记录只该变长。变短、被改写或不见了，都先不动旧备份，留着恢复用。
            # 但也可能是最新那一份备份自己坏了（比如断电后留下一份长度对、内容是零的）：拿第二新的再比一次，对得上就是备份坏了、记录没问题。
            # 记录比最新那份短的不算：那是记录变短了（被截回到更早的样子，正好和第二新的对得上），照旧不更新
            second = snaps[-2] if len(snaps) > 1 else None
            if not (has_src and second is not None and src.stat().st_size >= newest.stat().st_size and continues(src, second)):
                return (f"进度记录和最近一份备份（{newest.name[8:18]}）对不上，记录本来只会增加。"
                        f"备份没有更新，旧备份都还在 {self.dest}。")
            kept = newest.name
            if newest.name == f"reviews-{today}.jsonl":   # 坏的正好是今天的文件名：先改名留着（改了名就不算备份，不进「留 14 份」），再做今天的
                kept = self.set_aside(newest)
            # 第二新的对得上只证明记录的前半截没变（后半截被改坏也走到这里），所以只说对得上的那一段，不说「记录本身没问题」
            note = (f"最新一份备份（{newest.name}）坏了。记录和再前一份备份（{second.name}）对得上。"
                    f"坏的那一份没删（{kept}），今天的备份照常做了。")
        self.dest.mkdir(parents=True, exist_ok=True)
        target = self.dest / f"reviews-{today}.jsonl"
        tmp = self.dest / f"reviews-{today}.jsonl.tmp"
        copy_synced(src, tmp)   # 先刷盘再改名：不然断电后可能留下一份长度对、内容是零的备份
        os.replace(tmp, target)
        self.status["last"] = today
        for old in self.snapshots(today)[:-KEEP_BACKUPS]:
            try:
                old.unlink()
            except OSError:
                pass
        return note

    @staticmethod
    def set_aside(bad: Path) -> str:
        """坏了的备份改名成「原名.坏了-时分秒」留着。返回新名字。"""
        stamp = time.strftime("%H%M%S")
        for i in range(100):
            new = bad.with_name(f"{bad.name}.坏了-{stamp}" + (f"-{i}" if i else ""))
            if not new.exists():
                os.replace(bad, new)
                return new.name
        raise OSError(f"{bad.name} 改不了名")


def load_state(progress: Path, test_mode: bool = False, backup=None, private=None, private_note=None, sync=None) -> dict:
    errors = []
    config = read_config(errors, need=True)   # 从没读成功过就抛 ConfigUnreadable，接口回 503
    packs = []
    for f in sorted(CONTENT.glob("*.json")):
        try:
            pack = read_json(f)
            if not isinstance(pack, dict):
                raise ValueError("不是一个题库（最外层应当是对象）")
            pack.setdefault("pack", f.stem)
            packs.append(pack)
        except (OSError, ValueError) as e:
            errors.append(f"题库 {f.name} 读不了：{e}")
    # 用私人素材做的题：指定了录音的文件夹才读。录音按题目 id 给（/paudio/<id>），登记的文字就是题目现在的 audio，页面照老办法比对
    if private_note:
        errors.append(private_note)
    clips = read_clips(errors=errors)
    private_packs, private_clips = read_private(private, errors=errors)
    packs += private_packs
    for pack in private_packs:
        for it in pack.get("items") if isinstance(pack.get("items"), list) else []:
            if isinstance(it, dict) and it.get("id") in private_clips and isinstance(it.get("audio"), str):
                clips[it["id"]] = {"file": "paudio/" + it["id"], "text": it["audio"]}
    log, bad = read_records(progress / LOG_NAME, read_review)   # 给页面读：t 只查形状（钟往回调过也读得出）。读不了抛 Unreadable，由接口回 503
    if bad:
        errors.append(f"进度记录里有 {bad} 行读不了，已跳过")
    flags, fbad = read_records(progress / FLAG_NAME, read_flag)
    if fbad:
        errors.append(f"「这题有问题」的记录里有 {fbad} 行读不了，已跳过")
    busy, took = backup.mirror_busy() if backup else (None, 0)
    if busy and took >= MIRROR_SLOW:   # 网盘那份复制了好一阵还没完（网盘卡住了）：页面顶上也说一句。答题照常
        errors.append(f"{busy}，网盘可能卡住了。本机的备份正常，答题照常存")
    # testMode：进度文件夹是手动指定的（测试用），页面的自动自检只在这种时候才允许运行
    return {"config": config, "packs": packs, "log": log, "errors": errors, "progressDir": str(progress), "testMode": test_mode,
            "backup": backup.view() if backup else None, "flags": flags, "clips": clips,
            "accepts": list(COUNTS),   # 这个服务认得哪些可选字段：页面靠它知道服务是不是新的，旧服务会把不认得的字段丢掉
            "sync": sync.status() if sync else {"on": False}}   # 同步的情况。没有 sync.json 时只有 {"on": false}，页面就不显示那一行


_LONE_SURROGATE = re.compile("[\ud800-\udfff]")


def clean_ans(ans: str) -> str:
    """他答了什么：按字（码点）截到 200 个字，半个字（孤立的代理字符，存不成 UTF-8）换成 U+FFFD。
    JSON 里成对的 \\ud83d\\ude00 解出来已经是一个字，剩下的代理字符都是落单的。答案里有半个字不该让这条作答（对错）丢掉"""
    return _LONE_SURROGATE.sub("�", ans[:200])


def clean_review(body, stored=False) -> dict:
    """只收认识的字段，类型不对就拒绝。stored：读文件里已经存着的（给页面），t 只查形状、不拿现在比；别的（新收进来的、推出去的）照旧查上限。"""
    if not isinstance(body, dict):
        raise ValueError("不是对象")
    item, day, ok, t = body.get("item"), body.get("d"), body.get("ok"), body.get("t")
    if not isinstance(item, str) or not 0 < len(item) <= 100:
        raise ValueError("item 不对")
    if not is_day(day):
        raise ValueError("d 不对")
    if not isinstance(ok, bool):
        raise ValueError("ok 不对")
    if not (stored_t(t) if stored else good_t(t)):
        raise ValueError("t 不对")
    rec = {"t": int(t), "d": day, "item": item, "ok": ok}
    ans, ms = body.get("ans"), body.get("ms")
    if isinstance(ans, str):
        rec["ans"] = clean_ans(ans)
    if is_num(ms) and 0 <= ms <= DAY_MS:   # 用时超出一天就不要这个字段
        rec["ms"] = int(ms)
    for key in COUNTS:   # 可有可无的字段：不对就丢掉，不拒收整条记录（拒收的话页面会一直重试）
        n = body.get(key)
        if isinstance(n, int) and not isinstance(n, bool) and 0 <= n <= 999:
            rec[key] = n
    encode_line(rec)   # 有存不成 UTF-8 的字符就整条拒收
    return rec


def clean_flag(body, stored=False) -> dict:
    """「这题有问题」的一条记录：哪道题、哪一类问题、当时答了什么。stored 同 clean_review。"""
    if not isinstance(body, dict):
        raise ValueError("不是对象")
    item, day, t, kind = body.get("item"), body.get("d"), body.get("t"), body.get("kind")
    if not isinstance(item, str) or not 0 < len(item) <= 100:
        raise ValueError("item 不对")
    if not is_day(day):
        raise ValueError("d 不对")
    if not (stored_t(t) if stored else good_t(t)):
        raise ValueError("t 不对")
    if not isinstance(kind, str) or kind not in FLAG_KINDS:
        raise ValueError("kind 不对")
    rec = {"t": int(t), "d": day, "item": item, "kind": kind}
    if isinstance(body.get("ans"), str):
        rec["ans"] = clean_ans(body["ans"])
    encode_line(rec)
    return rec


def read_review(body) -> dict:
    """给页面读 reviews.jsonl 时用：只查形状，不查 t 晚不晚于现在（见 stored_t）。"""
    return clean_review(body, stored=True)


def read_flag(body) -> dict:
    """给页面读 flags.jsonl 时用：同 read_review。"""
    return clean_flag(body, stored=True)


def append_flag(progress: Path, rec: dict) -> None:
    data = encode_line(rec)
    progress.mkdir(parents=True, exist_ok=True)
    with LOCK:
        append_bytes(progress / FLAG_NAME, data)


def read_clips(folder=None, errors=None) -> dict:
    """听力题录好的配音。index.json 是 {题目 id: {"file": 文件名, "text": 录的时候念的那句话}}。
    只报文件真的在这个文件夹里的；text 一起给页面，页面拿它和题目现在的 audio 比，决定放不放（文字改过以后旧录音就不该再放）。
    登记表读不了、解析不了（连不见了也算）：给了 errors 就记一句哪个文件、什么错，录音当没有。"""
    folder = Path(folder) if folder else CLIP_DIR
    try:
        raw = read_json(folder / "index.json")
    except (OSError, ValueError) as e:
        if errors is not None:
            where = "app/audio/items/index.json" if folder == CLIP_DIR else str(folder / "index.json")
            errors.append(f"听力录音的登记表 {where} 读不了（{read_problem(e)}），录好的听力配音这次都不放，改用浏览器的语音念")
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
    return read_records(progress / FLAG_NAME, read_flag)[0]


REVIEW_TAIL = 64 * 1024   # 存一条作答前，看文件最后这么多字节里有没有同一条（页面超时重发的那一条只会在最后面）


def in_tail(path: Path, rec: dict, size: int = REVIEW_TAIL) -> bool:
    """文件最后 size 字节里有没有和 rec 一模一样的记录：「int(t)|题目」相同，并且每个字段都一样（页面重发的就是存着的那一条，原样）。
    只是键相同、内容不同的（同一毫秒里先答错、再答对，页面自检在快进的时钟下就会这样）不算重发。截出来的第一行可能是半行，不算。"""
    key, same = rec_key(rec), json.loads(encode_line(rec).decode("utf-8"))
    try:
        with path.open("rb") as fh:
            end = fh.seek(0, os.SEEK_END)
            start = max(0, end - size)
            fh.seek(start)
            chunk = fh.read(end - start)
    except FileNotFoundError:
        return False
    lines = chunk.split(b"\n")
    if start > 0:
        lines = lines[1:]
    for raw in lines:
        try:
            r = json.loads(raw.decode("utf-8"), parse_constant=_no_constant)
            if isinstance(r, dict) and is_num(r.get("t")) and isinstance(r.get("item"), str) and rec_key(r) == key and r == same:
                return True
        except Exception:
            continue
    return False


def append_review(progress: Path, rec: dict, backup=None) -> bool:
    """存一条作答。文件最后 64KB 里已经有一模一样的一条（页面超时以后重发的：「int(t)|题目」相同、每个字段都一样）就不再写，返回 False；写了返回 True。"""
    data = encode_line(rec)
    progress.mkdir(parents=True, exist_ok=True)
    with LOCK:
        if backup:
            backup.ensure()   # 服务开着过了一天，写新的一天之前先备份
        if in_tail(progress / LOG_NAME, rec):
            return False
        append_bytes(progress / LOG_NAME, data)
        return True


def rec_key(rec) -> str:
    return f"{int(rec['t'])}|{rec['item']}"


def existing_keys(path: Path) -> set:
    """文件里已有记录的「时间|题目」。只要能解出 t 和 item 就算（坏行、不合格的行也拿来去重，宁可少并不重复）。"""
    keys = set()
    if not path.exists():
        return keys
    with path.open("rb") as fh:
        for raw in fh:
            try:
                r = json.loads(raw.decode("utf-8"), parse_constant=_no_constant)
                if isinstance(r, dict) and is_num(r.get("t")) and isinstance(r.get("item"), str):
                    keys.add(rec_key(r))
            except Exception:
                continue
    return keys


def merge_reviews(progress: Path, recs, backup=None) -> dict:
    """并进一批作答（手机上答的）：每条过 clean_review，按「时间|题目」和文件里已有的、这一批前面的去重，在同一把锁里一次追加。
    追加进去的可以比文件里最后一条早，页面按时间重排。
    去重以后、追加之前，这一批按（日期，时间）稳定排好：文件里的先后就是到达的先后，页面把「排在今天第一条记录后面、日期更早的」当成今天晚到的、
    今天不进课表。一批里今天的排在昨天前面的话，昨天那些在电脑上就成了晚到的，而手机上排课表时明明有它们。文件里已有的内容不动。"""
    return merge_records(progress, LOG_NAME, clean_review, recs, backup)[0]


def merge_records(progress: Path, name: str, clean, recs, backup=None):
    """merge_reviews 的做法，作答和标记都用（同步拉下来的也走这里）：过 clean、按「时间|题目」去重、按（日期，时间）稳定排好、在锁里一次追加。
    返回 ({added, dup, bad, rejected}, 追加前文件多长, 追加后多长)。后两个给同步用：推的游标原来在末尾，就跟着挪到新的末尾。
    rejected：没收的是这一批里的第几条（从 0 数）、为什么，最多 MERGE_WHY 条（bad 照旧是全部的条数）。"""
    good, bad, rejected = [], 0, []
    for i, raw in enumerate(recs):
        try:
            good.append(clean(raw))
        except ValueError as e:
            bad += 1
            if len(rejected) < MERGE_WHY:
                rejected.append({"i": i, "why": str(e)})
    progress.mkdir(parents=True, exist_ok=True)
    path = progress / name
    with LOCK:
        if backup:
            backup.ensure()
        have = existing_keys(path)
        add, dup = [], 0
        for rec in good:
            k = rec_key(rec)
            if k in have:
                dup += 1
                continue
            have.add(k)
            add.append(rec)
        add.sort(key=lambda r: (r["d"], r["t"]))   # 稳定排序：同一刻的保持这一批里原来的先后
        before = path.stat().st_size if path.exists() else 0
        if add:
            append_bytes(path, b"".join(encode_line(r) for r in add))
        after = path.stat().st_size if path.exists() else 0
    return {"added": len(add), "dup": dup, "bad": bad, "rejected": rejected}, before, after


# ---------- 同步（docs/同步的约定.md） ----------

class SyncError(Exception):
    """一轮同步停下的原因。kind：net 连不上或暂时的、login 要重新登录、reject 后端拒收、config sync.json 不对。"""

    def __init__(self, kind, msg):
        super().__init__(msg)
        self.kind, self.msg = kind, msg


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """不跟着跳转走：跳到别的地方会把令牌一起带过去。3xx 当成后端回了一个错。"""

    def redirect_request(self, *args, **kwargs):
        return None


class _Gone(Exception):
    """这个请求这边已经不等了：小线程在连接前、发出前看到它就停下，什么都不发。"""


def _gated_handlers(gone, ctx):
    """urllib 的 http、https 处理换成会看闸门的：连接之前、往外发每一段之前都看一次 gone。"""
    def check():
        if gone.is_set():
            raise _Gone()

    class Conn(http.client.HTTPConnection):
        def connect(self):
            check()
            super().connect()

        def send(self, data):
            check()
            super().send(data)

    class SConn(http.client.HTTPSConnection):
        def connect(self):
            check()
            super().connect()

        def send(self, data):
            check()
            super().send(data)

    class H(urllib.request.HTTPHandler):
        def http_open(self, req):
            return self.do_open(Conn, req)

    class HS(urllib.request.HTTPSHandler):
        def https_open(self, req):
            return self.do_open(SConn, req, context=ctx)
    return [H(), HS(context=ctx)]


def _local_host(host) -> bool:
    return (host or "").lower() in ("127.0.0.1", "localhost")


def sync_url_ok(url) -> bool:
    """只认 https://；http:// 只认本机（测试用的假后端）。不许带用户名口令、路径、查询。"""
    if not isinstance(url, str) or not url or any(c.isspace() for c in url):
        return False
    u = urlparse(url)
    if u.username or u.password or u.query or u.fragment or u.path not in ("", "/") or not u.hostname:
        return False
    return u.scheme == "https" or (u.scheme == "http" and _local_host(u.hostname))


def net_reason(e, wait=SYNC_WAIT, took=None) -> str:
    """连不上时系统给的原因，原样说；took 给了就带上实际等了多久。"""
    r = getattr(e, "reason", None) or e
    if isinstance(r, (socket.timeout, TimeoutError)):
        return f"等了 {secs(wait)} 秒没有回应"
    why = f"{type(r).__name__}：{r}" if str(r) else type(r).__name__
    return why if took is None else f"{why}，等了 {took:.1f} 秒"


def secs(x) -> str:
    """几秒，给人看的：最多一位小数，整数不带小数点。"""
    return f"{round(x, 1):g}"


def body_msg(raw: bytes) -> str:
    """后端出错时回的那句话：数据接口是 message，登录接口新版是 msg、旧版是 error_description 或 error。"""
    try:
        j = json.loads(raw.decode("utf-8"))
    except Exception:
        return raw[:200].decode("utf-8", "replace").strip()
    if not isinstance(j, dict):
        return ""
    for k in ("msg", "message", "error_description", "error"):
        if isinstance(j.get(k), str) and j[k].strip():
            return j[k].strip()[:300]
    return ""


def body_code(raw: bytes) -> str:
    """登录接口出错时的代码：新版是 error_code，旧版是 error。"""
    try:
        j = json.loads(raw.decode("utf-8"))
    except Exception:
        return ""
    if not isinstance(j, dict):
        return ""
    return str(j.get("error_code") or j.get("error") or "")


def parse_time(s):
    """后端给的时间（arrived，或回应的 Date 头）。读不了返回 None。"""
    if not isinstance(s, str) or not s:
        return None
    try:
        t = datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        try:
            t = parsedate_to_datetime(s)
        except (TypeError, ValueError):
            return None
    return t if t.tzinfo else t.replace(tzinfo=timezone.utc)


class Sync:
    """电脑这一头的同步。进度文件夹里没有 sync.json 就什么都不做，状态只报 {"on": false}。
    一轮同步：先推（本机文件里游标后面的行），再拉（后端序号大于游标的行，收齐再一次追加，和 /api/merge 同一把锁、同一套校验和去重）。
    联网的那一段不拿记录文件的锁；同一时间只有一轮（self.lock），续期也只在这一轮里做。出错只写进状态，不影响做题和存记录。
    三道闸（2026-11-15 复核以后加的），都在发任何请求之前：
      用 --data 起的测试服务，sync.json 里的地址不是本机就一个请求都不发（整个进度文件夹复制去试跑时，sync.json 和真的续期令牌会跟着过去）；
      同一个进度文件夹上只有一个服务同步（进度文件夹里的 sync.lock，进程活着时一直占着，进程没了系统自己放掉）；
      sync.json 里的地址和登录时的对不上，续期令牌作废、要重新登录，不把旧令牌发给新地址。"""

    def __init__(self, progress: Path, backup=None, test_mode=False):
        self.progress, self.backup, self.test_mode = progress, backup, test_mode
        self.path = progress / SYNC_NAME
        self.lock = threading.Lock()          # 一轮同步、一次登录：同一时间只有一个（这个进程里）
        self.lockfh = None                    # 跨进程的锁：拿到就一直拿着
        self.cond = threading.Condition()
        self.want = None                      # 排着的下一轮：None、"push"（只推）、"full"（推和拉）
        self.next_done = threading.Event()    # 排着的下一轮做完时设上
        self.thread = None
        self.access, self.access_until = None, 0.0   # 访问令牌只放内存，过期时间按单调时钟算
        self.last_full = None                 # 上一轮推和拉开始的时间（单调时钟）
        self.full_done = None                 # 排着或正在做的那一轮推和拉做完时设上的 Event（启动时那一轮还没做完，页面要状态就等它）
        # 出错的原话放进状态之前要遮掉的（secrets）：现在的公开密钥、续期令牌、访问令牌、登录时的口令，加上最近见过的 SECRETS_KEEP 个。
        # 原来只增不减：服务开十来天，每换一次令牌多两个，每印一句话、发布时查密钥都要逐个搜一遍
        self.pinned = {}                      # 现在用着的：{"key", "refresh", "password"}
        self.recent = []                      # 最近见过的，老的在前
        self.lock_err = None                  # 拿不到 sync.lock 的原因：None 是被别的服务拿着，不然是打不开的原话
        self.live = None                      # 续期换来的新令牌没能存进 sync.json 时先留在内存：{"url", "file": 文件里那个旧的, "new"}
        self.file_rt = None                   # 这一轮读进来时文件里的续期令牌
        self.save_err = None                  # 最近一次写 sync.json 失败的原因
        self.st = {"busy": False, "last": None, "pushed": 0, "pulled": 0, "badPush": 0, "badPull": 0, "error": None, "kind": None}
        # 留痕（2026-11-15 真的服务上三个多小时一轮都没做、状态里什么都没留，看不出是没试、试了失败还是被跳过）：
        #   tried：上一次试着同步 {"at": 毫秒, "what": 只推/推和拉, "result": running/ok/error/skipped, "why": 原因}；
        #   checked：页面上一次要状态时怎么定的 {"at", "did"}；busy_since：这一轮从什么时候开始（单调时钟），跑太久状态里会说
        self.tried, self.checked, self.busy_since = None, None, None
        self.out = None                       # 往窗口里印字的队列：由一个单独的线程去印，窗口被选中文字卡住时不连累同步
        # 卡在哪儿（2026-11-15 复核做出来的三种卡法：卡在锁上、卡在开始联网之前、线程被 SystemExit 结束）：
        #   holder：self.lock 现在是谁拿着 {"who", "since", "mono", "tid"}；waiting：同步的一轮从什么时候起在等锁；
        #   queued、picked：最近一次排一轮、线程接手的时间；pending_since：排着的那一轮从什么时候起没人接手；
        #   stuck：最近一次看到卡住时的原因和调用栈（只有文件名、行号、函数名）
        self.holder, self.waiting, self.queued, self.picked, self.pending_since, self.stuck = None, None, None, None, None, None
        self.stuck_said = (None, 0.0)         # 上一次在窗口里印卡住是哪一种、什么时候：同一次卡住隔一段再印
        self.said = {}                        # 窗口里印过的话 -> 时间：同一句话隔一段再印
        self.ticker = None                    # 定时自查的线程：登录着、没被闸拦下时才起
        self.ticker_lock = threading.Lock()   # 看一眼再起定时自查，两件事要一起做，不然可能起两条
        self.last_selfcheck = 0.0
        self.fail_streak = 0                  # 连着几轮没做成：定时自查照它把间隔翻倍（存题、成功一次就归零）
        self.last_bug = None                  # 最近一次没料到的错 {"at", "msg"}：不会被后来成功的一轮盖掉，给查问题的人看
        # 同一时间只有一个请求在路上（一条 sync-net 小线程）：上一个没回来就不发新的。inflight：{"t", "since", "what"}
        self.net_lock = threading.Lock()
        self.inflight = None
        self.late = None                      # 不等了、还在路上的那个续期请求 {"t", "box", "url", "old"}：它迟到但成功了，新令牌照样存下
        self.ssl_ctx = None                   # https 用的证书设置只做一次（要读 Windows 的证书库，慢）

    # ---- sync.json ----
    def read(self):
        """返回 (设置, 出错说明)。文件不在返回 (None, None)。"""
        try:
            raw = self.path.read_bytes()
        except FileNotFoundError:
            return None, None
        except OSError:
            return None, "sync.json 现在读不了，可能正被别的程序占着"
        try:
            cfg = json.loads(raw.decode("utf-8-sig"))
        except (UnicodeDecodeError, ValueError) as e:
            return None, f"sync.json 写法不对（{e}）"
        if not isinstance(cfg, dict):
            return None, "sync.json 里不是一组设置"
        if not sync_url_ok(cfg.get("url")):
            return None, "sync.json 里的 url 不对：要 https:// 开头，只写到域名"
        key = cfg.get("key")
        if not isinstance(key, str) or not key or len(key) > 4096 or any(c.isspace() or ord(c) < 32 for c in key):
            return None, "sync.json 里没有公开密钥（key）"
        if cfg.get("refresh") is not None and not isinstance(cfg.get("refresh"), str):
            cfg.pop("refresh")
        cfg["url"] = cfg["url"].rstrip("/")
        self.pinned["key"], self.pinned["refresh"] = key, cfg.get("refresh")
        self.remember(key, cfg.get("refresh"))
        return cfg, None

    @property
    def secrets(self) -> frozenset:
        """要遮掉的：现在用着的几个（不会被挤掉），加最近见过的。只读：要加用 remember()。"""
        now = [v for v in self.pinned.values() if v] + ([self.access] if self.access else [])
        return frozenset(now + self.recent)

    def remember(self, *vals):
        """记下见过的密钥、令牌：最近的排最后，只留 SECRETS_KEEP 个。"""
        for v in vals:
            if isinstance(v, str) and v:
                if v in self.recent:
                    self.recent.remove(v)
                self.recent.append(v)
        del self.recent[:-SECRETS_KEEP]

    def save(self, cfg) -> bool:
        """先写临时文件再改名，写到一半断电也不会留下半个文件。Windows 上目标正被别人读时改名会失败，稍等再试几次。
        写不进返回 False，原因记在 save_err（状态里照实说）；不抛出，免得一轮停在半路。"""
        tmp = self.path.with_name(SYNC_NAME + ".tmp")
        try:
            tmp.write_bytes(json.dumps(cfg, ensure_ascii=False, indent=1).encode("utf-8"))
            for i in range(10):
                try:
                    os.replace(tmp, self.path)
                    self.save_err = None
                    # 文件里现在是这个续期令牌了：之后续期又存不进时，live 里记的「文件里那个」要是它，下一轮才认得出、补存内存里的新令牌
                    self.file_rt = cfg.get("refresh")
                    return True
                except PermissionError:
                    if i == 9:
                        raise
                    time.sleep(0.03)
        except OSError as e:
            self.save_err = f"sync.json 写不进（{e.strerror or type(e).__name__}）"
            try:
                tmp.unlink()   # 临时文件里有令牌，不留着
            except OSError:
                pass
        return False

    def scrub(self, msg) -> str:
        msg = str(msg)
        for s in sorted(self.secrets, key=len, reverse=True):
            if s and len(s) >= 6:
                msg = msg.replace(s, "…")
        return msg

    def say(self, msg):
        """往服务的窗口里印一行（先遮掉令牌）。交给单独的线程去印：Windows 的窗口里选中文字时，往里写的线程会一直等着。"""
        import queue
        msg = self.scrub(msg)
        now = time.monotonic()
        if now - self.said.get(msg, -1e9) < SYNC_REPRINT:
            return
        self.said[msg] = now
        if len(self.said) > 200:
            self.said = {msg: now}
        line = f"同步        {time.strftime('%H:%M:%S')} {msg}"
        with self.cond:
            if self.out is None:
                self.out = queue.Queue(maxsize=200)

                def printer(q=self.out):
                    while True:
                        text = q.get()
                        try:
                            print(text, flush=True)
                        except Exception:
                            pass
                threading.Thread(target=printer, name="sync-print", daemon=True).start()
        try:
            self.out.put_nowait(line)
        except Exception:
            pass

    def oops(self, where, e):
        """没料到的错：类型和原话（遮掉令牌）写进状态、印到窗口，不吞掉。"""
        msg = self.scrub(f"{where}出了没料到的错：{type(e).__name__}" + (f"：{e}" if str(e) else ""))[:300]
        self.st.update(error=msg, kind="bug")
        self.last_bug = {"at": int(time.time() * 1000), "msg": msg}
        self.fail_streak += 1
        self.tried = {"at": int(time.time() * 1000), "what": (self.tried or {}).get("what"), "result": "error", "why": msg}
        self.say(msg)

    def grab(self, who, timeout) -> bool:
        """拿 self.lock，拿到就记下是谁、从几点起。timeout 秒拿不到返回 False。"""
        if not self.lock.acquire(timeout=timeout):
            return False
        self.holder = {"who": who, "since": int(time.time() * 1000), "mono": time.monotonic(), "tid": threading.get_ident()}
        return True

    def drop(self):
        self.holder = None
        self.lock.release()

    @staticmethod
    def stack_of(frame):
        """一条线程停在哪儿：只留文件名、行号、函数名，不带任何变量的值（令牌就在变量里）。"""
        out = []
        while frame is not None and len(out) < 30:
            code = frame.f_code
            out.append(f"{os.path.basename(code.co_filename)}:{frame.f_lineno} {code.co_name}")
            frame = frame.f_back
        return out[::-1]

    def stuck_cases(self, now=None):
        """现在卡住的有哪几种：[(哪一种, 给人看的一句)]。"""
        now = time.monotonic() if now is None else now
        out = []
        h, w, ps = self.holder, self.waiting, self.pending_since
        if ps is not None and now - ps > SYNC_STUCK:
            out.append(("pending", f"排着的一轮 {int(now - ps)} 秒了还没有被接手"))
        if w is not None and now - w["mono"] > SYNC_STUCK:
            who = f"锁在「{h['who']}」手里，从 {time.strftime('%H:%M:%S', time.localtime(h['since'] / 1000))} 拿到现在" if h else "不知道锁在谁手里"
            out.append(("lock", f"同步的一轮等锁等了 {int(now - w['mono'])} 秒，{who}"))
        elif h is not None and now - h["mono"] > SYNC_STUCK:
            out.append(("held", f"「{h['who']}」拿着锁 {int(now - h['mono'])} 秒了还没放"
                                + ("（还没开始联网）" if h["who"] == "同步的一轮" and not self.st["busy"] else "")))
        return out

    def check_stuck(self):
        """定时自查：卡住了就把同步线程（和拿着锁的那条线程）停在哪一行记下来、印到窗口；同一次卡住隔一段再印。"""
        cases = self.stuck_cases()
        if not cases:
            self.stuck_said = (None, 0.0)
            return
        frames = sys._current_frames()
        stacks = {}
        th = self.thread
        if th is not None and th.ident in frames:
            stacks["同步线程"] = self.stack_of(frames[th.ident])
        h = self.holder
        if h and (th is None or h["tid"] != th.ident) and h["tid"] in frames:
            stacks[f"拿着锁的线程（{h['who']}）"] = self.stack_of(frames[h["tid"]])
        why = "；".join(c[1] for c in cases)
        self.stuck = {"at": int(time.time() * 1000), "why": why, "stacks": stacks}
        key, when = self.stuck_said
        kinds = tuple(c[0] for c in cases)
        if key != kinds or time.monotonic() - when >= SYNC_REPRINT:
            self.stuck_said = (kinds, time.monotonic())
            lines = [f"卡住了：{why}"] + [f"  {name}停在：" + " > ".join(st[-8:]) for name, st in stacks.items()]
            for ln in lines:
                self.said.pop(ln, None)
                self.say(ln)

    # ---- 定时自查 ----
    def ticker_ok(self, cfg=None):
        """登录着、没被测试进度的闸拦下，才起定时自查、才让它排一轮。"""
        if cfg is None:
            cfg, err = self.read()
        return bool(cfg and cfg.get("refresh") and not self.blocked(cfg))

    def start_ticker(self, cfg=None):
        with self.ticker_lock:   # 看一眼、再起，两步要连着做，不然两条线程同时看到「没有」就起了两条
            if self.ticker is not None and self.ticker.is_alive():
                return
            if not self.ticker_ok(cfg):
                return
            self.last_selfcheck = time.monotonic()   # 第一次看「有没有没推的」从起的时候算，不是一起来就看
            self.ticker = threading.Thread(target=self._tick, name="sync-tick", daemon=True)
            self.ticker.start()

    def _tick(self):
        while True:
            time.sleep(SYNC_TICK)
            try:
                self.selfcheck()
            except BaseException as e:
                try:
                    self.oops("定时自查的时候", e)
                except BaseException:
                    pass

    def selfcheck(self):
        """每 SYNC_TICK 秒看一眼卡没卡住；每 SYNC_SELFCHECK 秒看一眼：同步线程不在了就重起，记录文件里有没推的又没人在做，就排一轮只推的。
        自己不联网，只排一轮；没 sync.json、没登录、被闸拦下时什么都不做。"""
        self.check_stuck()
        now = time.monotonic()
        if now - self.last_selfcheck < self.selfcheck_every():
            return
        self.last_selfcheck = now
        cfg, err = self.read()
        if err or not self.ticker_ok(cfg):
            return
        if self.thread is not None and not self.thread.is_alive():
            self.kick(False, by_self=True)
            return
        if self.want is not None or self.st["busy"] or self.holder is not None:
            return
        if self.unpushed(cfg):
            self.kick(False, by_self=True)

    def selfcheck_every(self) -> float:
        """定时自查隔多久看一眼有没有没推的：连着失败一轮翻一倍，最多 SYNC_SELFCHECK_MAX 秒；成功一次、有新存题就回到 SYNC_SELFCHECK。"""
        return min(SYNC_SELFCHECK_MAX, SYNC_SELFCHECK * (2 ** min(self.fail_streak, 20)))

    def unpushed(self, cfg) -> bool:
        """记录文件里推的游标后面还有完整的行（或者文件比游标短：被换过）。只看文件大小和游标后面一小段。"""
        bound = f"{cfg['url']}|{cfg.get('user') or ''}"
        cur = cfg.get("cursor") if isinstance(cfg.get("cursor"), dict) and cfg["cursor"].get("bound") == bound else {}
        for name, _, fname in SYNC_TABLES:
            path = self.progress / fname
            try:
                size = path.stat().st_size
            except OSError:
                continue
            c = cur.get(name) if isinstance(cur.get(name), dict) else {}
            off = c.get("push") if isinstance(c.get("push"), int) and not isinstance(c.get("push"), bool) else 0
            if size < off:
                return True
            if size > off:
                try:
                    with path.open("rb") as fh:
                        fh.seek(off)
                        if b"\n" in fh.read(1 << 16):
                            return True
                except OSError:
                    continue
        return False

    def blocked(self, cfg):
        """用 --data 起的测试服务只连本机的假后端：地址不是本机，返回不同步的原因。"""
        if self.test_mode and not _local_host(urlparse(cfg["url"]).hostname):
            return "测试进度不同步：用 --data 起的服务只连本机的假后端，sync.json 里的地址不是本机"
        return None

    def own(self) -> bool:
        """同一个进度文件夹上只许一个服务同步：拿进度文件夹里 sync.lock 的独占锁，拿到就一直拿着，进程没了系统自己放掉。"""
        if self.lockfh:
            return True
        self.lock_err = None
        try:
            fd = os.open(self.progress / "sync.lock", os.O_RDWR | os.O_CREAT, 0o600)
        except OSError as e:   # 打不开（被杀毒软件、网盘占着，或者进度文件夹是只读的）：不是多开了服务，原因分开说
            self.lock_err = e.strerror or type(e).__name__
            return False
        try:
            if os.name == "nt":
                import msvcrt
                os.lseek(fd, 0, os.SEEK_SET)
                msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            os.close(fd)
            return False
        self.lockfh = fd
        # 上次写到一半被杀留下的临时文件，里面可能有令牌：拿到锁以后才删。拿锁之前删的话，同一个文件夹上后起的服务会删掉先起的那个刚写好、还没改名的
        try:
            self.path.with_name(SYNC_NAME + ".tmp").unlink()
        except OSError:
            pass
        return True

    def not_own(self, what) -> str:
        """拿不到 sync.lock 时给他看的话：被别的服务拿着，和打不开这个文件，是两回事。"""
        if self.lock_err:
            return (f"打不开进度文件夹里的 sync.lock（{self.lock_err}），{what}。可能是杀毒软件或网盘正占着它，或者进度文件夹是只读的；"
                    "没有多开服务，不用关窗口")
        return f"另一个服务正在同步这个文件夹（同一份进度上开了两个服务），{what}。关掉多开的那个窗口"

    def status(self) -> dict:
        """给页面的样子。没有口令、令牌、公开密钥。"""
        if not self.path.exists():
            return {"on": False}
        cfg, err = self.read()
        st = dict(self.st)
        out = {"on": True, "login": bool(cfg and (cfg.get("refresh") or self.live)), "needLogin": bool(cfg and not cfg.get("refresh") and cfg.get("relogin")),
               "email": cfg.get("email") if cfg and isinstance(cfg.get("email"), str) else None,
               "busy": st["busy"], "last": st["last"], "pushed": st["pushed"], "pulled": st["pulled"],
               "badPush": st["badPush"], "badPull": st["badPull"], "error": st["error"], "kind": st["kind"], "warn": None,
               "tried": dict(self.tried) if self.tried else None, "checked": dict(self.checked) if self.checked else None,
               "worker": "running" if self.thread is not None and self.thread.is_alive() else ("dead" if self.thread is not None else "none"),
               "queued": dict(self.queued) if self.queued else None, "picked": dict(self.picked) if self.picked else None,
               "holder": None, "waiting": None, "stuck": None,
               "lastBug": dict(self.last_bug) if self.last_bug else None, "inflight": None, "selfcheckEvery": self.selfcheck_every()}
        fl = self.inflight
        if fl is not None and fl["t"].is_alive():
            out["inflight"] = {"what": fl["what"], "since": fl["since"], "seconds": int(time.time() - fl["since"] / 1000)}
        now = time.monotonic()
        h, w = self.holder, self.waiting
        if h:
            out["holder"] = {"who": h["who"], "since": h["since"], "seconds": int(now - h["mono"])}
        if w:
            out["waiting"] = {"since": w["since"], "seconds": int(now - w["mono"]), "holder": out["holder"]}
        if self.stuck:
            out["stuck"] = {"at": self.stuck["at"], "why": self.stuck["why"], "stacks": {k: list(v) for k, v in self.stuck["stacks"].items()}}
        cases = self.stuck_cases(now)
        since = self.busy_since
        if cases:
            out["warn"] = "；".join(c[1] for c in cases)
        elif st["busy"] and since is not None and now - since > SYNC_STUCK:
            out["warn"] = f"这一轮同步已经跑了 {int(now - since)} 秒还没完（多半卡在联网上）"
        elif self.live:
            out["warn"] = f"续期换来的新令牌没存进 sync.json（{self.save_err or '写不进'}），先用着内存里的；存进去之前关掉服务就要重新登录"
        elif self.save_err:
            out["warn"] = f"{self.save_err}，同步到哪儿了没记下，下一轮会多推、多拉一遍"
        if err:
            out.update(error=err, kind="config", login=False)
        elif cfg and self.blocked(cfg):   # 刚才看文件还在、读的时候没了：cfg 是 None，不能再往下查
            out.update(error=self.blocked(cfg), kind="test")
        elif out["needLogin"] and not out["error"]:
            out.update(error=self.scrub(cfg.get("relogin")), kind="login")
        return out

    # ---- 什么时候做 ----
    def kick(self, full: bool, by_self=False):
        """排一轮（full 是推和拉，不然只推），返回那一轮做完时会设上的 Event。没有 sync.json 返回 None。不等。
        by_self：定时自查排的。别的（存题、页面要状态、登录、现在同步）都把定时自查的退避归零。"""
        if not self.path.exists():
            return None
        if not by_self:
            self.fail_streak = 0
        with self.cond:
            if self.thread is None or not self.thread.is_alive():
                if self.thread is not None:   # 不该发生（_loop 什么都接住）；真发生了照实说，再起一个
                    msg = "同步的线程不在了（原因不知道），重新起了一个"
                    self.st.update(error=msg, kind="bug")
                    self.say(msg)
                self.thread = threading.Thread(target=self._loop, name="sync", daemon=True)
                self.thread.start()
            if self.want is None:
                self.pending_since = time.monotonic()
            self.want = "full" if full or self.want == "full" else "push"
            self.queued = {"at": int(time.time() * 1000), "what": "推和拉" if self.want == "full" else "只推"}
            if full:
                self.full_done = self.next_done
            self.cond.notify()
            ev = self.next_done
        self.start_ticker()
        return ev

    def now(self, wait=SYNC_WAIT):
        """推和拉一轮，最多等 wait 秒。"""
        ev = self.kick(True)
        if ev:
            ev.wait(wait)

    def before_state(self):
        """页面来要状态：有一轮推和拉排着或正在做（比如启动时那一轮），等它做完；不然离上一轮开始超过 SYNC_EVERY 秒，先同步一轮。都最多等 5 秒。"""
        if not self.path.exists():
            return
        now_ms = int(time.time() * 1000)
        pend = self.full_done
        if pend is not None and not pend.is_set():
            self.checked = {"at": now_ms, "did": "有一轮推和拉排着或正在做，等它（最多 5 秒）"}
            if self.thread is not None and not self.thread.is_alive():
                self.kick(True)   # 排着的那一轮没人做：线程不在了，kick 会重新起一个并留痕
                pend = self.full_done
            pend.wait(SYNC_WAIT)
        elif self.last_full is None or time.monotonic() - self.last_full >= SYNC_EVERY:
            self.checked = {"at": now_ms, "did": "离上一轮推和拉超过 60 秒，先同步一轮"}
            self.now()
        else:
            self.checked = {"at": now_ms, "did": f"离上一轮推和拉开始只有 {int(time.monotonic() - self.last_full)} 秒，这次不同步"}

    def _loop(self):
        while True:
            done, held = None, False
            try:
                with self.cond:
                    while self.want is None:
                        self.cond.wait()
                    full, self.want = self.want == "full", None
                    done, self.next_done = self.next_done, threading.Event()
                    self.pending_since = None
                    self.picked = {"at": int(time.time() * 1000), "what": "推和拉" if full else "只推"}
                if not self.grab("同步的一轮", 0):   # 锁在别人手里：留痕（从什么时候起等、谁拿着），带超时地接着等，不放弃这一轮
                    self.waiting = {"since": int(time.time() * 1000), "mono": time.monotonic()}
                    while not self.grab("同步的一轮", 5):
                        pass
                self.waiting, held = None, True
                self.run(full)
            except BaseException as e:   # 没料到的错：写进状态、印到窗口，线程接着等下一轮，不悄悄死掉
                try:
                    self.oops("同步的时候", e)
                except BaseException:
                    pass
                if done is None:
                    time.sleep(1)
            finally:
                self.waiting = None
                if held:
                    self.drop()
                self.st["busy"] = False
                self.busy_since = None
                if done is not None:
                    done.set()

    def prepare(self, cfg):
        """一轮或一次登录开始时、发任何请求之前：三道闸，再把内存里没存下的续期令牌补回去。返回不同步的原因（kind, 话），能同步返回 None。"""
        why = self.blocked(cfg)
        if why:
            return "test", why
        if not self.own():
            return "other", self.not_own("这个服务不同步")
        self.file_rt = cfg.get("refresh")
        self.adopt_late(cfg)
        live = self.live
        if live:
            if live["url"] == cfg["url"] and self.file_rt == live["file"]:   # 文件里还是那个已经用掉的旧令牌：换成内存里的新的，再试着存
                cfg["refresh"] = live["new"]
                if self.save(cfg):
                    self.live = None
            else:   # 文件已经是新的了，或者被换掉了（重新登录、改了地址）：内存里的不要了
                self.live = None
        if cfg.get("refresh") and cfg.get("authUrl") != cfg["url"]:   # 地址和登录时的对不上：不把续期令牌发给新地址
            was = cfg.get("authUrl")
            cfg.pop("refresh", None)
            cfg["relogin"] = f"sync.json 里的地址改过了（登录时是 {was or '别的地址'}）"
            self.access, self.live = None, None
            self.save(cfg)
            return "login", f"要重新登录（{cfg['relogin']}）"
        return None

    # ---- 一轮 ----
    def run(self, full: bool):
        """调用时要拿着 self.lock。每一个出口都在 tried 里留痕：做成了、出错了、还是跳过了（跳过写原因）。"""
        if full:
            self.last_full = time.monotonic()
        t = self.tried = {"at": int(time.time() * 1000), "what": "推和拉" if full else "只推", "result": "running", "why": None}
        cfg, err = self.read()
        if cfg is None:
            if err:
                self.st.update(error=err, kind="config")
            t.update(result="skipped", why=err or "sync.json 不在了")
            return
        stop = self.prepare(cfg)
        if stop:
            self.st.update(error=stop[1], kind=stop[0])
            t.update(result="skipped", why=stop[1])
            self.fail_streak += 1
            if stop[0] != "test":
                self.say(f"这一轮没同步：{stop[1]}")
            return
        if not cfg.get("refresh"):
            t.update(result="skipped", why="没登录")
            return   # 没登录：什么都不做，状态里 login 是 false
        self.start_ticker(cfg)
        self.st["busy"] = True
        self.busy_since = time.monotonic()
        n = {"pushed": 0, "pulled": 0, "badPush": 0, "badPull": 0}
        try:
            cur = self.cursor(cfg)
            for name, table, fname in SYNC_TABLES:
                self.push(cfg, cur[name], table, fname, n)
            if full:
                for name, table, fname in SYNC_TABLES:
                    self.pull(cfg, cur[name], table, fname, n)
        except SyncError as e:
            self.st.update(error=self.scrub(e.msg), kind=e.kind, **n)
            t.update(result="error", why=self.scrub(e.msg))
            self.fail_streak += 1
            self.say(f"同步不上：{self.scrub(e.msg)}")
            return
        self.fail_streak = 0
        self.st.update(last=int(time.time() * 1000), error=None, kind=None, **n)
        t.update(result="ok", why=f"推 {n['pushed']} 条、拉 {n['pulled']} 条")

    def cursor(self, cfg) -> dict:
        """推和拉的游标，绑在「地址加登录的人」上：换了项目或帐号就归零（整份重推、重拉，去重会挡住重复）。"""
        bound = f"{cfg['url']}|{cfg.get('user') or ''}"
        cur = cfg.get("cursor")
        if not isinstance(cur, dict) or cur.get("bound") != bound:
            cur = cfg["cursor"] = {"bound": bound}
        for name, _, _ in SYNC_TABLES:
            c = cur.get(name)
            ok = isinstance(c, dict) and all(isinstance(c.get(k), int) and not isinstance(c.get(k), bool) and c[k] >= 0 for k in ("push", "pull")) \
                and isinstance(c.get("tail"), str) and re.fullmatch(r"(?:[0-9a-f]{2}){0,32}", c["tail"])
            if not ok:
                cur[name] = {"push": 0, "tail": "", "pull": 0}
        return cur

    # ---- 联网 ----
    def http(self, method, url, headers, body=None, late_cfg=None, wait=None):
        """发一个请求，最多等 wait 秒（不给就是 SYNC_WAIT；连同域名解析再多给 1 秒）。返回 (状态码, 正文, 回应头)。连不上、超时抛 SyncError('net')。
        late_cfg：这是续期请求；不等了而它还在路上时记下来，迟到但成功了的新令牌下一轮照样存下（adopt_late）。
        wait：发布内容时传文件按文件大小给（upload_wait），大文件在慢的网上也传得完。"""
        wait = wait or SYNC_WAIT
        hard = wait + (SYNC_HARD - SYNC_WAIT)
        started = time.monotonic()
        u = urlparse(url)
        handlers = [_NoRedirect()]
        if _local_host(u.hostname):
            handlers.append(urllib.request.ProxyHandler({}))   # 本机的假后端不走代理
        if isinstance(body, (bytes, bytearray)):   # 发布内容时上传的文件原样送
            data = bytes(body)
        else:
            data = None if body is None else json.dumps(body, ensure_ascii=False).encode("utf-8")
        req = urllib.request.Request(url, data=data, method=method, headers=headers)
        # urllib 的超时管连接、收发，管不到域名解析（2026-11-15 复核：电脑开着 VPN，解析可能卡很久，拿着锁的人就一直不放）。
        # 所以请求放到一条小线程里做，最多等 SYNC_HARD 秒；到点不等了，这一轮照常按连不上收尾、放开锁。
        # 那条小线程先单独解析域名，解析回来时这边已经不等了，就什么都不发（不然一个迟到的续期请求会把令牌换掉）；它只往自己的盒子里写结果，不碰状态、游标和 sync.json
        # 每一步（解析完、做好证书设置、做好 opener、连接前、往外发之前）都再看一次 gone：这边不等了就停下，什么都不发。
        # 已经发出去的就收完回应放进盒子里：续期请求迟到但成功了，新令牌由 adopt_late 存下
        box, gone = {}, threading.Event()

        def go():
            try:
                socket.getaddrinfo(u.hostname, u.port or (443 if u.scheme == "https" else 80), 0, socket.SOCK_STREAM)
                if gone.is_set():
                    return
                # 证书设置只做一次（要读 Windows 的证书库，复核的调用栈里抓到过同步线程停在 _load_windows_store_certs）；opener 也在这条小线程里做
                if u.scheme == "https" and self.ssl_ctx is None:
                    self.ssl_ctx = ssl.create_default_context()
                if gone.is_set():
                    return
                opener = urllib.request.build_opener(*handlers, *_gated_handlers(gone, self.ssl_ctx))
                if gone.is_set():
                    return
                try:
                    with self.open_url(opener, req, wait) as r:
                        box["r"] = (r.status, r.read(SYNC_READ_MAX), r.headers)
                except urllib.error.HTTPError as e:
                    try:
                        raw = e.read(SYNC_READ_MAX)
                    except Exception:
                        raw = b""
                    box["r"] = (e.code, raw, e.headers)
            except _Gone:
                return
            except BaseException as e:
                box["e"] = e
        with self.net_lock:   # 同一时间只有一个请求在路上：上一个还没回来就不发新的，小线程不会越积越多
            fl = self.inflight
            if fl is not None and fl["t"].is_alive():
                since = time.strftime("%H:%M:%S", time.localtime(fl["since"] / 1000))
                raise SyncError("net", f"上一个请求还没回来（{fl['what']}，从 {since} 起），这一次先不发")
            t = threading.Thread(target=go, name="sync-net", daemon=True)
            self.inflight = {"t": t, "since": int(time.time() * 1000), "what": f"{method} {u.path}"}
            t.start()
        t.join(hard)
        if t.is_alive():
            gone.set()
            if late_cfg is not None:
                self.late = {"t": t, "box": box, "url": late_cfg["url"], "old": late_cfg.get("refresh")}
            raise SyncError("net", f"连不上 {u.netloc}（等了 {secs(hard)} 秒还没有回应，可能卡在域名解析上；这个请求不等了）")
        e = box.get("e")
        if isinstance(e, (OSError, http.client.HTTPException)):
            raise SyncError("net", f"连不上 {u.netloc}（{net_reason(e, wait, time.monotonic() - started)}）") from None
        if e is not None:
            raise e
        return box["r"]

    @staticmethod
    def open_url(opener, req, wait=SYNC_WAIT):
        """真的发请求（测试换成卡住的假函数）。"""
        return opener.open(req, timeout=wait)

    def auth(self, cfg, grant, body):
        return self.http("POST", f"{cfg['url']}/auth/v1/token?grant_type={grant}",
                         {"apikey": cfg["key"], "Content-Type": "application/json"}, body,
                         late_cfg=cfg if grant == "refresh_token" else None)

    def adopt_late(self, cfg):
        """不等了的那个续期请求后来回来了：成功的话后端已经换了令牌，新令牌照样存下（不然文件里那个旧的再用就作废了）。
        还在路上就先不动（同一时间只有一个请求在路上，新的续期也发不出去）。期间重新登录过、改了地址，就不要它了。"""
        lt = self.late
        if not lt or lt["t"].is_alive():
            return
        self.late = None
        r = lt["box"].get("r")
        if not r or not 200 <= r[0] < 300:
            return
        if cfg.get("url") != lt["url"] or cfg.get("refresh") != lt["old"]:
            return
        try:
            self.take_session(cfg, r[1])
            self.say("上一次不等了的续期请求后来回来了，新令牌已经存下")
        except SyncError:
            pass

    def take_session(self, cfg, raw) -> dict:
        """登录、续期成功的回应：新的续期令牌先写回 sync.json，访问令牌只放内存。
        写不进时新令牌先留在内存里用（后端已经换了令牌，文件里那个旧的再过 10 秒就用不了），之后每一轮再试着写回。"""
        try:
            j = json.loads(raw.decode("utf-8"))
            at, rt, exp = j["access_token"], j["refresh_token"], j.get("expires_in", 3600)
            if not (isinstance(at, str) and at and isinstance(rt, str) and rt):
                raise ValueError
            exp = float(exp) if is_num(exp) and 0 < exp < 10 ** 7 else 3600.0
        except Exception:
            raise SyncError("net", "登录接口回的内容读不懂") from None
        self.pinned["refresh"] = rt
        self.remember(at, rt)
        user = (j.get("user") or {}).get("id") if isinstance(j.get("user"), dict) else None
        if isinstance(user, str) and user:
            cfg["user"] = user
        cfg["refresh"], cfg["authUrl"] = rt, cfg["url"]
        cfg.pop("relogin", None)
        self.access, self.access_until = at, time.monotonic() + exp
        if self.save(cfg):   # 续期令牌只能用一次：先存下新的
            self.live = None
        else:
            self.live = {"url": cfg["url"], "file": self.file_rt, "new": rt}
        return j

    def token(self, cfg, force=False) -> str:
        """访问令牌。没有、快过期、或者 force（数据接口回了 401）就续期。
        续期的请求发出去以后连不上、回应读不懂：后端可能已经换了令牌，马上用同一个旧令牌再试一次（10 秒的宽限之内，后端会给同一个新的）。"""
        if self.access and not force and time.monotonic() < self.access_until - SYNC_EARLY:
            return self.access
        self.adopt_late(cfg)   # 迟到的续期刚回来：用它换来的令牌，不再拿旧令牌去续
        if self.access and not force and time.monotonic() < self.access_until - SYNC_EARLY:
            return self.access
        self.access = None
        for attempt in (0, 1):
            try:
                code, raw, _ = self.auth(cfg, "refresh_token", {"refresh_token": cfg["refresh"]})
                if 200 <= code < 300:
                    self.take_session(cfg, raw)
                    return self.access
            except SyncError:
                if attempt == 0:
                    continue
                raise
            break
        why = body_msg(raw) or str(code)
        if code in (400, 401, 403) and body_code(raw) in SYNC_RELOGIN:
            cfg.pop("refresh", None)
            cfg["relogin"] = why
            self.live = None
            self.save(cfg)
            raise SyncError("login", f"要重新登录（{why}）")
        raise SyncError("net", f"续期没成功：后端回了 {code}（{why}）")

    def rest(self, cfg, method, path, body=None, prefer=None, ctype=None, wait=None):
        """数据接口（发布内容时也用它传文件，ctype 给文件的类型，wait 是最多等几秒）。回 401 就续期一次再试一次。"""
        for attempt in (0, 1):
            headers = {"apikey": cfg["key"], "Authorization": f"Bearer {self.token(cfg, force=attempt == 1)}", "Accept": "application/json"}
            if body is not None:
                headers["Content-Type"] = ctype or "application/json"
            if prefer:
                headers["Prefer"] = prefer
            code, raw, hdrs = self.http(method, cfg["url"] + path, headers, body, wait=wait)
            if code == 401 and attempt == 0:
                continue
            return code, raw, hdrs
        return code, raw, hdrs

    @staticmethod
    def failed(code, raw, what):
        why = body_msg(raw)
        msg = f"{what}：后端回了 {code}" + (f"（{why}）" if why else "")
        kind = "net" if code >= 500 or code in (401, 408, 429) or code < 200 else "reject"
        if kind == "reject":
            msg = f"{what}：后端拒收（{code}" + (f"，{why}" if why else "") + "）"
        return SyncError(kind, msg)

    # ---- 推 ----
    def push(self, cfg, c, table, fname, n):
        """把本机文件里游标后面的行推上去，500 行一批，每批成功才挪游标。推了几行、几行收不了记在 n 里。"""
        path = self.progress / fname
        clean = clean_review if fname == LOG_NAME else clean_flag
        try:
            size = path.stat().st_size
        except FileNotFoundError:
            size = 0
        off = c["push"]
        if off > size or (off and not self.tail_ok(path, off, c["tail"])):
            # 文件被换过、变短了（比如从备份恢复了一份旧的）：整份重推，拉的游标也归零，整份重拉。
            # 不然备份之后从别的设备拉下来过的行，序号都在拉的游标以下，电脑上会一直缺着。重复的两头都会去掉
            off = c["push"] = c["pull"] = 0
            c["tail"] = ""
        if off >= size:
            return
        with path.open("rb") as fh:
            fh.seek(off)
            data = fh.read(size - off)
        end = data.rfind(b"\n") + 1   # 只推到最后一个换行：写到一半的行下次再说
        if not end:
            return
        rows, ends, pos, seen = [], [], 0, set()
        for line in data[:end].split(b"\n")[:-1]:
            pos += len(line) + 1
            if not line.strip():
                continue
            try:
                rec = clean(parse_body(line.strip()))
            except Exception:   # 坏行不推，游标照样往后走，数一下
                n["badPush"] += 1
                continue
            if any(isinstance(v, str) and "\x00" in v for v in rec.values()):   # 后端的 jsonb 存不了 \u0000，一行就让整批被拒、游标卡住：这种行留在本机，不推
                n["badPush"] += 1
                continue
            k = rec_key(rec)
            if k in seen:   # 同一批里重复的键先在本地去掉，不赌后端怎么处理
                continue
            seen.add(k)
            rows.append({"key": k, "rec": rec})
            ends.append(pos)
        for i in range(0, len(rows), SYNC_BATCH):
            batch = rows[i:i + SYNC_BATCH]
            code, raw, _ = self.rest(cfg, "POST", f"/rest/v1/{table}?on_conflict=user_id,key", batch,
                                     prefer="resolution=ignore-duplicates,return=minimal")
            if not 200 <= code < 300:
                raise self.failed(code, raw, "推不上去")
            self.move_push(c, path, off + ends[i + len(batch) - 1])
            self.save(cfg)
            n["pushed"] += len(batch)
        if c["push"] != off + end:   # 最后几行是坏行、空行或重复的：游标也越过它们
            self.move_push(c, path, off + end)
            self.save(cfg)

    @staticmethod
    def move_push(c, path, off):
        """推的游标挪到 off，记下它前面最多 32 个字节，下次核对文件有没有被换过。"""
        n = min(32, off)
        with path.open("rb") as fh:
            fh.seek(off - n)
            c["tail"] = fh.read(n).hex()
        c["push"] = off

    @staticmethod
    def tail_ok(path, off, tail) -> bool:
        want = bytes.fromhex(tail)
        if len(want) != min(32, off):
            return False
        with path.open("rb") as fh:
            fh.seek(off - len(want))
            return fh.read(len(want)) == want

    # ---- 拉 ----
    def pull(self, cfg, c, table, fname, n):
        """拉后端序号大于游标的行：一直翻到空页，收齐再一次追加。真的加进本机的、校验不收的条数记在 n 里。"""
        after, rows, server_now = c["pull"], [], None
        for _ in range(SYNC_PAGES_MAX):
            page, hdrs = self.pull_page(cfg, table, after, SYNC_PAGE)
            server_now = parse_time(hdrs.get("Date")) or server_now
            if not page:
                break
            for r in page:
                seq = r.get("seq") if isinstance(r, dict) else None
                if not isinstance(seq, int) or isinstance(seq, bool) or seq <= after:
                    raise SyncError("reject", "拉不下来：后端给的序号不是从小到大")
                after = seq
                rows.append(r)
        else:
            raise SyncError("net", f"拉不下来：翻了 {SYNC_PAGES_MAX} 页还没完")
        if not rows:
            return
        recs = [r.get("rec") for r in rows]
        if fname == LOG_NAME:
            res, before, after_size = merge_records(self.progress, LOG_NAME, clean_review, recs, self.backup)
        else:
            res, before, after_size = merge_records(self.progress, FLAG_NAME, clean_flag, recs)
        n["pulled"] += res["added"]
        n["badPull"] += res["bad"]   # 校验不收的（比如那台设备的钟快了一天以上）：不追加，照实报出来
        path = self.progress / fname
        if res["added"] and c["push"] == before:   # 推的游标原来在末尾：跟着挪，免得把刚拉下来的再推回去
            self.move_push(c, path, after_size)
        # 游标只挪到「到达时间比服务器现在早 SYNC_SETTLE 秒」的行里最大的序号：更晚到的，比它序号小的行可能还没提交，下一轮再拉一遍（本机去重）
        limit = (server_now or datetime.now(timezone.utc)) - timedelta(seconds=SYNC_SETTLE)
        settled = [r["seq"] for r in rows if (parse_time(r.get("arrived")) or limit + timedelta(days=1)) <= limit]
        if settled:
            c["pull"] = max(c["pull"], max(settled))
        self.save(cfg)

    def pull_page(self, cfg, table, after, limit):
        """拉序号大于 after 的最多 limit 行。返回 (行, 回应头)。
        后端回的正文先数嵌套（json_depth）：有一行嵌套太深，json 模块会抛 RecursionError，这张表就一直拉不下来。
        太深时把这一页对半分开再拉，直到那一行单独一页；那一行只拉序号和到达时间，rec 记成 None（算「校验不收」，游标照样走过它）。"""
        code, raw, hdrs = self.rest(cfg, "GET", f"/rest/v1/{table}?select=seq,rec,arrived&seq=gt.{after}&order=seq.asc&limit={limit}")
        if not 200 <= code < 300:
            raise self.failed(code, raw, "拉不下来")
        try:
            page = parse_body(raw)
            if not isinstance(page, list):
                raise ValueError
            return page, hdrs
        except RecursionError:   # 保险：json_depth 漏数了
            pass
        except ValueError:
            try:
                deep = json_depth(raw.decode("utf-8")) > MAX_DEPTH
            except ValueError:
                deep = False
            if not deep:
                raise SyncError("reject", "拉不下来：后端回的不是一列记录") from None
        if limit > 1:   # 对半分：前一半拉完，后一半从前一半最后一行接着拉
            first, hdrs = self.pull_page(cfg, table, after, limit // 2)
            if len(first) < limit // 2:
                return first, hdrs
            last = first[-1].get("seq") if isinstance(first[-1], dict) else None
            if not isinstance(last, int) or isinstance(last, bool) or last <= after:
                raise SyncError("reject", "拉不下来：后端给的序号不是从小到大")
            rest, hdrs = self.pull_page(cfg, table, last, limit - limit // 2)
            return first + rest, hdrs
        code, raw, hdrs = self.rest(cfg, "GET", f"/rest/v1/{table}?select=seq,arrived&seq=gt.{after}&order=seq.asc&limit=1")
        if not 200 <= code < 300:
            raise self.failed(code, raw, "拉不下来")
        try:
            one = parse_body(raw)
            if not (isinstance(one, list) and len(one) == 1 and isinstance(one[0], dict)):
                raise ValueError
        except (ValueError, RecursionError):
            raise SyncError("reject", "拉不下来：后端回的不是一列记录") from None
        self.say(f"后端第 {one[0].get('seq')} 行（{table}）嵌套太深，不收，接着往下拉")
        return [{"seq": one[0].get("seq"), "rec": None, "arrived": one[0].get("arrived")}], hdrs

    # ---- 登录 ----
    def login(self, email, password):
        """他在页面上输一次。成功返回 None，不然返回给他看的一句话。口令只在这个函数里用一下，不存、不写日志。"""
        if not self.grab("登录", 3 * SYNC_WAIT):
            return "正在同步，等一下再登录"
        self.pinned["password"] = password
        try:
            cfg, err = self.read()   # 拿到锁以后再读：正在做的那一轮可能刚改写过游标
            if err or cfg is None:
                return err or "没开同步"
            why = self.blocked(cfg)
            if why:
                return why
            if not self.own():
                return self.not_own("在这里登录不了")
            self.file_rt = cfg.get("refresh")
            try:
                code, raw, _ = self.auth(cfg, "password", {"email": email, "password": password})
            except SyncError as e:
                return self.scrub(e.msg)
            if 200 <= code < 300:
                cfg["email"] = email
                try:
                    self.take_session(cfg, raw)
                except SyncError as e:
                    return self.scrub(e.msg)
                self.st.update(error=None, kind=None)
                self.start_ticker(cfg)
                return None
            ec = body_code(raw)
            if ec in ("invalid_credentials", "invalid_grant"):
                return "邮箱或密码不对"
            if ec == "email_not_confirmed":
                return "这个邮箱还没确认"
            return self.scrub(f"登录不上：后端回了 {code}" + (f"（{body_msg(raw)}）" if body_msg(raw) else ""))
        finally:
            self.pinned.pop("password", None)
            password = None
            self.drop()

    # ---- 发布内容给安卓 App（docs/同步的约定.md 第 15 节） ----
    def publish(self, folder: Path, min_shell: int) -> dict:
        """把 folder（android/make_web.mjs 做出来的那份网页）发布出去：算清单、查一遍不该有的东西、只上传后端还没有的文件、最后插一行发布记录。
        和登录一样拿同步的锁、走同一个 http（同一时间只一个请求在路上）、同一套闸（测试服务只连本机）。
        返回 {ok, error, files, bytes, uploaded, had, unchanged, release}。"""
        out = {"ok": False, "error": None, "files": 0, "bytes": 0, "uploaded": 0, "had": 0, "unchanged": False, "release": None}
        try:
            manifest, blobs = content_manifest(folder, list(self.secrets))
        except ValueError as e:
            out["error"] = f"不发：{e}"
            return out
        out["files"], out["bytes"] = len(manifest), sum(v["size"] for v in manifest.values())
        size = manifest_bytes(manifest)
        if size > CONTENT_MANIFEST_MAX:   # 后端会拒收这一行发布记录：在传任何文件之前就停下，不白传
            out["error"] = f"不发：清单 {size} 字节，超过后端的上限 {CONTENT_MANIFEST_MAX}"
            return out

        def step(name, limit, fn):
            """发布的一步：出错时写明是哪一步、最多等几秒、实际等了多久。"""
            t0 = time.monotonic()
            try:
                return fn()
            except SyncError as e:
                raise SyncError(e.kind, f"{name}没做成（这一步最多等 {secs(limit)} 秒，等了 {time.monotonic() - t0:.1f} 秒）：{e.msg}") from None
        if not self.grab("发布内容", 3 * SYNC_WAIT):
            out["error"] = "正在同步，等一下再发布"
            return out
        try:
            cfg, err = self.read()
            if err or cfg is None:
                out["error"] = err or "没开同步"
                return out
            stop = self.prepare(cfg)
            if stop:
                out["error"] = stop[1]
                return out
            if not cfg.get("refresh"):
                out["error"] = "没登录：先在页面最底下登录同步"
                return out
            # 只读最新那一行发布记录（原来每次把全部发布记录连清单读回来，越发越多）。它清单里的文件都在桶里了（发布记录是文件都传完才插的）；
            # 更早的版本传过、最新一版没有的，照传，桶里已经有就回 409 Duplicate，认作已经有了
            def read_latest():
                code, raw, _ = self.rest(cfg, "GET", f"/rest/v1/{CONTENT_TABLE}?select=seq,manifest,min_shell&order=seq.desc&limit=1")
                if not 200 <= code < 300:
                    raise self.failed(code, raw, "后端没给")
                try:
                    page = json.loads(raw.decode("utf-8"))
                    if not isinstance(page, list):
                        raise ValueError
                except ValueError:
                    raise SyncError("reject", "后端回的不是一列记录") from None
                return page[0] if page and isinstance(page[0], dict) else None
            latest = step("读发布记录", SYNC_HARD, read_latest)
            files = ((latest.get("manifest") or {}).get("files") or {}) if latest else {}
            known = {v.get("sha256") for v in files.values() if isinstance(v, dict)} if isinstance(files, dict) else set()
            if latest and files == manifest and latest.get("min_shell") == min_shell:
                out.update(ok=True, unchanged=True, release={"seq": latest["seq"]})
                return out
            name_of = {}
            for rel, v in sorted(manifest.items()):
                name_of.setdefault(v["sha256"], rel)
            for sha in sorted(set(v["sha256"] for v in manifest.values())):
                if sha in known:
                    out["had"] += 1
                    continue
                wait = upload_wait(len(blobs[sha]))

                def upload():
                    code, raw, _ = self.rest(cfg, "POST", f"/storage/v1/object/{CONTENT_BUCKET}/blobs/{sha}", blobs[sha], ctype="application/octet-stream", wait=wait)
                    if 200 <= code < 300:
                        out["uploaded"] += 1
                    elif code in (400, 409) and re.search(r"Duplicate|already exists", body_msg(raw) + raw[:300].decode("utf-8", "replace"), re.I):
                        out["had"] += 1   # 更早的版本或者上一次发布传了一半：桶里已经有了，按内容存的，一样
                    else:
                        raise self.failed(code, raw, f"传不上去（{sha[:12]}）")
                step(f"传文件 {name_of[sha]}（{len(blobs[sha])} 字节）", wait + (SYNC_HARD - SYNC_WAIT), upload)

            def insert():
                code, raw, _ = self.rest(cfg, "POST", f"/rest/v1/{CONTENT_TABLE}", {"manifest": {"files": manifest}, "min_shell": min_shell},
                                         prefer="return=representation")
                if not 200 <= code < 300:
                    raise self.failed(code, raw, "后端没收")
                return raw
            raw = step("插发布记录", SYNC_HARD, insert)
            try:
                row = json.loads(raw.decode("utf-8"))[0]
                out["release"] = {"seq": row["seq"], "published": row.get("published"), "minShell": row.get("min_shell")}
            except (ValueError, LookupError, TypeError, AttributeError):
                out["release"] = None
            out["ok"] = True
            self.say(f"发布了内容：{out['files']} 个文件，传了 {out['uploaded']} 个" + (f"，第 {out['release']['seq']} 版" if out["release"] else ""))
            return out
        except SyncError as e:
            out["error"] = self.scrub(e.msg)
            return out
        finally:
            self.drop()


def manifest_bytes(files: dict) -> int:
    """清单存进后端以后有多少字节，照后端量的办法：manifest 列是 {"files": 清单}，jsonb 转成文字（逗号、冒号后面各一个空格，
    中日文按 UTF-8 原样、不转义），再数 UTF-8 字节。键的先后 jsonb 会重排，字节数不变。"""
    return len(json.dumps({"files": files}, ensure_ascii=False, separators=(", ", ": ")).encode("utf-8"))


def upload_wait(size: int) -> float:
    """传一个 size 字节的文件最多等几秒（不算多给的 1 秒）。"""
    return UPLOAD_WAIT_BASE + size / UPLOAD_WAIT_CHUNK


def content_manifest(folder: Path, secrets=()):
    """android/make_web.mjs 做出来的那份网页 → ({路径: {sha256, size}}, {sha256: 内容})。不该有的东西（content-private、作答记录、令牌）查到就抛 ValueError。"""
    folder = Path(folder)
    if not folder.is_dir() or not (folder / "index.html").is_file():
        raise ValueError(f"{folder} 里没有 index.html，不是 make_web.mjs 做出来的网页")
    manifest, blobs = {}, {}
    for p in sorted(folder.rglob("*")):
        if not p.is_file():
            continue
        rel = p.relative_to(folder).as_posix()
        if rel == ".android-web":
            continue
        if CONTENT_FORBID.search(rel):
            raise ValueError(f"清单里有不该发的东西：{rel}")
        data = p.read_bytes()
        if len(data) > CONTENT_FILE_MAX:
            raise ValueError(f"{rel} 太大（{len(data)} 字节）")
        if rel == "seed-log.json" and data.strip() != b"[]":
            raise ValueError("seed-log.json 里有作答记录（发布的内容不带记录，记录走同步）")
        for s in secrets:
            if s and len(s) >= 8 and s.encode("utf-8") in data:
                raise ValueError(f"{rel} 里有令牌或密钥")
        sha = hashlib.sha256(data).hexdigest()
        manifest[rel] = {"sha256": sha, "size": len(data)}
        blobs[sha] = data
    return manifest, blobs


def build_content(out_dir: Path):
    """照装进安装包的那一份做出网页：跑 android/make_web.mjs（不带 --log、不带 --test）。做不出来抛 ValueError。"""
    node = shutil.which("node")
    if not node:
        raise ValueError("找不到 node，做不出要发布的网页")
    r = subprocess.run([node, str(ROOT / "android" / "make_web.mjs"), "--out", str(out_dir)], cwd=str(ROOT),
                       capture_output=True, timeout=300)
    if r.returncode != 0:
        raise ValueError("make_web.mjs 没做成：" + (r.stderr or r.stdout).decode("utf-8", "replace").strip()[-300:])


def _cmd(args, timeout=PUBLISH_CMD_TIMEOUT):
    """跑一条命令，回 (退出码, 输出, 错误输出)；跑不起来、超时抛 OSError、subprocess.TimeoutExpired。"""
    r = subprocess.run(args, capture_output=True, timeout=timeout)
    return r.returncode, r.stdout, r.stderr


def publish_repo_problem(root, git=None):
    """真的发布之前查仓库（只读，不改任何东西）。不该发就回原因（中文，写明是哪一样、跑的是什么命令），都过了回 None：
    1. root 就是主文件夹（从工作树起的服务不发）；2. 在 main 上；
    3. 整个仓库里被跟踪的文件没有改动（暂存了的也算），app/、content/、android/web/、android/make_web.mjs、config.json 底下没有没跟踪的文件。
    git 找不到、跑起来报错，都算不过。"""
    root = Path(root)
    mc = main_checkout(root)
    if not same_folder(mc, root):
        return f"服务是从工作树（{root}）起的，不是主文件夹（{mc}）。到主文件夹起服务再发"
    git = git if git is not None else shutil.which("git")
    if not git or not os.path.isfile(git):
        return "找不到 git，查不了是不是在 main、有没有没提交的改动"

    def run(*args):
        shown = "git " + " ".join(args)
        try:
            code, out, err = _cmd([git, "--no-optional-locks", "-C", str(root), *args])   # 真的只读：git status 不顺手刷新 .git/index
        except (OSError, subprocess.TimeoutExpired) as e:
            raise ValueError(f"跑不了 {shown}（{type(e).__name__}）")
        if code != 0:
            raise ValueError(f"{shown} 出错（退出码 {code}：{(err or out).decode('utf-8', 'replace').strip()[-200:]}）")
        return out

    try:
        branch = run("rev-parse", "--abbrev-ref", "HEAD").decode("utf-8", "replace").strip()
        if branch != "main":
            return f"不在 main 上（现在是 {branch}；查的是 git rev-parse --abbrev-ref HEAD）"
        fields = run("status", "--porcelain=v1", "-z", "--untracked-files=no").split(b"\0")
        changed, i = [], 0
        while i < len(fields):
            f = fields[i]
            i += 1
            if len(f) > 3:
                changed.append(f[3:].decode("utf-8", "replace"))
                if f[:1] in (b"R", b"C"):   # 改名、复制的后面还跟着原来的路径
                    i += 1
        if changed:
            return (f"有没提交的改动：{'、'.join(changed[:5])}{f' 等 {len(changed)} 个' if len(changed) > 5 else ''}"
                    f"（查的是 git status --porcelain --untracked-files=no）")
        others = [x.decode("utf-8", "replace") for x in run("ls-files", "--others", "--exclude-standard", "-z", "--", *PUBLISH_UNTRACKED).split(b"\0") if x]
        if others:
            return (f"有没跟踪的文件：{'、'.join(others[:5])}{f' 等 {len(others)} 个' if len(others) > 5 else ''}"
                    f"（查的是 git ls-files --others --exclude-standard -- {' '.join(PUBLISH_UNTRACKED)}）")
    except ValueError as e:
        return f"查不了仓库：{e}"
    return None


def page_script_problem(folder, node=None):
    """做出来的 index.html 里每一段内联的 JS 都过得了语法检查才发。带 src 的、type 不是 JS 的（JSON 这类）跳过。
    普通脚本照浏览器的规矩编译（vm.Script，只编译不运行），type="module" 的用 node --check。
    一段内联 JS 都没找到也不发（make_web.mjs 的样子变了，这里不能空着放过）。不该发就回原因，都过了回 None。"""
    try:
        html = (Path(folder) / "index.html").read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as e:
        return f"读不了做出来的 index.html（{type(e).__name__}）"
    segs = []
    for n, m in enumerate(SCRIPT_TAG.finditer(html), 1):
        attrs, code = m.group(1), m.group(2)
        if SCRIPT_SRC.search(attrs):
            continue
        t = SCRIPT_TYPE.search(attrs)
        typ = (next(x for x in t.groups() if x is not None) if t else "").strip().lower()
        if typ == "module":
            segs.append((n, "module", code))
        elif typ in JS_TYPES:
            segs.append((n, "classic", code))
    if not segs:
        return "做出来的 index.html 里一段内联的 JS 都没找到（make_web.mjs 的样子变了？），查不了语法"
    node = node if node is not None else shutil.which("node")
    if not node or not os.path.isfile(node):
        return "找不到 node，查不了做出来的页面脚本的语法"
    tmp = Path(tempfile.mkdtemp(prefix="nihongo-jscheck-"))   # 不写进要发布的文件夹（写进去就进清单了）
    try:
        (tmp / "check.cjs").write_text(JS_CHECKER, encoding="utf-8")
        args = [node, str(tmp / "check.cjs")]
        names = {}
        for n, kind, code in segs:
            f = tmp / f"seg{n}.{'mjs' if kind == 'module' else 'js'}"
            f.write_text(code, encoding="utf-8")
            args += [kind, str(f)]
            names[str(f)] = n
        try:
            code, out, err = _cmd(args)
            res = json.loads(out.decode("utf-8", "replace")) if code == 0 else None
        except (OSError, subprocess.TimeoutExpired, ValueError) as e:
            return f"查页面脚本的语法时 node 跑不起来（{type(e).__name__}；跑的是 node check.cjs）"
        if not isinstance(res, list) or len(res) != len(segs):
            return f"查页面脚本的语法时 node 出错（退出码 {code}：{(err or out).decode('utf-8', 'replace').strip()[-200:]}；跑的是 node check.cjs）"
        bad = [r for r in res if not (isinstance(r, dict) and r.get("ok") is True)]
        if bad:
            r = bad[0]
            n = names.get(r.get("f") if isinstance(r, dict) else None, "?")
            return f"做出来的页面第 {n} 段 <script> 有语法错：{r.get('why') if isinstance(r, dict) else r}（一共查了 {len(segs)} 段内联 JS）"
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    return None


def shell_version() -> int:
    """现在这份代码配的安卓壳的版本（android/shell_version.txt）。发布时默认要求壳至少是这一版。"""
    try:
        return max(1, int((ROOT / "android" / "shell_version.txt").read_text(encoding="utf-8").strip()))
    except (OSError, ValueError):
        return 1


def make_handler(progress: Path, test_mode: bool = False, backup=None, private=None, private_note=None, sync=None):
    class Handler(BaseHTTPRequestHandler):
        server_version = "Nihongo/1"
        timeout = 30   # 正文迟迟不来的连接不一直占着线程

        def log_message(self, fmt, *args):  # 不刷屏
            pass

        def host_ok(self) -> bool:
            """只认 127.0.0.1:<端口> 和 localhost:<端口>。别的主机名（比如把恶意域名解析到本机）一律不答。"""
            port = self.server.server_address[1]
            return (self.headers.get("Host") or "").strip().lower() in (f"127.0.0.1:{port}", f"localhost:{port}")

        def guarded(self, fn):
            """任何没料到的异常都回一句 JSON，不断开连接、不让线程带着异常退出。"""
            try:
                if not self.host_ok():
                    return self.send_json(403, {"error": "主机名不对"})
                return fn()
            except (ConnectionError, TimeoutError):
                raise
            except Exception as e:
                try:
                    self.send_json(500, {"error": f"服务出了没料到的错：{type(e).__name__}"})
                except Exception:
                    pass

        def do_GET(self):
            return self.guarded(self.get)

        def do_POST(self):
            return self.guarded(self.post)

        def send(self, code: int, body: bytes, ctype: str):
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.end_headers()
            self.wfile.write(body)

        def end_headers(self):
            # 别的网站不能把页面套进 iframe（骗他在看不见的页面上点）。CSP 只放这一条：加别的指令会把页面里的内联脚本挡掉。
            # 放在这里而不是 send() 里：基类自己回的（PUT、HEAD 这类没写的方法回 501）也走 end_headers，一样带上
            self.send_header("X-Frame-Options", "DENY")
            self.send_header("Content-Security-Policy", "frame-ancestors 'none'")
            super().end_headers()

        def send_json(self, code: int, obj):
            self.send(code, json.dumps(obj, ensure_ascii=False).encode("utf-8"), MIME[".json"])

        def get(self):
            path = urlparse(self.path).path
            # 别的网站放一张 <img src="http://127.0.0.1:端口/api/state">，浏览器会带上 Sec-Fetch-Site: cross-site（另一个端口的本机网页是 same-site）。
            # 读不到回应，但会替他触发一轮同步、一次备份检查、整份题库重读：不答。没有这个头的（Node 的 fetch、phone_merge.mjs）和自己的页面（same-origin）、
            # 地址栏直接打开（none）照旧
            if path.startswith("/api/") and (self.headers.get("Sec-Fetch-Site") or "").strip().lower() in ("cross-site", "same-site"):
                return self.send_json(403, {"error": "来源不对"})
            if path == "/api/state":
                if backup:
                    with LOCK:
                        backup.ensure()   # 打开页面时顺便看一眼：过了一天要备份，网盘那份没放成要再试
                if sync:
                    sync.before_state()   # 出今天的课表之前先对一次：离上一轮超过 60 秒就同步（最多等 5 秒），拉下来的也在这次的记录里
                try:
                    state = load_state(progress, test_mode, backup, private, private_note, sync)
                except Unreadable as e:
                    return self.send_json(503, {"error": str(e)})
                return self.send_json(200, state)
            if path == "/api/whoami":            # 只回读写哪个进度文件夹（又双击了一次启动.bat 时，新起的那个拿它认人；不同步、不备份、不读记录）
                return self.send_json(200, {"app": "nihongo", "progressDir": str(progress), "version": SERVER_VERSION, "build": SERVER_BUILD})
            if path == "/api/sync":              # 同步的情况，不联网
                return self.send_json(200, sync.status() if sync else {"on": False})
            if path.startswith("/paudio/"):      # 私人素材的录音：只按题目 id 给，路径由服务自己从题库里查，不接受外面传进来的路径
                clip = read_private(private)[1].get(path[len("/paudio/"):]) if private else None
                if not clip:
                    return self.send_json(404, {"error": "没有这个录音"})
                try:
                    return self.send(200, clip.read_bytes(), MIME[clip.suffix.lower()])
                except OSError:
                    return self.send_json(404, {"error": "没有这个录音"})
            hit = static_rel(self.path)          # 只有静态文件这一支解码；上面的 /api/、/paudio/ 照旧按原始路径认
            if hit is None:
                return self.send_json(404, {"error": "没有这个文件"})
            base = SAMPLE if hit[0] == "sample" else APP
            target = (base / hit[1]).resolve()
            ext = target.suffix.lower()
            if base.resolve() not in target.parents or not target.is_file() or ext not in MIME:
                return self.send_json(404, {"error": "没有这个文件"})
            self.send(200, target.read_bytes(), MIME[ext])

        def post(self):
            what = {"/api/review": "review", "/api/flag": "flag", "/api/merge": "merge",
                    "/api/sync/login": "login", "/api/sync/now": "now", "/api/publish": "publish"}.get(urlparse(self.path).path)
            if not what:
                return self.send_json(404, {"error": "没有这个接口"})
            origin = self.headers.get("Origin")
            host = self.headers.get("Host", "")
            if origin and urlparse(origin).netloc.lower() != host.strip().lower():   # 别的网站不能替你写进度
                return self.send_json(403, {"error": "来源不对"})
            try:
                size = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                size = -1
            if not 0 < size <= (MERGE_MAX if what == "merge" else REVIEW_MAX):
                left = min(size, 16 * 1024 * 1024)   # 先把正文读掉（最多 16MB），对方才收得到这句回应，而不是连接被掐断
                while left > 0:
                    chunk = self.rfile.read(min(left, 1 << 16))
                    if not chunk:
                        break
                    left -= len(chunk)
                return self.send_json(400, {"error": "内容大小不对"})
            try:
                body = parse_body(self.rfile.read(size))
                if what == "merge":
                    recs = body.get("recs") if isinstance(body, dict) else None
                    if not isinstance(recs, list) or len(recs) > MERGE_RECS:
                        raise ValueError(f"要有 recs，是一列记录，最多 {MERGE_RECS} 条")
                elif what in ("login", "now", "publish"):
                    if not isinstance(body, dict):
                        raise ValueError("要是一个对象")
                    if what == "publish":
                        min_shell = body.get("minShell", shell_version())
                        if not (isinstance(min_shell, int) and not isinstance(min_shell, bool) and 1 <= min_shell <= 1000000):
                            raise ValueError("minShell 要是 1 以上的整数")
                    if what == "login":
                        email, password = body.get("email"), body.get("password")
                        if not (isinstance(email, str) and 3 <= len(email.strip()) <= 254 and "@" in email and not any(ord(c) < 32 for c in email)):
                            raise ValueError("邮箱不对")
                        if not (isinstance(password, str) and 0 < len(password) <= 1024):
                            raise ValueError("密码不对")
                else:
                    rec = clean_review(body) if what == "review" else clean_flag(body)
            except (ValueError, RecursionError) as e:
                return self.send_json(400, {"error": f"记录格式不对：{e}"})
            if what == "publish":   # 发布内容给安卓 App：只认本机（上面的主机名、来源核对），走同步的锁和令牌
                if not (sync and sync.path.exists()):
                    return self.send_json(404, {"error": "没开同步"})
                src = os.environ.get("NIHONGO_PUBLISH_DIR") if test_mode else None   # 只给测试用：直接拿一个做好的文件夹（只查第四样，前三样不查）
                if src:
                    bad = page_script_problem(Path(src))
                    if bad:
                        return self.send_json(200, {"ok": False, "error": f"不发：{bad}"})
                    return self.send_json(200, sync.publish(Path(src), min_shell))
                bad = publish_repo_problem(ROOT)   # 前三样：主文件夹、在 main、没有没提交的改动。做网页之前查
                if bad:
                    return self.send_json(200, {"ok": False, "error": f"不发：{bad}"})
                tmp = Path(tempfile.mkdtemp(prefix="nihongo-publish-"))
                try:
                    try:
                        build_content(tmp / "www")
                    except (ValueError, OSError, subprocess.TimeoutExpired) as e:
                        return self.send_json(200, {"ok": False, "error": f"做不出要发布的网页：{e}"})
                    bad = page_script_problem(tmp / "www")   # 第四样：做出来的页面里每段内联 JS 过得了语法检查。上传之前查
                    if bad:
                        return self.send_json(200, {"ok": False, "error": f"不发：{bad}"})
                    return self.send_json(200, sync.publish(tmp / "www", min_shell))
                finally:
                    shutil.rmtree(tmp, ignore_errors=True)
            if what in ("login", "now"):
                if not (sync and sync.path.exists()):
                    return self.send_json(404, {"error": "没开同步"})
                if what == "login":
                    err = sync.login(email.strip(), password)
                    password = body = None
                    if err:
                        return self.send_json(200, {"ok": False, "error": err, "sync": sync.status()})
                sync.now()   # 推和拉一轮，最多等 5 秒；没做完照常回答，状态里 busy 是真
                return self.send_json(200, {"ok": True, "error": None, "sync": sync.status()})
            try:
                if what == "merge":
                    res = merge_reviews(progress, recs, backup)
                    if sync and res["added"]:
                        sync.kick(False)
                    return self.send_json(200, res)
                if what == "review":
                    if not append_review(progress, rec, backup):
                        return self.send_json(200, {"ok": True, "dup": True})   # 已经存过（上一次其实存上了、页面没等到回答）：当作存好了，不重写、不再推
                else:
                    append_flag(progress, rec)
            except OSError as e:
                return self.send_json(500, {"error": f"写不进文件：{e.strerror or e}"})
            if sync:
                sync.kick(False)   # 存下以后在后台推，不等
            self.send_json(200, {"ok": True})

    return Handler


class Server(ThreadingHTTPServer):
    """不许两个服务占同一个端口。HTTPServer 默认开地址复用，在 Windows 上这会让第二个服务也绑得上 8765，
    看着正常、请求却还是旧的那个在答。这里关掉复用，Windows 上再要独占绑定。"""
    allow_reuse_address = False
    daemon_threads = True
    request_queue_size = 64   # 默认只排 5 个，电脑忙时一起来的请求会被直接拒绝连接

    def handle_error(self, request, client_address):
        """浏览器中途断开（换题时录音被换掉、刷新页面）不印整段调用栈：同步卡住的说明也印在这个窗口里，会被埋掉。别的错照旧印。"""
        if isinstance(sys.exc_info()[1], (ConnectionAbortedError, ConnectionResetError, BrokenPipeError)):
            return
        super().handle_error(request, client_address)

    def server_bind(self):
        if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def serving_same(port: int, progress: Path) -> bool:
    return probe_same(port, progress) is not None


def probe_same(port: int, progress: Path, wait: float = 10, paths=("/api/whoami", "/api/state")):
    """这个端口上是不是已经有本训练台的服务、读写的就是这个进度文件夹。先问只回文件夹位置的 /api/whoami；
    对方是旧版、没有这个接口（404）才退回问 /api/state（它会顺手同步一轮、备份一次、交回整份记录）。wait 秒没回答就当不是。
    paths 只给 /api/whoami 时不退回。"""
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    got, version, build = None, None, None
    for path in paths:
        try:
            with opener.open(f"http://127.0.0.1:{port}{path}", timeout=wait) as r:
                j = json.loads(r.read(64 * 1024 * 1024).decode("utf-8"))
            got = j.get("progressDir")
            v = j.get("version") if path == "/api/whoami" else None
            version = v if isinstance(v, int) and not isinstance(v, bool) else None
            b = j.get("build") if path == "/api/whoami" else None
            build = b if isinstance(b, str) and b else None
            break
        except urllib.error.HTTPError as e:
            if e.code == 404 and path == "/api/whoami":
                continue
            return None
        except Exception:
            return None
    try:
        same = isinstance(got, str) and os.path.normcase(str(Path(got).resolve())) == os.path.normcase(str(progress.resolve()))
    except OSError:
        return None
    return {"version": version, "build": build} if same else None   # version、build 是 None：对方是旧版（没有 /api/whoami 或不报）


FIND_WAIT = 5   # 拿不到 server.lock 以后挨个问端口：每个最多等几秒（没人听的端口马上就被拒，等不到这么久）


def find_same(ports, progress: Path):
    """拿不到 server.lock 时用：同一个进度文件夹的服务开在哪个端口。返回 (端口, {version, build})，找不到返回 (None, None)。
    只问 /api/whoami（它回 progressDir，照它认），不退回问 /api/state（会让对方同步一轮、备份一次）：
    拿着 server.lock 的一定是认得 /api/whoami 的新代码。
    十个端口同时问：Windows 上连一个没人听的本机端口要两秒左右才被拒，一个一个问要等二十秒。几个都对上时取最小的端口"""
    ports = list(ports)
    found = [None] * len(ports)

    def ask(i):
        found[i] = probe_same(ports[i], progress, wait=FIND_WAIT, paths=("/api/whoami",))
    threads = [threading.Thread(target=ask, args=(i,), name=f"找服务 {p}", daemon=True) for i, p in enumerate(ports)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(FIND_WAIT + 2)
    for port, info in zip(ports, found):
        if info is not None:
            return port, info
    return None, None


def open_running(port: int, info: dict, progress: Path, no_open: bool) -> None:
    """同一个进度文件夹的服务已经开在 port 上：说一句、照实说它是不是这一份代码、替他打开那一页。不再起第二个。"""
    url = f"http://127.0.0.1:{port}/"
    print(f"训练台已经开着  {url}（进度记录在 {progress}），不再起第二个，直接打开它。这个窗口可以关掉。", flush=True)
    if info["version"] is None or info["version"] < SERVER_VERSION or info["build"] != SERVER_BUILD:
        # 他多半是想换上新改的代码才双击的：照实说开着的不是这一份，要他自己关；不替他关别人的进程
        print(f"注意        开着的服务跑的不是这一份 server.py（开着的：版本 {info['version'] if info['version'] is not None else '不知道'}、"
              f"代码 {info['build'] or '不知道'}；这一份：版本 {SERVER_VERSION}、代码 {SERVER_BUILD}），多半是改之前的旧版本，新改的还没生效。"
              f"要换上这一份：先关掉开着的那个黑窗口，再双击「启动.bat」。这次先打开开着的那一页。", flush=True)
    if not no_open:
        open_page(url, read_config().get("browser"))   # 只读一下用哪个浏览器；读不了就是默认的
        time.sleep(1)


SERVER_LOCK = "server.lock"
_FOLDER_LOCK = []   # 拿到的 server.lock 的文件句柄：进程活着就一直拿着，进程没了（关窗口、被杀）系统自己放掉


def lock_folder(progress: Path):
    """同一个进度文件夹同一时间只许开一个服务：拿 progress/server.lock 的独占锁（和 sync.lock 同一个办法，锁在句柄上）。
    返回 None 是拿到了；拿不到返回 ("busy", 原因) 或 ("open", 原因)：前者是别的进程拿着，后者是锁文件打不开（文件夹只读、没权限）。"""
    try:
        progress.mkdir(parents=True, exist_ok=True)
        fd = os.open(progress / SERVER_LOCK, os.O_RDWR | os.O_CREAT, 0o600)
    except OSError as e:
        return "open", f"{e.strerror or e}"
    try:
        if os.name == "nt":
            import msvcrt
            os.lseek(fd, 0, os.SEEK_SET)
            msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
        else:
            import fcntl
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError as e:
        os.close(fd)
        return "busy", f"{e.strerror or e}"
    _FOLDER_LOCK.append(fd)
    return None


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
    if data:
        # 用了 --data 就是测试进度（testMode）：页面自检会往里面追加一整天的假作答，而且不备份。指到真的进度文件夹就不启动，
        # 什么都不做（不开端口、不建文件、不备份、不同步）。只拦这一种：拿真记录的副本走查是常事，不按里面有什么来判断
        real = real_progress_hit(data)
        if real:
            # 被拒的就是这一份自己的 progress：什么都不带直接启动用的正是它。不是的话（从导出副本、工作树、别的克隆起），
            # 照「什么都不带」做用的是这一份自己的 progress，还会往记录文件里添一行：要说真的进度在哪、回到那里去起
            own = same_folder(real, main_checkout(ROOT) / "progress")
            where = f"真的进度在 {real}，要用它就回到 {real.parent} 这个项目文件夹，双击那里的「启动.bat」，不要从这一份起"
            if args.data:
                what, used = "--data", "带了 --data "
                fix = ("要用真的进度，什么都不带直接启动" if own else where) + "；要测试，--data 换成一个新建的空文件夹。"
            else:
                what, used = "环境变量 NIHONGO_DATA", "设了这个环境变量"
                fix = ("要用真的进度，先去掉这个环境变量再启动" if own else f"先去掉这个环境变量；{where}") + "；要测试，把它换成一个新建的空文件夹。"
            print(f"不启动      {what} 指的是真的进度文件夹（{real}）。{used}就是测试进度：页面自检会往里面追加一整天的假作答，而且不备份。{fix}", flush=True)
            return 2
    progress = Path(data).resolve() if data else main_checkout(ROOT) / "progress"
    if not data:
        err = remember_real_progress(progress)   # 正常启动：记下真的进度文件夹在哪，以后从导出副本、别处的克隆带 --data 起也认得出
        if err:
            print(f"没记下      真的进度文件夹在哪没写进 {REAL_RECORD}（{err}）。不影响这次使用", flush=True)
    # 先后：先看端口（同一个服务已经开着就打开那一页、退出），再拿进度文件夹的锁，再读设置、备份、起同步。
    # 端口先占下来（还不处理请求，连上来的排着队），拿到锁、做好一切以后才换上真的处理程序、开始服务
    httpd = None
    for port in range(args.port, args.port + 10):
        try:
            httpd = Server(("127.0.0.1", port), BaseHTTPRequestHandler)
            break
        except OSError:
            # 端口被占着：要是占着它的正是本训练台、读写同一个进度文件夹（比如又双击了一次「启动.bat」），就打开那一个，不再起第二个。
            # 第二个服务会把浏览器开到下一个端口，他在那一页上答的题，同步要等另一个服务关掉才做（2026-11-15 真的遇到了）
            info = probe_same(port, progress)
            if info is not None:
                open_running(port, info, progress, args.no_open)
                return 0
            continue
    if httpd is None:
        print(f"端口 {args.port} 到 {args.port + 9} 都被占用了。")
        return 1
    locked = lock_folder(progress)
    if locked:
        httpd.server_close()
        kind, why = locked
        if kind == "busy":
            # 开着的那个不在上面探测过的端口上（比如 8765 当时被别的程序占着，它落在 8766；或者它刚起、还没开始答）：
            # 挨个问一遍这十个端口，找到同一个进度文件夹的就打开它那一页
            ports = range(args.port, args.port + 10)
            port, info = find_same(ports, progress)
            if port is not None:
                open_running(port, info, progress, args.no_open)
                return 0
            print(f"不启动      这个进度文件夹已经有一个服务开着，但没找到它在哪个端口（问过 {ports[0]} 到 {ports[-1]}）。"
                  f"先关掉开着的那个黑窗口，再双击「启动.bat」。进度文件夹：{progress}", flush=True)
        else:
            print(f"不启动      进度文件夹里的 {SERVER_LOCK} 打不开（{why}），认不出是不是已经有一个服务开着。进度文件夹：{progress}", flush=True)
        return 3
    cfg_errors = []
    cfg = read_config(cfg_errors)
    for msg in cfg_errors:
        print(f"设置有问题  {msg}", flush=True)
    backup = Backup(progress, backup_dir_for(data, args.backup, cfg, Path.home()), mirror_dir_for(data, args.mirror, cfg))
    private, private_note = private_dir_for(data, args.private, cfg)
    with LOCK:
        backup.ensure()
    sync = Sync(progress, backup, test_mode=bool(data))
    httpd.RequestHandlerClass = make_handler(progress, bool(data), backup, private, private_note, sync)
    if httpd.server_address[1] != args.port:
        print(f"端口 {args.port} 已经被占用（可能是之前开的服务还没关），这次改用 {httpd.server_address[1]}。"
              f"旧的那个窗口要是还开着，先关掉它，再重新打开。", flush=True)
    url = f"http://127.0.0.1:{httpd.server_address[1]}/"
    print(f"训练台地址  {url}", flush=True)
    print(f"进度记录在  {progress}", flush=True)
    st = backup.view()
    if st["error"]:
        print(f"备份有问题  {st['error']}", flush=True)
    elif st["dir"]:
        print(f"进度备份在  {st['dir']}" + (f"（最近一份 {st['last']}）" if st["last"] else "（还没有记录可备份）"), flush=True)
    if st["mirrorBusy"]:
        print(f"网盘备份    正在后台复制到 {st['mirror']}，不用等它", flush=True)
    elif st["mirrorError"]:
        print(f"网盘备份    {st['mirrorError']}", flush=True)
    elif st["mirror"] and st["mirrorLast"]:
        print(f"网盘备份在  {st['mirror']}（最近一份 {st['mirrorLast']}）", flush=True)
    if private_note:
        print(f"私人录音    {private_note}", flush=True)
    elif private:
        print(f"私人录音在  {private}（{len(read_private(private)[1])} 道题有录音）", flush=True)
    if sync.path.exists():
        sst = sync.status()
        if sst.get("kind") in ("config", "test"):
            print(f"同步不进行  {sst['error']}", flush=True)
        else:
            print("同步        " + (f"已登录 {sst['email'] or ''}，在后台同步" if sst["login"] else "没登录，在页面最底下登录"), flush=True)
            sync.kick(True)   # 启动时推、拉一轮，在后台做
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
