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


def start(data_dir, backup_dir=None):
    cmd = [sys.executable, str(ROOT / "server.py"), "--port", str(PORT), "--data", data_dir, "--no-open"]
    if backup_dir:
        cmd += ["--backup", backup_dir]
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
            check("测试进度没指定备份位置时不备份", st["backup"] == {"dir": None, "last": None, "error": None})
            check("首页能打开", get("/")[0] == 200 and b"<title>" in get("/")[1])
            check("脚本和音频能取到", get("/core.js")[0] == 200 and get("/audio/perfect.mp3")[0] == 200)
            check("程序文件夹以外的文件取不到", get("/../server.py")[0] == 404 and get("/%2e%2e/server.py")[0] == 404 and get("/..%5cserver.py")[0] == 404)
            check("不存在的接口返回 404", get("/api/nope")[0] == 404 and post("/api/nope", {})[0] == 404)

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

    # 备份放哪：纯函数，不碰真正的文件夹
    with tempfile.TemporaryDirectory() as tmp:
        home, b, c = Path(tmp) / "home", Path(tmp) / "b", Path(tmp) / "c"
        check("测试进度不指定备份位置就不备份（配置里写了也不用）", server.backup_dir_for("x", None, {"backupDir": str(c)}, home) is None)
        check("明确指定的备份位置优先", server.backup_dir_for("x", str(b), {"backupDir": str(c)}, home) == b.resolve())
        check("平时默认放在文档下的「日语训练台备份」", server.backup_dir_for(None, None, {}, home) == home / "Documents" / "日语训练台备份")
        check("config.json 的 backupDir 可以改位置", server.backup_dir_for(None, None, {"backupDir": str(c)}, home) == c.resolve())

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

    bad = [n for n, ok in checks if not ok]
    print(f"\n{len(checks) - len(bad)}/{len(checks)} 通过")
    return 1 if bad else 0


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass
    sys.exit(main())
