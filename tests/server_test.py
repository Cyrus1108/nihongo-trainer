# -*- coding: utf-8 -*-
"""本地服务测试：python tests/server_test.py
进度一律写进临时文件夹，不会碰真正的进度记录。"""
import json
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PORT = 8791
BASE = f"http://127.0.0.1:{PORT}"
sys.path.insert(0, str(ROOT))
import server  # noqa: E402  只用里面的函数，不启动真正的服务


def start(data_dir, backup_dir=None, mirror_dir=None, private_dir=None):
    cmd = [sys.executable, str(ROOT / "server.py"), "--port", str(PORT), "--data", data_dir, "--no-open"]
    if backup_dir:
        cmd += ["--backup", backup_dir]
    if mirror_dir:
        cmd += ["--mirror", mirror_dir]
    if private_dir:
        cmd += ["--private", private_dir]
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    for _ in range(50):
        try:
            urllib.request.urlopen(BASE + "/api/state", timeout=1).read()
            return p
        except OSError:
            time.sleep(0.1)
    p.kill()
    raise RuntimeError("服务没起来")


def get(path):
    try:
        with urllib.request.urlopen(BASE + path, timeout=3) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def post(path, obj, headers=None, raw=None):
    body = raw if raw is not None else json.dumps(obj).encode("utf-8")
    req = urllib.request.Request(BASE + path, data=body, method="POST", headers={"Content-Type": "application/json", **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=3) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def main():
    checks = []

    def check(name, cond):
        checks.append((name, bool(cond)))
        print(("通过  " if cond else "失败  ") + name)

    with tempfile.TemporaryDirectory() as tmp:
        p = start(tmp)
        try:
            code, body = get("/api/state")
            st = json.loads(body)
            check("读状态成功，题库至少一个，日志为空", code == 200 and len(st["packs"]) >= 1 and st["log"] == [] and st["errors"] == [])
            check("进度文件夹是测试指定的临时文件夹，并标明是测试模式", Path(st["progressDir"]).resolve() == Path(tmp).resolve() and st["testMode"] is True)
            check("测试进度没指定备份位置时不备份，也不往网盘放", all(v is None for v in st["backup"].values()) and "mirror" in st["backup"])
            check("首页能打开", get("/")[0] == 200 and b"<title>" in get("/")[1])
            check("脚本和音频能取到", get("/core.js")[0] == 200 and get("/audio/perfect.mp3")[0] == 200)
            check("程序文件夹以外的文件取不到", get("/../server.py")[0] == 404 and get("/%2e%2e/server.py")[0] == 404 and get("/..%5cserver.py")[0] == 404)
            check("不存在的接口返回 404", get("/api/nope")[0] == 404 and post("/api/nope", {})[0] == 404)
            check("样张能从 /sample/ 打开，样张引用的配音也取得到", get("/sample/index.html")[0] == 200 and b"<title>" in get("/sample/home.html")[1]
                  and get("/sample/speaking.html")[0] == 200 and get("/app/audio/perfect.mp3")[0] == 200)
            check("样张文件夹以外的文件从 /sample/ 取不到", get("/sample/../server.py")[0] == 404 and get("/sample/%2e%2e/config.json")[0] == 404
                  and get("/sample/..%5cserver.py")[0] == 404 and get("/sample/nope.html")[0] == 404)

            good = {"t": 1794480000000, "d": "2026-11-12", "item": "te-01", "ok": True, "ans": "買って", "ms": 1234}
            check("正常的作答记录写入成功", post("/api/review", good)[0] == 200)
            check("字段类型不对会被拒绝", post("/api/review", {**good, "ok": "yes"})[0] == 400 and post("/api/review", {**good, "d": "12/11"})[0] == 400
                  and post("/api/review", {"item": "x"})[0] == 400 and post("/api/review", None, raw=b"not json")[0] == 400)
            check("别的网站来源的写入被拒绝", post("/api/review", good, {"Origin": "http://evil.example"})[0] == 403)
            check("同源的写入被接受", post("/api/review", {**good, "item": "te-02", "ok": False}, {"Origin": BASE})[0] == 200)
            check("超大的内容被拒绝", post("/api/review", None, raw=b"x" * 9000)[0] == 400)

            lines = (Path(tmp) / "reviews.jsonl").read_text(encoding="utf-8").splitlines()
            check("文件里刚好两行，日语没有变成转义", len(lines) == 2 and "買って" in lines[0])

            listen = {**good, "item": "lw-01", "ans": "图书馆"}
            codes = [post("/api/review", {**listen, "plays": 3, "slow": 1})[0],
                     post("/api/review", {**listen, "plays": "三次", "slow": -1})[0],
                     post("/api/review", {**listen, "plays": True, "slow": 2.5})[0]]
            recs = [json.loads(x) for x in (Path(tmp) / "reviews.jsonl").read_text(encoding="utf-8").splitlines()]
            check("听力的播放次数和慢速次数会记下", codes[0] == 200 and recs[2].get("plays") == 3 and recs[2].get("slow") == 1)
            check("加练的标记 drill 也收", server.clean_review({**listen, "drill": 1}).get("drill") == 1 and "drill" not in server.clean_review({**listen, "drill": "是"}))
            check("摸底的标记 place 也收，类型不对只丢掉它", server.clean_review({**listen, "place": 1}).get("place") == 1
                  and "place" not in server.clean_review({**listen, "place": "是"}) and "place" not in server.clean_review({**listen, "place": True})
                  and server.clean_review({**listen, "place": "是"})["item"] == "lw-01")
            check("次数不对只丢掉这两个字段，整条记录照收", codes[1:] == [200, 200] and len(recs) == 5
                  and all("plays" not in r and "slow" not in r for r in recs[3:]) and "plays" not in recs[0])

            (Path(tmp) / "reviews.jsonl").open("a", encoding="utf-8").write("这一行坏了\n")
            st = json.loads(get("/api/state")[1])
            check("坏掉的行会跳过并提示，好的行照常读出", len(st["log"]) == 5 and len(st["errors"]) == 1 and st["log"][1]["ok"] is False)
        finally:
            p.kill(); p.wait()

        p = start(tmp)
        try:
            st = json.loads(get("/api/state")[1])
            check("重启后记录还在", len(st["log"]) == 5 and st["log"][0]["item"] == "te-01" and st["log"][2]["plays"] == 3)
        finally:
            p.kill(); p.wait()

    # 「这题有问题」：记到另一个文件，不碰作答记录
    with tempfile.TemporaryDirectory() as tmp:
        p = start(tmp)
        try:
            flag = {"t": 1794480000000, "d": "2026-11-13", "item": "lw-01", "kind": "audio", "ans": "图书馆"}
            post("/api/review", {"t": 1794480000000, "d": "2026-11-13", "item": "lw-01", "ok": True})
            ok = post("/api/flag", flag)[0]
            bad = [post("/api/flag", {**flag, "kind": "别的"})[0], post("/api/flag", {**flag, "d": "x"})[0], post("/api/flag", {"item": "x"})[0],
                   post("/api/flag", flag, {"Origin": "http://evil.example"})[0]]
            st = json.loads(get("/api/state")[1])
            lines = (Path(tmp) / "flags.jsonl").read_text(encoding="utf-8").splitlines()
            check("状态里报出服务认得哪些可选字段（页面靠它判断服务是不是新的）", set(st.get("accepts") or []) >= {"plays", "slow", "drill", "place"})
            check("标记写进 flags.jsonl，页面能读回来，作答记录还是一条", ok == 200 and len(lines) == 1 and st["flags"] == [flag]
                  and len((Path(tmp) / "reviews.jsonl").read_text(encoding="utf-8").splitlines()) == 1 and len(st["log"]) == 1)
            check("标记的类别不对、日期不对、缺字段都拒收，别的网站来源也拒收", bad == [400, 400, 400, 403])
        finally:
            p.kill(); p.wait()

    # 用哪个浏览器打开：纯函数，不真的打开窗口
    with tempfile.TemporaryDirectory() as clip_dir:
        cd = Path(clip_dir)
        none_yet = server.read_clips(cd)
        (cd / "index.json").write_text("{坏的", encoding="utf-8")
        check("没有登记表、登记表坏了：当作没有录音", none_yet == {} and server.read_clips(cd) == {})
        (cd / "ls-01.mp3").write_bytes(b"ID3"); (cd / "note.txt").write_text("x", encoding="utf-8"); (cd.parent / "outside.mp3").write_bytes(b"ID3")
        (cd / "index.json").write_text(json.dumps({"ls-01": {"file": "ls-01.mp3", "text": "こんにちは。"}, "ls-02": {"file": "ls-02.mp3", "text": "文件不在"},
                                                   "ls-03": {"file": "../outside.mp3", "text": "文件夹外面的"}, "ls-04": {"file": "note.txt", "text": "不是音频"},
                                                   "ls-05": "ls-01.mp3", "ls-06": {"file": "ls-01.mp3"}}, ensure_ascii=False), encoding="utf-8")
        got = server.read_clips(cd)
        (cd.parent / "outside.mp3").unlink()
        check("录音登记表：只报文件真的在、在这个文件夹里、是音频、写了念的是哪句话的", got == {"ls-01": {"file": "audio/items/ls-01.mp3", "text": "こんにちは。"}})
    edge_x86, edge_64 = server.EDGE_PATHS
    chrome_64 = server.CHROME_PATHS[0]
    check("配置写 edge 或 chrome 而且装了：用它打开", server.browser_command("edge", lambda p: p == edge_64) == edge_64
          and server.browser_command(" Edge ", lambda p: True) == edge_x86 and server.browser_command("Chrome", lambda p: True) == chrome_64
          and server.browser_command("chrome", lambda p: p == server.CHROME_PATHS[2]) == server.CHROME_PATHS[2])
    check("没装，或配置写 default、空着、别的值：用系统默认浏览器", server.browser_command("edge", lambda p: False) is None
          and server.browser_command("chrome", lambda p: False) is None
          and all(server.browser_command(v, lambda p: True) is None for v in ("default", "", None, "firefox")))
    check("不写配置时默认用 Chrome", server.DEFAULT_CONFIG["browser"] == "chrome")

    # 备份放哪：纯函数，不碰真正的文件夹
    with tempfile.TemporaryDirectory() as tmp:
        home, b, c = Path(tmp) / "home", Path(tmp) / "b", Path(tmp) / "c"
        check("测试进度不指定备份位置就不备份（配置里写了也不用）", server.backup_dir_for("x", None, {"backupDir": str(c)}, home) is None)
        check("明确指定的备份位置优先", server.backup_dir_for("x", str(b), {"backupDir": str(c)}, home) == b.resolve())
        check("平时默认放在文档下的「日语训练台备份」", server.backup_dir_for(None, None, {}, home) == home / "Documents" / "日语训练台备份")
        check("config.json 的 backupDir 可以改位置", server.backup_dir_for(None, None, {"backupDir": str(c)}, home) == c.resolve())
        check("网盘位置：测试进度不指定就不放，指定的优先，平时用 config.json 的 backupMirror，没写就不放",
              server.mirror_dir_for("x", None, {"backupMirror": str(c)}) is None and server.mirror_dir_for("x", str(b), {}) == b.resolve()
              and server.mirror_dir_for(None, None, {"backupMirror": str(c)}) == c and server.mirror_dir_for(None, None, {}) is None)
        check("只指定网盘、没有本机备份位置时不放网盘", server.Backup(Path(tmp), None, c).status["mirror"] is None)

    # 备份本身：一天一份，记录变短、被改写或不见了就不动旧备份
    with tempfile.TemporaryDirectory() as tmp:
        prog, dest = Path(tmp) / "p", Path(tmp) / "b"
        prog.mkdir()
        log = prog / "reviews.jsonl"
        snap = lambda d: dest / f"reviews-{d}.jsonl"
        bk = server.Backup(prog, dest)
        bk.ensure("2026-11-13")
        check("还没有记录时不备份也不报错", not dest.exists() and bk.status["error"] is None)
        log.write_bytes(b'{"a":1}\n')
        bk.ensure("2026-11-13")
        check("同一天只做一次", not dest.exists())
        bk.ensure("2026-11-14")
        check("新的一天备份一份，内容和记录一样", snap("2026-11-14").read_bytes() == b'{"a":1}\n' and bk.status["last"] == "2026-11-14" and bk.status["error"] is None)
        with log.open("ab") as fh:
            fh.write(b'{"a":2}\n')
        bk.ensure("2026-11-15")
        check("记录变长后新备份跟上，旧的一份不变", snap("2026-11-15").read_bytes() == b'{"a":1}\n{"a":2}\n' and snap("2026-11-14").read_bytes() == b'{"a":1}\n')

        def frozen(day):
            bk.ensure(day)
            return bool(bk.status["error"]) and not snap(day).exists() and snap("2026-11-15").read_bytes() == b'{"a":1}\n{"a":2}\n' and snap("2026-11-14").exists()

        log.write_bytes(b'{"a":1}\n')
        check("记录变短：报告出来，旧备份不动，也不新增", frozen("2026-11-16"))
        log.write_bytes(b'{"a":9}\n{"a":2}\n{"a":3}\n')
        check("记录前面被改写：同样处理", frozen("2026-11-17"))
        log.unlink()
        check("记录不见了：同样处理", frozen("2026-11-18"))
        log.write_bytes(b'{"a":1}\n{"a":2}\n{"a":3}\n')
        bk.ensure("2026-11-19")
        check("记录恢复后备份照常继续，提示消失", bk.status["error"] is None and snap("2026-11-19").read_bytes() == log.read_bytes())

        for i in range(1, 21):
            snap(f"2026-10-{i:02d}").write_bytes(b"")
        (dest / "别的文件.txt").write_text("x", encoding="utf-8")
        (dest / "reviews-2026-10-01.jsonl.bak").write_text("x", encoding="utf-8")
        bk.ensure("2026-11-20")
        kept = sorted(f.name for f in dest.iterdir() if server.BACKUP_NAME.match(f.name))
        check("只留最近 14 份，不是备份的文件不碰", len(kept) == server.KEEP_BACKUPS and kept[-1] == "reviews-2026-11-20.jsonl" and kept[0] == "reviews-2026-10-11.jsonl"
              and (dest / "别的文件.txt").exists() and (dest / "reviews-2026-10-01.jsonl.bak").exists())

        blocked = Path(tmp) / "不是文件夹"
        blocked.write_text("x", encoding="utf-8")
        bad = server.Backup(prog, blocked)
        bad.ensure("2026-11-21")
        check("备份文件夹写不进去：只报告，不抛出", str(bad.status["error"]).startswith("进度备份失败"))

    # 第二份备份（网盘）：没连上先跳过，连上后自动补；本机那份不受影响
    with tempfile.TemporaryDirectory() as tmp:
        prog, dest, drive = Path(tmp) / "p", Path(tmp) / "b", Path(tmp) / "网盘"
        mirror = drive / "日语训练台备份"
        prog.mkdir()
        log = prog / "reviews.jsonl"
        log.write_bytes(b'{"a":1}\n')
        retry, server.MIRROR_RETRY = server.MIRROR_RETRY, 3600
        bk = server.Backup(prog, dest, mirror)
        bk.ensure("2026-11-13")
        st = bk.status
        check("网盘没连上：本机照常备份，网盘那份报告出来，不新建上层文件夹",
              (dest / "reviews-2026-11-13.jsonl").exists() and st["error"] is None and bool(st["mirrorError"]) and st["mirrorLast"] is None and not drive.exists())
        drive.mkdir()
        bk.ensure("2026-11-13")
        check("刚试过不会马上再试", not mirror.exists() and bool(bk.status["mirrorError"]))
        server.MIRROR_RETRY = 0
        bk.ensure("2026-11-13")
        check("网盘连上后同一天内自动补上，提示消失", (mirror / "reviews-2026-11-13.jsonl").read_bytes() == b'{"a":1}\n'
              and bk.status["mirrorError"] is None and bk.status["mirrorLast"] == "2026-11-13" and not list(mirror.glob("*.tmp")))
        with log.open("ab") as fh:
            fh.write(b'{"a":2}\n')
        bk.ensure("2026-11-14")
        check("第二天两边都有新的一份", (mirror / "reviews-2026-11-14.jsonl").read_bytes() == (dest / "reviews-2026-11-14.jsonl").read_bytes() == b'{"a":1}\n{"a":2}\n'
              and (mirror / "reviews-2026-11-13.jsonl").read_bytes() == b'{"a":1}\n')
        again = server.Backup(prog, dest, mirror)   # 相当于同一天重启服务
        with log.open("ab") as fh:
            fh.write(b'{"a":3}\n')
        again.ensure("2026-11-14")
        check("同一天重启：两边当天的那份都换成更长的", (mirror / "reviews-2026-11-14.jsonl").read_bytes() == log.read_bytes() == (dest / "reviews-2026-11-14.jsonl").read_bytes())
        (mirror / "reviews-2026-11-15.jsonl").write_bytes(log.read_bytes() + b'{"a":99}\n')
        bk.ensure("2026-11-15")
        check("网盘上同名的那份更长：不覆盖并报告", bool(bk.status["mirrorError"]) and (mirror / "reviews-2026-11-15.jsonl").read_bytes().endswith(b'{"a":99}\n') and bk.status["error"] is None)
        (mirror / "reviews-2026-11-15.jsonl").unlink()
        for i in range(1, 21):
            (mirror / f"reviews-2026-10-{i:02d}.jsonl").write_bytes(b"")
        (mirror / "别的文件.txt").write_text("x", encoding="utf-8")
        bk.ensure("2026-11-16")
        kept = sorted(f.name for f in mirror.iterdir() if server.BACKUP_NAME.match(f.name))
        check("网盘那边也只留最近 14 份，别的文件不碰", len(kept) == server.KEEP_BACKUPS and kept[-1] == "reviews-2026-11-16.jsonl" and (mirror / "别的文件.txt").exists()
              and bk.status["mirrorError"] is None)
        server.MIRROR_RETRY = retry

    # 整条路：带 --backup 和 --mirror 启动
    with tempfile.TemporaryDirectory() as tmp, tempfile.TemporaryDirectory() as bdir, tempfile.TemporaryDirectory() as mroot:
        mdir = Path(mroot) / "m"
        p = start(tmp, bdir, str(mdir))
        try:
            post("/api/review", {"t": 1794480000000, "d": "2026-11-12", "item": "te-01", "ok": True, "ans": "買って", "ms": 900})
        finally:
            p.kill(); p.wait()
        p = start(tmp, bdir, str(mdir))
        try:
            st = json.loads(get("/api/state")[1])
            local, cloud = sorted(Path(bdir).glob("reviews-*.jsonl")), sorted(mdir.glob("reviews-*.jsonl"))
            check("带网盘位置启动：两边各有一份，内容和进度记录一样", len(local) == 1 and len(cloud) == 1 and cloud[0].name == local[0].name
                  and cloud[0].read_bytes() == (Path(tmp) / "reviews.jsonl").read_bytes() and st["backup"]["mirrorError"] is None and st["backup"]["mirrorLast"] == st["backup"]["last"])
        finally:
            p.kill(); p.wait()
        p = start(tmp, bdir, str(Path(mroot) / "没有这个盘" / "m"))
        try:
            st = json.loads(get("/api/state")[1])
            code = post("/api/review", {"t": 1794480000001, "d": "2026-11-12", "item": "te-02", "ok": False})[0]
            check("网盘位置连不上时启动：页面能拿到说明，本机备份没报错，答题照常能存", bool(st["backup"]["mirrorError"]) and st["backup"]["error"] is None and code == 200)
        finally:
            p.kill(); p.wait()

    # 整条路：带 --backup 启动
    with tempfile.TemporaryDirectory() as tmp, tempfile.TemporaryDirectory() as bdir:
        snaps = lambda: sorted(Path(bdir).glob("reviews-*.jsonl"))
        p = start(tmp, bdir)
        try:
            st = json.loads(get("/api/state")[1])
            check("指定了备份位置：状态里有这个位置，还没有记录所以没有备份", Path(st["backup"]["dir"]).resolve() == Path(bdir).resolve()
                  and st["backup"]["last"] is None and st["backup"]["error"] is None and snaps() == [])
            post("/api/review", {"t": 1794480000000, "d": "2026-11-12", "item": "te-01", "ok": True, "ans": "買って", "ms": 900})
        finally:
            p.kill(); p.wait()
        p = start(tmp, bdir)
        try:
            st = json.loads(get("/api/state")[1])
            check("重启时备份了一份，和进度记录一模一样", len(snaps()) == 1 and snaps()[0].read_bytes() == (Path(tmp) / "reviews.jsonl").read_bytes()
                  and st["backup"]["last"] == snaps()[0].name[8:18] and st["backup"]["error"] is None)
        finally:
            p.kill(); p.wait()
        saved = snaps()[0].read_bytes()
        (Path(tmp) / "reviews.jsonl").write_bytes(b"")
        p = start(tmp, bdir)
        try:
            st = json.loads(get("/api/state")[1])
            code = post("/api/review", {"t": 1794480000001, "d": "2026-11-12", "item": "te-02", "ok": False})[0]
            check("记录被清空后重启：页面能拿到提示，备份原样留着，答题照常能存", bool(st["backup"]["error"]) and len(snaps()) == 1
                  and snaps()[0].read_bytes() == saved and code == 200)
        finally:
            p.kill(); p.wait()

    # 用私人素材做的题（content-private/）：没指定录音的文件夹时不读；指定了才读，录音只按题目 id 给。用临时文件夹和假文件，不碰真的素材库
    private_files = sorted((ROOT / "content-private").glob("*.json"))
    pack = json.loads(private_files[0].read_text(encoding="utf-8")) if private_files else {"items": []}
    with_clip = [it for it in pack["items"] if isinstance(it.get("clip"), str)]
    check("私人题库在，里面至少两道带录音路径的题（下面的测试要用）", len(with_clip) >= 2)
    if len(with_clip) >= 2:
        first, second = with_clip[0], with_clip[1]
        with tempfile.TemporaryDirectory() as tmp, tempfile.TemporaryDirectory() as aud:
            p = start(tmp)
            try:
                st = json.loads(get("/api/state")[1])
                ids = {it["id"] for pk in st["packs"] for it in pk.get("items", [])}
                check("没指定私人录音的文件夹：私人题库不读，录音也取不到", first["id"] not in ids and not any(pk.get("private") for pk in st["packs"])
                      and first["id"] not in st["clips"] and get("/paudio/" + first["id"])[0] == 404)
            finally:
                p.kill(); p.wait()
            clip = Path(aud) / first["clip"]
            clip.parent.mkdir(parents=True)
            clip.write_bytes(b"ID3 fake audio")
            p = start(tmp, private_dir=aud)
            try:
                st = json.loads(get("/api/state")[1])
                ids = {it["id"] for pk in st["packs"] for it in pk.get("items", [])}
                check("指定了：私人题库读进来；文件在的题报出录音（地址按题目 id，带上题目要念的文字），文件不在的不报",
                      first["id"] in ids and second["id"] in ids and st["clips"].get(first["id"]) == {"file": "paudio/" + first["id"], "text": first["audio"]}
                      and second["id"] not in st["clips"] and st["errors"] == [])
                check("原来登记的配音还在，没被私人录音盖掉", "ls-01" in st["clips"] and st["clips"]["ls-01"]["file"].startswith("audio/items/"))
                quoted = urllib.request.quote(first["clip"])
                check("录音按题目 id 取得到；文件不在的、没有的 id、往外指的路径、直接写文件路径都取不到",
                      get("/paudio/" + first["id"]) == (200, b"ID3 fake audio") and get("/paudio/" + second["id"])[0] == 404 and get("/paudio/nope")[0] == 404
                      and get("/paudio/../server.py")[0] == 404 and get("/paudio/%2e%2e/config.json")[0] == 404 and get("/paudio/" + quoted)[0] == 404)
            finally:
                p.kill(); p.wait()
            gone = str(Path(aud) / "没有这个文件夹")
            p = start(tmp, private_dir=gone)
            try:
                st = json.loads(get("/api/state")[1])
                check("指定的文件夹不在：私人题库不读，页面拿得到一句说明", not any(pk.get("private") for pk in st["packs"]) and len(st["errors"]) == 1 and "找不到" in st["errors"][0])
            finally:
                p.kill(); p.wait()
    with tempfile.TemporaryDirectory() as tmp:
        base = Path(tmp).resolve()
        root, folder = base / "root", base / "packs"
        root.mkdir(); folder.mkdir()
        for name in ("in.mp3", "in.txt"):
            (root / name).write_bytes(b"x")
        (base / "out.mp3").write_bytes(b"x")
        (folder / "p.json").write_text(json.dumps({"items": [
            {"id": "a", "clip": "in.mp3", "audio": "x"}, {"id": "b", "clip": "../out.mp3"}, {"id": "c", "clip": "in.txt"},
            {"id": "d", "clip": str(base / "out.mp3")}, {"id": "e/..", "clip": "in.mp3"}, {"id": "f", "clip": "nope.mp3"}, {"id": "g"}, "不是题目"]}), encoding="utf-8")
        (folder / "bad.json").write_text("{", encoding="utf-8")
        errs = []
        packs, clips = server.read_private(root, folder, errs)
        check("私人录音只认根文件夹里面、真的在的音频：往外指的、绝对路径、不是音频的、不在的、id 带怪字符的都不认；坏掉的题库跳过并说明",
              set(clips) == {"a"} and clips["a"] == root / "in.mp3" and len(packs) == 1 and len(errs) == 1 and "bad.json" in errs[0])
        check("没有根文件夹：什么都不读", server.read_private(None, folder) == ([], {}))
        check("私人录音放哪：测试进度不指定就不用（配置里写了也不用），指定的优先，平时用 config.json 的 privateAudio，文件夹不在就不用并说明",
              server.private_dir_for("x", None, {"privateAudio": str(root)}) == (None, None) and server.private_dir_for("x", str(root), {}) == (root, None)
              and server.private_dir_for(None, None, {"privateAudio": str(root)}) == (root, None) and server.private_dir_for(None, None, {}) == (None, None)
              and server.private_dir_for(None, None, {"privateAudio": str(base / "nope")})[0] is None and "找不到" in server.private_dir_for(None, None, {"privateAudio": str(base / "nope")})[1])

    bad = [n for n, ok in checks if not ok]
    print(f"\n{len(checks) - len(bad)}/{len(checks)} 通过")
    return 1 if bad else 0


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass
    sys.exit(main())
