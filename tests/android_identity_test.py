# -*- coding: utf-8 -*-
"""CYR-94：安卓 App 的同步也不许在同一份记录上悄悄换成另一个帐号（照 server.py 的 user_id_ok、bound_of、identity_refusal，
和 tests/server_test.py 的 identity_tests）。

怎么跑：python tests/android_identity_test.py [--work <新建的空文件夹，留下编出来的类、日志和报告>]
  1. 用本机 Android SDK（ANDROID_SDK，默认 %LOCALAPPDATA%\\Android\\Sdk）的 android-35 照 android/build.mjs 的参数编一遍 android/src，再用 d8 转一遍 dex（找不到 SDK 就记为没验证，不算过）。
  2. 在 JVM 上跑安装包里真的 Sync.java、Identity.java、Json.java、Content.java：安卓的几样换成 tests/android_identity/stubs 里的替身，
     MainActivity.Bridge 的追加方法从真的 MainActivity.java 原样摘出来。对着 tests/fake_supabase.py 的本机假后端（只听 127.0.0.1）、
     临时文件夹、几个编的帐号。不联网、不碰真的进度、不开模拟器。
退出码：全过 0，有不过 1。"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
# ANDROID_IDENTITY_SRC：换一个放着同样几个源文件的文件夹（给「故意拆掉一道保护，看测试抓不抓得到」用），平时不给
SRC = Path(os.environ.get("ANDROID_IDENTITY_SRC") or ROOT / "android" / "src" / "app" / "nihongo" / "trainer")
BOX = HERE / "android_identity"
sys.path.insert(0, str(HERE))
import fake_supabase  # noqa: E402
from fake_supabase import FakeSupabase  # noqa: E402


class HookedFakeSupabase(FakeSupabase):
    """带同步点回调（on_token / on_rest）的本机假后端：不改 fake_supabase.py，供 TOCTOU、并发归属和迟到请求测试对齐时序。"""

    def __init__(self, *a, **k):
        self.on_token = None
        self.on_rest = None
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

            def insert(self, u):
                hook = self.fake.on_rest
                if hook is not None:
                    hook("POST", u.path)
                return super().insert(u)

        H.fake = fake
        self.httpd = fake_supabase.Quiet(("127.0.0.1", self.port or 0), H)
        self.port = self.httpd.server_address[1]
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

TAG = "安卓身份（CYR-94）："
results = []


def check(name, ok):
    ok = bool(ok)
    results.append((name, ok))
    print(("✓ " if ok else "✗ ") + TAG + name, flush=True)
    return ok


def extract_method(text, sig):
    """从 Java 源码里按签名摘出整个方法（大括号配对，跳过字符串、字符和注释里的括号）。"""
    i = text.index(sig)
    j = text.index("{", i)
    depth, k, n = 0, j, len(text)
    while k < n:
        c = text[k]
        if c == '"' or c == "'":
            q, k = c, k + 1
            while text[k] != q:
                k += 2 if text[k] == "\\" else 1
        elif text.startswith("//", k):
            k = text.index("\n", k)
        elif text.startswith("/*", k):
            k = text.index("*/", k) + 1
        elif c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                return text[i:k + 1]
        k += 1
    raise ValueError("没配上括号：" + sig)


def gen_main_activity(out_dir):
    """测试用的 MainActivity：只有 Bridge 的 LOCK 和三个追加方法，方法体从真的 MainActivity.java 原样摘出来。"""
    real = (SRC / "MainActivity.java").read_text(encoding="utf-8")
    sigs = ["static void appendTo(File f, String text) throws IOException",
            "static long[] appendMissingLines(File f, String text) throws IOException",
            "static long[] appendMissingLines(File f, String text, boolean sort) throws IOException"]
    body = "\n\n".join("        " + extract_method(real, s) for s in sigs)
    src = ("package app.nihongo.trainer;\n\nimport java.io.File;\nimport java.io.FileInputStream;\nimport java.io.FileOutputStream;\n"
           "import java.io.IOException;\nimport java.io.RandomAccessFile;\nimport java.nio.charset.StandardCharsets;\n\n"
           "/** 测试生成的替身（tests/android_identity_test.py）：方法体摘自 android/src/.../MainActivity.java。 */\n"
           "final class MainActivity {\n    static class Bridge {\n        static final Object LOCK = new Object();\n\n" + body + "\n    }\n}\n")
    p = Path(out_dir) / "MainActivity.java"
    p.write_text(src, encoding="utf-8")
    return p


def run(cmd, **kw):
    r = subprocess.run([str(c) for c in cmd], capture_output=True, **kw)
    return r.returncode, (r.stdout or b"").decode("utf-8", "replace") + (r.stderr or b"").decode("utf-8", "replace")


def sdk_compile(work):
    """照 android/build.mjs：javac -source 8 -target 8 -bootclasspath android-35/android.jar，再 d8 --min-api 26。"""
    sdk = Path(os.environ.get("ANDROID_SDK") or Path(os.environ.get("LOCALAPPDATA", "")) / "Android" / "Sdk")
    jar = sdk / "platforms" / "android-35" / "android.jar"
    d8 = sdk / "build-tools" / "35.0.0" / "lib" / "d8.jar"
    if not jar.exists():
        print(f"  （没找到 {jar}，安卓平台编译没验证）")
        return None, None
    out = work / "android-classes"
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    srcs = sorted(str(p) for p in SRC.rglob("*.java"))
    code, text = run(["javac", "-source", "8", "-target", "8", "-bootclasspath", jar, "-Xlint:-options", "-encoding", "UTF-8", "-d", out, *srcs])
    (work / "android-javac.log").write_text(text, encoding="utf-8")
    ok_javac = code == 0
    ok_d8 = None
    if ok_javac and d8.exists():
        dex = work / "android-dex"
        shutil.rmtree(dex, ignore_errors=True)
        dex.mkdir()
        cls = sorted(str(p) for p in out.rglob("*.class"))
        code, text = run(["java", "-cp", d8, "com.android.tools.r8.D8", "--release", "--min-api", "26", "--lib", jar, "--output", dex, *cls])
        (work / "android-d8.log").write_text(text, encoding="utf-8")
        ok_d8 = code == 0 and (dex / "classes.dex").exists()
    return ok_javac, ok_d8


def jvm_compile(work):
    out = work / "jvm-classes"
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    srcs = [str(p) for p in (BOX / "stubs").rglob("*.java")] + [str(BOX / "IdentityHarness.java")]
    srcs += [str(SRC / n) for n in ("Json.java", "Identity.java", "Content.java", "ProfileStore.java", "Sync.java", "MainActivity.java")]
    code, text = run(["javac", "--release", "8", "-Xlint:-options", "-encoding", "UTF-8", "-d", out, *srcs])
    (work / "jvm-javac.log").write_text(text, encoding="utf-8")
    if code != 0:
        print(text)
    return code == 0, out


class Harness:
    def __init__(self, classes, work):
        self.err = open(work / "harness-stderr.log", "w", encoding="utf-8")
        self.p = subprocess.Popen(["java", "-Dfile.encoding=UTF-8", "-cp", str(classes), "app.nihongo.trainer.IdentityHarness"],
                                  stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=self.err, text=True, encoding="utf-8")
        self.shown = []

    def __call__(self, op, **kw):
        kw["op"] = op
        self.p.stdin.write(json.dumps(kw, ensure_ascii=False) + "\n")
        self.p.stdin.flush()
        line = self.p.stdout.readline()
        if not line:
            raise RuntimeError("测试的手退出了")
        self.shown.append(line)
        r = json.loads(line)
        if not r.get("ok"):
            raise RuntimeError(f"{op} 出错：{r.get('err')}")
        return r

    def stop(self):
        try:
            self.p.stdin.close()
            self.p.wait(10)
        except Exception:
            self.p.kill()
        self.err.close()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--work", help="留下编出来的类、日志和报告的文件夹（要新建的空文件夹）；不给就用临时文件夹、跑完删掉")
    ap.add_argument("--strict-cyr97", action="store_true",
                    help="兼容参数：CYR-97 访客保护现已默认强制断言，传此参数行为一致")
    a = ap.parse_args()
    keep = bool(a.work)
    work = Path(a.work).resolve() if keep else Path(tempfile.mkdtemp(prefix="android-identity-"))
    work.mkdir(parents=True, exist_ok=True)
    root = work / "devices"
    shutil.rmtree(root, ignore_errors=True)
    root.mkdir()
    evidence = {}
    t0 = time.time()

    ok_javac, ok_d8 = sdk_compile(work)
    check("安卓平台（android-35）照 build.mjs 的参数编译 android/src 全部源文件通过", ok_javac)
    check("编出来的类用 d8（--min-api 26）转 dex 通过", ok_d8)
    ok, classes = jvm_compile(work)
    if not check("JVM 上直接编译真的 MainActivity.java、ProfileStore.java、Sync.java、Identity.java、Json.java、Content.java 加替身通过", ok):
        return finish(work, keep, t0)

    EA, PA = "and-a.fake@example.com", "fake-PASS-and-a-5521"
    EB, PB = "and-b.fake@example.com", "fake-PASS-and-b-7730"
    EC, PC = "and-c.fake@example.com", "fake-PASS-and-c-9064"
    fake, fake2 = HookedFakeSupabase(), HookedFakeSupabase()
    ua, ub, uc = fake.add_user(EA, PA), fake.add_user(EB, PB), fake.add_user(EC, PC)
    fake2.add_user(EA, PA)
    hook = {"fn": None}
    real_sf = fake.session_for

    def session_for(uid, session=None):   # 测试的手：改登录、续期回应里的 user（不该发生的情况，模拟）
        out = real_sf(uid, session)
        if hook["fn"]:
            hook["fn"](out)
        return out
    fake.session_for = session_for
    h = Harness(classes, work)
    today = date.today().isoformat()
    seq = [int(time.time() * 1000)]

    def now_ms():
        seq[0] += 7
        return seq[0]

    def mk(name, url=None, pre=None):
        d = root / name
        d.mkdir()
        if pre is not None:
            (d / "sync.json").write_text(pre if isinstance(pre, str) else json.dumps(pre, ensure_ascii=False), encoding="utf-8")
        h("new", name=name, dir=str(d), url=url or fake.url, key=fake.key)
        return d

    def restart(name, url=None):
        h("new", name=name, dir=str(root / name), url=url or fake.url, key=fake.key)

    def answer(name, item):
        with (root / name / "reviews.jsonl").open("a", encoding="utf-8", newline="\n") as f:
            f.write(json.dumps({"t": now_ms(), "d": today, "item": item, "ok": True}, ensure_ascii=False) + "\n")

    def flag(name, item):
        with (root / name / "flags.jsonl").open("a", encoding="utf-8", newline="\n") as f:
            f.write(json.dumps({"t": now_ms(), "d": today, "item": item, "kind": "audio", "ans": "x"}, ensure_ascii=False) + "\n")

    def sj(name):
        p = root / name / "sync.json"
        return json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}

    def sjb(name):
        p = root / name / "sync.json"
        return p.read_bytes() if p.exists() else None

    def write_sj(name, cfg):
        (root / name / "sync.json").write_text(json.dumps(cfg, ensure_ascii=False), encoding="utf-8")

    def items(table, uid, f=None):
        return {r["rec"]["item"] for r in (f or fake).visible(table, uid)}

    def local(name, fname):
        p = root / name / fname
        return {json.loads(x)["item"] for x in p.read_bytes().split(b"\n") if x.strip()} if p.exists() else set()

    def login(name, e, p, choice=None):
        kw = {"name": name, "email": e, "password": p}
        if choice is not None:
            kw["choice"] = choice
        r = h("login", **kw)
        return r["login"], r["status"]

    def login_ex(name, e, p, choice=None):
        kw = {"name": name, "email": e, "password": p}
        if choice is not None:
            kw["choice"] = choice
        r = h("login", **kw)
        return r["login"], r["detail"], r["status"]

    def sync(name, full=True):
        return h("sync", name=name, full=full)["status"]

    def ok_login(res):
        return res is not None and res[0] == "ok"

    def said(res):
        return res[1] if res and len(res) > 1 else ""

    def all_items(uid):
        return items("sync_reviews", uid) | items("sync_flags", uid)

    try:
        # ---- 一、两个人各用自己全新的安装：照常 ----
        mk("A")
        ra, _ = login("A", EA, PA)
        answer("A", "A-rev-1")
        flag("A", "A-flag-1")
        st_a0 = sync("A")
        mk("B")
        rb, _ = login("B", EB, PB)
        answer("B", "B-rev-1")
        flag("B", "B-flag-1")
        st_b0 = sync("B")
        check("A、B 各在自己全新的安装上第一次登录照常（没有绑定线索的新安装可用），作答和标记各自推到自己名下",
              ok_login(ra) and ok_login(rb) and st_a0["error"] is None and st_b0["error"] is None
              and items("sync_reviews", ua) == {"A-rev-1"} and items("sync_flags", ua) == {"A-flag-1"}
              and items("sync_reviews", ub) == {"B-rev-1"} and items("sync_flags", ub) == {"B-flag-1"}
              and st_a0["bound"] == "known" and sj("A")["user"] == ua and sj("A")["email"] == EA)

        # ---- 二、A 的安装上用 B 登录：不收下，什么都不改 ----
        before = sjb("A")
        n_auth = fake.count("POST", "/auth/v1/token?grant_type=password")
        swap, st_sw = login("A", EB, PB)
        check(f"A 的安装上用 B 登录：不收下，说「已经和另一个帐号绑在一起」，sync.json 一个字节不变，状态还是 A 登录着（{said(swap)}）",
              not ok_login(swap) and "已经和另一个帐号绑在一起" in said(swap)
              and fake.count("POST", "/auth/v1/token?grant_type=password") == n_auth + 1
              and sjb("A") == before and st_sw["login"] and st_sw["email"] == EA and st_sw["bound"] == "known")
        answer("A", "A-rev-2")
        flag("A", "A-flag-2")
        st_a1 = sync("A")
        answer("B", "B-rev-2")
        st_b1 = sync("B")
        check("拒绝以后 A 照常同步，新答的推到 A 名下；A 的作答和标记一条都没进 B 名下",
              st_a1["error"] is None and {"A-rev-1", "A-rev-2"} <= items("sync_reviews", ua) and {"A-flag-1", "A-flag-2"} <= items("sync_flags", ua)
              and not any(i.startswith("A-") for i in all_items(ub)))
        check("B 名下的作答和标记一条都没进 A 的安装和 A 名下；B 的安装里也没有 A 的",
              st_b1["error"] is None and not any(i.startswith("B-") for i in local("A", "reviews.jsonl") | local("A", "flags.jsonl"))
              and not any(i.startswith("B-") for i in all_items(ua))
              and not any(i.startswith("A-") for i in local("B", "reviews.jsonl") | local("B", "flags.jsonl")))

        # ---- 三、同一个帐号重登、续期照常 ----
        cur0 = sj("A")["cursor"]
        again, _ = login("A", EA, PA)
        st_a2 = sync("A")
        cfg_a = sj("A")
        size = (root / "A" / "reviews.jsonl").stat().st_size
        check("A 在自己的安装上重新登录照常：user 还是 A、游标的 bound 不变、推的游标没有归零，后端不多重复的行",
              ok_login(again) and cfg_a["user"] == ua and cfg_a["cursor"]["bound"] == cur0["bound"] == f"{fake.url}|{ua}"
              and cfg_a["cursor"]["reviews"]["push"] == size and st_a2["error"] is None
              and len(fake.visible("sync_reviews", ua)) == len(items("sync_reviews", ua)))
        rt0 = sj("A")["refresh"]
        fake.expire_access()
        n_ref = fake.count("POST", "/auth/v1/token?grant_type=refresh_token")
        answer("A", "A-rev-renew")
        st_r = sync("A")
        check("同一个帐号续期照常：访问令牌过期后续一次，换了续期令牌，user 不变，新答的推到 A 名下",
              st_r["error"] is None and fake.count("POST", "/auth/v1/token?grant_type=refresh_token") == n_ref + 1
              and sj("A")["refresh"] != rt0 and sj("A")["user"] == ua and "A-rev-renew" in items("sync_reviews", ua))

        # ---- 四、进程重启（内存全丢，只剩盘上的）：仍然认得 A，B 仍然不收下 ----
        restart("A")
        before = sjb("A")
        swap2, _ = login("A", EB, PB)
        answer("A", "A-rev-3")
        st_a3 = sync("A")
        check(f"重启 App 以后：B 登录照样不收下，A 照常同步（{said(swap2)}）",
              not ok_login(swap2) and "已经和另一个帐号绑在一起" in said(swap2) and st_a3["error"] is None
              and "A-rev-3" in items("sync_reviews", ua) and not any(i.startswith("A-") for i in all_items(ub)) and sj("A")["user"] == ua)

        # ---- 五、有离线记录的未绑定安装：默认旧入口必须本地 0 请求拒绝，显式 adopt 才合并 ----
        mk("C-offline")
        answer("C-offline", "C-off-1")
        rev_c0 = (root / "C-offline" / "reviews.jsonl").read_bytes()
        n_c0 = fake.count()
        rc_no, det_c0, st_c0 = login_ex("C-offline", EC, PC)
        check("有离线作答的未绑定安装：不带 choice（原生旧入口）先本地拒绝 409 need=choice，0 次后端请求，无绑定无身份残留、文件未变",
              not ok_login(rc_no) and det_c0["status"] == 409 and det_c0["body"]["ok"] is False
              and det_c0["body"].get("need") == "choice" and det_c0["body"].get("kind") == "choice"
              and fake.count() == n_c0 and not (root / "C-offline" / "sync.json").exists()
              and st_c0["bound"] == "none" and not st_c0["login"] and st_c0["email"] is None
              and (root / "C-offline" / "reviews.jsonl").read_bytes() == rev_c0 and "C-off-1" not in all_items(uc))
        rc, st_c = login("C-offline", EC, PC, choice="adopt")
        check("同一份安装显式选 adopt 后登录成功，原有离线作答推到 C 名下（证明不是错密码或断网）",
              ok_login(rc) and st_c["error"] is None and items("sync_reviews", uc) == {"C-off-1"})

        # ---- 六、同一台手机两个人：A 断网时答的，回网以后只进 A ----
        mk("shared")
        login("shared", EA, PA)
        for i in range(1, 4):
            answer("shared", f"S-on-{i}")
        sync("shared")
        fake.mode = "drop"   # 断网：每个请求都被掐断（stop() 掐不断已经连着的长连接）
        answer("shared", "S-off-1")
        answer("shared", "S-off-2")
        st_off = sync("shared")
        r_off, _ = login("shared", EB, PB)
        fake.mode = "ok"
        r_on, _ = login("shared", EB, PB)
        st_on = sync("shared")
        ok_off = st_off["kind"] == "net" and not ok_login(r_off) and "连不上" in said(r_off)
        if not (ok_off and st_on["error"] is None):
            print("  断网那一轮：", st_off["kind"], st_off["error"], "｜断网登录：", said(r_off), "｜回网那一轮：", st_on["kind"], st_on["error"])
        check(f"同一台手机：A 断网时答了 2 题、B 断网时登录不上；回网后 B 登录不收下，A 那 2 题只进 A 名下，B 名下一条这台手机的都没有（{said(r_on)}）",
              ok_off and not ok_login(r_on) and "绑在一起" in said(r_on) and st_on["error"] is None
              and {"S-on-1", "S-on-2", "S-on-3", "S-off-1", "S-off-2"} <= items("sync_reviews", ua)
              and not any(i.startswith("S-") for i in all_items(ub)) and sj("shared")["user"] == ua)

        # ---- 七、回应里的 user.id 缺了、空白、格式不对、不是字符串：全新安装也不收 ----
        bads = (("缺了", "pop"), ("是 null", None), ("空白", {"id": "   "}), ("格式不对", {"id": "not-a-uuid"}), ("不是字符串", {"id": 12}),
                ("前后带空格", "pad"), ("user 不是对象", "str"))
        for n, (tag, bad) in enumerate(bads):
            def fn(out, bad=bad):
                if bad == "pop":
                    out.pop("user", None)
                elif bad == "pad":
                    out["user"] = {"id": " " + out["user"]["id"]}
                elif bad == "str":
                    out["user"] = out["user"]["id"]
                else:
                    out["user"] = bad
            hook["fn"] = fn
            name = f"nouser-{n}"
            mk(name)
            answer(name, f"nu-{n}")
            res, st = login(name, EA, PA, choice="adopt")
            hook["fn"] = None
            cfg = sj(name)
            check(f"全新安装、登录回应里 user.id {tag}：不收下，sync.json 里没有令牌、没有 user、没有邮箱，一行都没推（{said(res)}）",
                  not ok_login(res) and "认的帐号编号" in said(res) and "refresh" not in cfg and "user" not in cfg and "email" not in cfg
                  and not st["login"] and f"nu-{n}" not in all_items(ua))

        mk("nouser-renew")
        login("nouser-renew", EA, PA)
        answer("nouser-renew", "nr-1")
        cfg0 = sj("nouser-renew")
        hook["fn"] = lambda out: out.pop("user", None)
        fake.expire_access()
        n_ref = fake.count("POST", "/auth/v1/token?grant_type=refresh_token")
        st = sync("nouser-renew")
        hook["fn"] = None
        check(f"续期回应里没有 user.id：不收下、不再拿旧令牌续第二次、这一轮一行都不推，sync.json 不变（{st['error']}）",
              st["kind"] == "identity" and fake.count("POST", "/auth/v1/token?grant_type=refresh_token") == n_ref + 1
              and "nr-1" not in items("sync_reviews", ua) and sj("nouser-renew") == cfg0)

        # ---- 八、续期回来的是别的帐号：不收下 ----
        mk("renew-swap")
        login("renew-swap", EA, PA)
        answer("renew-swap", "rs-1")
        cfg0 = sj("renew-swap")
        hook["fn"] = lambda out: out.__setitem__("user", {"id": ub})
        fake.expire_access()
        st = sync("renew-swap")
        hook["fn"] = None
        check(f"续期回来的帐号不是绑着的那个：不收下，状态写明原因，sync.json 不变，这一条不推到任何人名下（{st['error']}）",
              st["kind"] == "identity" and "不是同一个" in (st["error"] or "") and sj("renew-swap") == cfg0
              and "rs-1" not in items("sync_reviews", ua) | items("sync_reviews", ub))

        # ---- 九、迟到、丢在半路的续期回应（App 马上拿同一个旧令牌再续一次，后端在宽限内给同一个新的） ----
        mk("late-garble")
        login("late-garble", EA, PA)
        answer("late-garble", "lg-1")
        fake.expire_access()
        fake.garble = 1
        n_ref = fake.count("POST", "/auth/v1/token?grant_type=refresh_token")
        st = sync("late-garble")
        check("续期回应丢在半路（读不懂）：同一个旧令牌再续一次，回来是原来的帐号，照收、照常推",
              st["error"] is None and fake.count("POST", "/auth/v1/token?grant_type=refresh_token") == n_ref + 2
              and sj("late-garble")["user"] == ua and "lg-1" in items("sync_reviews", ua))
        mk("late-garble-swap")
        login("late-garble-swap", EA, PA)
        answer("late-garble-swap", "lgs-1")
        cfg0 = sj("late-garble-swap")
        fake.expire_access()
        fake.garble = 1
        hook["fn"] = lambda out: out.__setitem__("user", {"id": ub})
        st = sync("late-garble-swap")
        hook["fn"] = None
        check(f"续期回应丢在半路、再续回来的是别的帐号：不收下，sync.json 不变，一行都不推（{st['error']}）",
              st["kind"] == "identity" and sj("late-garble-swap") == cfg0 and "lgs-1" not in all_items(ua) | all_items(ub))
        mk("late-slow")
        login("late-slow", EA, PA)
        answer("late-slow", "ls-1")
        fake.expire_access()
        fake.delay_refresh = 6.0   # 比 App 等的 5 秒（加 0.5 秒总闸）长：第一次的回应迟到，App 已经不等了
        t1 = time.time()
        st = sync("late-slow")
        took = time.time() - t1
        check(f"续期回应迟到（等了 {took:.1f} 秒）：再续一次拿到原来帐号的新令牌，照收、照常推",
              st["error"] is None and sj("late-slow")["user"] == ua and "ls-1" in items("sync_reviews", ua) and took >= 5)
        mk("late-slow-swap")
        login("late-slow-swap", EA, PA)
        answer("late-slow-swap", "lss-1")
        cfg0 = sj("late-slow-swap")
        fake.expire_access()
        hook["fn"] = lambda out: out.__setitem__("user", {"id": ub})
        st = sync("late-slow-swap")
        hook["fn"] = None
        fake.delay_refresh = 0.0
        check(f"续期回应迟到、再续回来的是别的帐号：不收下，sync.json 不变，一行都不推（{st['error']}）",
              st["kind"] == "identity" and sj("late-slow-swap") == cfg0 and "lss-1" not in all_items(ua) | all_items(ub))

        # ---- 十、sync.json 里记的帐号前后对不上：不登录、不同步、游标不归零 ----
        mk("conflict")
        login("conflict", EA, PA)
        cfg = sj("conflict")
        cfg["cursor"]["bound"] = f"{fake.url}|{ub}"   # 游标说是 B，user 说是 A
        write_sj("conflict", cfg)
        answer("conflict", "cf-1")
        n0 = fake.count()
        st = sync("conflict")
        r_a, st_ca = login("conflict", EA, PA)
        r_b, _ = login("conflict", EB, PB)
        check(f"user 和游标记的帐号对不上：同步那一轮一个请求都不发、游标不归零，A、B 登录都不收下，sync.json 不变（{st['error']}）",
              st["kind"] == "identity" and fake.count() == n0 + 2 and sj("conflict") == cfg and st_ca["bound"] == "conflict"
              and "前后对不上" in said(r_a) and "前后对不上" in said(r_b) and not ok_login(r_a) and not ok_login(r_b)
              and "cf-1" not in all_items(ua) | all_items(ub))

        # ---- 十一、游标里有东西、bound 缺了或读不懂，又没有 user：不当成全新的 ----
        for n, (tag, cur) in enumerate((("bound 缺了", {"reviews": {"push": 10, "tail": "", "pull": 3}}),
                                        ("bound 读不懂", {"bound": "乱写", "reviews": {"push": 10, "tail": "", "pull": 3}}),
                                        ("bound 的 user 是空的", {"bound": f"{fake.url}|"}),
                                        ("bound 的 user 格式不对", {"bound": f"{fake.url}|bogus"}),
                                        ("游标不是对象", "乱写"))):
            name = f"cur-{n}"
            mk(name, pre={"cursor": cur})
            answer(name, f"cur-{n}")
            cfg0 = sj(name)
            res, _ = login(name, EB, PB)
            check(f"没有 user、游标{tag}：用口令登录不收下，sync.json 不变（{said(res)}）",
                  not ok_login(res) and sj(name) == cfg0 and "refresh" not in sj(name) and f"cur-{n}" not in all_items(ub))

        # ---- 十二、旧的 sync.json：拿着续期令牌、没记下 user：推之前先拿这个令牌续一次，认出是谁再推 ----
        mk("old-rt")
        login("old-rt", EA, PA)
        cfg = sj("old-rt")
        cfg.pop("user")
        cfg.pop("cursor", None)
        write_sj("old-rt", cfg)
        restart("old-rt")   # 旧版 App 写的：内存里也没有访问令牌
        answer("old-rt", "old-1")
        mark = len(fake.requests)
        res_b, st_ob = login("old-rt", EB, PB)
        order = [("auth " + p.split("grant_type=")[1]) if "/auth/v1/" in p else m for m, p in fake.requests[mark:]]
        cfg1 = sj("old-rt")
        check(f"旧的 sync.json 只有续期令牌、没有 user：B 用口令登录不收下；同一轮先拿存着的令牌续期认出是 A（{order[:3]}），再推到 A 名下",
              not ok_login(res_b) and "没记下是哪个帐号" in said(res_b) and order[:2] == ["auth password", "auth refresh_token"]
              and st_ob["error"] is None and cfg1["user"] == ua and cfg1.get("email") == EA
              and "old-1" in items("sync_reviews", ua) and "old-1" not in all_items(ub))
        r_a2, _ = login("old-rt", EA, PA)
        r_b2, _ = login("old-rt", EB, PB)
        check("补记了 user 以后，A 用口令重新登录照常、B 照样不收下", ok_login(r_a2) and "绑在一起" in said(r_b2))

        mk("old-rt-dead", pre={"refresh": "rt-gone-long-ago", "authUrl": fake.url})
        answer("old-rt-dead", "dead-1")
        st = sync("old-rt-dead")
        check(f"只有续期令牌、令牌已经作废：续不成，一行都不推，要重新登录（{st['error']}）",
              st["needLogin"] and st["kind"] == "login" and "dead-1" not in all_items(ua) | all_items(ub) | all_items(uc))
        flag("old-rt-dead", "dead-flag-1")
        cfg_dead = sj("old-rt-dead")
        r1, st_d1 = login("old-rt-dead", EB, PB)
        sync("old-rt-dead")
        restart("old-rt-dead")
        r2, _ = login("old-rt-dead", EB, PB)
        st_d2 = sync("old-rt-dead")
        check(f"续期令牌作废、只剩 relogin 和 authUrl：B 用口令登录不收下；重启 App 后再登录也不收下；sync.json 不变，谁名下都没有这里的作答和标记（{said(r1)}）",
              "refresh" not in cfg_dead and cfg_dead.get("relogin") and "user" not in cfg_dead and "cursor" not in cfg_dead
              and "没记下是哪个帐号" in said(r1) and "没记下是哪个帐号" in said(r2) and not st_d2["login"] and st_d1["bound"] == "unknown"
              and sj("old-rt-dead") == cfg_dead and not ({"dead-1", "dead-flag-1"} & (all_items(ua) | all_items(ub) | all_items(uc))))

        mk("relogin-known")
        login("relogin-known", EA, PA)
        cfg = sj("relogin-known")
        cfg.pop("refresh")
        cfg["relogin"] = "Invalid Refresh Token: Refresh Token Not Found"
        write_sj("relogin-known", cfg)
        restart("relogin-known")
        r_rb, st_rb = login("relogin-known", EB, PB)
        r_ra, _ = login("relogin-known", EA, PA)
        cfg1 = sj("relogin-known")
        check("记着 user、令牌作废要重新登录：B 不收下，A 重新登录照常（relogin 清掉、user 不变、又有续期令牌）",
              "绑在一起" in said(r_rb) and st_rb["needLogin"] and ok_login(r_ra) and "relogin" not in cfg1 and cfg1["user"] == ua and cfg1.get("refresh"))

        mk("B-fresh-2")
        r_nb, _ = login("B-fresh-2", EB, PB)
        answer("B-fresh-2", "B-fresh-1")
        st_nb = sync("B-fresh-2")
        check("（对照）B 在另一个全新的安装上登录照常，新答的推到 B 名下，拉下来的没有那份归属不明的记录",
              ok_login(r_nb) and st_nb["error"] is None and "B-fresh-1" in items("sync_reviews", ub)
              and not ({"dead-1", "dead-flag-1"} & (local("B-fresh-2", "reviews.jsonl") | local("B-fresh-2", "flags.jsonl"))))

        # ---- 十三、安装包改指别的同步项目：那边同一个邮箱也不收下（项目地址是身份的一部分） ----
        mk("moved")
        login("moved", EA, PA)
        restart("moved", url=fake2.url)   # 覆盖安装了一个打进别的后端地址的包
        st_m = sync("moved")
        cfg_m = sj("moved")
        r_m, _ = login("moved", EA, PA)
        check(f"安装包改指别的项目，在那边用同一个邮箱登录：不收下，那边只收到这一次登录、没有数据请求，user、authUrl 不变（{said(r_m)}）",
              st_m["kind"] == "login" and "另一个同步项目" in said(r_m) and fake2.count("POST", "/auth/v1/") == 1
              and fake2.count("GET", "/rest/") + fake2.count("POST", "/rest/") == 0
              and sj("moved") == cfg_m and cfg_m["user"] == ua and cfg_m["authUrl"] == fake.url)

        # ---- 十四、sync.json 坏了（读不懂）：确认不了归属，不当成全新的 ----
        mk("corrupt", pre="{这不是 JSON")
        answer("corrupt", "bad-1")
        before = sjb("corrupt")
        r_c, st_cr = login("corrupt", EB, PB)
        check(f"sync.json 读不懂：B 用口令登录不收下，文件一个字节不变，一行都不推（{said(r_c)}）",
              not ok_login(r_c) and "没记下是哪个帐号" in said(r_c) and sjb("corrupt") == before and st_cr["bound"] == "unknown"
              and "bad-1" not in all_items(ub))

        # ---- 十五、sync.json 写不进（盘满） ----
        def block(name):   # 临时文件的位置被一个删不掉的文件夹占着：sync.json 写不进
            b = root / name / "sync.json.tmp"
            b.mkdir()
            (b / "keep").write_text("x", encoding="utf-8")
            return b

        def rest_n():
            return fake.count("GET", "/rest/") + fake.count("POST", "/rest/")

        # 15a 第一次绑定就存不下来：显式选 adopt 以触发写盘故障；登录不算数，不推不拉，内存里也不留；重启、换人、恢复以后都不会悄悄用上它
        fake.insert("sync_reviews", ua, [{"t": now_ms(), "d": today, "item": "A-cloud-1", "ok": True}])   # A 在别的设备上答的
        mk("nosave")
        answer("nosave", "ns-off-1")   # 登录前就在这台手机上离线答的
        blocker = block("nosave")
        n_rest = rest_n()
        r_ns, det_ns, st_ns = login_ex("nosave", EA, PA, choice="adopt")
        answer("nosave", "ns-off-2")
        st_ns1 = sync("nosave")
        check(f"第一次绑定时 sync.json 写不进（显式 adopt）：A 登录不算数（kind=save）、说明本机照常离线做题，没推也没拉、盘上和内存里都没留下邮箱和令牌（{said(r_ns)}）",
              not ok_login(r_ns) and det_ns["body"].get("kind") == "save" and "登录没有完成" in said(r_ns) and "离线" in said(r_ns)
              and not st_ns["login"] and st_ns["bound"] == "none" and st_ns["email"] is None and not st_ns1["login"]
              and rest_n() == n_rest and not (root / "nosave" / "sync.json").exists()
              and "A-cloud-1" not in local("nosave", "reviews.jsonl") and {"ns-off-1", "ns-off-2"} <= local("nosave", "reviews.jsonl")
              and not ({"ns-off-1", "ns-off-2"} & all_items(ua)))
        restart("nosave")   # 进程重启，盘还是写不进
        r_ns_b, det_ns_b, st_ns_b = login_ex("nosave", EB, PB, choice="adopt")
        st_ns2 = sync("nosave")
        check(f"重启以后盘还是写不进（显式 adopt）：B 登录同样不算数（kind=save），没推也没拉（{said(r_ns_b)}）",
              not ok_login(r_ns_b) and det_ns_b["body"].get("kind") == "save" and "登录没有完成" in said(r_ns_b)
              and not st_ns_b["login"] and not st_ns2["login"]
              and rest_n() == n_rest and not (root / "nosave" / "sync.json").exists())
        shutil.rmtree(blocker)   # 盘恢复了
        st_ns3 = sync("nosave")
        restart("nosave")
        st_ns4 = sync("nosave")
        check("盘恢复以后（重启前后各一轮）：之前那两次没完成的登录都没有被悄悄用上，还是没登录、没发请求、没有 sync.json",
              not st_ns3["login"] and not st_ns4["login"] and rest_n() == n_rest and not (root / "nosave" / "sync.json").exists())
        n_ns_pre = fake.count()
        r_ns_no, det_ns_no, st_ns_no = login_ex("nosave", EB, PB)
        check("盘恢复后 B 不带 choice 登录先被本地拒绝 409 need=choice，0 次请求且无 sync.json",
              not ok_login(r_ns_no) and det_ns_no["status"] == 409 and det_ns_no["body"].get("need") == "choice"
              and fake.count() == n_ns_pre and not (root / "nosave" / "sync.json").exists() and st_ns_no["bound"] == "none")
        r_ns_b2, _ = login("nosave", EB, PB, choice="adopt")
        r_ns_a2, _ = login("nosave", EA, PA)
        loc_ns = local("nosave", "reviews.jsonl")
        check(f"盘恢复后 B 显式 adopt 第一次登录照常（这台手机从没绑定过）：A 云端的记录没进这台手机、没进 B 名下；这台手机离线答的两条都还在；之后 A 不收下（{said(r_ns_a2)}）",
              ok_login(r_ns_b2) and sj("nosave").get("user") == ub and "A-cloud-1" not in loc_ns and "A-cloud-1" not in all_items(ub)
              and {"ns-off-1", "ns-off-2"} <= loc_ns and "绑在一起" in said(r_ns_a2) and "A-cloud-1" in items("sync_reviews", ua))

        # 15b 旧配置（有续期令牌、没记下帐号）补记帐号时存不下来：这一轮不推，帐号不补；恢复以后再续期认人
        mk("legacy-nosave")
        login("legacy-nosave", EA, PA)
        cfg = sj("legacy-nosave")
        cfg.pop("user")
        cfg.pop("cursor", None)
        write_sj("legacy-nosave", cfg)
        restart("legacy-nosave")
        blocker = block("legacy-nosave")
        answer("legacy-nosave", "lns-1")
        before = sjb("legacy-nosave")
        st_l1 = sync("legacy-nosave")
        check(f"旧配置补记帐号时 sync.json 写不进：这一轮一行都不推，sync.json 一个字节不变（{st_l1['error']}）",
              st_l1["kind"] == "save" and "没有推也没有拉" in (st_l1["error"] or "") and sjb("legacy-nosave") == before
              and "lns-1" not in all_items(ua) | all_items(ub))
        shutil.rmtree(blocker)
        st_l2 = sync("legacy-nosave")
        check("盘恢复以后：续期认出是 A、记下来，再推到 A 名下",
              st_l2["error"] is None and sj("legacy-nosave").get("user") == ua and "lns-1" in items("sync_reviews", ua))

        # 15c 回归：已经可靠地记着 A，A 续期时写不进：照旧先用内存里的新令牌、照常推，B 照样不收下；恢复后存下新令牌，不用多续一次
        mk("bound-nosave")
        login("bound-nosave", EA, PA)
        answer("bound-nosave", "bn-1")
        sync("bound-nosave")
        rt_old = sj("bound-nosave")["refresh"]
        blocker = block("bound-nosave")
        fake.expire_access()
        answer("bound-nosave", "bn-2")
        st_b1 = sync("bound-nosave")
        r_bn_b, st_b2 = login("bound-nosave", EB, PB)
        shutil.rmtree(blocker)
        n_ref = fake.count("POST", "/auth/v1/token?grant_type=refresh_token")
        st_b3 = sync("bound-nosave")
        check(f"已经记着 A、A 续期时写不进：先用内存里的新令牌照常推，B 登录不收下；恢复后新令牌存进去、不用多续一次期（{said(r_bn_b)}）",
              st_b1["error"] is None and st_b1["warn"] and st_b1["login"] and {"bn-1", "bn-2"} <= items("sync_reviews", ua)
              and not ok_login(r_bn_b) and "绑在一起" in said(r_bn_b) and st_b2["bound"] == "known"
              and st_b3["warn"] is None and sj("bound-nosave")["refresh"] != rt_old and sj("bound-nosave")["user"] == ua
              and fake.count("POST", "/auth/v1/token?grant_type=refresh_token") == n_ref and not ({"bn-1", "bn-2"} & all_items(ub)))

        # 15d CYR-94 N2 回归：首次绑定或旧配置补记时 sync.json 写不进，takeSession 必须把内存里的 loc 完整退回原样（不改生产代码）
        mk("n2-fresh")
        blocker = block("n2-fresh")
        loc_fresh0 = {"extra": "keep-me"}
        raw_n2_fresh = json.dumps({"access_token": "n2-at-synth-1", "refresh_token": "n2-rt-synth-1", "expires_in": 3600, "user": {"id": ua}})
        r_n2f = h("take_session", name="n2-fresh", loc=json.dumps(loc_fresh0, ensure_ascii=False),
                  raw=raw_n2_fresh, password=True, email=EA)
        shutil.rmtree(blocker)
        st_n2f = h("status", name="n2-fresh")["status"]
        check("首次绑定写不进（N2 回归）：takeSession 抛 save 错，并把内存 loc 里的邮箱、user、令牌、authUrl 全部退回原样，access 和 live 为空",
              r_n2f["threw"] and r_n2f["kind"] == "save" and "登录没有完成" in (r_n2f["error"] or "")
              and r_n2f["loc"] == loc_fresh0 and r_n2f["accessNull"] and r_n2f["liveNull"]
              and not (root / "n2-fresh" / "sync.json").exists() and not st_n2f["login"] and st_n2f["bound"] == "none")

        mk("n2-legacy")
        blocker = block("n2-legacy")
        loc_leg0 = {"refresh": "n2-rt-orig", "authUrl": fake.url, "relogin": "old-relogin", "email": EA, "cursor": {"reviews": {"push": 12}}}
        raw_n2_leg = json.dumps({"access_token": "n2-at-synth-2", "refresh_token": "n2-rt-synth-2", "expires_in": 3600, "user": {"id": ua}})
        r_n2l = h("take_session", name="n2-legacy", loc=json.dumps(loc_leg0, ensure_ascii=False),
                  raw=raw_n2_leg, password=False)
        shutil.rmtree(blocker)
        check("旧配置补记写不进（N2 回归）：takeSession 抛 save 错，并把内存 loc 里的 user 删掉、refresh 和 relogin 退回原值，access 和 live 为空",
              r_n2l["threw"] and r_n2l["kind"] == "save" and "确认帐号的续期没有完成" in (r_n2l["error"] or "")
              and r_n2l["loc"] == loc_leg0 and r_n2l["accessNull"] and r_n2l["liveNull"])

        # ---- 十六、几种绑定状态和拒绝的话（纯函数，照 server_test 的 bound_of 那一条，外加几种） ----
        U, U2 = fake.url, fake2.url

        def bo(cfg):
            return tuple(h("bound", url=U, cfg=cfg)["bound"])

        def rf(cfg, user, password):
            return h("refusal", url=U, cfg=cfg, user=user, password=password)["refusal"]

        def vw(text):
            return tuple(h("view", url=U, text=text)["bound"])
        check("Identity.of 认得出全新、认得出是谁、对不上、没记下是谁几种（和 server.py 的 bound_of 同一张表）",
              bo({})[0] == "none" and bo({"cursor": {}})[0] == "none"
              and bo({"user": ua, "authUrl": U}) == ("known", U, ua)
              and bo({"user": ua}) == ("known", U, ua)
              and bo({"cursor": {"bound": f"{U}|{ua}"}}) == ("known", U, ua)
              and bo({"user": ua, "authUrl": U, "cursor": {"bound": f"{U}|{ub}"}})[0] == "conflict"
              and bo({"user": "  "})[0] == "conflict" and bo({"user": 5})[0] == "conflict"
              and bo({"refresh": "rt-x"})[0] == "unknown" and bo({"cursor": "乱写"})[0] == "unknown"
              and bo({"relogin": "要重新登录"})[0] == "unknown" and bo({"authUrl": U})[0] == "unknown"
              and bo({"email": EA})[0] == "unknown" and bo({"email": EA, "user": ua, "relogin": "x"}) == ("known", U, ua))
        check("Identity.of 的边角：authUrl 不是字符串、user 是 0、游标是数组、项目地址两处对不上、游标的地址为空、user 没 authUrl 时取游标里同一人的地址",
              bo({"authUrl": 3})[0] == "conflict" and bo({"user": 0})[0] == "conflict" and bo({"cursor": []})[0] == "unknown"
              and bo({"user": ua, "authUrl": U, "cursor": {"bound": f"{U2}|{ua}"}})[0] == "conflict"
              and bo({"cursor": {"bound": f"|{ua}"}}) == ("known", "", ua)
              and bo({"user": ua, "cursor": {"bound": f"{U2}|{ua}"}}) == ("known", U2, ua)
              and bo({"user": ua, "cursor": {"bound": f"{U}|"}}) == ("known", U, ua)
              and bo({"refresh": ""})[0] == "none" and bo({"relogin": "", "email": "", "authUrl": None})[0] == "none")
        check("Identity.refusal：全新收、编号不对不收、没记下是谁只许续期补记、同一人收、别人和别的项目不收、对不上不收",
              rf({}, ua, True) is None and "认的帐号编号" in rf({}, "x", True) and "认的帐号编号" in rf({}, None, False)
              and rf({"refresh": "r"}, ua, False) is None and "没记下是哪个帐号" in rf({"refresh": "r"}, ua, True)
              and rf({"user": ua, "authUrl": U}, ua, True) is None and rf({"user": ua, "authUrl": U}, ua.upper(), True) is not None
              and "绑在一起" in rf({"user": ua, "authUrl": U}, ub, True) and "不是同一个" in rf({"user": ua, "authUrl": U}, ub, False)
              and "另一个同步项目" in rf({"user": ua, "authUrl": U2}, ua, True)
              and "前后对不上" in rf({"user": ua, "cursor": {"bound": f"{U}|{ub}"}}, ua, True))
        check("user_id 的样子：前后带空格、空字符串不认，大写的认",
              not h("userid", v=" " + ua)["userid"] and not h("userid", v="")["userid"] and h("userid", v=ua.upper())["userid"]
              and not h("userid", v=None)["userid"] and not h("userid", v=12)["userid"])
        check("Sync.idView：sync.json 里的 null 当作没有（user、email、游标是 null 的都还是全新），游标是对象才看 bound",
              vw('{"user": null, "email": ""}')[0] == "none" and vw('{"user": null, "relogin": "x"}')[0] == "unknown"
              and vw('{"cursor": null}')[0] == "none" and vw('{"cursor": {}}')[0] == "none" and vw('{"cursor": []}')[0] == "unknown"
              and vw(json.dumps({"user": ua, "cursor": {"bound": None}})) == ("known", U, ua)
              and vw(json.dumps({"authUrl": None, "user": ua})) == ("known", U, ua)
              and vw(json.dumps({"cursor": {"bound": f"{U}|{ub}"}, "user": ua, "authUrl": U}))[0] == "conflict")

        # ---- 十七、CYR-97 强制验收：未绑定且有访客作答或标记（覆盖首次保存失败、重启、缺 choice 0 请求拒绝） ----
        fake.insert("sync_reviews", ua, [{"t": now_ms(), "d": today, "item": "A-gev-cloud-rev", "ok": True}])
        fake.insert("sync_flags", ua, [{"t": now_ms(), "d": today, "item": "A-gev-cloud-flag", "kind": "unclear", "ans": "a"}])
        mk("guest-ev")
        answer("guest-ev", "G-ev-rev-1")
        flag("guest-ev", "G-ev-flag-1")
        blocker = block("guest-ev")
        n_rest_g = rest_n()
        # 显式 adopt 以触发写盘故障（保留 CYR-94 首次保存失败断言）
        r_ga_fail, det_ga_fail, st_ga_fail = login_ex("guest-ev", EA, PA, choice="adopt")
        answer("guest-ev", "G-ev-rev-2")
        flag("guest-ev", "G-ev-flag-2")
        st_ga_after = sync("guest-ev")
        restart("guest-ev")
        r_gb_fail, det_gb_fail, st_gb_fail = login_ex("guest-ev", EB, PB, choice="adopt")
        st_gb_after_fail = sync("guest-ev")
        shutil.rmtree(blocker)
        st_g_rec1 = sync("guest-ev")
        restart("guest-ev")
        st_g_rec2 = sync("guest-ev")
        g_revs = {"G-ev-rev-1", "G-ev-rev-2"}
        g_flags = {"G-ev-flag-1", "G-ev-flag-2"}
        a_gcloud = {"A-gev-cloud-rev", "A-gev-cloud-flag"}
        loc_g_pre_rev = local("guest-ev", "reviews.jsonl")
        loc_g_pre_flag = local("guest-ev", "flags.jsonl")
        check("CYR-97 验收（保存失败与重启阶段）：显式 adopt 触发写盘故障，A/B 首次保存失败（kind=save）并重启后仍未绑定、0 次数据请求，A 云端与本机访客记录各自独立",
              not ok_login(r_ga_fail) and det_ga_fail["body"].get("kind") == "save" and "登录没有完成" in said(r_ga_fail)
              and not ok_login(r_gb_fail) and det_gb_fail["body"].get("kind") == "save" and "登录没有完成" in said(r_gb_fail)
              and st_ga_fail["bound"] == "none" and st_gb_fail["bound"] == "none"
              and not st_ga_after["login"] and not st_gb_after_fail["login"]
              and not st_g_rec1["login"] and not st_g_rec2["login"] and st_g_rec2["bound"] == "none"
              and rest_n() == n_rest_g and not (root / "guest-ev" / "sync.json").exists()
              and g_revs <= loc_g_pre_rev and g_flags <= loc_g_pre_flag
              and not ((g_revs | g_flags) & (all_items(ua) | all_items(ub)))
              and not (a_gcloud & (loc_g_pre_rev | loc_g_pre_flag | all_items(ub))))

        rev_g_before = (root / "guest-ev" / "reviews.jsonl").read_bytes()
        flag_g_before = (root / "guest-ev" / "flags.jsonl").read_bytes()
        n_all_g = fake.count()
        r_gb_ok, det_gb_ok, st_gb_ok = login_ex("guest-ev", EB, PB)   # 不带 choice（原生旧入口）
        loc_g_post_rev = local("guest-ev", "reviews.jsonl")
        loc_g_post_flag = local("guest-ev", "flags.jsonl")
        b_up_revs = sorted(g_revs & items("sync_reviews", ub))
        b_up_flags = sorted(g_flags & items("sync_flags", ub))
        a_cloud_indep = ("A-gev-cloud-rev" in items("sync_reviews", ua)
                         and "A-gev-cloud-flag" in items("sync_flags", ua)
                         and not ((g_revs | g_flags) & all_items(ua))
                         and not (a_gcloud & (all_items(ub) | loc_g_post_rev | loc_g_post_flag)))
        g_local_kept = ((root / "guest-ev" / "reviews.jsonl").read_bytes() == rev_g_before
                        and (root / "guest-ev" / "flags.jsonl").read_bytes() == flag_g_before)
        g_auto = bool(b_up_revs or b_up_flags)
        g_choice_409 = (not ok_login(r_gb_ok) and det_gb_ok["status"] == 409
                        and det_gb_ok["body"]["ok"] is False
                        and det_gb_ok["body"].get("need") == "choice"
                        and det_gb_ok["body"].get("kind") == "choice"
                        and fake.count() == n_all_g
                        and not (root / "guest-ev" / "sync.json").exists()
                        and st_gb_ok["bound"] == "none" and not st_gb_ok["login"] and st_gb_ok["email"] is None)
        evidence["cyr97_guest_reviews_and_flags"] = {
            "b_login_ok": ok_login(r_gb_ok),
            "http_status": det_gb_ok["status"],
            "need": det_gb_ok["body"].get("need"),
            "kind": det_gb_ok["body"].get("kind"),
            "backend_requests_delta": fake.count() - n_all_g,
            "b_login_msg": said(r_gb_ok),
            "bound_after": st_gb_ok["bound"],
            "sync_json_exists": (root / "guest-ev" / "sync.json").exists(),
            "a_cloud_independent": a_cloud_indep,
            "local_guest_preserved_bytes": g_local_kept,
            "guest_reviews_auto_uploaded_to_b": b_up_revs,
            "guest_flags_auto_uploaded_to_b": b_up_flags,
            "auto_uploaded_to_b": g_auto,
            "finding": "已修复：缺 choice 时本地 409 need=choice 拦截，0 次后端请求、无绑定无身份残留、文件逐字节未变",
        }
        check("CYR-97 强制断言（AG-01 保存失败+重启后 B 缺 choice 登录）：本地 409 need=choice 拒绝，0 次鉴权与数据请求，无绑定无身份残留，本机作答与标记逐字节未变",
              g_choice_409 and a_cloud_indep and g_local_kept and not g_auto)

        # 17b 只有访客标记、没有 reviews.jsonl 的未绑定手机
        mk("guest-flag-only")
        flag("guest-flag-only", "G-fo-flag-1")
        blocker = block("guest-flag-only")
        n_rest_fo = rest_n()
        r_fo_a, det_fo_a, _ = login_ex("guest-flag-only", EA, PA, choice="adopt")
        restart("guest-flag-only")
        shutil.rmtree(blocker)
        st_fo_rec = sync("guest-flag-only")
        fo_pre_ok = (not ok_login(r_fo_a) and det_fo_a["body"].get("kind") == "save" and "登录没有完成" in said(r_fo_a)
                     and not st_fo_rec["login"] and st_fo_rec["bound"] == "none"
                     and rest_n() == n_rest_fo and not (root / "guest-flag-only" / "sync.json").exists()
                     and not (root / "guest-flag-only" / "reviews.jsonl").exists())
        flag_fo_before = (root / "guest-flag-only" / "flags.jsonl").read_bytes()
        n_all_fo = fake.count()
        r_fo_b, det_fo_b, st_fo_b = login_ex("guest-flag-only", EB, PB)   # 不带 choice
        fo_up_flags = sorted({"G-fo-flag-1"} & items("sync_flags", ub))
        fo_local_kept = ((root / "guest-flag-only" / "flags.jsonl").read_bytes() == flag_fo_before
                         and not (root / "guest-flag-only" / "reviews.jsonl").exists())
        fo_a_indep = ("G-fo-flag-1" not in all_items(ua)
                      and not (a_gcloud & (local("guest-flag-only", "reviews.jsonl") | local("guest-flag-only", "flags.jsonl") | all_items(ub))))
        fo_auto = bool(fo_up_flags)
        fo_choice_409 = (not ok_login(r_fo_b) and det_fo_b["status"] == 409
                         and det_fo_b["body"]["ok"] is False
                         and det_fo_b["body"].get("need") == "choice"
                         and det_fo_b["body"].get("kind") == "choice"
                         and fake.count() == n_all_fo
                         and not (root / "guest-flag-only" / "sync.json").exists()
                         and st_fo_b["bound"] == "none" and not st_fo_b["login"] and st_fo_b["email"] is None)
        evidence["cyr97_guest_flag_only"] = {
            "pre_recovery_unbound_zero_rest": fo_pre_ok,
            "b_login_ok": ok_login(r_fo_b),
            "http_status": det_fo_b["status"],
            "need": det_fo_b["body"].get("need"),
            "kind": det_fo_b["body"].get("kind"),
            "backend_requests_delta": fake.count() - n_all_fo,
            "bound_after": st_fo_b["bound"],
            "a_cloud_independent": fo_a_indep,
            "local_flag_preserved_bytes": fo_local_kept,
            "guest_flags_auto_uploaded_to_b": fo_up_flags,
            "auto_uploaded_to_b": fo_auto,
            "finding": "已修复：仅含 flags.jsonl（无 reviews.jsonl）时缺 choice 同样本地 409 need=choice、0 请求拦截",
        }
        check("CYR-97 强制断言（AG-02 仅访客标记、无作答文件）：缺 choice 同样 409 need=choice 拒绝，0 次后端请求，无绑定无身份残留，本机标记逐字节未变",
              fo_pre_ok and fo_choice_409 and fo_a_indep and fo_local_kept and not fo_auto)

        # ---- 十八、访客判定保守性（空白可直登；坏行、非法字节、不可读目录保守 0 请求拒绝；非法 choice 拒绝） ----
        mk("guest-ws")
        (root / "guest-ws" / "reviews.jsonl").write_bytes(b"  \t\r\n  \n")
        (root / "guest-ws" / "flags.jsonl").write_bytes(b"\n \t")
        ws_has = h("has_guest", dir=str(root / "guest-ws"))["hasGuest"]
        r_ws, det_ws, st_ws = login_ex("guest-ws", EB, PB)
        check("空白访客档案（reviews.jsonl 与 flags.jsonl 仅含空白字节）：hasGuestData 为假，不带 choice 可直接登录绑定（AG-06）",
              not ws_has and ok_login(r_ws) and det_ws["status"] == 200 and st_ws["bound"] == "known" and sj("guest-ws").get("user") == ub)

        mk("guest-badline")
        (root / "guest-badline" / "reviews.jsonl").write_bytes(b"{not-valid-json\n")
        bad_before = (root / "guest-badline" / "reviews.jsonl").read_bytes()
        n_bad = fake.count()
        r_bad, det_bad, st_bad = login_ex("guest-badline", EB, PB)
        check("reviews.jsonl 仅有坏行：保守判定有本机内容，缺 choice 本地 409 need=choice，0 次请求，文件逐字节不变",
              h("has_guest", dir=str(root / "guest-badline"))["hasGuest"]
              and not ok_login(r_bad) and det_bad["status"] == 409 and det_bad["body"].get("need") == "choice"
              and fake.count() == n_bad and not (root / "guest-badline" / "sync.json").exists()
              and st_bad["bound"] == "none" and (root / "guest-badline" / "reviews.jsonl").read_bytes() == bad_before)

        mk("guest-badflag")
        (root / "guest-badflag" / "flags.jsonl").write_bytes(b"\xff\xfe\n")
        badf_before = (root / "guest-badflag" / "flags.jsonl").read_bytes()
        n_badf = fake.count()
        r_badf, det_badf, _ = login_ex("guest-badflag", EB, PB)
        check("flags.jsonl 含非法 UTF-8 坏字节：保守拦截 409 need=choice，0 次请求，文件逐字节不变",
              h("has_guest", dir=str(root / "guest-badflag"))["hasGuest"]
              and not ok_login(r_badf) and det_badf["status"] == 409 and det_badf["body"].get("need") == "choice"
              and fake.count() == n_badf and not (root / "guest-badflag" / "sync.json").exists()
              and (root / "guest-badflag" / "flags.jsonl").read_bytes() == badf_before)

        mk("guest-unreadable")
        (root / "guest-unreadable" / "reviews.jsonl").mkdir()   # 用目录顶替文件，制造无法读取普通文件
        n_unr = fake.count()
        r_unr, det_unr, st_unr = login_ex("guest-unreadable", EB, PB)
        check("reviews.jsonl 无法按普通文件读取：保守拦截 409 need=choice，0 次请求，无绑定无 sync.json",
              h("has_guest", dir=str(root / "guest-unreadable"))["hasGuest"]
              and not ok_login(r_unr) and det_unr["status"] == 409 and det_unr["body"].get("need") == "choice"
              and fake.count() == n_unr and not (root / "guest-unreadable" / "sync.json").exists() and st_unr["bound"] == "none")

        mk("guest-badchoice")
        n_bc = fake.count()
        r_bc, det_bc, _ = login_ex("guest-badchoice", EB, PB, choice="bogus")
        r_bn, det_bn, _ = login_ex("guest-badchoice", EB, PB, choice="new")
        check("单 Sync 传未知 choice 或绕过 ProfileStore 传 new：本地拒绝 0 次请求，绝不默认 adopt",
              not ok_login(r_bc) and det_bc["status"] == 400 and det_bc["body"].get("kind") == "choice"
              and not ok_login(r_bn) and det_bn["status"] == 409 and det_bn["body"].get("need") == "choice"
              and fake.count() == n_bc and not (root / "guest-badchoice" / "sync.json").exists())

        # ---- ProfileStore 辅助函数 ----
        def ps_dir(name):
            return root / ("ps-" + name)

        def ps_new(name, url=None, offline=False, reset_dir=True):
            d = ps_dir(name)
            if reset_dir:
                d.mkdir()
            kw = {"name": name, "dir": str(d), "offline": offline}
            if not offline:
                kw["url"] = url or fake.url
                kw["key"] = fake.key
            return h("ps_new", **kw)

        def ps_restart(name, url=None, offline=False):
            return ps_new(name, url=url, offline=offline, reset_dir=False)

        def poll_ps_login(name, ticket, timeout=20.0):
            end = time.time() + timeout
            while time.time() < end:
                r = h("ps_login_poll", name=name, ticket=ticket)
                if r["done"]:
                    return r["result"]
                time.sleep(0.02)
            raise RuntimeError("ps_login_poll 超时")

        def line_rev(item):
            return json.dumps({"t": now_ms(), "d": today, "item": item, "ok": True}, ensure_ascii=False) + "\n"

        def line_flag(item):
            return json.dumps({"t": now_ms(), "d": today, "item": item, "kind": "audio", "ans": "x"}, ensure_ascii=False) + "\n"

        def dir_items(d, fname):
            p = Path(d) / fname
            return {json.loads(x)["item"] for x in p.read_bytes().split(b"\n") if x.strip()} if p.exists() else set()

        # ---- 十九、TOCTOU 竞争保护：空访客无 choice 等待鉴权期间新增作答或标记，落盘前二次检查阻止自动合并 ----
        for kind_t, fname_t, payload_t, item_t in (
            ("作答", "reviews.jsonl", line_rev("TOCTOU-rev-1"), "TOCTOU-rev-1"),
            ("标记", "flags.jsonl", line_flag("TOCTOU-flag-1"), "TOCTOU-flag-1"),
        ):
            ps_name = "toctou-" + ("rev" if kind_t == "作答" else "flag")
            init_t = ps_new(ps_name)
            tok_t = init_t["open"]
            in_auth = threading.Event()
            go_auth = threading.Event()

            def on_tok_toctou(grant, body, _in=in_auth, _go=go_auth):
                if grant == "password":
                    _in.set()
                    _go.wait(10.0)

            fake.on_token = on_tok_toctou
            n_rest_t = rest_n()
            tkt_t = h("ps_login_start", name=ps_name, open=tok_t, email=EB, password=PB)["ticket"]
            hit_auth = in_auth.wait(10.0)
            # 在等待鉴权期间（不持全局锁）通过正常原生写入口追加记录
            ap_t = h("ps_append", name=ps_name, open=tok_t, file=fname_t, text=payload_t)
            go_auth.set()
            res_t = poll_ps_login(ps_name, tkt_t)
            fake.on_token = None
            st_t = h("ps_sync_status", name=ps_name, open=tok_t, hasOpen=True)["resp"]["body"]
            check(f"TOCTOU 防护（等待鉴权期间新增{kind_t}）：写入口不被全局锁卡住，首次绑定前再次核对并返回 409 need=choice，0 次数据请求、不留会话、不自动合并",
                  hit_auth and ap_t["status"] == 200
                  and res_t["status"] == 409 and res_t["body"]["ok"] is False
                  and res_t["body"].get("need") == "choice" and res_t["body"].get("kind") == "choice"
                  and rest_n() == n_rest_t and not (ps_dir(ps_name) / "sync.json").exists()
                  and st_t["bound"] == "none" and not st_t["login"] and st_t["email"] is None
                  and item_t in dir_items(ps_dir(ps_name), fname_t) and item_t not in all_items(ub))

        # ---- 二十、访客明确选择：取消（AG-05）、独立档案 choice=new 含失败重试与成功切换（AG-03）、明确并入 choice=adopt（AG-04） ----
        init_c = ps_new("choice-flow")
        tok_c = init_c["open"]
        pid_legacy = init_c["current"]
        h("ps_append", name="choice-flow", open=tok_c, file="reviews.jsonl", text=line_rev("CF-guest-rev-1"))
        h("ps_append", name="choice-flow", open=tok_c, file="flags.jsonl", text=line_flag("CF-guest-flag-1"))
        idx_before_cancel = (ps_dir("choice-flow") / "profiles.json").read_bytes()
        rev_guest_bytes = (ps_dir("choice-flow") / "reviews.jsonl").read_bytes()
        flag_guest_bytes = (ps_dir("choice-flow") / "flags.jsonl").read_bytes()
        n_cancel = fake.count()
        # 取消：不调 login，离线继续答 1 题，0 次后端请求
        h("ps_append", name="choice-flow", open=tok_c, file="reviews.jsonl", text=line_rev("CF-guest-rev-2"))
        rev_guest_bytes = (ps_dir("choice-flow") / "reviews.jsonl").read_bytes()
        check("AG-05 访客取消登录：0 次后端请求，profiles.json 不变，无 sync.json，可继续离线作答",
              fake.count() == n_cancel and (ps_dir("choice-flow") / "profiles.json").read_bytes() == idx_before_cancel
              and not (ps_dir("choice-flow") / "sync.json").exists()
              and {"CF-guest-rev-1", "CF-guest-rev-2"} <= dir_items(ps_dir("choice-flow"), "reviews.jsonl"))

        # choice="new" 密码错误：原访客档案逐字节不动，新建的空档案保留供重试，不自动切换
        r_new_bad = h("ps_login", name="choice-flow", open=tok_c, email=EB, password="wrong-pass", choice="new", pname="小B")["resp"]
        pid_b_created = r_new_bad["body"].get("created")
        check("AG-03 choice=new 密码错误：原访客文件逐字节不动，新建空档案保留（created）且不切换，B 云端 0 条访客记录",
              r_new_bad["status"] == 200 and r_new_bad["body"]["ok"] is False
              and r_new_bad["body"].get("switched") is False and bool(pid_b_created)
              and (ps_dir("choice-flow") / "reviews.jsonl").read_bytes() == rev_guest_bytes
              and (ps_dir("choice-flow") / "flags.jsonl").read_bytes() == flag_guest_bytes
              and not (ps_dir("choice-flow") / "sync.json").exists()
              and (ps_dir("choice-flow") / f"p-{pid_b_created}").is_dir()
              and not (ps_dir("choice-flow") / f"p-{pid_b_created}" / "sync.json").exists())

        # 按约定重试：先打开刚建好的空档案再登录，不重复造空壳
        r_open_b = h("ps_open", name="choice-flow", open=tok_c, pid=pid_b_created)
        tok_b_retry = r_open_b["open"]
        r_retry_ok = h("ps_login", name="choice-flow", open=tok_b_retry, email=EB, password=PB)["resp"]
        check("AG-03 失败后打开 created 空档案重试正确密码：直接绑定 B 成功，档案数不膨胀，原访客文件仍未上传给 B",
              r_open_b["status"] == 200 and r_retry_ok["status"] == 200 and r_retry_ok["body"]["ok"] is True
              and len(h("ps_profiles", name="choice-flow")["resp"]["body"]["profiles"]) == 2
              and (ps_dir("choice-flow") / "reviews.jsonl").read_bytes() == rev_guest_bytes
              and not ({"CF-guest-rev-1", "CF-guest-rev-2", "CF-guest-flag-1"} & all_items(ub)))

        # choice="new" 一次成功：新建独立空档案并自动切换，拉取目标账号云端，原访客逐字节不变
        fake.insert("sync_reviews", uc, [{"t": now_ms(), "d": today, "item": "C-cloud-only-1", "ok": True}])
        init_n2 = ps_new("choice-new-ok")
        tok_n2 = init_n2["open"]
        h("ps_append", name="choice-new-ok", open=tok_n2, file="reviews.jsonl", text=line_rev("CN2-guest-rev"))
        h("ps_append", name="choice-new-ok", open=tok_n2, file="flags.jsonl", text=line_flag("CN2-guest-flag"))
        cn2_rev_b = (ps_dir("choice-new-ok") / "reviews.jsonl").read_bytes()
        cn2_flag_b = (ps_dir("choice-new-ok") / "flags.jsonl").read_bytes()
        r_n2 = h("ps_login", name="choice-new-ok", open=tok_n2, email=EC, password=PC, choice="new", pname="学习者C")["resp"]
        pid_c_new = r_n2["body"].get("created")
        tok_c_new = r_n2["body"].get("open")
        check("AG-03 choice=new 一次成功：新建独立档案并自动切换（switched=true、新 open 凭证），只拉 C 云端；原访客档案逐字节不变且 C 云端 0 条访客记录",
              r_n2["status"] == 200 and r_n2["body"]["ok"] is True and r_n2["body"].get("switched") is True
              and bool(pid_c_new) and bool(tok_c_new) and tok_c_new != tok_n2
              and "C-cloud-only-1" in dir_items(ps_dir("choice-new-ok") / f"p-{pid_c_new}", "reviews.jsonl")
              and not ({"CN2-guest-rev", "CN2-guest-flag"} & all_items(uc))
              and (ps_dir("choice-new-ok") / "reviews.jsonl").read_bytes() == cn2_rev_b
              and (ps_dir("choice-new-ok") / "flags.jsonl").read_bytes() == cn2_flag_b
              and not (ps_dir("choice-new-ok") / "sync.json").exists())

        # AG-04 明确 choice="adopt"：原访客作答与标记合并到目标账号，之后其他账号登录被拒
        init_ad = ps_new("choice-adopt")
        tok_ad = init_ad["open"]
        h("ps_append", name="choice-adopt", open=tok_ad, file="reviews.jsonl", text=line_rev("AD-guest-rev-1"))
        h("ps_append", name="choice-adopt", open=tok_ad, file="flags.jsonl", text=line_flag("AD-guest-flag-1"))
        r_ad = h("ps_login", name="choice-adopt", open=tok_ad, email=EC, password=PC, choice="adopt")["resp"]
        r_ad_swap = h("ps_login", name="choice-adopt", open=tok_ad, email=EA, password=PA)["resp"]
        check("AG-04 访客明确选 adopt：绑定 C 并上传原有作答与标记到 C，A/B 云端不受影响；之后 A 登录该档案被拒（kind=identity）",
              r_ad["status"] == 200 and r_ad["body"]["ok"] is True
              and "AD-guest-rev-1" in items("sync_reviews", uc) and "AD-guest-flag-1" in items("sync_flags", uc)
              and not ({"AD-guest-rev-1", "AD-guest-flag-1"} & (all_items(ua) | all_items(ub)))
              and r_ad_swap["body"]["ok"] is False and r_ad_swap["body"].get("kind") == "identity")

        # ---- 二十一、跨档案绑定唯一性 elsewhere（AG-07）与归属不明 unknown/conflict 保护（AG-08） ----
        init_ew = ps_new("elsewhere")
        tok_ew1 = init_ew["open"]
        pid_ew1 = init_ew["current"]
        h("ps_login", name="elsewhere", open=tok_ew1, email=EA, password=PA)
        sj_ew1_before = (ps_dir("elsewhere") / "sync.json").read_bytes()
        # 在新建的空档案里登录同一账号 A -> 拒绝并返回 elsewhere=pid_ew1
        pid_ew2 = h("ps_create", name="elsewhere", open=tok_ew1, pname="空档2")["id"]
        tok_ew2 = h("ps_open", name="elsewhere", open=tok_ew1, pid=pid_ew2)["open"]
        r_ew_dup = h("ps_login", name="elsewhere", open=tok_ew2, email=EA, password=PA)["resp"]
        # choice="new" 撞到已有账号 A -> 同样拒绝并返回 elsewhere=pid_ew1
        r_ew_new = h("ps_login", name="elsewhere", open=tok_ew2, email=EA, password=PA, choice="new", pname="撞档3")["resp"]
        pid_ew3 = r_ew_new["body"].get("created")
        check("AG-07 跨档案 elsewhere：另一份空档案及 choice=new 登录已绑定账号 A 均被拒并返回 elsewhere=<A档案ID>，原档案与新档案 sync.json 均不受污染",
              r_ew_dup["status"] == 200 and r_ew_dup["body"]["ok"] is False
              and r_ew_dup["body"].get("kind") == "identity" and r_ew_dup["body"].get("elsewhere") == pid_ew1
              and not (ps_dir("elsewhere") / f"p-{pid_ew2}" / "sync.json").exists()
              and r_ew_new["body"]["ok"] is False and r_ew_new["body"].get("kind") == "identity"
              and r_ew_new["body"].get("elsewhere") == pid_ew1 and r_ew_new["body"].get("switched") is False
              and bool(pid_ew3) and not (ps_dir("elsewhere") / f"p-{pid_ew3}" / "sync.json").exists()
              and (ps_dir("elsewhere") / "sync.json").read_bytes() == sj_ew1_before)

        # AG-08：归属不明（unknown）带 adopt 也拒绝密码登录；原令牌续期认出账号撞到另一档案 Q 时也拒收；但可 choice="new" 新建档案登 B
        init_unk = ps_new("unknown-multi")
        tok_u1 = init_unk["open"]
        pid_u1 = init_unk["current"]
        h("ps_login", name="unknown-multi", open=tok_u1, email=EA, password=PA)
        cfg_u1 = json.loads((ps_dir("unknown-multi") / "sync.json").read_text(encoding="utf-8"))
        # 造一份已绑定 A 的第二份档案 Q（先登出/保留 rt_a 给旧档，改旧档为 unknown 无 user）
        cfg_u1_unk = {"refresh": cfg_u1["refresh"], "authUrl": fake.url}
        pid_u2 = h("ps_create", name="unknown-multi", open=tok_u1, pname="A的正档")["id"]
        (ps_dir("unknown-multi") / f"p-{pid_u2}" / "sync.json").write_text(
            json.dumps({"user": ua, "authUrl": fake.url, "email": EA}, ensure_ascii=False), encoding="utf-8")
        (ps_dir("unknown-multi") / "sync.json").write_text(json.dumps(cfg_u1_unk, ensure_ascii=False), encoding="utf-8")
        (ps_dir("unknown-multi") / "reviews.jsonl").write_text(line_rev("UNK-old-1"), encoding="utf-8")
        ps_restart("unknown-multi")   # 2 份档案重启停在选择页
        tok_u1r = h("ps_open", name="unknown-multi", pid=pid_u1)["open"]
        u1_sj_before = (ps_dir("unknown-multi") / "sync.json").read_bytes()
        # 1) unknown 档案续期认出 A 但撞到 pid_u2：拒收（kind=identity），本轮不重试续期、一行不推
        n_ref_unk = fake.count("POST", "/auth/v1/token?grant_type=refresh_token")
        st_unk_sync = h("ps_sync", name="unknown-multi", open=tok_u1r, full=True)["sync"]
        ref_after_unk_sync = fake.count("POST", "/auth/v1/token?grant_type=refresh_token")
        # 2) unknown 档案即使带 choice="adopt" 也禁止用密码登录认领
        r_unk_adopt = h("ps_login", name="unknown-multi", open=tok_u1r, email=EB, password=PB, choice="adopt")["resp"]
        # 3) 从 unknown 档案选 choice="new" 登录 B 成功且 B 云端 0 条旧记录，unknown 原件不动
        r_unk_new = h("ps_login", name="unknown-multi", open=tok_u1r, email=EB, password=PB, choice="new", pname="B独立档")["resp"]
        check("AG-08 归属不明（unknown）保护：续期撞到另一档案 Q 时拒收不重试不推；密码登录带 adopt 也拒；choice=new 新建独立档登 B 成功且 B 云端 0 条旧记录",
              st_unk_sync["kind"] == "identity" and "另一份档案" in (st_unk_sync["error"] or "")
              and ref_after_unk_sync == n_ref_unk + 1
              and "UNK-old-1" not in all_items(ua) and (ps_dir("unknown-multi") / "sync.json").read_bytes() == u1_sj_before
              and r_unk_adopt["body"]["ok"] is False and r_unk_adopt["body"].get("kind") == "identity"
              and r_unk_new["body"]["ok"] is True and r_unk_new["body"].get("switched") is True
              and "UNK-old-1" not in all_items(ub) and (ps_dir("unknown-multi") / "sync.json").read_bytes() == u1_sj_before)

        # ---- 二十二、并发 choice=new 唯一性竞争 & 慢网 choice=new 期间切档不阻塞、不强切（无全局锁联网） ----
        init_race = ps_new("race-new")
        tok_race = init_race["open"]
        bar = threading.Barrier(2, timeout=10.0)

        def on_tok_barrier(grant, body):
            if grant == "password" and body.get("email") == EA:
                bar.wait()

        fake.on_token = on_tok_barrier
        tkt_r1 = h("ps_login_start", name="race-new", open=tok_race, email=EA, password=PA, choice="new", pname="并发1")["ticket"]
        tkt_r2 = h("ps_login_start", name="race-new", open=tok_race, email=EA, password=PA, choice="new", pname="并发2")["ticket"]
        res_r1 = poll_ps_login("race-new", tkt_r1)
        res_r2 = poll_ps_login("race-new", tkt_r2)
        fake.on_token = None
        wins = [r for r in (res_r1, res_r2) if r["body"]["ok"] is True]
        loses = [r for r in (res_r1, res_r2) if r["body"]["ok"] is False]
        win_pid = wins[0]["body"]["created"] if wins else None
        lose_pid = loses[0]["body"]["created"] if loses else None
        # 重启后核对落盘结果一致：只有胜者绑定了 A，败者仍未绑定
        re_race = ps_restart("race-new")
        race_kinds = {p["id"]: p["kind"] for p in re_race["profiles"]["body"]["profiles"]}
        check("并发 choice=new 登录同一账号 A：原子查重落盘，最多 1 份成功绑定，另 1 份报 elsewhere=<胜者ID> 且无 sync.json、重启后一致",
              len(wins) == 1 and len(loses) == 1
              and loses[0]["body"].get("kind") == "identity" and loses[0]["body"].get("elsewhere") == win_pid
              and loses[0]["body"].get("switched") is False
              and (ps_dir("race-new") / f"p-{win_pid}" / "sync.json").exists()
              and not (ps_dir("race-new") / f"p-{lose_pid}" / "sync.json").exists()
              and race_kinds.get(win_pid) == "known" and race_kinds.get(lose_pid) == "none")

        # 慢网 choice="new" 期间切换档案：证明不持 PROFILE_LOCK 等网络，且慢网回来后不强行切走（switched=false）
        init_ms = ps_new("mid-switch")
        tok_ms1 = init_ms["open"]
        pid_ms2 = h("ps_create", name="mid-switch", open=tok_ms1, pname="目标档")["id"]
        in_ms = threading.Event()
        go_ms = threading.Event()

        def on_tok_ms(grant, body):
            if grant == "password" and body.get("email") == EB:
                in_ms.set()
                go_ms.wait(10.0)

        fake.on_token = on_tok_ms
        tkt_ms = h("ps_login_start", name="mid-switch", open=tok_ms1, email=EB, password=PB, choice="new", pname="慢网B")["ticket"]
        hit_ms = in_ms.wait(10.0)
        t_sw0 = time.time()
        r_sw_mid = h("ps_open", name="mid-switch", open=tok_ms1, pid=pid_ms2)   # 如果联网持了全局锁，这里会死锁或卡满 10 秒
        sw_took = time.time() - t_sw0
        go_ms.set()
        res_ms = poll_ps_login("mid-switch", tkt_ms)
        fake.on_token = None
        cur_after_ms = h("ps_state", name="mid-switch", hasOpen=False)
        check("慢网 choice=new 期间用户切到别的档案：切档不被全局锁阻塞，登录后返回 ok=true、switched=false，不强行切走当前档案",
              hit_ms and r_sw_mid["status"] == 200 and sw_took < 2.0
              and res_ms["status"] == 200 and res_ms["body"]["ok"] is True
              and res_ms["body"].get("switched") is False and bool(res_ms["body"].get("created"))
              and cur_after_ms["current"] == pid_ms2)

        # ---- 二十三、A→B→A 隔离、打开凭证拦截、迟到同步只写原目录、退出同步、新档案拒收旧种子 ----
        init_aba = ps_new("aba")
        pid_a = init_aba["current"]
        tok_a1 = init_aba["open"]
        h("ps_login", name="aba", open=tok_a1, email=EA, password=PA)
        h("ps_append", name="aba", open=tok_a1, file="reviews.jsonl", text=line_rev("ABA-A-1"))
        h("ps_append", name="aba", open=tok_a1, file="flags.jsonl", text=line_flag("ABA-A-flag-1"))
        h("ps_sync", name="aba", open=tok_a1, full=True)
        pid_b = h("ps_create", name="aba", open=tok_a1, pname="B档")["id"]
        tok_b1 = h("ps_open", name="aba", open=tok_a1, pid=pid_b)["open"]
        # 用 A 的旧凭证写、读状态、读同步状态、切换 -> 一律 409 kind="profile"
        old_w = h("ps_append", name="aba", open=tok_a1, file="reviews.jsonl", text=line_rev("OLD-TOK"))
        old_st = h("ps_state", name="aba", open=tok_a1, hasOpen=True)
        old_sy = h("ps_sync_status", name="aba", open=tok_a1, hasOpen=True)["resp"]
        no_hdr = h("ps_append", name="aba", file="reviews.jsonl", text=line_rev("NO-HDR"))
        check("AG-10 打开凭证门禁：切到 B 后用 A 的旧凭证写入/读状态回 409 kind=profile，多档案省略凭证回 409 need=header",
              old_w["status"] == 409 and old_w["body"].get("kind") == "profile"
              and old_st["status"] == 409 and old_st["body"].get("kind") == "profile"
              and old_sy["status"] == 409 and old_sy["body"].get("kind") == "profile"
              and no_hdr["status"] == 409 and no_hdr["body"].get("need") == "header"
              and "OLD-TOK" not in dir_items(ps_dir("aba"), "reviews.jsonl")
              and "OLD-TOK" not in dir_items(ps_dir("aba") / f"p-{pid_b}", "reviews.jsonl"))

        # B 登录并作答，再切回 A（复用同一 Sync 实例）
        h("ps_login", name="aba", open=tok_b1, email=EB, password=PB)
        h("ps_append", name="aba", open=tok_b1, file="reviews.jsonl", text=line_rev("ABA-B-1"))
        h("ps_sync", name="aba", open=tok_b1, full=True)
        tok_a2 = h("ps_open", name="aba", open=tok_b1, pid=pid_a)["open"]
        old_a_again = h("ps_append", name="aba", open=tok_a1, file="reviews.jsonl", text=line_rev("OLD-A-AGAIN"))
        h("ps_append", name="aba", open=tok_a2, file="reviews.jsonl", text=line_rev("ABA-A-2"))
        h("ps_sync", name="aba", open=tok_a2, full=True)
        check("A→B→A 多档案隔离与旧凭证永久作废：切回 A 后产生新凭证（旧 A 凭证仍 409），A/B 本机目录与云端零交叉",
              tok_a2 != tok_a1 and old_a_again["status"] == 409
              and {"ABA-A-1", "ABA-A-2"} <= items("sync_reviews", ua) and "ABA-A-flag-1" in items("sync_flags", ua)
              and "ABA-B-1" in items("sync_reviews", ub)
              and not any(i.startswith("ABA-A-") for i in all_items(ub) | dir_items(ps_dir("aba") / f"p-{pid_b}", "reviews.jsonl"))
              and not any(i.startswith("ABA-B-") for i in all_items(ua) | dir_items(ps_dir("aba"), "reviews.jsonl")))

        # AG-10 迟到请求：拖住 A 的推送并立刻切到 B，迟到回应只写回 A 目录，B 目录和 B 云端 0 条 A 数据
        in_push = threading.Event()
        go_push = threading.Event()

        def on_rest_late(method, path):
            if method == "POST" and path.endswith("/sync_reviews"):
                in_push.set()
                go_push.wait(10.0)

        with (ps_dir("aba") / "reviews.jsonl").open("a", encoding="utf-8", newline="\n") as f_late:
            f_late.write(line_rev("ABA-A-LATE"))
        fake.on_rest = on_rest_late
        late_start = h("ps_sync", name="aba", open=tok_a2, full=True, wait=False)
        hit_push = in_push.wait(10.0)
        t_sw_late = time.time()
        tok_b2 = h("ps_open", name="aba", open=tok_a2, pid=pid_b)["open"]   # 立刻切到 B，不等 A 慢网
        sw_late_took = time.time() - t_sw_late
        go_push.set()
        h("ps_slot_wait", name="aba", pid=pid_a, ticket=late_start["ticket"])
        fake.on_rest = None
        check("AG-10 迟到同步回应：拖住 A 推送并立即切到 B（不阻塞），A 迟到回应只写 A 目录与 A 云端，B 目录与 B 云端 0 条 A 数据",
              hit_push and sw_late_took < 2.0 and "ABA-A-LATE" in items("sync_reviews", ua)
              and "ABA-A-LATE" not in all_items(ub)
              and "ABA-A-LATE" not in dir_items(ps_dir("aba") / f"p-{pid_b}", "reviews.jsonl"))

        # 新开档案拒收旧种子，旧档案（legacy=true）照常接收旧种子
        seed_b = h("ps_seed", name="aba", open=tok_b2, file="reviews.jsonl", text=line_rev("SEED-LEGACY-ONLY"))
        tok_a3 = h("ps_open", name="aba", open=tok_b2, pid=pid_a)["open"]
        seed_a = h("ps_seed", name="aba", open=tok_a3, file="reviews.jsonl", text=line_rev("SEED-LEGACY-ONLY"))
        check("旧种子门禁：新开档案（legacy=false）不接受旧种子（added=0 且不写盘），旧档案（legacy=true）可补入旧种子",
              seed_b["status"] == 200 and seed_b["added"] == 0
              and "SEED-LEGACY-ONLY" not in dir_items(ps_dir("aba") / f"p-{pid_b}", "reviews.jsonl")
              and seed_a["status"] == 200 and seed_a["added"] == 1
              and "SEED-LEGACY-ONLY" in dir_items(ps_dir("aba"), "reviews.jsonl"))

        # 退出同步（logout）：只删 refresh，保留 user/authUrl/email/游标与记录；B 仍被拒，A 可重登；空访客退出不写 sync.json
        cur_a_before = json.loads((ps_dir("aba") / "sync.json").read_text(encoding="utf-8"))["cursor"]
        r_lo_a = h("ps_logout", name="aba", open=tok_a3)["resp"]
        sj_after_lo = json.loads((ps_dir("aba") / "sync.json").read_text(encoding="utf-8"))
        r_b_after_lo = h("ps_login", name="aba", open=tok_a3, email=EB, password=PB)["resp"]
        r_a_after_lo = h("ps_login", name="aba", open=tok_a3, email=EA, password=PA)["resp"]
        pid_g_lo = h("ps_create", name="aba", open=tok_a3, pname="访客退出测试")["id"]
        tok_g_lo = h("ps_open", name="aba", open=tok_a3, pid=pid_g_lo)["open"]
        r_lo_g = h("ps_logout", name="aba", open=tok_g_lo)["resp"]
        check("退出同步（logout）：删 refresh 留 user/游标/relogin，B 登被拒，A 重登成功且游标不变；从未登录访客退出不写 sync.json",
              r_lo_a["status"] == 200 and r_lo_a["body"]["ok"] is True
              and "refresh" not in sj_after_lo and sj_after_lo.get("user") == ua and sj_after_lo.get("relogin")
              and sj_after_lo.get("cursor") == cur_a_before
              and r_lo_a["body"]["sync"]["login"] is False and r_lo_a["body"]["sync"]["needLogin"] is True
              and r_b_after_lo["body"]["ok"] is False and r_b_after_lo["body"].get("kind") == "identity"
              and r_a_after_lo["body"]["ok"] is True
              and r_lo_g["body"]["ok"] is True and not (ps_dir("aba") / f"p-{pid_g_lo}" / "sync.json").exists())

        # ---- 二十四、重启行为与临时文件清理（1 份自动打开；2 份以上停在选择页，resumed 0 请求） ----
        (ps_dir("aba") / "profiles.json.tmp").write_text("stale", encoding="utf-8")
        (ps_dir("aba") / "sync.json.tmp").write_text("stale", encoding="utf-8")
        (ps_dir("aba") / f"p-{pid_b}" / "sync.json.tmp").write_text("stale", encoding="utf-8")
        n_re_aba = fake.count()
        re_aba = ps_restart("aba")
        h("ps_resumed", name="aba")
        st_pick = h("ps_state", name="aba", hasOpen=False)
        w_pick = h("ps_append", name="aba", file="reviews.jsonl", text=line_rev("NO-OPEN"))
        check("AG-10 多档案重启与临时文件清理：清理全部 .tmp，2+ 档案启动停在选择页（current=null），resumed 0 请求，未打开写入回 409 need=open",
              not (ps_dir("aba") / "profiles.json.tmp").exists()
              and not (ps_dir("aba") / "sync.json.tmp").exists()
              and not (ps_dir("aba") / f"p-{pid_b}" / "sync.json.tmp").exists()
              and re_aba["current"] is None and re_aba["open"] is None
              and st_pick["status"] == 200 and st_pick["current"] is None
              and w_pick["status"] == 409 and w_pick["body"].get("need") == "open"
              and fake.count() == n_re_aba)

        # 关闭档案回到选择页，且 profiles.json 记下 closedAt
        tok_b3 = h("ps_open", name="aba", pid=pid_b)["open"]
        r_cl = h("ps_close", name="aba", open=tok_b3)
        b_info = next(p for p in r_cl["profiles"] if p["id"] == pid_b)
        check("关闭档案（close）回到选择页并写入 closedAt，旧凭证失效",
              r_cl["status"] == 200 and b_info["closedAt"] > 0
              and h("ps_state", name="aba", open=tok_b3, hasOpen=True)["status"] == 409)

        # ---- 二十五、存储失败（profiles.json 写不进、单人首次降级）与恢复态（AG-09） ----
        # 25a 首次单人升级时 profiles.json 写不进：允许内存态继续使用旧档案，但禁止新建第二份档案（503）
        d_vol = ps_dir("vol-upgrade")
        d_vol.mkdir()
        (d_vol / "reviews.jsonl").write_text(line_rev("VOL-OLD-1"), encoding="utf-8")
        blk_vol = d_vol / "profiles.json.tmp"
        blk_vol.mkdir()
        (blk_vol / "keep").write_text("x", encoding="utf-8")
        init_vol = ps_new("vol-upgrade", reset_dir=False)
        r_vol_read = h("ps_read", name="vol-upgrade", file="reviews.jsonl", hasOpen=False)
        r_vol_new = h("ps_create", name="vol-upgrade", open=init_vol["open"], pname="禁止新建")
        r_vol_lnew = h("ps_login", name="vol-upgrade", open=init_vol["open"], email=EB, password=PB, choice="new", pname="禁止")["resp"]
        shutil.rmtree(blk_vol)
        check("AG-09 首次单人升级写索引失败：允许内存态继续打开旧档案读写并带 note 提示，但新建档案与 choice=new 回 503 且不留 p-* 目录",
              init_vol["volatile"] is True and bool(init_vol["note"]) and init_vol["current"] is not None
              and r_vol_read["status"] == 200 and "VOL-OLD-1" in r_vol_read["text"]
              and r_vol_new["status"] == 503 and r_vol_lnew["status"] == 503
              and not any(p.name.startswith("p-") for p in d_vol.iterdir()))

        # 25b 正常档案库遇到 profiles.json 写不进：新建回 500 并收回空目录，切换/关闭回 500 且原状不变
        init_idxw = ps_new("idx-write-fail")
        tok_iw = init_idxw["open"]
        pid_iw2 = h("ps_create", name="idx-write-fail", open=tok_iw, pname="档2")["id"]
        idx_iw_before = (ps_dir("idx-write-fail") / "profiles.json").read_bytes()
        pdirs_before = sorted(p.name for p in ps_dir("idx-write-fail").iterdir() if p.name.startswith("p-"))
        blk_iw = ps_dir("idx-write-fail") / "profiles.json.tmp"
        blk_iw.mkdir()
        (blk_iw / "keep").write_text("x", encoding="utf-8")
        r_iw_new = h("ps_create", name="idx-write-fail", open=tok_iw, pname="写不进3")
        r_iw_open = h("ps_open", name="idx-write-fail", open=tok_iw, pid=pid_iw2)
        r_iw_close = h("ps_close", name="idx-write-fail", open=tok_iw)
        shutil.rmtree(blk_iw)
        pdirs_after = sorted(p.name for p in ps_dir("idx-write-fail").iterdir() if p.name.startswith("p-"))
        check("AG-09 profiles.json 写不进：新建回 500 并收回刚建的空目录，切换与关闭回 500，索引与当前会话原状不变",
              r_iw_new["status"] == 500 and r_iw_open["status"] == 500 and r_iw_close["status"] == 500
              and pdirs_after == pdirs_before
              and (ps_dir("idx-write-fail") / "profiles.json").read_bytes() == idx_iw_before
              and h("ps_state", name="idx-write-fail", open=tok_iw, hasOpen=True)["status"] == 200)

        # 25c 目标目录不见了：open 回 409 gone=<id>，原状不变
        shutil.rmtree(ps_dir("idx-write-fail") / f"p-{pid_iw2}")
        r_gone = h("ps_open", name="idx-write-fail", open=tok_iw, pid=pid_iw2)
        check("AG-09 目标档案目录缺失：open 回 409 kind=profile、gone=<id>，当前档案不变",
              r_gone["status"] == 409 and r_gone["body"].get("gone") == pid_iw2
              and h("ps_state", name="idx-write-fail", open=tok_iw, hasOpen=True)["status"] == 200)

        # 25d 五种异常触发恢复态（recovery）：不自动打开、读回 503、写回 409 kind=recovery、resumed 0 请求、原文件不改不重建
        rec_cases = [
            ("corrupt-json", lambda d: (d / "profiles.json").write_text("{坏了", encoding="utf-8")),
            ("bad-version", lambda d: (d / "profiles.json").write_text('{"v":2,"active":null,"profiles":{}}', encoding="utf-8")),
            ("dir-mismatch", lambda d: (d / "profiles.json").write_text(
                '{"v":1,"active":"0123456789abcdef","profiles":{"0123456789abcdef":{"name":"a","dir":"../evil","legacy":false,"created":0,"closedAt":0}}}',
                encoding="utf-8")),
            ("unreadable-dir", lambda d: (d / "profiles.json").mkdir()),
            ("missing-with-pdir", lambda d: (d / "p-0123456789abcdef").mkdir()),
        ]
        rec_all_ok = True
        for rtag, setup_fn in rec_cases:
            rname = "rec-" + rtag
            d = ps_dir(rname)
            d.mkdir()
            (d / "reviews.jsonl").write_text(line_rev("REC-KEEP-" + rtag), encoding="utf-8")
            rev_b = (d / "reviews.jsonl").read_bytes()
            setup_fn(d)
            idx_b = (d / "profiles.json").read_bytes() if (d / "profiles.json").is_file() else None
            n_r0 = fake.count()
            init_r = ps_new(rname, reset_dir=False)
            h("ps_resumed", name=rname)
            st_r = h("ps_state", name=rname, hasOpen=False)
            pr_r = h("ps_profiles", name=rname)["resp"]
            sy_r = h("ps_sync_status", name=rname, hasOpen=False)["resp"]
            ap_r = h("ps_append", name=rname, file="reviews.jsonl", text=line_rev("REC-NO"))
            nw_r = h("ps_create", name=rname, pname="x")
            lg_r = h("ps_login", name=rname, email=EA, password=PA)["resp"]
            ok_case = (init_r["recovery"] is True and bool(init_r["recoveryProblem"]) and init_r["current"] is None
                       and st_r["status"] == 503 and st_r["body"].get("kind") == "recovery"
                       and pr_r["status"] == 503 and pr_r["body"].get("kind") == "recovery"
                       and sy_r["status"] == 503 and sy_r["body"].get("kind") == "recovery"
                       and ap_r["status"] == 409 and ap_r["body"].get("kind") == "recovery"
                       and nw_r["status"] == 409 and nw_r["body"].get("kind") == "recovery"
                       and lg_r["status"] == 409 and lg_r["body"].get("kind") == "recovery"
                       and fake.count() == n_r0
                       and (d / "reviews.jsonl").read_bytes() == rev_b
                       and (idx_b is None or (d / "profiles.json").read_bytes() == idx_b))
            if rtag == "missing-with-pdir":
                ok_case = ok_case and not (d / "profiles.json").exists()
            if not ok_case:
                print("  恢复态子用例失败：", rtag)
                rec_all_ok = False
        check("AG-09 恢复态（索引损坏/版本不对/目录映射不符/不可读/缺失但有 p-*）：全部回 503/409 kind=recovery，不自动打开、0 请求、不重建不改原文件",
              rec_all_ok)

        # ---- 二十六、无 sync-config.json 的纯离线安装包安全使用 ----
        init_off = ps_new("offline-apk", offline=True)
        tok_off = init_off["open"]
        h("ps_append", name="offline-apk", open=tok_off, file="reviews.jsonl", text=line_rev("OFF-REV-1"))
        off_read = h("ps_read", name="offline-apk", open=tok_off, file="reviews.jsonl", hasOpen=True)
        off_sy = h("ps_sync_status", name="offline-apk", open=tok_off, hasOpen=True)["resp"]
        off_lg = h("ps_login", name="offline-apk", open=tok_off, email=EA, password=PA, choice="new", pname="离线不建")["resp"]
        h("ps_resumed", name="offline-apk")
        check("无 sync-config.json 纯离线模式：档案读写照常，sync 状态为 on=false，choice=new 不建多余空档且安全报错",
              not init_off["recovery"] and off_read["status"] == 200 and "OFF-REV-1" in off_read["text"]
              and off_sy["status"] == 200 and off_sy["body"]["on"] is False
              and off_lg["body"]["ok"] is False and off_lg["body"].get("kind") == "config"
              and len(h("ps_profiles", name="offline-apk")["resp"]["body"]["profiles"]) == 1)

        # ---- 二十七～三十、CYR-97 第 2 阶段：真实 MainActivity.Bridge / onResume / Local.shouldInterceptRequest 验收 ----
        def br_dir(name):
            return root / ("br-" + name)

        def br_new(name, url=None, offline=False, reset_dir=True, seed_log=None, debuggable=True):
            d = br_dir(name)
            if reset_dir:
                d.mkdir()
            kw = {"name": name, "dir": str(d), "offline": offline, "debuggable": debuggable}
            if not offline:
                kw["url"] = url or fake.url
                kw["key"] = fake.key
            if seed_log is not None:
                kw["seedLog"] = seed_log
            return h("br_new", **kw)

        def br_restart(name, url=None, offline=False, seed_log=None, debuggable=True):
            return br_new(name, url=url, offline=offline, reset_dir=False, seed_log=seed_log, debuggable=debuggable)

        def br_json(name, method, **kw):
            r = h("br_call", name=name, method=method, **kw)
            return json.loads(r["raw"])

        def br_val(name, method, **kw):
            return h("br_call", name=name, method=method, **kw)["val"]

        def br_poll_login(name, open_tok, ticket, has_open=True, timeout=20.0):
            end = time.time() + timeout
            while time.time() < end:
                r = br_json(name, "profileLoginPoll", open=open_tok, hasOpen=has_open, ticket=ticket)
                if r.get("done"):
                    return r
                time.sleep(0.02)
            raise RuntimeError("br_poll_login 超时")

        def br_wait_sync(name, open_tok, ticket, timeout=20.0):
            if not ticket or ticket == "0":
                return {"status": 200, "body": {"ok": True, "done": True}}
            end = time.time() + timeout
            while time.time() < end:
                r = br_json(name, "profileSyncDone", open=open_tok, ticket=ticket)
                if r["status"] != 200 or r["body"].get("done"):
                    return r
                time.sleep(0.02)
            raise RuntimeError("br_wait_sync 超时")

        def br_wait_legacy_login(name, lid, timeout=20.0):
            end = time.time() + timeout
            while time.time() < end:
                raw = h("br_call", name=name, method="syncLoginResult", ticket=lid)["raw"]
                if raw:
                    return json.loads(raw)
                time.sleep(0.02)
            raise RuntimeError("br_wait_legacy_login 超时")

        def br_wait_legacy_sync(name, ticket, timeout=20.0):
            if not ticket or ticket == "0":
                return True
            end = time.time() + timeout
            while time.time() < end:
                if br_val(name, "syncDone", ticket=ticket):
                    return True
                time.sleep(0.02)
            raise RuntimeError("br_wait_legacy_sync 超时")

        synth_seed_rec = {"t": now_ms(), "d": today, "item": "BR-SEED-ONLY", "ok": True}
        synth_seed_json = json.dumps([synth_seed_rec], ensure_ascii=False)
        synth_seed_line = json.dumps(synth_seed_rec, ensure_ascii=False) + "\n"

        # ---- 二十七、shell_version=3 与单档案旧网页安全兼容（不允许自动 adopt、绝不暴露 sync.json） ----
        shell_ver_txt = (ROOT / "android" / "shell_version.txt").read_text(encoding="utf-8").strip()
        init_b1 = br_new("legacy-single", seed_log=synth_seed_json)
        check("阶段 2 版本门禁：android/shell_version.txt 与 Bridge.bridgeVersion() 均为 3",
              shell_ver_txt == "3" and init_b1["bridgeVersion"] == 3 and br_val("legacy-single", "bridgeVersion") == 3)

        # 单档案旧入口读写、旧种子与 Local 拦截
        seed_http_legacy = h("br_intercept", name="legacy-single", url="https://app.local/seed-log.json")
        bad_cfg_http = h("br_intercept", name="legacy-single", url="https://app.local/../sync-config.json")
        ext_http = h("br_intercept", name="legacy-single", url="https://evil.example/steal")
        ap_leg_err = br_val("legacy-single", "append", file="reviews.jsonl", text=line_rev("BR-LEG-1"))
        ap_leg_flag_err = br_val("legacy-single", "append", file="flags.jsonl", text=line_flag("BR-LEG-F1"))
        am_leg = br_json("legacy-single", "appendMissing", file="reviews.jsonl", text=synth_seed_line)
        rd_leg = br_json("legacy-single", "read", file="reviews.jsonl")
        rd_sj_leg = br_json("legacy-single", "read", file="sync.json")
        rd_idx_leg = br_json("legacy-single", "read", file="profiles.json")
        check("单档案旧网页兼容与文件白名单：旧 read/append/appendMissing 正常，legacy 可读 seed-log.json；sync.json/profiles.json/越界与外网拦截",
              ap_leg_err == "" and ap_leg_flag_err == "" and am_leg["ok"] is True and am_leg["added"] == 1
              and rd_leg["ok"] is True and "BR-LEG-1" in rd_leg["text"] and "BR-SEED-ONLY" in rd_leg["text"]
              and rd_sj_leg["ok"] is False and rd_idx_leg["ok"] is False
              and seed_http_legacy["status"] == 200 and "BR-SEED-ONLY" in seed_http_legacy["text"]
              and bad_cfg_http["status"] == 404 and ext_http["status"] == 404)

        # 单档案旧登录入口面对有离线记录的访客：0 请求本地拒绝，绝不自动 adopt
        n_leg_no = fake.count()
        lid_leg_no, rnd_leg_no = br_val("legacy-single", "syncLogin", email=EB, password=PB).split("|")
        res_leg_no = br_wait_legacy_login("legacy-single", lid_leg_no)
        check("单档案旧 syncLogin 面对有访客离线记录：0 次后端请求，拒绝并返回 need=choice，绝不自动 adopt",
              rnd_leg_no == "0" and fake.count() == n_leg_no and res_leg_no["ok"] is False
              and res_leg_no.get("need") == "choice" and res_leg_no.get("kind") == "choice"
              and not (br_dir("legacy-single") / "sync.json").exists()
              and "BR-LEG-1" not in all_items(ub))

        # 单档案空访客旧登录入口：可正常登录与同步；正式版 syncHttpCalls 返回 -1
        br_new("legacy-empty")
        lid_emp, rnd_emp = br_val("legacy-empty", "syncLogin", email=EA, password=PA).split("|")
        res_emp = br_wait_legacy_login("legacy-empty", lid_emp)
        br_wait_legacy_sync("legacy-empty", rnd_emp)
        st_emp = br_json("legacy-empty", "syncStatus")
        calls_dbg = br_val("legacy-empty", "syncHttpCalls")
        br_new("release-calls", debuggable=False)
        calls_rel = br_val("release-calls", "syncHttpCalls")
        check("单档案空访客旧 syncLogin/syncDone/syncStatus 照常工作，调试版 syncHttpCalls>0、正式版返回 -1",
              res_emp["ok"] is True and st_emp["login"] is True and st_emp["bound"] == "known"
              and calls_dbg > 0 and calls_rel == -1)

        # ---- 二十八、真实 Bridge 多档案全流程：凭证路由、多档案拒绝旧读写、新档案拒收旧种子、退出与 elsewhere ----
        br_new("bridge-full", seed_log=synth_seed_json)
        st0 = br_json("bridge-full", "profileState", hasOpen=False)
        tok_ba1 = st0["body"]["open"]
        pid_ba = st0["body"]["profile"]["id"]
        br_json("bridge-full", "profileAppend", open=tok_ba1, file="reviews.jsonl", text=line_rev("BF-A-1"))
        br_json("bridge-full", "profileAppend", open=tok_ba1, file="flags.jsonl", text=line_flag("BF-A-F1"))
        # 缺 choice 立即 409（0 请求，不发票据）
        n_bf0 = fake.count()
        lg_bf_no = br_json("bridge-full", "profileLoginStart", open=tok_ba1, email=EA, password=PA, choice=None, pname=None)
        check("Bridge.profileLoginStart 访客有记录缺 choice：立即返回 409 need=choice，0 次后端请求且不生成异步票据",
              lg_bf_no["status"] == 409 and lg_bf_no["body"]["ok"] is False
              and lg_bf_no["body"].get("need") == "choice" and "ticket" not in lg_bf_no["body"]
              and fake.count() == n_bf0 and not (br_dir("bridge-full") / "sync.json").exists())

        # 显式 adopt 登录 A 并等待同步票据
        lg_bf_ad = br_json("bridge-full", "profileLoginStart", open=tok_ba1, email=EA, password=PA, choice="adopt", pname=None)
        poll_bf_ad = br_poll_login("bridge-full", tok_ba1, lg_bf_ad["body"]["ticket"])
        sy_bf_ad = br_wait_sync("bridge-full", tok_ba1, poll_bf_ad["syncTicket"])
        check("Bridge.profileLoginStart(adopt) + profileLoginPoll + profileSyncDone 完成绑定与推送",
              lg_bf_ad["status"] == 200 and poll_bf_ad["status"] == 200 and poll_bf_ad["body"]["ok"] is True
              and poll_bf_ad["fromOpen"] == tok_ba1 and sy_bf_ad["status"] == 200
              and "BF-A-1" in items("sync_reviews", ua) and "BF-A-F1" in items("sync_flags", ua))

        # 新建 B 并切换（同时检查 TTS 停止）
        tts_before_open = h("br_tts_stops", name="bridge-full")["stops"]
        nw_bb = br_json("bridge-full", "profileNew", open=tok_ba1, pname="学习者B")
        pid_bb = nw_bb["body"]["id"]
        op_bb = br_json("bridge-full", "profileOpen", open=tok_ba1, pid=pid_bb)
        tok_bb1 = op_bb["body"]["open"]
        tts_after_open = h("br_tts_stops", name="bridge-full")["stops"]
        st_bb = br_json("bridge-full", "profileState", open=tok_bb1, hasOpen=True)
        seed_http_b = h("br_intercept", name="bridge-full", url="https://app.local/seed-log.json")
        seed_app_b = br_json("bridge-full", "profileAppendSeed", open=tok_bb1, file="reviews.jsonl", text=synth_seed_line)
        check("Bridge.profileNew + profileOpen 切到非旧档案 B：返回新 open、停 TTS、canSeed=false、/seed-log.json 回 []、profileAppendSeed 拒写盘",
              nw_bb["status"] == 200 and op_bb["status"] == 200 and bool(tok_bb1) and tok_bb1 != tok_ba1
              and tts_after_open == tts_before_open + 1
              and st_bb["status"] == 200 and st_bb["body"]["canSeed"] is False
              and seed_http_b["status"] == 200 and seed_http_b["text"] == "[]"
              and seed_app_b["status"] == 200 and seed_app_b["body"]["added"] == 0 and seed_app_b["body"]["allowed"] is False
              and not (br_dir("bridge-full") / f"p-{pid_bb}" / "reviews.jsonl").exists())

        # 多档案下：全部旧版无凭证读写/同步/登录入口必须拒绝！
        n_leg_multi = fake.count()
        leg_m_read = br_json("bridge-full", "read", file="reviews.jsonl")
        leg_m_app = br_val("bridge-full", "append", file="reviews.jsonl", text=line_rev("LEG-MULTI-NO"))
        leg_m_am = br_json("bridge-full", "appendMissing", file="reviews.jsonl", text=synth_seed_line)
        leg_m_sy = br_json("bridge-full", "syncStatus")
        leg_m_st = br_val("bridge-full", "syncStart", kind="full")
        leg_m_lid, leg_m_rnd = br_val("bridge-full", "syncLogin", email=EB, password=PB).split("|")
        leg_m_lres = br_wait_legacy_login("bridge-full", leg_m_lid)
        check("多档案门禁：旧版无凭证 read/append/appendMissing/syncStatus/syncStart/syncLogin 全部拒绝，0 写入、0 请求、不泄露邮箱和记录",
              leg_m_read["ok"] is False and leg_m_read["status"] == 409 and leg_m_read.get("need") == "header"
              and bool(leg_m_app) and leg_m_am["ok"] is False and leg_m_am["status"] == 409
              and leg_m_sy["on"] is False and leg_m_sy.get("kind") == "profile" and "email" not in leg_m_sy
              and leg_m_st == "0" and leg_m_rnd == "0"
              and leg_m_lres["ok"] is False and leg_m_lres.get("kind") == "profile"
              and fake.count() == n_leg_multi
              and "LEG-MULTI-NO" not in dir_items(br_dir("bridge-full"), "reviews.jsonl")
              and "LEG-MULTI-NO" not in dir_items(br_dir("bridge-full") / f"p-{pid_bb}", "reviews.jsonl"))

        # B 尝试登录已绑在 A 的账号 -> elsewhere=pid_ba；改为登录 B 成功、退出、再重登
        lg_b_ew_s = br_json("bridge-full", "profileLoginStart", open=tok_bb1, email=EA, password=PA, choice=None, pname=None)
        lg_b_ew = br_poll_login("bridge-full", tok_bb1, lg_b_ew_s["body"]["ticket"])
        lg_b_ok_s = br_json("bridge-full", "profileLoginStart", open=tok_bb1, email=EB, password=PB, choice=None, pname=None)
        lg_b_ok = br_poll_login("bridge-full", tok_bb1, lg_b_ok_s["body"]["ticket"])
        br_wait_sync("bridge-full", tok_bb1, lg_b_ok["syncTicket"])
        br_json("bridge-full", "profileAppend", open=tok_bb1, file="reviews.jsonl", text=line_rev("BF-B-1"))
        sy_b_now = br_json("bridge-full", "profileSyncStart", open=tok_bb1, kind="full")
        br_wait_sync("bridge-full", tok_bb1, sy_b_now["body"]["ticket"])
        lo_b = br_json("bridge-full", "profileLogout", open=tok_bb1)
        lg_b_re_s = br_json("bridge-full", "profileLoginStart", open=tok_bb1, email=EB, password=PB, choice=None, pname=None)
        lg_b_re = br_poll_login("bridge-full", tok_bb1, lg_b_re_s["body"]["ticket"])
        br_wait_sync("bridge-full", tok_bb1, lg_b_re["syncTicket"])
        check("Bridge 完整账号链路：跨档案 elsewhere 返回 pid_ba，B 正常登录/写入/同步/退出/重登，与 A 零交叉",
              lg_b_ew["status"] == 200 and lg_b_ew["body"]["ok"] is False and lg_b_ew["body"].get("elsewhere") == pid_ba
              and lg_b_ok["body"]["ok"] is True and lo_b["status"] == 200 and lo_b["body"]["ok"] is True
              and lo_b["body"]["sync"]["needLogin"] is True and lg_b_re["body"]["ok"] is True
              and "BF-B-1" in items("sync_reviews", ub) and "BF-B-1" not in all_items(ua)
              and "BF-A-1" not in all_items(ub))

        # ---- 二十九、真实 Bridge 跨档案晚到消息、旧票据（同步与登录）、旧凭证与 onResume 隔离 ----
        # 1) 旧凭证 tok_ba1 在 B 打开时全面回 409；无凭证 profileRead 回 409 need=header；空串 ?open= 回 409
        old_calls = [
            br_json("bridge-full", "profileState", open=tok_ba1, hasOpen=True)["status"],
            br_json("bridge-full", "profileState", open="", hasOpen=True)["status"],
            br_json("bridge-full", "profileRead", open=tok_ba1, hasOpen=True, file="reviews.jsonl")["status"],
            br_json("bridge-full", "profileRead", open=None, hasOpen=False, file="reviews.jsonl")["status"],
            br_json("bridge-full", "profileAppend", open=tok_ba1, file="reviews.jsonl", text=line_rev("STALE-A"))["status"],
            br_json("bridge-full", "profileSyncStatus", open=tok_ba1, hasOpen=True)["status"],
            br_json("bridge-full", "profileSyncStart", open=tok_ba1, kind="full")["status"],
            br_json("bridge-full", "profileLogout", open=tok_ba1)["status"],
            br_json("bridge-full", "profileOpen", open=tok_ba1, pid=pid_ba)["status"],
            br_json("bridge-full", "profileClose", open=tok_ba1)["status"],
            br_json("bridge-full", "profileNew", open=tok_ba1, pname="无效")["status"],
        ]
        check("旧 open 凭证与多档案无凭证读/写/切换/同步/退出：全部回 409，0 串写、0 泄露",
              all(c == 409 for c in old_calls)
              and "STALE-A" not in dir_items(br_dir("bridge-full"), "reviews.jsonl")
              and "STALE-A" not in dir_items(br_dir("bridge-full") / f"p-{pid_bb}", "reviews.jsonl"))

        # 2) 旧同步票据与跨档案同步票据隔离
        sy_b_tkt = br_json("bridge-full", "profileSyncStart", open=tok_bb1, kind="full")["body"]["ticket"]
        br_wait_sync("bridge-full", tok_bb1, sy_b_tkt)
        tok_ba2 = br_json("bridge-full", "profileOpen", open=tok_bb1, pid=pid_ba)["body"]["open"]
        done_cross = br_json("bridge-full", "profileSyncDone", open=tok_ba2, ticket=sy_b_tkt)
        done_stale = br_json("bridge-full", "profileSyncDone", open=tok_bb1, ticket=sy_b_tkt)
        done_bogus = br_json("bridge-full", "profileSyncDone", open=tok_ba2, ticket="s_999999")
        tok_bb2 = br_json("bridge-full", "profileOpen", open=tok_ba2, pid=pid_bb)["body"]["open"]
        done_old_same = br_json("bridge-full", "profileSyncDone", open=tok_bb2, ticket=sy_b_tkt)
        check("同步票据隔离：跨档案、旧凭证、同档案重开后的旧票据以及未知票据均回 409 kind=profile、done=true",
              done_cross["status"] == 409 and done_cross["body"]["done"] is True
              and done_stale["status"] == 409 and done_stale["body"]["done"] is True
              and done_bogus["status"] == 409 and done_bogus["body"]["done"] is True
              and done_old_same["status"] == 409 and done_old_same["body"]["done"] is True)

        # 3) 跨档案登录票据隔离：普通登录进行中切档，双方轮询旧票据均回 409；choice=new 切档后仅原凭证拿 switched=false，他人凭证拿 409
        in_bl = threading.Event()
        go_bl = threading.Event()

        def on_tok_bl(grant, body):
            if grant == "password":
                in_bl.set()
                go_bl.wait(10.0)

        fake.on_token = on_tok_bl
        lg_mid_s = br_json("bridge-full", "profileLoginStart", open=tok_bb2, email=EB, password=PB, choice=None, pname=None)
        lg_mid_tkt = lg_mid_s["body"]["ticket"]
        hit_bl = in_bl.wait(10.0)
        tok_ba3 = br_json("bridge-full", "profileOpen", open=tok_bb2, pid=pid_ba)["body"]["open"]
        poll_by_a_during = br_json("bridge-full", "profileLoginPoll", open=tok_ba3, hasOpen=True, ticket=lg_mid_tkt)
        poll_by_oldb_during = br_json("bridge-full", "profileLoginPoll", open=tok_bb2, hasOpen=True, ticket=lg_mid_tkt)
        go_bl.set()
        h("br_slot_wait", name="bridge-full", pid=pid_bb)
        fake.on_token = None
        poll_by_a_after = br_json("bridge-full", "profileLoginPoll", open=tok_ba3, hasOpen=True, ticket=lg_mid_tkt)
        poll_by_oldb_after = br_json("bridge-full", "profileLoginPoll", open=tok_bb2, hasOpen=True, ticket=lg_mid_tkt)
        check("普通登录在途切档：新档案与旧死页面轮询该登录票据一律回 409 kind=profile，杜绝跨档案晚到结果串用",
              hit_bl and poll_by_a_during["status"] == 409 and poll_by_oldb_during["status"] == 409
              and poll_by_a_after["status"] == 409 and poll_by_oldb_after["status"] == 409)

        # choice=new 在途切档：新档案凭证轮询旧票据回 409；原凭证轮询拿到 switched=false 且不切走当前档案
        in_cn = threading.Event()
        go_cn = threading.Event()

        def on_tok_cn(grant, body):
            if grant == "password" and body.get("email") == EC:
                in_cn.set()
                go_cn.wait(10.0)

        fake.on_token = on_tok_cn
        lg_cn_s = br_json("bridge-full", "profileLoginStart", open=tok_ba3, email=EC, password=PC, choice="new", pname="慢网桥C")
        lg_cn_tkt = lg_cn_s["body"]["ticket"]
        hit_cn = in_cn.wait(10.0)
        tok_bb3 = br_json("bridge-full", "profileOpen", open=tok_ba3, pid=pid_bb)["body"]["open"]
        go_cn.set()
        poll_cn_wrong = br_json("bridge-full", "profileLoginPoll", open=tok_bb3, hasOpen=True, ticket=lg_cn_tkt)
        poll_cn_orig = br_poll_login("bridge-full", tok_ba3, lg_cn_tkt)
        cur_after_cn = br_json("bridge-full", "profileState", hasOpen=False)["body"]["profile"]["id"]
        fake.on_token = None
        check("Bridge choice=new 慢网切档：B 的凭证不能偷查 A 的票据（409），A 原凭证收到 ok=true、switched=false，当前档案仍保持 B",
              hit_cn and poll_cn_wrong["status"] == 409
              and poll_cn_orig["status"] == 200 and poll_cn_orig["body"]["ok"] is True
              and poll_cn_orig["body"].get("switched") is False and bool(poll_cn_orig["body"].get("created"))
              and cur_after_cn == pid_bb)

        # 4) MainActivity.onResume() 只唤醒当前已打开档案 B，不唤醒已关闭的 A
        with (br_dir("bridge-full") / "reviews.jsonl").open("a", encoding="utf-8", newline="\n") as fa_r:
            fa_r.write(line_rev("RESUME-A-CLOSED"))
        with (br_dir("bridge-full") / f"p-{pid_bb}" / "reviews.jsonl").open("a", encoding="utf-8", newline="\n") as fb_r:
            fb_r.write(line_rev("RESUME-B-OPEN"))
        h("br_resume", name="bridge-full", ageAll=True, waitCurrent=True)
        check("真实 MainActivity.onResume() 仅唤醒当前已打开档案 B：B 的离线记录推上云，已关闭档案 A 的记录保持未推",
              "RESUME-B-OPEN" in items("sync_reviews", ub) and "RESUME-A-CLOSED" not in items("sync_reviews", ua))

        # ---- 三十、多档案重启选择页与索引损坏恢复态：真实 Bridge 与 Local 绝不暴露个人记录、0 同步请求 ----
        n_re_br = fake.count()
        br_restart("bridge-full", seed_log=synth_seed_json)
        h("br_resume", name="bridge-full", ageAll=True, waitCurrent=False)
        st_pick_br = br_json("bridge-full", "profileState", hasOpen=False)
        ls_pick_br = br_json("bridge-full", "profileList")
        rd_pick_br = br_json("bridge-full", "profileRead", open=None, hasOpen=False, file="reviews.jsonl")
        leg_rd_pick = br_json("bridge-full", "read", file="reviews.jsonl")
        leg_sy_pick = br_json("bridge-full", "syncStatus")
        seed_pick_http = h("br_intercept", name="bridge-full", url="https://app.local/seed-log.json")
        pick_dump = json.dumps([st_pick_br, ls_pick_br, rd_pick_br, leg_rd_pick, leg_sy_pick, seed_pick_http], ensure_ascii=False)
        check("多档案重启（选择页）：不自动打开、onResume 0 请求、/seed-log.json 回 []、新旧读接口均不暴露个人记录和邮箱",
              st_pick_br["status"] == 200 and st_pick_br["body"]["profile"] is None and st_pick_br["body"]["open"] is None
              and st_pick_br["body"]["canSeed"] is False and st_pick_br["body"]["sync"]["on"] is False
              and ls_pick_br["status"] == 200 and ls_pick_br["body"]["current"] is None
              and rd_pick_br["status"] == 409 and rd_pick_br["body"].get("need") == "open"
              and leg_rd_pick["ok"] is False and leg_rd_pick["status"] == 409
              and leg_sy_pick["on"] is False and seed_pick_http["text"] == "[]"
              and fake.count() == n_re_br
              and not any(x in pick_dump for x in ("BF-A-1", "BF-B-1", "BR-SEED-ONLY", EA, EB, EC)))

        # 索引损坏（恢复态）：真实 Bridge 与 Local 全面停机、不暴露记录、不写入、0 请求
        d_brec = br_dir("bridge-recovery")
        d_brec.mkdir()
        (d_brec / "reviews.jsonl").write_text(line_rev("SECRET-REC-REV"), encoding="utf-8")
        (d_brec / "sync.json").write_text(json.dumps({"user": ua, "authUrl": fake.url, "email": EA, "refresh": "rt-rec-secret"}, ensure_ascii=False), encoding="utf-8")
        (d_brec / "profiles.json").write_text("{索引坏了", encoding="utf-8")
        rev_brec_b = (d_brec / "reviews.jsonl").read_bytes()
        idx_brec_b = (d_brec / "profiles.json").read_bytes()
        n_brec0 = fake.count()
        br_new("bridge-recovery", reset_dir=False, seed_log=synth_seed_json)
        h("br_resume", name="bridge-recovery")
        rec_st = br_json("bridge-recovery", "profileState", hasOpen=False)
        rec_ls = br_json("bridge-recovery", "profileList")
        rec_rd = br_json("bridge-recovery", "profileRead", open=None, hasOpen=False, file="reviews.jsonl")
        rec_leg_rd = br_json("bridge-recovery", "read", file="reviews.jsonl")
        rec_leg_ap = br_val("bridge-recovery", "append", file="reviews.jsonl", text=line_rev("REC-NO-WRITE"))
        rec_ap = br_json("bridge-recovery", "profileAppend", open=None, file="reviews.jsonl", text=line_rev("REC-NO-WRITE"))
        rec_op = br_json("bridge-recovery", "profileOpen", open=None, pid="0123456789abcdef")
        rec_nw = br_json("bridge-recovery", "profileNew", open=None, pname="恢复态禁建")
        rec_lg = br_json("bridge-recovery", "profileLoginStart", open=None, email=EA, password=PA, choice=None, pname=None)
        rec_lo = br_json("bridge-recovery", "profileLogout", open=None)
        rec_sy_leg = br_json("bridge-recovery", "syncStatus")
        rec_seed_http = h("br_intercept", name="bridge-recovery", url="https://app.local/seed-log.json")
        rec_dump = json.dumps([rec_st, rec_ls, rec_rd, rec_leg_rd, rec_ap, rec_sy_leg, rec_seed_http], ensure_ascii=False)
        check("索引损坏恢复态（真实 Bridge + Local + onResume）：读回 503、写回 409 kind=recovery、/seed-log.json 回 []、0 请求、不暴露个人记录/邮箱/令牌、原文件逐字节未变",
              rec_st["status"] == 503 and rec_st["body"].get("kind") == "recovery"
              and rec_ls["status"] == 503 and rec_ls["body"].get("kind") == "recovery"
              and rec_rd["status"] == 503 and rec_rd["body"].get("kind") == "recovery"
              and rec_leg_rd["ok"] is False and rec_leg_rd["status"] == 503
              and bool(rec_leg_ap)
              and rec_ap["status"] == 409 and rec_ap["body"].get("kind") == "recovery"
              and rec_op["status"] == 409 and rec_op["body"].get("kind") == "recovery"
              and rec_nw["status"] == 409 and rec_nw["body"].get("kind") == "recovery"
              and rec_lg["status"] == 409 and rec_lg["body"].get("kind") == "recovery"
              and rec_lo["status"] == 409 and rec_lo["body"].get("kind") == "recovery"
              and rec_sy_leg["on"] is False and rec_sy_leg.get("kind") == "recovery"
              and rec_seed_http["text"] == "[]"
              and fake.count() == n_brec0
              and (d_brec / "reviews.jsonl").read_bytes() == rev_brec_b
              and (d_brec / "profiles.json").read_bytes() == idx_brec_b
              and not any(x in rec_dump for x in ("SECRET-REC-REV", "BR-SEED-ONLY", EA, "rt-rec-secret")))

        # ---- 三十一、其他档案 sync.json 暂时不可读或损坏时的保守防重复绑定对照（不碰系统权限） ----
        # 在隔离副本里：A 已绑定账号 A；E 已绑定账号 C；G 是真正无配置的访客；B 是空档；U 是持有 A 旧令牌的 unknown 档。
        # 用「以同名目录暂代文件」与「暂改为截断坏 JSON」模拟 A 的 sync.json 读取/解析出错，验证：
        #   1) 另一空档案首次绑定（直登与 choice=new）与 unknown 旧会话续期认领均保守拒绝并提示重试，0 数据请求，两边不污染；
        #   2) 已明确绑定账号 C 的档案 E 续期不受干扰；
        #   3) 恢复 A 的 sync.json 后不会出现重复绑定，再次尝试 B 登 A 明确返回 elsewhere=pidA；
        #   4) 真正无配置的访客 G 不干扰 B 正常绑定账号 B。
        br_new("elsewhere-unreadable")
        d_eu = br_dir("elsewhere-unreadable")
        st_eu0 = br_json("elsewhere-unreadable", "profileState", hasOpen=False)
        pid_eu_a = st_eu0["body"]["profile"]["id"]
        tok_eu_a = st_eu0["body"]["open"]
        lg_eua = br_json("elsewhere-unreadable", "profileLoginStart", open=tok_eu_a, email=EA, password=PA, choice=None, pname=None)
        res_eua = br_poll_login("elsewhere-unreadable", tok_eu_a, lg_eua["body"]["ticket"])
        br_wait_sync("elsewhere-unreadable", tok_eu_a, res_eua["syncTicket"])
        sj_eu_a_orig = (d_eu / "sync.json").read_bytes()
        sj_eu_a_parsed = json.loads(sj_eu_a_orig.decode("utf-8"))

        # 建 E（已绑定 C）、G（真正无 sync.json 的访客）、B（空档）、U（持有 A 续期令牌但无 user 的 unknown 档）
        pid_eu_e = br_json("elsewhere-unreadable", "profileNew", open=tok_eu_a, pname="已绑C")["body"]["id"]
        tok_eu_e = br_json("elsewhere-unreadable", "profileOpen", open=tok_eu_a, pid=pid_eu_e)["body"]["open"]
        lg_eue = br_json("elsewhere-unreadable", "profileLoginStart", open=tok_eu_e, email=EC, password=PC, choice=None, pname=None)
        res_eue = br_poll_login("elsewhere-unreadable", tok_eu_e, lg_eue["body"]["ticket"])
        br_wait_sync("elsewhere-unreadable", tok_eu_e, res_eue["syncTicket"])

        pid_eu_g = br_json("elsewhere-unreadable", "profileNew", open=tok_eu_e, pname="纯访客G")["body"]["id"]
        pid_eu_b = br_json("elsewhere-unreadable", "profileNew", open=tok_eu_e, pname="待绑空档B")["body"]["id"]
        pid_eu_u = br_json("elsewhere-unreadable", "profileNew", open=tok_eu_e, pname="旧会话U")["body"]["id"]
        # 给 U 写入 A 的旧格式 sync.json（只有 refresh 和 authUrl，无 user）
        (d_eu / f"p-{pid_eu_u}" / "sync.json").write_text(
            json.dumps({"refresh": sj_eu_a_parsed["refresh"], "authUrl": fake.url}, ensure_ascii=False), encoding="utf-8")
        (d_eu / f"p-{pid_eu_u}" / "reviews.jsonl").write_text(line_rev("EU-UNK-REV"), encoding="utf-8")
        sj_eu_u_before = (d_eu / f"p-{pid_eu_u}" / "sync.json").read_bytes()

        # 重启一次使 A 未加载到内存槽位，再制造两类暂时不可读故障（目录顶替文件 / 截断坏 JSON）
        br_restart("elsewhere-unreadable")
        eu_modes_ok = True
        for mode_tag in ("dir-blocked", "corrupt-json"):
            if mode_tag == "dir-blocked":
                (d_eu / "sync.json").unlink()
                (d_eu / "sync.json").mkdir()
                (d_eu / "sync.json" / "hold").write_text("x", encoding="utf-8")
            else:
                (d_eu / "sync.json").write_text("{截断坏了", encoding="utf-8")

            tok_b_m = br_json("elsewhere-unreadable", "profileOpen", open=None, pid=pid_eu_b)["body"]["open"]
            n_rest_m = rest_n()
            # 1) B 直接首次绑定 A -> 保守拒绝（kind=identity，提示重试），B 无 sync.json，0 次 /rest/
            lg_b_m = br_json("elsewhere-unreadable", "profileLoginStart", open=tok_b_m, email=EA, password=PA, choice=None, pname=None)
            res_b_m = br_poll_login("elsewhere-unreadable", tok_b_m, lg_b_m["body"]["ticket"])
            # 2) choice=new 首次绑定 A -> 同样保守拒绝，新建目录无 sync.json，不切换
            lg_cn_m = br_json("elsewhere-unreadable", "profileLoginStart", open=tok_b_m, email=EA, password=PA, choice="new", pname="撞坏档-" + mode_tag)
            res_cn_m = br_poll_login("elsewhere-unreadable", tok_b_m, lg_cn_m["body"]["ticket"])
            cn_pid_m = res_cn_m["body"].get("created")
            # 3) U 旧会话续期认领 A -> 保守拒绝（kind=identity），不重试第二次续期，不推 EU-UNK-REV，U 的 sync.json 不变
            n_ref_m = fake.count("POST", "/auth/v1/token?grant_type=refresh_token")
            tok_u_m = br_json("elsewhere-unreadable", "profileOpen", open=tok_b_m, pid=pid_eu_u)["body"]["open"]
            h("br_slot_wait", name="elsewhere-unreadable", pid=pid_eu_u)
            st_u_m = br_json("elsewhere-unreadable", "profileSyncStatus", open=tok_u_m, hasOpen=True)["body"]
            ref_delta_m = fake.count("POST", "/auth/v1/token?grant_type=refresh_token") - n_ref_m
            # 4) 已明确绑定 C 的 E 正常续期不受干扰
            tok_e_m = br_json("elsewhere-unreadable", "profileOpen", open=tok_u_m, pid=pid_eu_e)["body"]["open"]
            fake.expire_access()
            br_json("elsewhere-unreadable", "profileAppend", open=tok_e_m, file="reviews.jsonl", text=line_rev("EU-E-OK-" + mode_tag))
            sy_e_m = br_json("elsewhere-unreadable", "profileSyncStart", open=tok_e_m, kind="full")
            br_wait_sync("elsewhere-unreadable", tok_e_m, sy_e_m["body"]["ticket"])
            st_e_m = br_json("elsewhere-unreadable", "profileSyncStatus", open=tok_e_m, hasOpen=True)["body"]
            br_json("elsewhere-unreadable", "profileClose", open=tok_e_m)

            # 恢复 A 的 sync.json 文件原件
            if mode_tag == "dir-blocked":
                shutil.rmtree(d_eu / "sync.json")
            (d_eu / "sync.json").write_bytes(sj_eu_a_orig)

            mode_ok = (res_b_m["status"] == 200 and res_b_m["body"]["ok"] is False
                       and res_b_m["body"].get("kind") == "identity" and "重试" in (res_b_m["body"].get("error") or "")
                       and not (d_eu / f"p-{pid_eu_b}" / "sync.json").exists()
                       and res_cn_m["body"]["ok"] is False and res_cn_m["body"].get("kind") == "identity"
                       and res_cn_m["body"].get("switched") is False
                       and bool(cn_pid_m) and not (d_eu / f"p-{cn_pid_m}" / "sync.json").exists()
                       and st_u_m.get("kind") == "identity" and "重试" in (st_u_m.get("error") or "")
                       and ref_delta_m == 1 and "EU-UNK-REV" not in all_items(ua)
                       and (d_eu / f"p-{pid_eu_u}" / "sync.json").read_bytes() == sj_eu_u_before
                       and st_e_m.get("error") is None and f"EU-E-OK-{mode_tag}" in items("sync_reviews", uc))
            if not mode_ok:
                print("  elsewhere 不可读子用例失败：", mode_tag, res_b_m, st_u_m, st_e_m)
                eu_modes_ok = False

        # 恢复 A 后重启核对：没有重复绑定（仅 A 为 known 绑 A，B 为 none），B 再试登 A 返回 elsewhere=pid_eu_a；
        # 真正无配置的访客 G 不妨碍 B 正常绑定账号 B
        br_restart("elsewhere-unreadable")
        eu_list_after = br_json("elsewhere-unreadable", "profileList")["body"]["profiles"]
        eu_kinds = {p["id"]: p["kind"] for p in eu_list_after}
        tok_b_rec = br_json("elsewhere-unreadable", "profileOpen", open=None, pid=pid_eu_b)["body"]["open"]
        lg_b_a_after = br_json("elsewhere-unreadable", "profileLoginStart", open=tok_b_rec, email=EA, password=PA, choice=None, pname=None)
        res_b_a_after = br_poll_login("elsewhere-unreadable", tok_b_rec, lg_b_a_after["body"]["ticket"])
        lg_b_b_ok = br_json("elsewhere-unreadable", "profileLoginStart", open=tok_b_rec, email=EB, password=PB, choice=None, pname=None)
        res_b_b_ok = br_poll_login("elsewhere-unreadable", tok_b_rec, lg_b_b_ok["body"]["ticket"])
        br_wait_sync("elsewhere-unreadable", tok_b_rec, res_b_b_ok["syncTicket"])
        check("其他档案 sync.json 暂时不可读/损坏对照：首次绑定与旧会话认领均保守拒绝不重复绑定，已绑账号续期与纯访客不受干扰，恢复后明确回 elsewhere",
              eu_modes_ok and eu_kinds.get(pid_eu_a) == "known" and eu_kinds.get(pid_eu_b) == "none"
              and eu_kinds.get(pid_eu_g) == "none" and not (d_eu / f"p-{pid_eu_g}" / "sync.json").exists()
              and res_b_a_after["body"]["ok"] is False and res_b_a_after["body"].get("elsewhere") == pid_eu_a
              and res_b_b_ok["body"]["ok"] is True)

        # ---- 可选：和电脑上 server.py 的 bound_of、identity_refusal 逐条比（server.py 里还没有这两样时跳过，不算过也不算不过） ----
        parity(h, U, U2, ua, ub, EA)
    finally:
        h.stop()
        fake.stop()
        fake2.stop()
    text = "".join(h.shown) + (work / "harness-stderr.log").read_text(encoding="utf-8")
    all_idx_text = "\n".join(p.read_text(encoding="utf-8", errors="ignore") for p in root.rglob("profiles.json") if p.is_file())
    check("给页面的回话、状态、日志和所有 profiles.json 里没有口令、令牌或邮箱/用户编号泄露",
          not any(p in text for p in (PA, PB, PC)) and not any(t in text for t in fake.issued + fake2.issued)
          and not any(s in all_idx_text for s in (EA, EB, EC, PA, PB, PC, ua, ub, uc))
          and not any(t in all_idx_text for t in fake.issued + fake2.issued))
    return finish(work, keep, t0, evidence)


def parity(h, U, U2, ua, ub, EA):
    try:
        sys.path.insert(0, str(ROOT))
        import server  # noqa: F401
        bo, refusal = server.Sync.bound_of, server.Sync.identity_refusal
    except Exception as e:
        print(f"  （跳过和 server.py 的逐条对照：{type(e).__name__}）")
        return
    import itertools
    from types import SimpleNamespace
    users = [None, "", ua, ub, "bogus", 0]
    auths = [None, "", U, U2, 3]
    curs = [None, {}, [], "乱写", {"bound": f"{U}|{ua}"}, {"bound": f"{U2}|{ua}"}, {"bound": f"{U}|{ub}"}, {"bound": f"{U}|"}, {"bound": "x"}, {"bound": f"|{ua}"}]
    extras = [{}, {"refresh": "rt"}, {"relogin": "r"}, {"email": EA}]
    me = SimpleNamespace(bound_of=bo)
    bad = []
    n = 0
    for user, auth, cur, ex in itertools.product(users, auths, curs, extras):
        cfg = dict(ex)
        for k, v in (("user", user), ("authUrl", auth), ("cursor", cur)):
            if v is not None:
                cfg[k] = v
        want = list(bo({**cfg, "url": U}))
        got = h("bound", url=U, cfg=cfg)["bound"]
        n += 1
        if want != got:
            bad.append(("bound", cfg, want, got))
        for nu, grant in ((ua, "password"), (ua, "refresh_token"), (ub, "password"), (ub, "refresh_token"), ("x", "password")):
            w = refusal(me, {**cfg, "url": U}, nu, grant) is None
            g = h("refusal", url=U, cfg=cfg, user=nu, password=grant == "password")["refusal"] is None
            n += 1
            if w != g:
                bad.append(("refusal", cfg, nu, grant, w, g))
    if bad:
        print("  不一样的前几条：", json.dumps(bad[:5], ensure_ascii=False))
    check(f"（可选对照）和 server.py 的 bound_of、identity_refusal 逐条比 {n} 种组合，结果一样", not bad)


def finish(work, keep, t0, evidence=None):
    passed = sum(1 for _, ok in results if ok)
    report = {"passed": passed, "total": len(results), "seconds": round(time.time() - t0, 1),
              "checks": [{"name": n, "ok": ok} for n, ok in results]}
    if evidence:
        report["evidence"] = evidence
    (work / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"\n{passed}/{len(results)} 项通过，用了 {report['seconds']} 秒" + (f"，证据在 {work}" if keep else ""))
    if not keep:
        shutil.rmtree(work, ignore_errors=True)
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    sys.exit(main())
