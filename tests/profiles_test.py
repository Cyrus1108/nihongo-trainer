# -*- coding: utf-8 -*-
"""档案（CYR-95，docs/学习者档案设计.md 第 1 步、docs/档案接口.md）的服务端测试：python tests/profiles_test.py

一律用新建的临时进度文件夹、tests/fake_supabase.py 的本机假后端、编出来的帐号，不碰真的进度、真的后端。
临时文件夹放在 NIHONGO_TEST_TMP 指的文件夹里（没设就用系统的临时文件夹）。
U1 和回滚要拿「旧代码」比：默认是钉住的提交 a9aaf8b 的 server.py（git show），也可以用 NIHONGO_OLD_SERVER 指一个文件；
旧代码在一个临时文件夹里跑，只拷它要读的公开文件（content/*.json、app/audio/items/），设置文件用环境变量 NIHONGO_CONFIG 指到仓库里的 config.json。"""
import hashlib
import json
import os
import queue
import shutil
import socket
import stat
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TMP_BASE = os.environ.get("NIHONGO_TEST_TMP") or None
if TMP_BASE:
    Path(TMP_BASE).mkdir(parents=True, exist_ok=True)
_REAL_RECORD_DIR = tempfile.TemporaryDirectory(prefix="nihongo-real-record-", dir=TMP_BASE)
os.environ["NIHONGO_REAL_RECORD"] = str(Path(_REAL_RECORD_DIR.name) / "real-progress.txt")   # 这份测试和它起的服务都不读写真的 ~/.nihongo-trainer/
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(Path(__file__).resolve().parent))
import server  # noqa: E402
import fake_supabase  # noqa: E402
from fake_supabase import FakeSupabase  # noqa: E402


class HookedFakeSupabase(FakeSupabase):
    """带可重复同步点（on_token）的本机假后端：不改 fake_supabase.py，供并发归属测试在 /auth/v1/token 处对齐两条请求。"""

    def __init__(self, *a, **k):
        self.on_token = None
        super().__init__(*a, **k)

    def start(self):
        fake = self

        class H(fake_supabase.Handler):
            def token(self, grant):
                hook = self.fake.on_token
                if hook is not None:
                    try:
                        b = self.body() or {}
                    except ValueError:
                        b = {}
                    hook(grant, b)
                return super().token(grant)

        H.fake = fake
        self.httpd = fake_supabase.Quiet(("127.0.0.1", self.port or 0), H)
        self.port = self.httpd.server_address[1]
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

PINNED_OLD = "a9aaf8b"
TODAY = time.strftime("%Y-%m-%d")
_T = [int(time.time() * 1000)]
_T_LOCK = threading.Lock()


def tick():
    with _T_LOCK:
        _T[0] += 7
        return _T[0]


def free_port():
    while True:
        s = socket.socket()
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
        s.close()
        if port not in (8765, 8791, 18916, int(os.environ.get("NIHONGO_TEST_PORT") or 0)):
            return port


def tmpdir(prefix):
    return Path(tempfile.mkdtemp(prefix=prefix, dir=TMP_BASE))


def rec(item):
    return {"t": tick(), "d": TODAY, "item": item, "ok": True, "ans": "x", "ms": 1200}


def sha(p):
    p = Path(p)
    return hashlib.sha256(p.read_bytes()).hexdigest() if p.is_file() else None


LOCKS = ("server.lock", "sync.lock")


def tree(folder, skip=()):
    """文件夹里每个文件（含子文件夹）的哈希；锁文件和 skip 里的不算。"""
    out = {}
    folder = Path(folder)
    for p in sorted(folder.rglob("*")):
        if p.is_file() and p.name not in LOCKS and p.relative_to(folder).as_posix() not in skip:
            out[p.relative_to(folder).as_posix()] = sha(p)
    return out


def items_of(folder, name="reviews.jsonl"):
    p = Path(folder) / name
    return [json.loads(x)["item"] for x in p.read_bytes().split(b"\n") if x.strip()] if p.exists() else []


def backup_items(folder):
    out = set()
    for f in Path(folder).glob("reviews-*.jsonl") if Path(folder).is_dir() else []:
        out |= {json.loads(x)["item"] for x in f.read_bytes().split(b"\n") if x.strip()}
    return out


def wait_until(fn, timeout=10.0):
    end = time.time() + timeout
    while time.time() < end:
        if fn():
            return True
        time.sleep(0.1)
    return bool(fn())


class Svc:
    """一个测试服务：自己的端口、自己的 --data（新建的临时文件夹），可带 --backup、--mirror、环境变量、别的 server.py。"""

    def __init__(self, data, backup=None, mirror=None, env=None, script=None):
        self.data, self.port = Path(data), free_port()
        self.base = f"http://127.0.0.1:{self.port}"
        cmd = [sys.executable, str(script or ROOT / "server.py"), "--port", str(self.port), "--data", str(data), "--no-open"]
        if backup:
            cmd += ["--backup", str(backup)]
        if mirror:
            cmd += ["--mirror", str(mirror)]
        self.p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                  env={**os.environ, "PYTHONIOENCODING": "utf-8", "NIHONGO_SYNC_EVERY": "3600", **(env or {})})
        for _ in range(150):
            try:
                urllib.request.urlopen(self.base + "/api/whoami", timeout=5).read()
                return
            except OSError:
                time.sleep(0.1)
        self.p.kill()
        raise RuntimeError("服务没起来：" + self.p.stdout.read().decode("utf-8", "replace"))

    def req(self, method, path, obj=None, tok=None, timeout=30):
        data = None if obj is None else json.dumps(obj, ensure_ascii=False).encode("utf-8")
        headers = {"Content-Type": "application/json"}
        if tok is not None:
            headers["X-Profile"] = tok
        r = urllib.request.Request(self.base + path, data=data, method=method, headers=headers)
        try:
            with urllib.request.urlopen(r, timeout=timeout) as resp:
                return resp.status, json.loads(resp.read() or b"null")
        except urllib.error.HTTPError as e:
            raw = e.read()
            try:
                return e.code, json.loads(raw or b"null")
            except ValueError:
                return e.code, {"raw": raw.decode("utf-8", "replace")}

    def state(self, open_=None):
        return self.req("GET", "/api/state" + ("" if open_ is None else "?open=" + urllib.parse.quote(open_)))

    def tok(self):
        return self.state()[1].get("open")

    def answer(self, item, tok=None):
        return self.req("POST", "/api/review", rec(item), tok)[0]

    def flag(self, item, tok=None):
        return self.req("POST", "/api/flag", {"t": tick(), "d": TODAY, "item": item, "kind": "audio", "ans": "x"}, tok)[0]

    def login(self, email, pw, tok=None, **kw):
        return self.req("POST", "/api/sync/login", {"email": email, "password": pw, **kw}, tok)

    def now(self, tok=None):
        return self.req("POST", "/api/sync/now", {}, tok)[1]

    def open(self, pid, tok=None):
        return self.req("POST", "/api/profile/open", {"id": pid}, tok)

    def new(self, name, tok=None):
        return self.req("POST", "/api/profile/new", {"name": name}, tok)

    def stop(self):
        self.p.kill()
        out = self.p.stdout.read().decode("utf-8", "replace")
        self.p.wait()
        return out


def old_server_dir(base: Path) -> Path:
    """旧代码在自己的临时文件夹里跑：server.py 用钉住的提交（或 NIHONGO_OLD_SERVER），只拷它要读的公开文件。"""
    d = base / "oldsrv"
    (d / "app" / "audio" / "items").mkdir(parents=True)
    (d / "content").mkdir()
    src = os.environ.get("NIHONGO_OLD_SERVER")
    if src:
        (d / "server.py").write_bytes(Path(src).read_bytes())
    else:
        (d / "server.py").write_bytes(subprocess.run(["git", "-C", str(ROOT), "show", f"{PINNED_OLD}:server.py"], capture_output=True, check=True).stdout)
    for f in (ROOT / "content").glob("*.json"):
        shutil.copyfile(f, d / "content" / f.name)
    for f in (ROOT / "app" / "audio" / "items").iterdir():
        if f.is_file():
            shutil.copyfile(f, d / "app" / "audio" / "items" / f.name)
    return d


OLD_ENV = {"NIHONGO_CONFIG": str(ROOT / "config.json")}


def dead_url():
    return f"http://127.0.0.1:{free_port()}"


def bound_cfg(url, uid, email):
    """一份「已经绑着某个帐号」的 sync.json（地址不通：启动时那一轮连不上、什么都不改）。"""
    return {"url": url, "key": "sb_publishable_FAKEKEY0123456789", "user": uid, "authUrl": url, "refresh": "rt-not-real-0001",
            "email": email, "cursor": {"bound": f"{url}|{uid}", "reviews": {"push": 0, "tail": "", "pull": 0}, "flags": {"push": 0, "tail": "", "pull": 0}}}


def write_lines(path, recs):
    Path(path).write_bytes(b"".join(server.encode_line(r) for r in recs))


def main():
    checks = []

    def check(name, cond):
        checks.append((name, bool(cond)))
        print(("通过  " if cond else "失败  ") + name, flush=True)

    fake = HookedFakeSupabase()
    svcs = []

    def start(*a, **k):
        s = Svc(*a, **k)
        svcs.append(s)
        return s

    def stop(s):
        if s in svcs:
            svcs.remove(s)
        return s.stop()

    def fitems(table, uid):
        return sorted(r["rec"]["item"] for r in fake.visible(table, uid))

    try:
        u1_old_vs_new(check, start, stop)
        for fn in (u2_u3_switch, u4_late, u5_guest, u6_u7_identity, u8_recovery, rollback, logout_close, persist_identity, paths_and_units, concurrent_ownership, elsewhere_io_errors):
            fn(check, start, stop, fake, fitems)
    finally:
        for s in list(svcs):
            try:
                s.stop()
            except Exception:
                pass
        fake.stop()

    bad = [n for n, ok in checks if not ok]
    print(f"\n{len(checks) - len(bad)}/{len(checks)} 通过", flush=True)
    for n in bad:
        print("  失败：" + n)
    return 1 if bad else 0


# ---------------- U1 旧版升级：文件不变，/api/state 和旧代码给的一样 ----------------
def u1_old_vs_new(check, start, stop):
    base = tmpdir("prof-u1-")
    root, copy = base / "root", base / "copy"
    root.mkdir()
    url, uid = dead_url(), "11111111-2222-4333-8444-555555555555"
    write_lines(root / "reviews.jsonl", [rec("u1-a"), rec("u1-b")])
    write_lines(root / "flags.jsonl", [{"t": tick(), "d": TODAY, "item": "u1-a", "kind": "audio", "ans": "x"}])
    (root / "sync.json").write_text(json.dumps(bound_cfg(url, uid, "u1@example.com")), encoding="utf-8")
    shutil.copytree(root, copy)
    names = ("reviews.jsonl", "flags.jsonl", "sync.json")
    before = {n: sha(root / n) for n in names}
    s = start(root)
    code, st = s.state()
    prof_file = json.loads((root / "profiles.json").read_text(encoding="utf-8"))
    after = {n: sha(root / n) for n in names}
    pid = st.get("profile", {}).get("id") if isinstance(st.get("profile"), dict) else None
    check("U1 旧版升级：第一次启动只新建了 profiles.json，登记原来这一份（dir \".\"、legacy）并设为当前；三个文件哈希不变，没有建 p-* 文件夹",
          code == 200 and before == after and list(prof_file["profiles"]) == [pid] and prof_file["profiles"][pid]["dir"] == "."
          and prof_file["profiles"][pid]["legacy"] is True and prof_file["active"] == pid and not [x for x in root.iterdir() if x.name.startswith("p-")]
          and sorted(x.name for x in root.iterdir()) == sorted(["reviews.jsonl", "flags.jsonl", "sync.json", "profiles.json", "server.lock", "sync.lock"]))
    old_dir = old_server_dir(base)
    o = start(copy, env=OLD_ENV, script=old_dir / "server.py")
    ocode, ost = o.state()
    stop(o)
    same_keys = ("config", "packs", "log", "flags", "clips", "accepts", "testMode", "errors", "backup")
    diff = [k for k in same_keys if ost.get(k) != st.get(k)]
    sync_keys = ("on", "login", "email", "needLogin")
    check(f"U1 旧版升级：/api/state 和钉住的旧代码（{PINNED_OLD}）在同样一份进度上给的一样（题库、记录、标记、设置、录音、同步登录情况）{'；不一样：' + ','.join(diff) if diff else ''}",
          ocode == 200 and not diff and all(ost["sync"].get(k) == st["sync"].get(k) for k in sync_keys) and set(ost) <= set(st)
          and len(st["log"]) == 2 and st["sync"]["login"] is True)
    check("U1 旧版升级：新多出来的只有 profile（旧档案、已绑定）、open（凭证）、profiles（一份）、profileNote；不给邮箱以外的身份细节",
          set(st) - set(ost) == {"profile", "open", "profiles", "profileNote"} and st["profile"]["legacy"] is True and st["profile"]["kind"] == "known"
          and isinstance(st["open"], str) and st["open"].startswith(pid + ".") and len(st["profiles"]) == 1
          and "refresh" not in json.dumps(st["profiles"]) and "u1@example.com" not in json.dumps(st["profiles"]))
    who = s.req("GET", "/api/whoami")[1]
    check("U1 旧版升级：/api/whoami 照旧只回进度文件夹本身（启动.bat 认得出同一个服务），不多回别的",
          Path(who["progressDir"]).resolve() == root.resolve() and set(who) == {"app", "progressDir", "version", "build"})
    c_plain = s.answer("u1-c")
    c_good = s.answer("u1-d", st["open"])
    c_bad = s.answer("u1-e", pid + ".0000")
    c_badq = s.state(pid + ".0000")[0]
    check("U1 只有一份档案：不带凭证的写入照收（旧页面、phone_merge.mjs），带对的照收，带错的 409 不写；?open= 对不上读状态 409",
          (c_plain, c_good, c_bad, c_badq) == (200, 200, 409, 409) and items_of(root) == ["u1-a", "u1-b", "u1-c", "u1-d"])
    stop(s)
    s = start(root)
    st2 = s.state()[1]
    stop(s)
    check("U1 重启：还是同一份档案（编号不变）直接打开，profiles.json 不再改动", st2["profile"]["id"] == pid
          and json.loads((root / "profiles.json").read_text(encoding="utf-8"))["profiles"].keys() == {pid} and len(st2["log"]) == 4)


# ---------------- U2 A→B→A、U3 旧凭证 ----------------
def users(fake, tag):
    """每段测试用自己的一组编出来的帐号：别的段推到假后端的行，不会在这一段登录时被拉下来。"""
    out = []
    for who in ("a", "b", "c"):
        email, pw = f"{tag}-{who}.fake@example.com", f"fake-PASS-{tag}-{who}-{secrets_hex()}"
        out += [email, pw, fake.add_user(email, pw)]
    return out


def secrets_hex():
    return hashlib.sha256(str(time.time_ns()).encode()).hexdigest()[:8]


def u2_u3_switch(check, start, stop, fake, fitems):
    EA, PA, ua, EB, PB, ub, _, _, _ = users(fake, "u2")
    base = tmpdir("prof-u2-")
    root, bk, drive = base / "root", base / "bk", base / "drive"
    root.mkdir()
    drive.mkdir()
    mirror = drive / "m"
    write_lines(root / "reviews.jsonl", [rec("A-0")])   # 启动时就有一条：A 的备份当天就有一份
    (root / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
    s = start(root, backup=bk, mirror=mirror)
    st = s.state()[1]
    pa, ta = st["profile"]["id"], st["open"]
    code, need = s.login(EA, PA, ta)
    n_req = fake.count()
    code2, adopt = s.login(EA, PA, ta, choice="adopt")
    check("U2：访客档案里已有一条：不带 choice 登录回 409 need=choice；带 adopt 才登录", code == 409 and need.get("need") == "choice"
          and need.get("ok") is False and code2 == 200 and adopt["ok"] is True)
    s.answer("A-1", ta)
    s.flag("A-flag-1", ta)
    s.now(ta)
    code, nb = s.new("B 的档案", ta)
    pb = nb.get("id")
    code_o, ob = s.open(pb, ta)
    tb = ob.get("open")
    stb = s.state(tb)[1]
    seed = json.loads((root / f"p-{pb}" / "sync.json").read_text(encoding="utf-8"))
    check("U2：新建 B（不自动打开），打开 B：B 是空的访客档案，sync.json 只抄了地址和公开密钥（没有令牌、user、游标、邮箱）",
          code == 200 and code_o == 200 and stb["profile"]["id"] == pb and stb["log"] == [] and stb["flags"] == []
          and stb["profile"]["kind"] == "none" and seed == {"url": fake.url, "key": fake.key} and stb["sync"]["login"] is False
          and Path(stb["progressDir"]).resolve() == (root / f"p-{pb}").resolve())
    code, lb = s.login(EB, PB, tb)
    s.answer("B-1", tb)
    s.now(tb)
    # ---- U3：切到 B 以后 A 的旧凭证 ----
    snap = (tree(root / f"p-{pb}"), sha(root / "reviews.jsonl"), sha(root / "flags.jsonl"))
    r1 = s.answer("A-stale", ta)
    r2 = s.flag("A-stale-f", ta)
    r3 = s.req("POST", "/api/merge", {"recs": [rec("A-stale-m")]}, ta)[0]
    r4 = s.req("POST", "/api/merge", {"recs": [rec("nohdr-m")]})[0]
    r5 = s.answer("nohdr")
    r6 = s.login(EA, PA, ta)[0]
    r7 = s.req("POST", "/api/sync/now", {}, ta)[0]
    rs, body = s.state(ta)
    rsy = s.req("GET", "/api/sync?open=" + urllib.parse.quote(ta))[0]
    snap2 = (tree(root / f"p-{pb}"), sha(root / "reviews.jsonl"), sha(root / "flags.jsonl"))
    check("U3：切到 B 以后，用 A 的旧凭证存作答、标记、并记录、登录、现在同步都 409；两份以上时不带凭证的作答和 /api/merge 也 409；两边文件字节不变",
          code == 200 and lb["ok"] and (r1, r2, r3, r4, r5, r6, r7) == (409,) * 7 and snap == snap2)
    check("U3：用 A 的旧凭证读 /api/state、/api/sync 都 409，拿不到 B 的记录", rs == 409 and "log" not in body and "B-1" not in json.dumps(body) and rsy == 409)
    code, oa = s.open(pa, tb)
    ta2 = oa.get("open")
    s.answer("A-2", ta2)
    s.now(ta2)
    r_old_a, r_old_b = s.answer("x-old-a", ta), s.answer("x-old-b", tb)
    check("U3：切回 A 以后，A 第一次的凭证和 B 的凭证都还是 409（每次打开换新凭证）", code == 200 and ta2 != ta and (r_old_a, r_old_b) == (409, 409))
    idx = json.loads((root / "profiles.json").read_text(encoding="utf-8"))
    check("U2：索引里记下了 B 关掉的时间（closedAt，番茄钟用），active 是 A",
          idx["active"] == pa and idx["profiles"][pb]["closedAt"] > 0 and idx["profiles"][pa]["closedAt"] > 0)
    check("U2：假后端里 A 有 3 条作答（含并进来的 A-0）、1 个标记，B 只有 1 条作答、0 个标记",
          fitems("sync_reviews", ua) == ["A-0", "A-1", "A-2"] and fitems("sync_flags", ua) == ["A-flag-1"]
          and fitems("sync_reviews", ub) == ["B-1"] and fitems("sync_flags", ub) == [])
    check("U2：根目录只有 A 的作答和标记，p-B 只有 B 的；B 的 sync.json 绑的是 B",
          items_of(root) == ["A-0", "A-1", "A-2"] and items_of(root, "flags.jsonl") == ["A-flag-1"]
          and items_of(root / f"p-{pb}") == ["B-1"] and not (root / f"p-{pb}" / "flags.jsonl").exists()
          and json.loads((root / f"p-{pb}" / "sync.json").read_text(encoding="utf-8"))["user"] == ub
          and json.loads((root / "sync.json").read_text(encoding="utf-8"))["user"] == ua)
    stop(s)
    # 重启：两份档案，先停在选择页；分别打开以后各自备份进自己的文件夹
    s = start(root, backup=bk, mirror=mirror)
    code, st0 = s.state()
    w0 = s.answer("nobody")
    check("U2 重启：两份档案时先不打开任何一份：/api/state 是 200、profile 为空、log 和 flags 是空的、同步不显示；写入 409 need=open",
          code == 200 and st0["profile"] is None and st0["open"] is None and st0["log"] == [] and st0["flags"] == [] and st0["sync"] == {"on": False}
          and len(st0["profiles"]) == 2 and w0 == 409 and len(st0["packs"]) >= 1)
    code, ob2 = s.open(pb)
    tb2 = ob2["open"]
    code_a, oa2 = s.open(pa, tb2)
    # 网盘那份在后台线程里复制：A 的那份上一轮就在（只有 A-0），要等到换成新的那份
    wait_until(lambda: backup_items(mirror) == {"A-0", "A-1", "A-2"} and backup_items(mirror / pb) == {"B-1"}, 20)
    check("U2 重启：没打开任何档案时第一次打开不用带凭证；打开 B、再带 B 的凭证切到 A",
          code == 200 and code_a == 200 and oa2["profile"]["id"] == pa)
    check("U2 备份：A 的备份在原来的备份文件夹，B 的在 <备份>/<B 的编号>/，各自只有自己的作答；网盘那份同样分开",
          backup_items(bk) == {"A-0", "A-1", "A-2"} and backup_items(bk / pb) == {"B-1"}
          and backup_items(mirror) == {"A-0", "A-1", "A-2"} and backup_items(mirror / pb) == {"B-1"}
          and len(server.Backup.listing(bk)) == 1)
    stop(s)


# ---------------- U4 迟到：A 的续期回应迟到，期间切到 B ----------------
def u4_late(check, start, stop, fake, fitems):
    EA, PA, ua, EB, PB, ub, _, _, _ = users(fake, "u4")
    base = tmpdir("prof-u4-")
    root = base / "root"
    root.mkdir()
    (root / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
    fake2_rows = len(fake.visible("sync_reviews", ub))
    s = start(root)
    ta = s.tok()
    pa = s.state()[1]["profile"]["id"]
    s.login(EA, PA, ta)
    s.now(ta)
    pb = s.new("B", ta)[1]["id"]
    rt_a0 = json.loads((root / "sync.json").read_text(encoding="utf-8"))["refresh"]
    old_reuse, old_delay = fake.reuse, fake.delay_refresh
    fake.delay_refresh = 8.0
    fake.expire_access()
    s.answer("A-late", ta)            # 后台推：401 → 续期，回应要 8 秒才回，服务等 6 秒就不等了（记作迟到）
    time.sleep(1.0)
    code, ob = s.open(pb, ta)          # A 那一轮还在等续期的回应，这时切到 B
    tb = ob["open"]
    sj_a_at_switch = sha(root / "sync.json")
    a_pushed_at_switch = "A-late" in fitems("sync_reviews", ua)
    fake.delay_refresh = 0.0
    lb = s.login(EB, PB, tb)[1]
    s.answer("B-late-1", tb)
    s.now(tb)
    sj_b = sha(root / f"p-{pb}" / "sync.json")
    time.sleep(9.0)                    # 等 A 那个迟到的续期回应回来
    sj_b2 = sha(root / f"p-{pb}" / "sync.json")
    rt_a1 = json.loads((root / "sync.json").read_text(encoding="utf-8"))["refresh"]
    cfg_a_late = json.loads((root / "sync.json").read_text(encoding="utf-8"))
    check("U4：A 那一轮在切走以后才做完（续期等到第二次才拿到）：只改了 A 自己的 sync.json（续期令牌换了、还是 A），A-late 推到 A 名下",
          not a_pushed_at_switch and sj_a_at_switch != sha(root / "sync.json") and rt_a1 != rt_a0 and cfg_a_late["user"] == ua
          and "A-late" in fitems("sync_reviews", ua))
    check("U4：A 的续期回应迟到、期间切到 B：B 照常登录、推自己的；迟到的回应回来以后 B 的 sync.json 一个字节没变，B 名下没有 A 的任何一条",
          code == 200 and lb["ok"] and sj_b == sj_b2 and json.loads((root / f"p-{pb}" / "sync.json").read_text(encoding="utf-8"))["user"] == ub
          and not any(i.startswith("A-") for i in fitems("sync_reviews", ub)) and "B-late-1" in fitems("sync_reviews", ub)
          and items_of(root / f"p-{pb}") == ["B-late-1"])
    code, oa = s.open(pa, tb)
    s.now(oa["open"])
    cfg_a = json.loads((root / "sync.json").read_text(encoding="utf-8"))
    check("U4：切回 A 照常同步：A 的令牌接着用，A-late 只在 A 名下一条，A 的记录只在根目录",
          code == 200 and cfg_a["refresh"] != rt_a0 and cfg_a["user"] == ua and fitems("sync_reviews", ua).count("A-late") == 1
          and "A-late" not in fitems("sync_reviews", ub) and items_of(root) == ["A-late"] and len(fake.visible("sync_reviews", ub)) == fake2_rows + 1)
    fake.reuse, fake.delay_refresh = old_reuse, old_delay
    stop(s)


# ---------------- U5 访客登录：不带 choice 一个请求都不发；adopt 推上去；new 新建 ----------------
def u5_guest(check, start, stop, fake, fitems):
    _, _, _, _, _, _, EC, PC, uc = users(fake, "u5")
    base = tmpdir("prof-u5-")
    root = base / "root"
    root.mkdir()
    (root / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
    s = start(root)
    tg = s.tok()
    pg = s.state()[1]["profile"]["id"]
    s.answer("G-1", tg)
    s.flag("G-flag", tg)
    before = tree(root)
    n0 = fake.count()
    code, res = s.login(EC, PC, tg)
    check("U5：有记录的访客不带 choice 登录：回 409 need=choice，假后端收到 0 个请求，文件不变",
          code == 409 and res.get("need") == "choice" and fake.count() == n0 and tree(root) == before)
    code, res = s.login(EC, PC, tg, choice="maybe")
    check("U5：choice 只认 adopt、new，别的回 400", code == 400 and fake.count() == n0)
    code, res = s.login(EC, PC, tg, choice="new", name="C 的新档案")
    pn = res.get("created")
    tn = res.get("open")
    stn = s.state(tn)[1] if tn else {}
    s.now(tn)
    check("U5：带 new：新建一份空档案、在它上面登录并切过去；访客档案的文件一个字节不变，C 名下 0 条",
          code == 200 and res["ok"] and res["switched"] is True and stn.get("profile", {}).get("id") == pn and stn.get("log") == []
          and {k: v for k, v in tree(root).items() if not k.startswith(f"p-{pn}/") and k != "profiles.json"} == {k: v for k, v in before.items() if k != "profiles.json"}
          and fitems("sync_reviews", uc) == [] and Profiles_kind(root) == "none")
    code, og = s.open(pg, tn)
    tg2 = og["open"]
    code_a, res_a = s.login(EC, PC, tg2, choice="adopt")
    check(f"U5：回到访客档案带 adopt 用 C 登录：C 已经绑在刚才那份新档案上，拒绝并给出 elsewhere（{res_a.get('error')}）",
          code_a == 200 and res_a["ok"] is False and res_a.get("kind") == "identity" and res_a.get("elsewhere") == pn and Profiles_kind(root) == "none")
    stop(s)
    # adopt 真的推上去：换一个干净的帐号
    ud = fake.add_user("prof-d.fake@example.com", "fake-PASS-prof-d-9")
    s = start(root)
    st = s.state()[1]
    code, op = s.open(pg)
    td = op["open"]
    code_a, res_a = s.login("prof-d.fake@example.com", "fake-PASS-prof-d-9", td, choice="adopt")
    s.now(td)
    check("U5：带 adopt：访客原有的作答和标记推到这个帐号名下（撤不回，页面要说清楚）",
          st["profile"] is None and code == 200 and res_a["ok"] and fitems("sync_reviews", ud) == ["G-1"] and fitems("sync_flags", ud) == ["G-flag"])
    stop(s)


def Profiles_kind(folder):
    return server.Profiles.kind_of(folder)[0]


# ---------------- U6 已有绑定、U7 归属不明 ----------------
def u6_u7_identity(check, start, stop, fake, fitems):
    EA, PA, ua, EB, PB, ub, _, _, _ = users(fake, "u6")
    base = tmpdir("prof-u6-")
    root = base / "root"
    root.mkdir()
    (root / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
    s = start(root)
    ta = s.tok()
    pa = s.state()[1]["profile"]["id"]
    s.login(EA, PA, ta)
    pg = s.new("访客", ta)[1]["id"]
    tg = s.open(pg, ta)[1]["open"]
    g_before = tree(root / f"p-{pg}")
    n_pw = fake.count("POST", "/auth/v1/token?grant_type=password")
    n_rest = fake.count(prefix="/rest/")
    code, res = s.login(EA, PA, tg)
    check(f"U6：在新的访客档案里用 A 登录：A 已经绑在旧档案上，拒收并给出 elsewhere=旧档案；访客目录不变，没有推拉（{res.get('error')}）",
          code == 200 and res["ok"] is False and res.get("kind") == "identity" and res.get("elsewhere") == pa
          and tree(root / f"p-{pg}") == g_before and fake.count("POST", "/auth/v1/token?grant_type=password") == n_pw + 1
          and fake.count(prefix="/rest/") == n_rest and Profiles_kind(root / f"p-{pg}") == "none")
    code, res = s.login(EA, PA, tg, choice="new", name="又一份")
    check("U6：带 new 用 A 登录：新档案留着当访客（created），同样拒收并给出 elsewhere，没有切过去",
          code == 200 and res["ok"] is False and res.get("elsewhere") == pa and res.get("created") and res.get("switched") is False
          and s.state(tg)[0] == 200)
    stop(s)

    base = tmpdir("prof-u7-")
    root = base / "root"
    root.mkdir()
    write_lines(root / "reviews.jsonl", [rec("OLD-1"), rec("OLD-2")])
    (root / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key, "refresh": "rt-legacy-gone-123456"}), encoding="utf-8")
    s = start(root)
    to = s.tok()
    kind0 = s.state()[1]["profile"]["kind"]
    code, res = s.login(EB, PB, to)
    cfg = json.loads((root / "sync.json").read_text(encoding="utf-8"))
    check(f"U7：旧 sync.json 有续期令牌、没有 user（归属不明）：B 用密码登录被拒，没记下 B（{res.get('error')}）",
          kind0 == "unknown" and code == 200 and res["ok"] is False and "user" not in cfg and Profiles_kind(root) == "unknown")
    before_b = list(fitems("sync_reviews", ub))
    code, res = s.login(EB, PB, to, choice="new", name="B 自己的")
    s.now(res.get("open"))
    check("U7：新建档案用 B 登录可以，切过去；B 名下没有一条旧记录，旧档案的记录一条没少",
          code == 200 and res["ok"] and res["switched"] and not any(i.startswith("OLD-") for i in fitems("sync_reviews", ub))
          and fitems("sync_reviews", ub) == before_b and items_of(root) == ["OLD-1", "OLD-2"])
    stop(s)


# ---------------- U8 坏文件：停在恢复状态 ----------------
def u8_recovery(check, start, stop, fake, fitems):
    EA, PA, ua, _, _, _, _, _, _ = users(fake, "u8")
    def setup(tag):
        base = tmpdir(f"prof-u8{tag}-")
        root, bk = base / "root", base / "bk"
        root.mkdir()
        write_lines(root / "reviews.jsonl", [rec(f"R{tag}-1")])
        write_lines(root / "flags.jsonl", [{"t": tick(), "d": TODAY, "item": f"R{tag}-1", "kind": "answer"}])
        (root / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
        s = start(root)
        t = s.tok()
        s.login(EA, PA, t, choice="adopt")   # 有真的续期令牌：恢复状态下要是同步了，假后端会收到请求
        s.now(t)
        pb = s.new("别人", t)[1]["id"]
        stop(s)
        return root, bk, pb

    def probe(root, bk, label, gone_index=False):
        files = tree(root)
        n = fake.count()
        s = start(root, backup=bk)
        sc, sb = s.state()
        pc, pbody = s.req("GET", "/api/profiles")
        syc, syb = s.req("GET", "/api/sync")
        writes = [s.answer("x"), s.flag("x"), s.req("POST", "/api/merge", {"recs": [rec("m")]})[0], s.login(EA, PA)[0],
                  s.req("POST", "/api/sync/now", {})[0], s.req("POST", "/api/sync/logout", {})[0], s.new("新")[0],
                  s.open("0123456789abcdef")[0], s.req("POST", "/api/profile/close", {})[0]]
        kinds = {s.answer("y")}
        out = stop(s)
        time.sleep(0.2)
        dump = json.dumps(sb, ensure_ascii=False) + json.dumps(pbody, ensure_ascii=False)
        check(f"U8 {label}：停在恢复状态：/api/state 和 /api/profiles 回 503（带原因，不带任何记录、邮箱），/api/sync 只说没开",
              sc == 503 and sb.get("kind") == "recovery" and "log" not in sb and pc == 503 and syc == 200 and syb == {"on": False}
              and EA not in dump and f"R{label}" not in dump)
        check(f"U8 {label}：九种写入（作答、标记、并记录、登录、同步、退出、新建、打开、关掉）都回 409，假后端 0 个请求，原文件一个不变，没有备份，窗口里说了原因",
              writes == [409] * 9 and fake.count() == n and tree(root) == files and not bk.exists()
              and "档案有问题" in out and (gone_index is False or not (root / "profiles.json").exists()))
        return sb

    root, bk, pb = setup("a")
    (root / "profiles.json").write_bytes(b'{"v": 1, "profiles": {\xe5\x9d')
    probe(root, bk, "索引写坏了")
    root, bk, pb = setup("b")
    (root / "profiles.json").unlink()
    (root / "profiles.json").mkdir()   # 读不了（是个文件夹）
    probe(root, bk, "索引读不了")
    root, bk, pb = setup("c")
    (root / "profiles.json").unlink()
    sb = probe(root, bk, "索引不见了、还有 p-* 文件夹", gone_index=True)
    check("U8 索引不见了：原因里说了还有档案的痕迹，没有重建索引", "痕迹" in sb.get("error", "") and not (root / "profiles.json").exists())
    for label, mutate in (("版本号是新版的", lambda idx: idx.update(v=2)),
                          ("档案的文件夹写成往外指", lambda idx: idx["profiles"][next(k for k in idx["profiles"] if not idx["profiles"][k].get("legacy"))].update(dir="../../outside")),
                          ("active 指的档案不在", lambda idx: idx.update(active="ffffffffffffffff")),
                          ("档案编号不对", lambda idx: idx["profiles"].update({"../x": {"name": "x", "dir": "p-../x"}}))):
        root, bk, pb = setup("d")
        idx = json.loads((root / "profiles.json").read_text(encoding="utf-8"))
        mutate(idx)
        (root / "profiles.json").write_text(json.dumps(idx), encoding="utf-8")
        probe(root, bk, label)
    # 正常多档案：/api/merge 不带凭证 409
    root, bk, pb = setup("e")
    s = start(root)
    st = s.state()[1]
    code = s.req("POST", "/api/merge", {"recs": [rec("m")]})[0]
    stop(s)
    check("U8 正常的两份档案：/api/merge 不带凭证 409（phone_merge.mjs 不能悄悄并进某一份）", st["profile"] is None and code == 409)


# ---------------- 回滚：旧代码在离线副本上只开根目录那一份，不动索引和别的档案 ----------------
def rollback(check, start, stop, fake, fitems):
    EA, PA, ua, EB, PB, ub, _, _, _ = users(fake, "rb")
    base = tmpdir("prof-rb-")
    root = base / "root"
    root.mkdir()
    (root / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
    s = start(root)
    ta = s.tok()
    s.login(EA, PA, ta)
    s.answer("RB-A", ta)
    s.now(ta)
    pb = s.new("B", ta)[1]["id"]
    tb = s.open(pb, ta)[1]["open"]
    s.login(EB, PB, tb)
    s.answer("RB-B", tb)
    s.now(tb)
    stop(s)
    copy = base / "offline"
    shutil.copytree(root, copy)
    before = tree(copy, skip=["sync.json"])
    old_dir = old_server_dir(base)
    o = start(copy, env=OLD_ENV, script=old_dir / "server.py")
    ost = o.state()[1]
    stop(o)
    after_old = tree(copy, skip=["sync.json"])
    check("回滚：旧代码在离线副本上只打开根目录那一份（A 的记录），profiles.json 和 p-B 的每个文件、根目录的记录都没被改",
          [r["item"] for r in ost["log"]] == ["RB-A"] and before == after_old)
    s = start(copy)
    st = s.state()[1]
    tb2 = s.open(pb)[1]["open"]
    stb = s.state(tb2)[1]
    stop(s)
    check("回滚后再用新代码：索引照旧认得两份档案，B 的记录原样在", st["profile"] is None and len(st["profiles"]) == 2
          and [r["item"] for r in stb["log"]] == ["RB-B"])


# ---------------- 退出同步、关闭档案 ----------------
def logout_close(check, start, stop, fake, fitems):
    EA, PA, ua, EB, PB, ub, _, _, _ = users(fake, "lo")
    base = tmpdir("prof-lo-")
    root = base / "root"
    root.mkdir()
    (root / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
    s = start(root)
    t = s.tok()
    s.login(EA, PA, t)
    s.answer("LO-1", t)
    s.now(t)
    cfg0 = json.loads((root / "sync.json").read_text(encoding="utf-8"))
    code, res = s.req("POST", "/api/sync/logout", {}, t)
    cfg1 = json.loads((root / "sync.json").read_text(encoding="utf-8"))
    check("退出同步：只删续期令牌；user、authUrl、email、游标都留着，状态是没登录，记录不动",
          code == 200 and res["ok"] and "refresh" not in cfg1 and cfg1["user"] == cfg0["user"] == ua and cfg1["authUrl"] == cfg0["authUrl"]
          and cfg1["cursor"] == cfg0["cursor"] and cfg1["email"] == EA and res["sync"]["login"] is False and items_of(root) == ["LO-1"])
    n = fake.count(prefix="/rest/")
    s.answer("LO-2", t)
    time.sleep(1.5)
    code, res_b = s.login(EB, PB, t)
    cfg2 = json.loads((root / "sync.json").read_text(encoding="utf-8"))
    check("退出以后：存题不再推（假后端没收到数据请求）；换 B 登录被拒（原绑定没丢）",
          fake.count(prefix="/rest/") == n and res_b["ok"] is False and cfg2["user"] == ua and "refresh" not in cfg2)
    code, res_a = s.login(EA, PA, t)
    s.now(t)
    cfg3 = json.loads((root / "sync.json").read_text(encoding="utf-8"))
    check("退出以后原帐号 A 重新登录照常，游标没归零，退出期间答的那条也推上去",
          res_a["ok"] and cfg3["cursor"]["bound"] == cfg0["cursor"]["bound"] and fitems("sync_reviews", ua).count("LO-2") == 1 and "LO-1" in fitems("sync_reviews", ua))
    # 访客（从没登录过）退出：什么都不写，之后照样能登录
    pg = s.new("访客", t)[1]["id"]
    tg = s.open(pg, t)[1]["open"]
    sj = sha(root / f"p-{pg}" / "sync.json")
    code, res = s.req("POST", "/api/sync/logout", {}, tg)
    check("访客档案按退出：sync.json 不变（不会变成归属不明）", code == 200 and res["ok"] and sha(root / f"p-{pg}" / "sync.json") == sj and Profiles_kind(root / f"p-{pg}") == "none")
    # 关闭档案
    code, res = s.req("POST", "/api/profile/close", {}, tg)
    st = s.state()[1]
    w = s.answer("after-close", tg)
    w2 = s.answer("after-close-2")
    idx = json.loads((root / "profiles.json").read_text(encoding="utf-8"))
    check("关闭档案：回到选择页（state 的 profile 为空、log 为空），凭旧凭证、不带凭证的写入都 409；索引 active 为空、记下 closedAt",
          code == 200 and st["profile"] is None and st["log"] == [] and (w, w2) == (409, 409) and idx["active"] is None and idx["profiles"][pg]["closedAt"] > 0)
    code, res = s.open(pg)
    code2, res2 = s.open(pg, "bogus.token")
    check("关闭以后再打开不用凭证；已经打开着时带假凭证切换回 409", code == 200 and res["open"] != tg and code2 == 409)
    stop(s)


# ---------------- 协调追加：首次绑定身份写不进 sync.json 时不靠内存同步 ----------------
def persist_identity(check, start, stop, fake, fitems):
    EA, PA, ua, EB, PB, ub, EC, PC, uc = users(fake, "pi")
    base = tmpdir("prof-pi-")
    root = base / "root"
    root.mkdir()
    sj = root / "sync.json"
    sj.write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
    s = start(root)
    t = s.tok()
    s.answer("PI-1", t)
    before = sha(sj)
    issued0 = len(fake.issued)
    os.chmod(sj, stat.S_IREAD)
    try:
        code, res = s.login(EA, PA, t, choice="adopt")
        time.sleep(1.0)
        st = s.req("GET", "/api/sync")[1]
    finally:
        os.chmod(sj, stat.S_IREAD | stat.S_IWRITE)
    check(f"首次绑定写不进 sync.json：登录不收（{res.get('error')}），状态是没登录，没有推任何一条，sync.json 一个字节不变",
          code == 200 and res["ok"] is False and res.get("kind") == "identity" and st["login"] is False
          and fitems("sync_reviews", ua).count("PI-1") == 0 and sha(sj) == before and len(fake.issued) > issued0
          and not any(tok in sj.read_text(encoding="utf-8") for tok in fake.issued[issued0:]))
    s.answer("PI-2", t)
    s.now(t)
    out = stop(s)
    s = start(root)
    t = s.tok()
    n0 = fake.count()
    code, res = s.login(EB, PB, t)
    check("首次绑定没收下、重启以后：档案还是访客，B 不带 choice 登录回 409 need=choice、0 个请求，A 名下没有这份档案的任何一条",
          code == 409 and res.get("need") == "choice" and fake.count() == n0 and Profiles_kind(root) == "none"
          and not ({"PI-1", "PI-2"} & set(fitems("sync_reviews", ua))) and PA not in out)
    stop(s)

    # 归属不明的旧会话认领（拿存着的续期令牌续）时写不进：同样不收，内存里不留新令牌
    d = tmpdir("prof-pi2-")
    with fake.lock:
        sess = fake.session_for(ua)
    cfg = {"url": fake.url, "key": fake.key, "refresh": sess["refresh_token"], "authUrl": fake.url}
    (d / "sync.json").write_text(json.dumps(cfg), encoding="utf-8")
    write_lines(d / "reviews.jsonl", [rec("PI-U-1")])
    raw0 = (d / "sync.json").read_bytes()
    sy = server.Sync(d, test_mode=True)
    sy.out = queue.Queue()
    real_save = sy.save

    def failing(c):
        sy.save_err = "测试：sync.json 写不进"
        return False
    sy.save = failing
    with sy.lock:
        sy.run(True)
    st = sy.status()
    check(f"归属不明的旧会话认领时写不进 sync.json：这一轮不推不拉，内存里不留访问令牌和新续期令牌（{st['error']}）",
          st["kind"] == "identity" and sy.access is None and sy.live is None and (d / "sync.json").read_bytes() == raw0
          and "PI-U-1" not in fitems("sync_reviews", ua))
    sy.save = real_save
    if sy.lockfh is not None:
        os.close(sy.lockfh)

    # 已经稳稳绑着同一个帐号的续期写不进：照旧先用内存里的（原有做法，不改）
    d = tmpdir("prof-pi3-")
    (d / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
    sy = server.Sync(d, test_mode=True)
    sy.out = queue.Queue()
    err = sy.login(EC, PC)
    write_lines(d / "reviews.jsonl", [rec("PI-K-1")])
    fake.expire_access()
    sy.access_until = 0
    real_save = sy.save
    state = {"n": 0}

    def fail_first_take(c):
        state["n"] += 1
        if state["n"] == 1:
            sy.save_err = "测试：sync.json 这一次写不进"
            return False
        return real_save(c)
    sy.save = fail_first_take
    with sy.lock:
        sy.run(True)
    st = sy.status()
    check("已经绑着同一个帐号的续期写不进：照旧先用内存里的新令牌，这一轮照推（原有的续期重试做法不变）",
          err is None and st["error"] is None and "PI-K-1" in fitems("sync_reviews", uc))
    sy.save = real_save
    if sy.lockfh is not None:
        os.close(sy.lockfh)


# ---------------- 路径、单元、写不进索引 ----------------
def paths_and_units(check, start, stop, fake, fitems):
    # real_progress_hit：真的进度文件夹里面的也拒
    base = tmpdir("prof-rp-")
    fake_repo = base / "repo"
    (fake_repo / "progress" / "p-0123456789abcdef").mkdir(parents=True)
    record = base / "rec.txt"
    other = base / "elsewhere-real"
    (other / "p-aaaaaaaaaaaaaaaa").mkdir(parents=True)
    record.write_text(str(other) + "\n", encoding="utf-8")
    check("real_progress_hit：真的进度文件夹本身、它里面的 p-*、它更深的子文件夹都拒；记录里记着的另一份真进度里面的也拒；旁边的不拒",
          server.real_progress_hit(fake_repo / "progress", fake_repo, record) is not None
          and server.real_progress_hit(fake_repo / "progress" / "p-0123456789abcdef", fake_repo, record) is not None
          and server.real_progress_hit(fake_repo / "progress" / "p-x" / "deeper", fake_repo, record) is not None
          and server.real_progress_hit(other / "p-aaaaaaaaaaaaaaaa", fake_repo, record) is not None
          and server.real_progress_hit(base / "progress-copy", fake_repo, record) is None
          and server.real_progress_hit(fake_repo / "progress2", fake_repo, record) is None)

    # 打开的编号：只认索引里的；文件夹换成联接（junction）不打开
    root = tmpdir("prof-path-") / "root"
    root.mkdir()
    s = start(root)
    t = s.tok()
    pb = s.new("B", t)[1]["id"]
    bad_ids = ["../x", "p-" + pb, pb.upper(), pb + "0", "0" * 16, "", None, 12, ["x"]]
    codes = [s.open(x, t)[0] for x in bad_ids]
    n_new = [s.new(n, t)[0] for n in ("", " 前后空格 ", "a" * 41, "带\x07控制字符", None, 5)]
    check(f"打开：不在索引里的编号、往外指的、大小写不对的都不认（{codes}）；新建：名字不对回 400（{n_new}）",
          all(c in (404, 400) for c in codes) and all(c == 400 for c in n_new) and s.state(t)[0] == 200)
    target = root.parent / "elsewhere"
    target.mkdir()
    (target / "reviews.jsonl").write_bytes(server.encode_line(rec("SECRET-elsewhere")))
    pdir = root / f"p-{pb}"
    shutil.rmtree(pdir)
    r = subprocess.run(["cmd", "/c", "mklink", "/J", str(pdir), str(target)], capture_output=True)
    made = r.returncode == 0 and pdir.exists()
    code, res = s.open(pb, t)
    still = s.state(t)
    if made:
        os.rmdir(pdir)   # 只拆联接本身，不碰它指着的文件夹
    check("档案文件夹被换成目录联接（指到别处）：不打开（409 gone），原来的档案照旧开着，别处的记录没交出去",
          made and code == 409 and res.get("gone") == pb and still[0] == 200 and "SECRET-elsewhere" not in json.dumps(still[1]))
    code, res = s.open(pb, t)
    check("档案文件夹不见了：不打开（409 gone），当前档案不变", code == 409 and res.get("gone") == pb and s.state(t)[0] == 200)
    # 索引写不进：新建、切换都不做，原来的凭证照旧能用
    pf = root / "profiles.json"
    idx_raw = pf.read_bytes()
    os.chmod(pf, stat.S_IREAD)
    try:
        c_new = s.new("C", t)[0]
        pdirs = sorted(x.name for x in root.iterdir() if x.name.startswith("p-"))
        c_close = s.req("POST", "/api/profile/close", {}, t)[0]
        c_write = s.answer("still-ok", t)
    finally:
        os.chmod(pf, stat.S_IREAD | stat.S_IWRITE)
    check("profiles.json 写不进：新建回 500 且不留半份档案文件夹，关闭回 500；索引不变，原来的凭证照旧能写",
          c_new == 500 and pdirs == [] and c_close == 500 and c_write == 200 and pf.read_bytes() == idx_raw)
    stop(s)

    # 第一次升级时索引写不进：照旧打开原来这一份（只在内存里），不许新建
    d = tmpdir("prof-vol-")
    p = server.Profiles(d)

    def boom(idx):
        raise PermissionError(13, "测试：写不进")
    p.save = boom
    p.load()
    check("第一次升级时 profiles.json 写不进：照旧打开原来这一份（单人离线照用），说明原因，不许新建档案",
          p.cur is not None and p.cur.slot.dir == d and p.volatile and "没写进去" in (p.note or "") and not (d / "profiles.json").exists()
          and _refused(lambda: p.new("x", None)) == 503)
    if p.cur.slot.sync.lockfh is not None:
        os.close(p.cur.slot.sync.lockfh)

    # Sync.close：kick、定时自查、读状态前的同步都不做；排着的那一轮清掉
    d = tmpdir("prof-close-")
    (d / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
    sy = server.Sync(d, test_mode=True)
    sy.out = queue.Queue()
    sy.close()
    ev = sy.kick(True)
    sy.before_state()
    sy.last_selfcheck = 0
    sy.selfcheck()
    check("Sync.close：kick 回 None、不起同步线程；读状态前的同步、定时自查都什么都不做", ev is None and sy.thread is None and sy.want is None and fake.count() >= 0)
    sy.reopen()
    ev = sy.kick(True)
    ev.wait(10)
    check("Sync.reopen：又能排一轮（没登录：这一轮跳过）", ev.is_set() and (sy.tried or {}).get("why") == "没登录")
    if sy.lockfh is not None:
        os.close(sy.lockfh)

    # 索引的解析：合法的几种、坏的几种
    good = {"v": 1, "active": None, "profiles": {"0123456789abcdef": {"name": "本机档案", "dir": ".", "legacy": True, "created": 1, "closedAt": 0},
                                                 "fedcba9876543210": {"name": "B", "dir": "p-fedcba9876543210", "created": 2, "closedAt": 0}}, "extra": {"keep": 1}}
    parse = lambda o: server.Profiles.parse(json.dumps(o).encode("utf-8"))[1]
    bads = [dict(good, v=True), dict(good, profiles={}), dict(good, active="0000000000000000"),
            {**good, "profiles": {**good["profiles"], "aaaaaaaaaaaaaaaa": {"name": "x", "dir": ".", "legacy": True}}},
            {**good, "profiles": {"0123456789abcdef": {"name": "x" * 41, "dir": ".", "legacy": True}}},
            {**good, "profiles": {"fedcba9876543210": {"name": "B", "dir": "p-fedcba9876543210", "closedAt": -1}}},
            {**good, "profiles": {"fedcba9876543210": {"name": "B", "dir": "C:\\x"}}}, [1, 2]]
    check("索引解析：合法的认（多出来的字段留着）；版本号是布尔、没有档案、active 不在、两份旧档案、名字太长、时间是负的、文件夹是绝对路径、最外层不是对象，都算坏了",
          parse(good) is None and all(parse(b) for b in bads) and server.Profiles.parse(b"\xff\xfe")[1] and server.Profiles.parse(b"[" * 100)[1])


def _refused(fn):
    try:
        fn()
    except server.ProfileRefused as e:
        return e.code
    return None


# ---------------- 并发归属（CYR-95 补测：同进程并发登录、迟到续期、空访客并发写入、锁顺序） ----------------
def _bound_ids(root: Path, url: str, uid: str) -> list:
    idx = json.loads((root / "profiles.json").read_text(encoding="utf-8"))
    out = []
    want = url.rstrip("/")
    for pid, meta in idx["profiles"].items():
        d = root if meta.get("legacy") is True else root / f"p-{pid}"
        cfg, _ = server.Profiles.sync_cfg(d)
        if cfg and server.Sync.bound_of(cfg) == ("known", want, uid):
            out.append(pid)
    return out


def _close_slots(profs):
    for slot in profs.slots.values():
        if slot.sync and slot.sync.lockfh is not None:
            try:
                os.close(slot.sync.lockfh)
            except OSError:
                pass
            slot.sync.lockfh = None


def concurrent_ownership(check, start, stop, fake, fitems):
    # ---- 1a. 同一已打开档案近同时发出两个 choice=new，目标同一项目与稳定账号（真实子进程 + 假后端屏障） ----
    EA, PA, ua, EB, PB, ub, EC, PC, uc = users(fake, "race1")
    fake.insert("sync_reviews", ua, [rec("CLOUD-R1A-1")])
    root = tmpdir("prof-r1a-") / "root"
    root.mkdir()
    (root / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
    s = start(root)
    tok = s.tok()
    bar = threading.Barrier(2, timeout=10)
    bar_hit = [0]
    bar_lock = threading.Lock()

    def hook_1a(grant, body):
        if grant == "password" and body.get("email") == EA:
            with bar_lock:
                bar_hit[0] += 1
            bar.wait()

    fake.on_token = hook_1a
    res = [None, None]

    def req_new(i, name):
        res[i] = s.login(EA, PA, tok, choice="new", name=name)

    t1 = threading.Thread(target=req_new, args=(0, "并发A1"))
    t2 = threading.Thread(target=req_new, args=(1, "并发A2"))
    t1.start()
    t2.start()
    t1.join(20)
    t2.join(20)
    fake.on_token = None
    oks = [r for r in res if r and r[0] == 200 and r[1].get("ok") is True]
    fails = [r for r in res if r and r[0] == 200 and r[1].get("ok") is False]
    winner = oks[0][1]["created"] if len(oks) == 1 else None
    loser = fails[0][1]["created"] if len(fails) == 1 else None
    loser_dir = root / f"p-{loser}" if loser else None
    loser_cfg = json.loads((loser_dir / "sync.json").read_text(encoding="utf-8")) if loser_dir and (loser_dir / "sync.json").exists() else {}
    # 即使手动打开落败那份档案再点「现在同步」，也不能拿到会话或拉到云端数据
    if winner and loser:
        win_tok = oks[0][1]["open"]
        s.now(win_tok)
        lose_tok = s.open(loser, win_tok)[1]["open"]
        lose_now = s.now(lose_tok)
        lose_state = s.state(lose_tok)[1]
    else:
        lose_now, lose_state = {}, {}
    bound_before = _bound_ids(root, fake.url, ua)
    stop(s)
    # 重启后结果不变：仍只有赢家绑着 ua，落败方仍是空访客
    s = start(root)
    st_re = s.state()[1]
    by_id = {p["id"]: p for p in st_re.get("profiles", [])}
    bound_after = _bound_ids(root, fake.url, ua)
    stop(s)
    check("并发 1a（HTTP + 假后端屏障）：同一已打开档案同时发两个 choice=new 登录同一账号：只有一份接受，另一份按约定回 elsewhere/identity、无会话无同步数据，重启不变",
          bar_hit[0] == 2 and len(oks) == 1 and len(fails) == 1 and oks[0][1].get("switched") is True
          and fails[0][1].get("switched") is False and fails[0][1].get("kind") == "identity" and fails[0][1].get("elsewhere") == winner
          and fails[0][1].get("sync", {}).get("login") is False and loser_cfg == {"url": fake.url, "key": fake.key}
          and not (loser_dir / "reviews.jsonl").exists() and not (loser_dir / "flags.jsonl").exists()
          and lose_now.get("error") is None and lose_state.get("log") == [] and lose_state.get("sync", {}).get("login") is False
          and bound_before == [winner] and bound_after == [winner]
          and by_id.get(winner, {}).get("kind") == "known" and by_id.get(loser, {}).get("kind") == "none")

    # ---- 1a-原子段验证（进程内同步点）：检查 elsewhere 与首次落盘之间不被另一份档案插队 ----
    root = tmpdir("prof-r1a-atom-") / "root"
    root.mkdir()
    (root / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
    profs = server.Profiles(root, test_mode=True).load()
    sess = profs.cur
    hdr = sess.open_value
    in_save = threading.Event()
    go_save = threading.Event()
    second_entered_elsewhere = threading.Event()
    save_hooked = [False]
    real_save = server.Sync.save
    real_elsewhere = profs.elsewhere
    auth_bar = threading.Barrier(2, timeout=10)

    def hook_atom_auth(grant, body):
        if grant == "password" and body.get("email") == EB:
            auth_bar.wait()

    def wrapped_save(self, cfg):
        if not save_hooked[0] and cfg.get("user") == ub:
            save_hooked[0] = True
            in_save.set()
            go_save.wait(10)
        return real_save(self, cfg)

    def wrapped_elsewhere(me, url, user):
        if in_save.is_set() and not go_save.is_set():
            second_entered_elsewhere.set()
        return real_elsewhere(me, url, user)

    fake.on_token = hook_atom_auth
    server.Sync.save = wrapped_save
    profs.elsewhere = wrapped_elsewhere
    res_atom = [None, None]
    try:
        t1 = threading.Thread(target=lambda: res_atom.__setitem__(0, profs.login_new(sess, hdr, "原子1", EB, PB)))
        t2 = threading.Thread(target=lambda: res_atom.__setitem__(1, profs.login_new(sess, hdr, "原子2", EB, PB)))
        t1.start()
        t2.start()
        saw_in_save = in_save.wait(10)
        time.sleep(0.15)   # 给另一条线程充分时间撞上 PROFILE_LOCK：它不得在落盘完成前进入 elsewhere
        raced_inside = second_entered_elsewhere.is_set()
        go_save.set()
        t1.join(15)
        t2.join(15)
    finally:
        fake.on_token = None
        server.Sync.save = real_save
        profs.elsewhere = real_elsewhere
    a_ok = [r for r in res_atom if r and r[1].get("ok") is True]
    a_no = [r for r in res_atom if r and r[1].get("ok") is False]
    loser_slot = profs.slots.get(a_no[0][1]["created"]) if len(a_no) == 1 else None
    bound_atom = _bound_ids(root, fake.url, ub)
    _close_slots(profs)
    check("并发 1a 原子段：一方在首次归属落盘期间，另一方不能进入 elsewhere；落盘后另一方立即被 elsewhere/identity 拒收且内存不留令牌",
          saw_in_save and not raced_inside and len(a_ok) == 1 and len(a_no) == 1
          and a_no[0][1].get("kind") == "identity" and a_no[0][1].get("elsewhere") == a_ok[0][1]["created"]
          and loser_slot is not None and loser_slot.sync.access is None and loser_slot.sync.live is None
          and bound_atom == [a_ok[0][1]["created"]])

    # ---- 1b. 另一份归属不明档案的迟到续期（adopt_late）与 choice=new 竞争同一账号（双向验证 + HTTP 屏障） ----
    EL1, PL1, ul1, EL2, PL2, ul2, EL3, PL3, ul3 = users(fake, "race1b")
    # 方向一：旧档案 A 的迟到续期先落盘 → choice=new 的 B 被拒收并给 elsewhere=A
    with fake.lock:
        s_init = fake.session_for(ul1)
        s_late = fake.session_for(ul1)
    root = tmpdir("prof-r1b-awin-") / "root"
    root.mkdir()
    write_lines(root / "reviews.jsonl", [rec("LEG-A1")])
    (root / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key, "refresh": s_init["refresh_token"], "authUrl": fake.url}), encoding="utf-8")
    profs = server.Profiles(root, test_mode=True).load()
    sess = profs.cur
    pa, hdr = sess.pid, sess.open_value
    syA = sess.slot.sync
    syA.out = queue.Queue()
    dead = threading.Thread(target=lambda: None)
    dead.start()
    dead.join()
    syA.late = {"t": dead, "box": {"r": (200, json.dumps(s_late).encode("utf-8"), {})}, "url": fake.url, "old": s_init["refresh_token"]}
    a_in_save = threading.Event()
    b_past_auth = threading.Event()
    real_sy_save = syA.save

    def hold_a_save(cfg):
        a_in_save.set()
        b_past_auth.wait(10)
        return real_sy_save(cfg)

    def hook_b1(grant, body):
        if grant == "password" and body.get("email") == EL1:
            a_in_save.wait(10)
            b_past_auth.set()

    syA.save = hold_a_save
    fake.on_token = hook_b1
    res_b1 = [None]
    try:
        def run_a1():
            with syA.lock:
                syA.run(True)

        t1 = threading.Thread(target=run_a1)
        t2 = threading.Thread(target=lambda: res_b1.__setitem__(0, profs.login_new(sess, hdr, "B1", EL1, PL1)))
        t1.start()
        t2.start()
        t1.join(15)
        t2.join(15)
    finally:
        fake.on_token = None
        syA.save = real_sy_save
    pb1 = res_b1[0][1]["created"]
    slot_b1 = profs.slots[pb1]
    bound_1b1 = _bound_ids(root, fake.url, ul1)
    _close_slots(profs)
    s = start(root)
    st_1b1 = s.state()[1]
    stop(s)
    check("并发 1b（方向一）：旧档案 A 迟到续期先落盘，并发的 choice=new 档案 B 被 elsewhere=A/identity 拒收、无会话无同步数据，重启后仍只有 A 绑定",
          res_b1[0][1].get("ok") is False and res_b1[0][1].get("kind") == "identity" and res_b1[0][1].get("elsewhere") == pa
          and res_b1[0][1].get("switched") is False and slot_b1.sync.access is None and slot_b1.sync.live is None
          and not (root / f"p-{pb1}" / "reviews.jsonl").exists() and bound_1b1 == [pa]
          and "LEG-A1" in fitems("sync_reviews", ul1)
          and {p["id"]: p["kind"] for p in st_1b1["profiles"]} == {pa: "known", pb1: "none"})

    # 方向二：choice=new 的 B 先落盘 → 旧档案 A 的迟到续期被拒收（identity），不推不拉、sync.json 不变，重启不变
    fake.insert("sync_reviews", ul2, [rec("CLOUD-L2")])
    with fake.lock:
        s_init2 = fake.session_for(ul2)
        s_late2 = fake.session_for(ul2)
    root = tmpdir("prof-r1b-bwin-") / "root"
    root.mkdir()
    write_lines(root / "reviews.jsonl", [rec("LEG-A2-LOCAL")])
    cfg_a2_raw = json.dumps({"url": fake.url, "key": fake.key, "refresh": s_init2["refresh_token"], "authUrl": fake.url})
    (root / "sync.json").write_text(cfg_a2_raw, encoding="utf-8")
    profs = server.Profiles(root, test_mode=True).load()
    sess = profs.cur
    pa2, hdr2 = sess.pid, sess.open_value
    syA2 = sess.slot.sync
    syA2.out = queue.Queue()
    dead2 = threading.Thread(target=lambda: None)
    dead2.start()
    dead2.join()
    syA2.late = {"t": dead2, "box": {"r": (200, json.dumps(s_late2).encode("utf-8"), {})}, "url": fake.url, "old": s_init2["refresh_token"]}
    b_in_save = threading.Event()
    a_ready = threading.Event()
    real_global_save = server.Sync.save

    def hold_b_save(self, cfg):
        if self is not syA2 and cfg.get("user") == ul2:
            b_in_save.set()
            a_ready.wait(10)
        return real_global_save(self, cfg)

    server.Sync.save = hold_b_save
    res_b2 = [None]
    try:
        def run_a2():
            b_in_save.wait(10)
            a_ready.set()
            with syA2.lock:
                syA2.run(True)

        t1 = threading.Thread(target=lambda: res_b2.__setitem__(0, profs.login_new(sess, hdr2, "B2", EL2, PL2)))
        t2 = threading.Thread(target=run_a2)
        t1.start()
        t2.start()
        t1.join(15)
        t2.join(15)
    finally:
        server.Sync.save = real_global_save
    pb2 = res_b2[0][1]["created"]
    st_a2 = syA2.status()
    a2_unchanged = (root / "sync.json").read_text(encoding="utf-8") == cfg_a2_raw
    a2_no_sess = syA2.access is None and syA2.live is None
    bound_1b2 = _bound_ids(root, fake.url, ul2)
    _close_slots(profs)
    # 重启并打开 A 点「现在同步」，依然被拒、不推不拉
    s = start(root)
    ta2_re = s.open(pa2)[1]["open"]
    now_a2_re = s.now(ta2_re)
    st_1b2_re = s.state(ta2_re)[1]
    bound_1b2_re = _bound_ids(root, fake.url, ul2)
    stop(s)
    check("并发 1b（方向二）：choice=new 档案 B 先落盘，旧档案 A 迟到续期按 identity 拒收、无会话、sync.json 不变、不推本地记录也不拉云端数据，重启仍拒收",
          res_b2[0][1].get("ok") is True and res_b2[0][1].get("switched") is True
          and st_a2.get("kind") == "identity" and "另一份档案" in (st_a2.get("error") or "")
          and a2_unchanged and a2_no_sess and "LEG-A2-LOCAL" not in fitems("sync_reviews", ul2)
          and "CLOUD-L2" not in items_of(root) and bound_1b2 == [pb2] and bound_1b2_re == [pb2]
          and now_a2_re.get("sync", {}).get("kind") == "identity" and st_1b2_re["profile"]["kind"] == "unknown"
          and "LEG-A2-LOCAL" not in fitems("sync_reviews", ul2) and "CLOUD-L2" not in items_of(root))

    # 方向三（真实 HTTP 子进程 + 假后端屏障）：旧档案 A 在途续期（启动同步）与 choice=new 近同时到达
    with fake.lock:
        s_init3 = fake.session_for(ul3)
    root = tmpdir("prof-r1b-http-") / "root"
    root.mkdir()
    write_lines(root / "reviews.jsonl", [rec("LEG-A3-HTTP")])
    (root / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key, "refresh": s_init3["refresh_token"], "authUrl": fake.url}), encoding="utf-8")
    # 设一个屏障，让启动后的第一次同步（refresh_token）与 choice=new（password）在假后端精确汇合
    bar3 = threading.Barrier(2, timeout=10)
    hit3 = [0]

    def hook_1b_http(grant, body):
        if (grant == "refresh_token" and body.get("refresh_token") == s_init3["refresh_token"]) or (grant == "password" and body.get("email") == EL3):
            with bar_lock:
                hit3[0] += 1
            bar3.wait()

    fake.on_token = hook_1b_http
    s = start(root)
    pa3 = s.req("GET", "/api/profiles")[1]["current"]   # 不走 /api/state，避免在 before_state 里空等 5 秒
    out_new = [None]
    t2 = threading.Thread(target=lambda: out_new.__setitem__(0, s.login(EL3, PL3, None, choice="new", name="B3")))
    t2.start()
    t2.join(20)
    fake.on_token = None
    # 等旧档案那一轮同步收尾
    wait_until(lambda: len(_bound_ids(root, fake.url, ul3)) >= 1, 5)
    time.sleep(0.3)
    pb3 = out_new[0][1]["created"]
    bound_1b3 = _bound_ids(root, fake.url, ul3)
    stop(s)
    # 重启后核对归属不变
    s = start(root)
    bound_1b3_re = _bound_ids(root, fake.url, ul3)
    stop(s)
    if bound_1b3 == [pa3]:
        other_ok = (out_new[0][1].get("ok") is False and out_new[0][1].get("kind") == "identity"
                    and out_new[0][1].get("elsewhere") == pa3 and Profiles_kind(root / f"p-{pb3}") == "none")
    elif bound_1b3 == [pb3]:
        other_ok = (out_new[0][1].get("ok") is True and Profiles_kind(root) == "unknown"
                    and "LEG-A3-HTTP" not in fitems("sync_reviews", ul3))
    else:
        other_ok = False
    check("并发 1b（真实 HTTP + 假后端屏障）：旧档案在途续期与 choice=new 同刻到达同一账号：最多一份接受，另一份按 identity/elsewhere 拒收，重启不变",
          hit3[0] == 2 and len(bound_1b3) == 1 and bound_1b3_re == bound_1b3 and other_ok)

    # ---- 1c. 不同账号不误伤 & 绝不在持有全局锁时等待网络 ----
    ED1, PD1, ud1, ED2, PD2, ud2, _, _, _ = users(fake, "race1c")
    root = tmpdir("prof-r1c-") / "root"
    root.mkdir()
    (root / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
    s = start(root)
    tok = s.tok()
    d1_entered = threading.Event()
    d1_release = threading.Event()

    def hook_1c(grant, body):
        if grant == "password" and body.get("email") == ED1:
            d1_entered.set()
            d1_release.wait(15)

    fake.on_token = hook_1c
    res_d1 = [None]
    t_d1 = threading.Thread(target=lambda: res_d1.__setitem__(0, s.login(ED1, PD1, tok, choice="new", name="D1")))
    t_d1.start()
    entered = d1_entered.wait(10)
    # 当 D1 卡在假后端网络上时：读档案、存作答、另一账号 D2 的 choice=new 都必须立刻完成（证明没拿着全局锁等网络）
    c_prof = s.req("GET", "/api/profiles", timeout=5)[0]
    c_ans = s.answer("D0-WHILE-NET", tok)
    c_d2, b_d2 = s.login(ED2, PD2, tok, choice="new", name="D2")
    d2_done_while_d1_waiting = t_d1.is_alive() and c_d2 == 200 and b_d2.get("ok") is True and b_d2.get("switched") is True
    d1_release.set()
    t_d1.join(15)
    fake.on_token = None
    c_d1, b_d1 = res_d1[0]
    pd1, pd2 = b_d1.get("created"), b_d2.get("created")
    stop(s)
    check("并发 1c：等待网络时不持全局锁，不同账号互不误伤（D1 等假后端时读接口、存题、D2 登录并切换都立刻完成；放行后 D1 也绑成且 switched=false）",
          entered and c_prof == 200 and c_ans == 200 and d2_done_while_d1_waiting
          and c_d1 == 200 and b_d1.get("ok") is True and b_d1.get("switched") is False
          and _bound_ids(root, fake.url, ud1) == [pd1] and _bound_ids(root, fake.url, ud2) == [pd2])

    # ---- 2a / 2b. 空访客无 choice 发起登录，等待假后端期间另一标签页追加作答或标记 ----
    EG1, PG1, ug1, EG2, PG2, ug2, EG3, PG3, ug3 = users(fake, "race2")
    for label, kind, email, pw, uid, item in (
        ("作答", "review", EG1, PG1, ug1, "R2-OFFLINE-REV"),
        ("标记", "flag", EG2, PG2, ug2, "R2-OFFLINE-FLG"),
    ):
        root = tmpdir(f"prof-r2-{kind}-") / "root"
        root.mkdir()
        (root / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
        sj0 = sha(root / "sync.json")
        s = start(root)
        tok = s.tok()
        entered = threading.Event()
        release = threading.Event()

        def hook_2(grant, body, target=email, ev_in=entered, ev_go=release):
            if grant == "password" and body.get("email") == target:
                ev_in.set()
                ev_go.wait(15)

        fake.on_token = hook_2
        lres = [None]
        t = threading.Thread(target=lambda: lres.__setitem__(0, s.login(email, pw, tok)))
        t.start()
        saw = entered.wait(10)
        wcode = s.answer(item, tok) if kind == "review" else s.flag(item, tok)
        release.set()
        t.join(15)
        fake.on_token = None
        time.sleep(0.3)   # 给后台 kick 留出执行时间，确认它不会推上去
        table = "sync_reviews" if kind == "review" else "sync_flags"
        fname = "reviews.jsonl" if kind == "review" else "flags.jsonl"
        lcode, lbody = lres[0]
        pushed = fitems(table, uid)
        local_items = items_of(root, fname)
        stop(s)
        # 重启后仍是访客，本机离线记录还在，云端仍为 0
        s = start(root)
        st_re = s.state()[1]
        stop(s)
        state_items = [r["item"] for r in st_re["log" if kind == "review" else "flags"]]
        check(f"并发 2（{label}）：空访客无 choice 登录等待后端期间另一页追加{label}：落盘前原子复检退回 409 need=choice，不自动合并/推送，本机离线记录不丢，重启仍是访客",
              saw and wcode == 200 and lcode == 409 and lbody.get("ok") is False and lbody.get("need") == "choice"
              and lbody.get("kind") == "choice" and lbody.get("sync", {}).get("login") is False
              and pushed == [] and local_items == [item] and sha(root / "sync.json") == sj0
              and Profiles_kind(root) == "none" and st_re["profile"]["kind"] == "none" and state_items == [item]
              and fitems(table, uid) == [])

    # ---- 2c / 2d. 对照：明确带 choice=adopt 与已绑定同一人（退出后重登）等待后端期间追加作答都照常 ----
    # 2c: choice=adopt
    root = tmpdir("prof-r2-adopt-") / "root"
    root.mkdir()
    (root / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
    s = start(root)
    tok = s.tok()
    entered, release = threading.Event(), threading.Event()

    def hook_2c(grant, body):
        if grant == "password" and body.get("email") == EG3:
            entered.set()
            release.wait(15)

    fake.on_token = hook_2c
    lres = [None]
    t = threading.Thread(target=lambda: lres.__setitem__(0, s.login(EG3, PG3, tok, choice="adopt")))
    t.start()
    entered.wait(10)
    w1 = s.answer("R2-ADOPT-REV", tok)
    w2 = s.flag("R2-ADOPT-FLG", tok)
    release.set()
    t.join(15)
    fake.on_token = None
    s.now(tok)
    stop(s)
    check("并发 2（对照 adopt）：空访客带 choice=adopt 登录等待后端期间追加作答和标记：照常绑定并推上去",
          w1 == 200 and w2 == 200 and lres[0][0] == 200 and lres[0][1].get("ok") is True
          and "R2-ADOPT-REV" in fitems("sync_reviews", ug3) and "R2-ADOPT-FLG" in fitems("sync_flags", ug3))

    # 2d: 已绑定同一人（退出后无 choice 重登）
    EK, PK, uk, _, _, _, _, _, _ = users(fake, "race2k")
    root = tmpdir("prof-r2-known-") / "root"
    root.mkdir()
    (root / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
    s = start(root)
    tok = s.tok()
    s.login(EK, PK, tok)
    s.req("POST", "/api/sync/logout", {}, tok)
    entered, release = threading.Event(), threading.Event()

    def hook_2d(grant, body):
        if grant == "password" and body.get("email") == EK:
            entered.set()
            release.wait(15)

    fake.on_token = hook_2d
    lres = [None]
    t = threading.Thread(target=lambda: lres.__setitem__(0, s.login(EK, PK, tok)))
    t.start()
    entered.wait(10)
    wk = s.answer("R2-KNOWN-REV", tok)
    release.set()
    t.join(15)
    fake.on_token = None
    s.now(tok)
    stop(s)
    check("并发 2（对照已绑定同一人）：退出后无 choice 重登等待后端期间追加作答：照常登录并推上去，不误报 409",
          wk == 200 and lres[0][0] == 200 and lres[0][1].get("ok") is True and "R2-KNOWN-REV" in fitems("sync_reviews", uk))

    # ---- 锁顺序压测：并发登录/落盘 + 追加作答/标记 + 档案列表/切换，不得死锁 ----
    ES1, PS1, us1, ES2, PS2, us2, _, _, _ = users(fake, "racelock")
    root = tmpdir("prof-lock-") / "root"
    root.mkdir()
    (root / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
    profs = server.Profiles(root, test_mode=True).load()
    errs = []

    def writer():
        try:
            for i in range(15):
                server.append_review(root, rec(f"LOCK-R-{i}"))
                server.append_flag(root, {"t": tick(), "d": TODAY, "item": f"LOCK-F-{i}", "kind": "unclear", "ans": "x"})
                profs.listing()
        except Exception as e:
            errs.append(e)

    def switcher():
        try:
            for _ in range(15):
                profs.listing()
                with server.PROFILE_LOCK:
                    cur = profs.cur
                if cur:
                    try:
                        profs.open(cur.pid, cur.open_value)
                    except server.ProfileRefused:
                        pass
        except Exception as e:
            errs.append(e)

    def binder():
        try:
            for email, pw, tag in ((ES1, PS1, "S1"), (ES1, PS1, "S1-dup"), (ES2, PS2, "S2")):
                try:
                    with server.PROFILE_LOCK:
                        c = profs.cur
                    if c:
                        profs.login_new(c, c.open_value, tag, email, pw)
                except server.ProfileRefused:
                    pass
        except Exception as e:
            errs.append(e)

    ts = [threading.Thread(target=fn) for fn in (writer, switcher, binder, binder)]
    for t in ts:
        t.start()
    for t in ts:
        t.join(15)
    all_done = all(not t.is_alive() for t in ts)
    b_s1 = _bound_ids(root, fake.url, us1)
    b_s2 = _bound_ids(root, fake.url, us2)
    _close_slots(profs)
    check("锁顺序压测：并发写记录、切换档案、多路 choice=new 同时跑，无死锁无异常，每个账号最多绑在一份档案上",
          all_done and not errs and len(b_s1) <= 1 and len(b_s2) <= 1)


# ---------------- 归属检查遇 I/O 或解析错误（CYR-95 追加验证） ----------------
def _no_secret_leak(text: str, *secrets) -> bool:
    for s in secrets:
        if s and str(s) in text:
            return False
    return True


def elsewhere_io_errors(check, start, stop, fake, fitems):
    # ---- 1. 首次登录（直接登录 & choice=new）遇已有绑定档案 sync.json 临时 PermissionError 及恢复 ----
    EA, PA, ua, EB, PB, ub, EC, PC, uc = users(fake, "io1")
    root = tmpdir("prof-io-login-") / "root"
    root.mkdir()
    (root / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
    profs = server.Profiles(root, test_mode=True).load()
    sa = profs.cur
    pa, ta = sa.pid, sa.open_value
    sa.slot.sync.out = queue.Queue()
    assert sa.slot.sync.login(EA, PA) is None
    server.append_review(root, rec("IO-A-1"))
    with sa.slot.sync.lock:
        sa.slot.sync.run(True)
    a_sync_path = (root / "sync.json").resolve()
    a_sync_raw0 = a_sync_path.read_bytes()
    a_access0 = sa.slot.sync.access
    a_cfg0 = json.loads(a_sync_raw0.decode("utf-8"))

    pb = profs.new("B", ta)
    sb = profs.open(pb, ta)
    sb.slot.sync.out = queue.Queue()
    b_sync_path = (root / f"p-{pb}" / "sync.json").resolve()
    b_sync_raw0 = b_sync_path.read_bytes()

    real_read_bytes = Path.read_bytes
    io_hits = [0]

    def fail_a_read(self):
        if self.resolve() == a_sync_path:
            io_hits[0] += 1
            raise PermissionError(13, "模拟临时占用：PermissionError")
        return real_read_bytes(self)

    n_rest0 = fake.count(prefix="/rest/")
    info_a, info_b = {}, {}
    Path.read_bytes = fail_a_read
    try:
        err_a_on_b = sb.slot.sync.login(EA, PA, info_a)
        err_b_on_b = sb.slot.sync.login(EB, PB, info_b)
        code_new_a, res_new_a = profs.login_new(sb, sb.open_value, "新档案A", EA, PA)
    finally:
        Path.read_bytes = real_read_bytes

    new_a_id = res_new_a.get("created")
    new_a_slot = profs.slots.get(new_a_id) if new_a_id else None
    dump_fail = json.dumps({"err_a": err_a_on_b, "info_a": info_a, "err_b": err_b_on_b, "info_b": info_b, "res_new": res_new_a}, ensure_ascii=False)
    no_leak = _no_secret_leak(dump_fail, fake.url, fake.key, EA, PA, EB, PB, a_cfg0.get("refresh"), a_access0)
    check("I/O 错误 1（首次登录）：A/sync.json 临时 PermissionError 时，B 登录 A、B 登录独立账号 B、choice=new 登录 A 均保守拒收（kind=identity 无 elsewhere），提示可操作，不泄露地址/凭证/邮箱，原文件与会话不变，无推拉",
          io_hits[0] >= 18 and err_a_on_b is not None and info_a == {"kind": "identity"}
          and err_b_on_b is not None and info_b == {"kind": "identity"}
          and code_new_a == 200 and res_new_a.get("ok") is False and res_new_a.get("kind") == "identity"
          and "elsewhere" not in res_new_a and res_new_a.get("switched") is False
          and ("重试" in err_a_on_b or "检查" in err_a_on_b) and no_leak
          and a_sync_path.read_bytes() == a_sync_raw0 and sa.slot.sync.access == a_access0
          and b_sync_path.read_bytes() == b_sync_raw0 and sb.slot.sync.access is None and sb.slot.sync.live is None
          and new_a_slot is not None and new_a_slot.sync.access is None and new_a_slot.sync.live is None
          and Profiles_kind(root / f"p-{pb}") == "none" and Profiles_kind(root / f"p-{new_a_id}") == "none"
          and fake.count(prefix="/rest/") == n_rest0)

    # 恢复后：B 登录已绑定账号 A 应回 elsewhere=pa；B 登录独立账号 B 应正常成功并只同步 B 的数据
    info_a_rec, info_b_rec = {}, {}
    err_a_rec = sb.slot.sync.login(EA, PA, info_a_rec)
    err_b_rec = sb.slot.sync.login(EB, PB, info_b_rec)
    server.append_review(sb.slot.dir, rec("IO-B-1"))
    with sb.slot.sync.lock:
        sb.slot.sync.run(True)
    sa2 = profs.open(pa, sb.open_value)
    with sa2.slot.sync.lock:
        sa2.slot.sync.run(True)
    _close_slots(profs)
    check("I/O 错误 1（恢复后）：临时失败消除后，B 登录 A 准确回 elsewhere=A，B 登录独立账号 B 正常成功并各自同步互不串入",
          err_a_rec is not None and info_a_rec == {"kind": "identity", "elsewhere": pa}
          and err_b_rec is None and info_b_rec == {}
          and fitems("sync_reviews", ua) == ["IO-A-1"] and fitems("sync_reviews", ub) == ["IO-B-1"]
          and items_of(root) == ["IO-A-1"] and items_of(root / f"p-{pb}") == ["IO-B-1"])

    # ---- 2. HTTP 端到端：另一档案 sync.json 损坏/无法解析（截断 JSON、非对象 JSON、空文件）及恢复 ----
    EH1, PH1, uh1, EH2, PH2, uh2, _, _, _ = users(fake, "iohttp")
    root = tmpdir("prof-io-http-") / "root"
    root.mkdir()
    (root / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
    s = start(root)
    t1 = s.tok()
    p1 = s.state()[1]["profile"]["id"]
    s.login(EH1, PH1, t1)
    s.answer("IOH-A-1", t1)
    s.now(t1)
    p2 = s.new("B", t1)[1]["id"]
    t2 = s.open(p2, t1)[1]["open"]
    a_raw_good = (root / "sync.json").read_bytes()
    a_cfg_good = json.loads(a_raw_good.decode("utf-8"))
    b_sha0 = sha(root / f"p-{p2}" / "sync.json")
    n_rest_h0 = fake.count(prefix="/rest/")
    corrupt_ok = True
    for bad_bytes in (b'{"url":', b"[]", b""):
        (root / "sync.json").write_bytes(bad_bytes)
        c_la, r_la = s.login(EH1, PH1, t2)
        c_lb, r_lb = s.login(EH2, PH2, t2)
        c_ln, r_ln = s.login(EH2, PH2, t2, choice="new", name="坏文件对照")
        dump_h = json.dumps([r_la, r_lb, r_ln], ensure_ascii=False)
        if not (c_la == 200 and r_la.get("ok") is False and r_la.get("kind") == "identity" and "elsewhere" not in r_la
                and c_lb == 200 and r_lb.get("ok") is False and r_lb.get("kind") == "identity" and "elsewhere" not in r_lb
                and c_ln == 200 and r_ln.get("ok") is False and r_ln.get("kind") == "identity" and r_ln.get("switched") is False
                and sha(root / f"p-{p2}" / "sync.json") == b_sha0
                and _no_secret_leak(dump_h, fake.url, fake.key, EH1, PH1, EH2, PH2, a_cfg_good.get("refresh"))):
            corrupt_ok = False
            break
    rest_during_corrupt = fake.count(prefix="/rest/") - n_rest_h0
    # 恢复 A/sync.json
    (root / "sync.json").write_bytes(a_raw_good)
    c_rec_a, r_rec_a = s.login(EH1, PH1, t2)
    c_rec_b, r_rec_b = s.login(EH2, PH2, t2)
    s.answer("IOH-B-1", t2)
    s.now(t2)
    stop(s)
    check("I/O 错误 2（HTTP 端到端解析失败与恢复）：A/sync.json 为截断 JSON、非对象 []、0 字节时均保守拒收、无推拉无泄露；恢复后登录 A 回 elsewhere=A，登录独立账号 B 正常成功",
          corrupt_ok and rest_during_corrupt == 0
          and c_rec_a == 200 and r_rec_a.get("ok") is False and r_rec_a.get("kind") == "identity" and r_rec_a.get("elsewhere") == p1
          and c_rec_b == 200 and r_rec_b.get("ok") is True
          and fitems("sync_reviews", uh1) == ["IOH-A-1"] and fitems("sync_reviews", uh2) == ["IOH-B-1"])

    # ---- 3. 旧会话认领（迟到续期 adopt_late & 实时续期）遇另一档案临时不可读及恢复 ----
    EL1, PL1, ul1, EL2, PL2, ul2, EL3, PL3, ul3 = users(fake, "iolate")
    # 3a: 迟到续期与另一已绑定档案 D 同账号 -> 不可读期间保守拒收，恢复后准确按 elsewhere 拒收
    with fake.lock:
        s_init1 = fake.session_for(ul1)
        s_late1 = fake.session_for(ul1)
    root = tmpdir("prof-io-late1-") / "root"
    root.mkdir()
    write_lines(root / "reviews.jsonl", [rec("IOL-LEG-1")])
    leg_raw0 = json.dumps({"url": fake.url, "key": fake.key, "refresh": s_init1["refresh_token"], "authUrl": fake.url}).encode("utf-8")
    (root / "sync.json").write_bytes(leg_raw0)
    profs = server.Profiles(root, test_mode=True).load()
    s_leg = profs.cur
    s_leg.slot.sync.out = queue.Queue()
    pd = profs.new("D", s_leg.open_value)
    s_d = profs.open(pd, s_leg.open_value)
    s_d.slot.sync.out = queue.Queue()
    assert s_d.slot.sync.login(EL1, PL1) is None
    server.append_review(s_d.slot.dir, rec("IOL-D-1"))
    with s_d.slot.sync.lock:
        s_d.slot.sync.run(True)
    d_sync_path = (root / f"p-{pd}" / "sync.json").resolve()
    dead1 = threading.Thread(target=lambda: None)
    dead1.start()
    dead1.join()
    s_leg.slot.sync.late = {"t": dead1, "box": {"r": (200, json.dumps(s_late1).encode("utf-8"), {})},
                            "url": fake.url, "old": s_init1["refresh_token"]}
    n_rest_l1 = fake.count(prefix="/rest/")

    def fail_d_read(self):
        if self.resolve() == d_sync_path:
            raise PermissionError(13, "模拟 D 临时不可读")
        return real_read_bytes(self)

    Path.read_bytes = fail_d_read
    try:
        with s_leg.slot.sync.lock:
            s_leg.slot.sync.run(True)
    finally:
        Path.read_bytes = real_read_bytes
    st_during = s_leg.slot.sync.status()
    kept_late = s_leg.slot.sync.late is not None
    # 恢复后再跑一轮：应命中 elsewhere=D 并清除 late
    with s_leg.slot.sync.lock:
        s_leg.slot.sync.run(True)
    st_after = s_leg.slot.sync.status()
    cleared_late = s_leg.slot.sync.late is None
    _close_slots(profs)
    check("I/O 错误 3a（迟到续期同账号）：D/sync.json 临时不可读时，旧会话迟到续期保守拒收、不推不拉、不泄密、保留 late；恢复后准确按另一份档案拒收并清除 late",
          st_during.get("kind") == "identity" and "读不了" in (st_during.get("error") or "")
          and _no_secret_leak(json.dumps(st_during, ensure_ascii=False), fake.url, fake.key, EL1, PL1, s_init1["refresh_token"], s_late1["refresh_token"])
          and kept_late and st_after.get("kind") == "identity" and "另一份档案" in (st_after.get("error") or "") and cleared_late
          and (root / "sync.json").read_bytes() == leg_raw0 and s_leg.slot.sync.access is None and s_leg.slot.sync.live is None
          and fake.count(prefix="/rest/") == n_rest_l1
          and fitems("sync_reviews", ul1) == ["IOL-D-1"] and items_of(root) == ["IOL-LEG-1"])

    # 3b: 迟到续期属于独立账号 ul2（与 D2 绑定的 ul3 不同）-> 不可读期间保守拒收，恢复后正常认领并同步
    with fake.lock:
        s_init2 = fake.session_for(ul2)
        s_late2 = fake.session_for(ul2)
        fake.refresh.pop(s_init2["refresh_token"], None)   # 模拟旧 refresh 已轮换失效，只能靠保留下来的 late 恢复
    root = tmpdir("prof-io-late2-") / "root"
    root.mkdir()
    write_lines(root / "reviews.jsonl", [rec("IOL-IND-1")])
    (root / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key, "refresh": s_init2["refresh_token"], "authUrl": fake.url}), encoding="utf-8")
    profs = server.Profiles(root, test_mode=True).load()
    s_leg2 = profs.cur
    s_leg2.slot.sync.out = queue.Queue()
    pd2 = profs.new("D2", s_leg2.open_value)
    s_d2 = profs.open(pd2, s_leg2.open_value)
    s_d2.slot.sync.out = queue.Queue()
    assert s_d2.slot.sync.login(EL3, PL3) is None
    d2_sync_path = (root / f"p-{pd2}" / "sync.json").resolve()
    dead2 = threading.Thread(target=lambda: None)
    dead2.start()
    dead2.join()
    s_leg2.slot.sync.late = {"t": dead2, "box": {"r": (200, json.dumps(s_late2).encode("utf-8"), {})},
                             "url": fake.url, "old": s_init2["refresh_token"]}

    def fail_d2_read(self):
        if self.resolve() == d2_sync_path:
            raise PermissionError(13, "模拟 D2 临时不可读")
        return real_read_bytes(self)

    Path.read_bytes = fail_d2_read
    try:
        with s_leg2.slot.sync.lock:
            s_leg2.slot.sync.run(True)
    finally:
        Path.read_bytes = real_read_bytes
    st_ind_during = s_leg2.slot.sync.status()
    ind_pushed_during = list(fitems("sync_reviews", ul2))
    # 恢复后再跑一轮：独立账号应正常认领并推上去
    with s_leg2.slot.sync.lock:
        s_leg2.slot.sync.run(True)
    st_ind_after = s_leg2.slot.sync.status()
    cfg_ind_after = json.loads((root / "sync.json").read_text(encoding="utf-8"))
    _close_slots(profs)
    check("I/O 错误 3b（迟到续期独立账号）：D2 临时不可读时保守拒收不推；恢复后即使旧 refresh 已过窗，保留的 late 仍让独立账号正常认领并推送",
          st_ind_during.get("kind") == "identity" and ind_pushed_during == []
          and st_ind_after.get("error") is None and cfg_ind_after.get("user") == ul2
          and "IOL-IND-1" in fitems("sync_reviews", ul2))

    # 3c: 旧会话实时续期认领（无 late）遇另一档案临时不可读 -> 保守拒收、不留内存会话、不推不拉
    with fake.lock:
        s_init3 = fake.session_for(ul1)
    root = tmpdir("prof-io-live-") / "root"
    root.mkdir()
    write_lines(root / "reviews.jsonl", [rec("IOL-LIVE-1")])
    live_raw0 = json.dumps({"url": fake.url, "key": fake.key, "refresh": s_init3["refresh_token"], "authUrl": fake.url}).encode("utf-8")
    (root / "sync.json").write_bytes(live_raw0)
    profs = server.Profiles(root, test_mode=True).load()
    s_leg3 = profs.cur
    s_leg3.slot.sync.out = queue.Queue()
    pd3 = profs.new("D3", s_leg3.open_value)
    s_d3 = profs.open(pd3, s_leg3.open_value)
    s_d3.slot.sync.out = queue.Queue()
    assert s_d3.slot.sync.login(EL1, PL1) is None
    d3_sync_path = (root / f"p-{pd3}" / "sync.json").resolve()
    n_rest_l3 = fake.count(prefix="/rest/")

    def fail_d3_read(self):
        if self.resolve() == d3_sync_path:
            raise PermissionError(13, "模拟 D3 临时不可读")
        return real_read_bytes(self)

    Path.read_bytes = fail_d3_read
    try:
        with s_leg3.slot.sync.lock:
            s_leg3.slot.sync.run(True)
    finally:
        Path.read_bytes = real_read_bytes
    st_live_during = s_leg3.slot.sync.status()
    _close_slots(profs)
    check("I/O 错误 3c（旧会话实时续期认领）：D3 临时不可读时保守拒收、不留访问/续期令牌、原文件不变、不推不拉",
          st_live_during.get("kind") == "identity" and (root / "sync.json").read_bytes() == live_raw0
          and s_leg3.slot.sync.access is None and s_leg3.slot.sync.live is None
          and fake.count(prefix="/rest/") == n_rest_l3 and "IOL-LIVE-1" not in fitems("sync_reviews", ul1))

    # ---- 4. 不误伤对照：无 sync.json 访客、空配置 {}、已绑定同一人常规续期/重登、已知命中优先 ----
    EC1, PC1, uc1, EC2, PC2, uc2, EC3, PC3, uc3 = users(fake, "ioctrl")
    root = tmpdir("prof-io-ctrl-") / "root"
    root.mkdir()
    (root / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
    profs = server.Profiles(root, test_mode=True).load()
    s1 = profs.cur
    p1_id, t1 = s1.pid, s1.open_value
    s1.slot.sync.out = queue.Queue()
    # 新建：无 sync.json 纯访客、空配置 {} 访客、种子访客
    p_nosync = profs.new("无配置访客", t1)
    (root / f"p-{p_nosync}" / "sync.json").unlink()
    p_empty = profs.new("空配置访客", t1)
    (root / f"p-{p_empty}" / "sync.json").write_text("{}", encoding="utf-8")
    p_seed = profs.new("种子访客", t1)
    # 存在无 sync.json、{}、种子配置时，根档案首次登录 uc1 不受任何阻止
    err_c1 = s1.slot.sync.login(EC1, PC1)
    server.append_review(root, rec("IOC-1"))
    with s1.slot.sync.lock:
        s1.slot.sync.run(True)

    # 现在让 p_seed 的 sync.json 临时不可读（PermissionError）
    seed_sync_path = (root / f"p-{p_seed}" / "sync.json").resolve()

    def fail_seed_read(self):
        if self.resolve() == seed_sync_path:
            raise PermissionError(13, "模拟无关档案不可读")
        return real_read_bytes(self)

    # 已绑定同一人 uc1 的常规续期 + 推拉，以及退出后原账号重登，都不受 p_seed 不可读影响
    fake.expire_access()
    s1.slot.sync.access_until = 0
    server.append_review(root, rec("IOC-2-REF"))
    p_other = profs.new("待登访客", t1)
    s_other = profs.open(p_other, t1)
    s_other.slot.sync.out = queue.Queue()
    info_known_hit = {}
    Path.read_bytes = fail_seed_read
    try:
        with s1.slot.sync.lock:
            s1.slot.sync.run(True)
        st_ref_ok = s1.slot.sync.status()
        err_lo = s1.slot.sync.logout()
        err_relogin = s1.slot.sync.login(EC1, PC1)
        # 在 p_other 上尝试登录已明确绑在 p1_id 上的 uc1：即使 p_seed 不可读，仍明确命中 elsewhere=p1_id
        err_hit = s_other.slot.sync.login(EC1, PC1, info_known_hit)
    finally:
        Path.read_bytes = real_read_bytes
    _close_slots(profs)
    check("I/O 错误 4（不误伤对照）：无 sync.json 访客与空配置 {} 不阻止首次登录；另一档案不可读时不阻止已绑定同一人的常规续期与退出重登；可读档案已命中时仍回 elsewhere",
          err_c1 is None and st_ref_ok.get("error") is None and "IOC-2-REF" in fitems("sync_reviews", uc1)
          and err_lo is None and err_relogin is None
          and err_hit is not None and info_known_hit == {"kind": "identity", "elsewhere": p1_id})

    # ---- 5. 锁顺序审查与并发压测：elsewhere 触发 sync_cfg 重试期间与写记录/切换/已绑定续期并发无死锁 ----
    ELK1, PLK1, ulk1, ELK2, PLK2, ulk2, _, _, _ = users(fake, "iolock")
    root = tmpdir("prof-io-lock-") / "root"
    root.mkdir()
    (root / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
    profs = server.Profiles(root, test_mode=True).load()
    sa = profs.cur
    sa.slot.sync.out = queue.Queue()
    assert sa.slot.sync.login(ELK1, PLK1) is None
    p_bad = profs.new("坏配置", sa.open_value)
    (root / f"p-{p_bad}" / "sync.json").write_bytes(b"{broken")
    p_try = profs.new("尝试绑定", sa.open_value)
    s_try = profs.open(p_try, sa.open_value)
    s_try.slot.sync.out = queue.Queue()
    bad_sync_path = (root / f"p-{p_bad}" / "sync.json").resolve()
    lock_errs = []

    def fail_bad_perm(self):
        if self.resolve() == bad_sync_path:
            raise PermissionError(13, "模拟并发 PermissionError")
        return real_read_bytes(self)

    def w_records():
        try:
            for i in range(10):
                server.append_review(root, rec(f"IOLK-R-{i}"))
                server.append_flag(root, {"t": tick(), "d": TODAY, "item": f"IOLK-F-{i}", "kind": "audio", "ans": "x"})
        except Exception as e:
            lock_errs.append(e)

    def w_switch():
        try:
            for _ in range(10):
                profs.listing()
                with server.PROFILE_LOCK:
                    c = profs.cur
                if c:
                    try:
                        profs.open(c.pid, c.open_value)
                    except server.ProfileRefused:
                        pass
        except Exception as e:
            lock_errs.append(e)

    def w_bind():
        try:
            for _ in range(4):
                info_l = {}
                err_l = s_try.slot.sync.login(ELK2, PLK2, info_l)
                if err_l is None or info_l.get("kind") != "identity":
                    lock_errs.append(RuntimeError(f"unexpected bind result: {err_l!r}, {info_l!r}"))
        except Exception as e:
            lock_errs.append(e)

    def w_known_refresh():
        try:
            for _ in range(4):
                fake.expire_access()
                sa.slot.sync.access_until = 0
                with sa.slot.sync.lock:
                    sa.slot.sync.run(True)
        except Exception as e:
            lock_errs.append(e)

    Path.read_bytes = fail_bad_perm
    try:
        ts = [threading.Thread(target=fn) for fn in (w_records, w_switch, w_bind, w_known_refresh)]
        for t in ts:
            t.start()
        for t in ts:
            t.join(15)
    finally:
        Path.read_bytes = real_read_bytes
    all_finished = all(not t.is_alive() for t in ts)
    b_lk2 = _bound_ids(root, fake.url, ulk2)
    _close_slots(profs)
    check("I/O 错误 5（锁顺序并发压测）：sync_cfg 触发 PermissionError 重试期间，并发写记录、切换档案、首次绑定拒收、已绑定常规续期无死锁无异常，未发生错误绑定",
          all_finished and not lock_errs and b_lk2 == [] and Profiles_kind(root / f"p-{p_try}") == "none")


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass
    sys.exit(main())
