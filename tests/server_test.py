# -*- coding: utf-8 -*-
"""本地服务测试：python tests/server_test.py
进度一律写进临时文件夹，不会碰真正的进度记录。"""
import hashlib
import json
import msvcrt
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# 主测试服务的端口。两个工作树同时跑这份测试时，用环境变量各给一个，免得测到别人的服务（不设时照旧 8791）
PORT = int(__import__("os").environ.get("NIHONGO_TEST_PORT") or 8791)
BASE = f"http://127.0.0.1:{PORT}"
# 「真的进度文件夹记在哪」（server.REAL_RECORD）一律换到临时文件夹：这份测试和它起的每一个服务都不读写真的 ~/.nihongo-trainer/
_REAL_RECORD_DIR = tempfile.TemporaryDirectory(prefix="nihongo-real-record-")
__import__("os").environ["NIHONGO_REAL_RECORD"] = str(Path(_REAL_RECORD_DIR.name) / "real-progress.txt")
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
    for _ in range(100):
        try:
            urllib.request.urlopen(BASE + "/api/state", timeout=5).read()
            return p
        except OSError:
            time.sleep(0.1)
    p.kill()
    raise RuntimeError("服务没起来")


def get(path):
    try:
        with urllib.request.urlopen(BASE + path, timeout=15) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def post(path, obj, headers=None, raw=None):
    body = raw if raw is not None else json.dumps(obj).encode("utf-8")
    req = urllib.request.Request(BASE + path, data=body, method="POST", headers={"Content-Type": "application/json", **(headers or {})})
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def lines_of(folder, name="reviews.jsonl"):
    p = Path(folder) / name
    return p.read_bytes().split(b"\n") if p.exists() else []


def free_port():
    """一个现在没人听的端口（不是 8765、8791，也不是主测试服务的端口）。"""
    while True:
        s = socket.socket()
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
        s.close()
        if port not in (8765, 8791, PORT):
            return port


def now_ms():
    return int(time.time() * 1000)


def counts(res):
    """并记录的回应里那三个数（rejected 另外查）。"""
    return {k: res.get(k) for k in ("added", "dup", "bad")}


def hardening(check):
    """2026-11-14 审阅实测查出来的那批：半行、坏字节、锁住的文件、主机名、校验、合并接口、同一个端口两个服务、备份的名字、配置读不了。"""
    good = {"t": 1794480000000, "d": "2026-11-12", "item": "te-01", "ok": True, "ans": "買って", "ms": 1234}
    # 页面正常写的记录：t 是 Date.now()，d 是本地日期，ms 是答题用时
    page = {"t": now_ms(), "d": time.strftime("%Y-%m-%d"), "item": "vc-01", "ok": False, "ans": "二类", "ms": 5321, "plays": 2, "slow": 0, "place": 1}
    check("页面正常写的记录照收，字段一个不少", server.clean_review(page) == page and server.clean_flag({**page, "kind": "answer"})["t"] == page["t"])

    # ---- 校验收严（纯函数） ----
    rej = lambda **kw: _raises(lambda: server.clean_review({**good, **kw}))
    check("日期：末尾带换行、全角数字、不是真的日期、多一位都拒收", rej(d="2026-11-14\n") and rej(d="２０２６-１１-１４") and rej(d="2026-02-30")
          and rej(d="2026-13-01") and rej(d="2026-11-140") and rej(d=20261114) and not rej(d="2024-02-29"))
    check("t：不是有限的数、早于 2020 年、晚于现在加一天都拒收；现在和 2020-01-01 照收", rej(t=float("inf")) and rej(t=float("nan")) and rej(t=0)
          and rej(t=server.T_MIN - 1) and rej(t=now_ms() + 2 * server.DAY_MS) and rej(t=True) and rej(t="1794480000000")
          and not rej(t=now_ms()) and not rej(t=server.T_MIN) and not rej(t=now_ms() + server.DAY_MS - 60000))
    keep_ms = lambda v: server.clean_review({**good, "ms": v}).get("ms")
    check("ms：0 到一天之间才留，超出、负数、无穷、不是数就丢掉这个字段，整条照收",
          keep_ms(0) == 0 and keep_ms(server.DAY_MS) == server.DAY_MS and keep_ms(1234.9) == 1234 and all(keep_ms(v) is None for v in
          (server.DAY_MS + 1, -1, float("inf"), float("nan"), "12", True)))
    ans_of = lambda a: server.clean_review({**good, "ans": a})["ans"]
    check("ans 里有半个字（孤立的代理字符）：整条照收，半个字换成 U+FFFD；成对的照收；item 有半个字照旧整条拒收（第 4 批第 2 条）",
          ans_of("\ud800") == "�" and ans_of("買っ\ud83d") == "買っ�" and ans_of("\ude00て") == "�て"
          and ans_of("\U0001F600") == "\U0001F600" and rej(item="a\udc00")
          and server.clean_flag({**good, "kind": "audio", "ans": "\ud800x"})["ans"] == "�x")
    check("ans 按字（码点）截到 200 个字，截完照样存得成 UTF-8；不是字符串的 ans 照旧丢掉",
          ans_of("あ" * 199 + "\U0001F600" + "い") == "あ" * 199 + "\U0001F600" and len(ans_of("\ud800" * 300)) == 200
          and "ans" not in server.clean_review({**good, "ans": 12}) and server.encode_line(server.clean_review({**good, "ans": "\udfff" * 250})))
    check("JSON 里的 Infinity、NaN、嵌套太深都拒收", _raises(lambda: server.parse_body(b'{"t": Infinity}')) and _raises(lambda: server.parse_body(b'[NaN]'))
          and _raises(lambda: server.parse_body(b"[" * 4000 + b"]" * 4000)) and _raises(lambda: server.parse_body(b'"\xff"'))
          and server.parse_body(b'{"a": "[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[[["}') == {"a": "[" * 40})

    # ---- 走服务 ----
    with tempfile.TemporaryDirectory() as tmp:
        log = Path(tmp) / "reviews.jsonl"
        p = start(tmp)
        try:
            evil = {"Host": f"evil.example:{PORT}"}
            check("主机名不对：GET 和 POST 都回 403，什么都没写", get_h("/api/state", evil)[0] == 403 and get_h("/", evil)[0] == 403
                  and post("/api/review", good, evil)[0] == 403 and post("/api/merge", {"recs": [good]}, evil)[0] == 403 and not log.exists())
            check("主机名不带端口、端口不对也回 403；localhost 加端口照收", get_h("/api/state", {"Host": "127.0.0.1"})[0] == 403
                  and get_h("/api/state", {"Host": "127.0.0.1:8765"})[0] == 403 and post("/api/review", good, {"Host": f"localhost:{PORT}"})[0] == 200)
            check("来源检查还在：主机名对、来源是别的网站也拒收", post("/api/review", good, {"Origin": "http://evil.example"})[0] == 403)

            codes = {name: post("/api/review", None, raw=raw) for name, raw in {
                "inf": b'{"t": Infinity, "d": "2026-11-12", "item": "x", "ok": true}',
                "item": b'{"t": 1794480000000, "d": "2026-11-12", "item": "x\\ud800", "ok": true}',
                "deep": b"[" * 4000 + b"]" * 4000,
                "nl": b'{"t": 1794480000000, "d": "2026-11-14\\n", "item": "x", "ok": true}',
                "wide": '{"t": 1794480000000, "d": "２０２６-１１-１４", "item": "x", "ok": true}'.encode("utf-8"),
                "utf8": b'{"t": 1794480000000, "d": "2026-11-12", "item": "\xff", "ok": true}',
            }.items()}
            check("Infinity、item 里有孤立代理字符、嵌套 4000 层、日期带换行、全角日期、坏的 UTF-8：都回 400 的 JSON，连接没断",
                  all(c == 400 and "error" in json.loads(b) for c, b in codes.values()))
            c_half = post("/api/review", None, raw=b'{"t": 1794480000000, "d": "2026-11-12", "item": "half-ans", "ok": false, "ans": "\\u8cb7\\u3063\\ud83d"}')[0]
            last = json.loads(lines_of(tmp)[-2])
            check("带半个字的 ans 照收：回 200，存下来的是替换字符，对错照样记下（第 4 批第 2 条）",
                  c_half == 200 and last["item"] == "half-ans" and last["ans"] == "買っ�" and last["ok"] is False)
            n0 = len([x for x in lines_of(tmp) if x])
            c, _ = post("/api/review", None, raw=b'{"t": 1794480000000, "d": "2026-11-12", "item": "big-ms", "ok": true, "ms": 1e400}')
            last = json.loads(lines_of(tmp)[-2])
            check("ms 是 1e400：整条照收，只丢掉 ms", c == 200 and last["item"] == "big-ms" and "ms" not in last and len([x for x in lines_of(tmp) if x]) == n0 + 1)
            huge = b"1" + b"0" * 400
            c_t = post("/api/review", None, raw=b'{"t": ' + huge + b', "d": "2026-11-12", "item": "huge-t", "ok": true}')[0]
            c_ms, _ = post("/api/review", None, raw=b'{"t": 1794480000000, "d": "2026-11-12", "item": "huge-ms", "ok": true, "ms": ' + huge + b'}')
            last = json.loads(lines_of(tmp)[-2])
            check("400 位的整数：t 是它回 400，ms 是它只丢掉 ms", c_t == 400 and c_ms == 200 and last["item"] == "huge-ms" and "ms" not in last)
            t0 = time.time()
            c_esc = post("/api/merge", None, raw=b'{"recs": ["' + b'\\"' * 900000 + b'"]}')[0]
            check("2MB 以内满是转义引号的正文：很快回应，不卡住", c_esc == 200 and time.time() - t0 < 10)
            check("服务挨了这些还活着", get("/api/state")[0] == 200)

            # 半行：上次写到一半
            with log.open("ab") as fh:
                fh.write(b'{"t": 17944800')
            c, _ = post("/api/review", {**good, "item": "after-half"})
            raw = log.read_bytes()
            st = json.loads(get("/api/state")[1])
            check("文件末尾有半行时再存一条：先补换行，新的一条完整地占一行，读得出来，半行算一行坏的",
                  c == 200 and raw.endswith(b'{"t": 17944800\n' + server.encode_line(server.clean_review({**good, "item": "after-half"})))
                  and st["log"][-1]["item"] == "after-half" and "1 行读不了" in " ".join(st["errors"]))
            with (Path(tmp) / "flags.jsonl").open("ab") as fh:
                fh.write(b'{"t": 1')
            c = post("/api/flag", {**good, "kind": "audio"})[0]
            st = json.loads(get("/api/state")[1])
            check("标记也一样：半行后面补换行，新的一条读得出来", c == 200 and len(st["flags"]) == 1 and st["flags"][0]["kind"] == "audio")

            # 坏的 UTF-8 字节
            with log.open("ab") as fh:
                fh.write(b'{"t": 1794480000000, "d": "2026-11-12", "item": "bad-\xff", "ok": true}\n')
            post("/api/review", {**good, "item": "after-bad"})
            code, body = get("/api/state")
            st = json.loads(body)
            check("记录里有一个坏的 UTF-8 字节：照常回 200，只跳过那一行，前后的都读得出", code == 200 and "2 行读不了" in " ".join(st["errors"])
                  and st["log"][-1]["item"] == "after-bad" and any(r["item"] == "after-half" for r in st["log"]))

            # 读的时候用同一套校验
            with log.open("ab") as fh:
                fh.write(b'{"t": 1794480000000, "d": "2026-11-12\\n", "item": "nl", "ok": true}\n{"t": Infinity, "d": "2026-11-12", "item": "inf", "ok": true}\n')
            st = json.loads(get("/api/state")[1])
            check("读的时候也照同一套：日期带换行、Infinity 的行算坏行", "4 行读不了" in " ".join(st["errors"]) and not any(r["item"] in ("nl", "inf") for r in st["log"]))
            with log.open("ab") as fh:
                fh.write(b'{"t": ' + b"9" * 400 + b', "d": "2026-11-12", "item": "huge", "ok": true}\n')
            code, body = get("/api/state")
            st = json.loads(body)
            mc = post("/api/merge", {"recs": [{**good, "item": "after-huge"}]})
            check("文件里有一行 t 是 400 位的整数：状态照常读出、只算一行坏的，合并接口照常能用",
                  code == 200 and "5 行读不了" in " ".join(st["errors"]) and mc[0] == 200 and json.loads(mc[1])["added"] == 1)

            # 被别的程序锁住
            fh = log.open("rb")
            msvcrt.locking(fh.fileno(), msvcrt.LK_NBLCK, max(1, log.stat().st_size))
            try:
                code, body = get("/api/state")
            finally:
                fh.seek(0)
                msvcrt.locking(fh.fileno(), msvcrt.LK_UNLCK, max(1, log.stat().st_size))
                fh.close()
            check("记录被别的程序锁住：回 503 和一句说明，连接没断；解锁后照常", code == 503 and "读不了" in json.loads(body)["error"] and get("/api/state")[0] == 200)

            # 合并接口
            before = log.read_bytes()
            early = {**good, "t": 1794400000000, "item": "early"}
            recs = [{**good, "item": "m-1"}, {**good, "item": "m-1"}, good, {**good, "d": "x"}, early, {**good, "t": 1794480000000.7, "item": "m-2"}]
            code, body = post("/api/merge", {"recs": recs})
            res = json.loads(body)
            after = log.read_bytes()
            added = [json.loads(x) for x in after[len(before):].split(b"\n") if x]
            check("合并接口：按 int(t)|item 和文件里的、这一批前面的去重，不合格的不收，比最后一条早的照写（这一批按日期、时间排好再写）",
                  code == 200 and counts(res) == {"added": 3, "dup": 2, "bad": 1} and after.startswith(before) and [r["item"] for r in added] == ["early", "m-1", "m-2"]
                  and added[2]["t"] == 1794480000000)
            check(f"合并接口：回应里写明没收的是第几条、为什么（{res.get('rejected')}）",
                  [x["i"] for x in res.get("rejected", [])] == [3] and "d" in res["rejected"][0]["why"])
            again = json.loads(post("/api/merge", {"recs": recs})[1])
            check("同一批再并一次：一条都不加", counts(again) == {"added": 0, "dup": 5, "bad": 1} and log.read_bytes() == after)
            many = json.loads(post("/api/merge", {"recs": [{**good, "d": "x", "item": f"bad-{i}"} for i in range(60)] + [{**good, "item": "m-after-bad"}]})[1])
            check(f"合并接口：没收的有 60 条：bad 是 60，回应里只列前 {server.MERGE_WHY} 条的下标和原因，好的那条照收",
                  many["bad"] == 60 and many["added"] == 1 and [x["i"] for x in many["rejected"]] == list(range(server.MERGE_WHY)))
            check("合并接口：正文不对回 400", post("/api/merge", {"recs": "x"})[0] == 400 and post("/api/merge", [good])[0] == 400
                  and post("/api/merge", None, raw=b"[" * 5000 + b"]" * 5000)[0] == 400 and post("/api/merge", {"recs": [good] * (server.MERGE_RECS + 1)})[0] == 400)
            # 一批里今天的排在昨天前面：按（日期，时间）稳定排好再追加，文件里原有的一字不动
            before2 = log.read_bytes()
            mix = [{**good, "d": "2026-11-14", "t": 1794600000000, "item": "s-today-1"}, {**good, "d": "2026-11-13", "t": 1794590000000, "item": "s-yest-2"},
                   {**good, "d": "2026-11-14", "t": 1794500000000, "item": "s-today-0"}, {**good, "d": "2026-11-13", "t": 1794510000000, "item": "s-yest-1"},
                   {**good, "d": "2026-11-13", "t": 1794510000000, "item": "s-yest-1b"}, {**good, "d": "2026-11-13", "t": 1794510000000.4, "item": "s-yest-1"}]
            res2 = json.loads(post("/api/merge", {"recs": mix})[1])
            after2 = log.read_bytes()
            got = [json.loads(x) for x in after2[len(before2):].split(b"\n") if x]
            check("合并接口：一批按（日期，时间）稳定排序后追加（今天的不会排在昨天前面），同一刻的保持原来的先后，去重照旧，文件里原有的不动",
                  counts(res2) == {"added": 5, "dup": 1, "bad": 0} and after2.startswith(before2)
                  and [r["item"] for r in got] == ["s-yest-1", "s-yest-1b", "s-yest-2", "s-today-0", "s-today-1"])
            # 排好的这一批在页面的整理里不会有「晚到的」：昨天的在今天的前面
            seq = [(r["d"], r["t"]) for r in got]
            check("合并接口：追加的这一批里日期不往回走", all(seq[i] <= seq[i + 1] for i in range(len(seq) - 1)))
            big = {"recs": [{**good, "item": f"b-{i}", "ans": "あ" * 150} for i in range(5000)]}
            check("合并接口：正文 2MB 以内照收，超过 2MB 回 400", len(json.dumps(big).encode()) > server.MERGE_MAX and post("/api/merge", big)[0] == 400
                  and len(json.dumps({"recs": big["recs"][:1500]}).encode()) > 1024 * 1024
                  and json.loads(post("/api/merge", {"recs": big["recs"][:1500]})[1])["added"] == 1500)
        finally:
            p.kill(); p.wait()

    # 同一个端口不许起两个服务
    with tempfile.TemporaryDirectory() as tmp, tempfile.TemporaryDirectory() as tmp2:
        port = free_port()
        a = run_server(tmp, port)
        b = run_server(tmp2, port)
        try:
            out = b["out"]
            st = json.loads(urllib.request.urlopen(f"http://127.0.0.1:{port}/api/state", timeout=15).read())
            st2 = json.loads(urllib.request.urlopen(f"http://127.0.0.1:{port + 1}/api/state", timeout=15).read())
            check("同一个端口起第二个服务：它换到下一个端口并说出来，原来的端口还是第一个在答",
                  f"改用 {port + 1}" in out and f"127.0.0.1:{port + 1}/" in out and Path(st["progressDir"]).resolve() == Path(tmp).resolve()
                  and Path(st2["progressDir"]).resolve() == Path(tmp2).resolve())
        finally:
            for s in (a, b):
                s["p"].kill(); s["p"].wait()

    # 题库格式不对、配置读不了
    with tempfile.TemporaryDirectory() as tmp:
        cdir, prog = Path(tmp) / "content", Path(tmp) / "p"
        cdir.mkdir(); prog.mkdir()
        (cdir / "a.json").write_text("[1, 2]", encoding="utf-8")
        (cdir / "b.json").write_text('{"items": []}', encoding="utf-8")
        cfg = Path(tmp) / "config.json"
        cfg.write_text('{"newPerDay": 60,,}', encoding="utf-8")
        old = server.CONTENT, server.CONFIG
        server.CONTENT, server.CONFIG = cdir, cfg
        try:
            def state_err():
                try:
                    server.load_state(prog)
                    return None
                except server.Unreadable as e:
                    return str(e)
            # 第 4 批第 6 条（B-server-8）：这个进程里从没读成功过 config.json：不拿默认设置排课表，交给接口回 503
            e1 = state_err()
            check(f"config.json 读不了、这个进程里从没读成功过：load_state 抛「读不了」（接口回 503），说哪一行、改好再刷新（{e1}）",
                  e1 is not None and "config.json 读不了" in e1 and "第 1 行" in e1 and "改好它再刷新页面" in e1)
            cfg.write_text("[]", encoding="utf-8")
            e2 = state_err()
            check("config.json 不是一组设置：同样说出来", e2 is not None and "不是一组设置" in e2)
            cfg.write_bytes(b'{"newPerDay": 61, "engine": {"weak": true}}')
            st = server.load_state(prog)
            errs = " ".join(st["errors"])
            check("题库是数组不是对象：记进 errors，别的题库照读", len(st["packs"]) == 1 and st["packs"][0]["pack"] == "b" and "a.json" in errs)
            check("config.json 好了：不再提示，用的是文件里的设置", "config.json" not in errs and st["config"]["newPerDay"] == 61)
            st["config"]["engine"]["weak"] = False   # 交出去的那一份被改了，不该改到记下的那一份
            cfg.write_text('{"newPerDay": 5,,}', encoding="utf-8")
            st2 = server.load_state(prog)
            msg = [e for e in st2["errors"] if "config.json" in e]
            check(f"config.json 读成功过、现在又坏了：接着用上次读到的那一份（不是默认的），errors 里说「现在读不了（原因），先用 时分 读到的那一份」（{msg}）",
                  st2["config"]["newPerDay"] == 61 and st2["config"]["engine"] == {"weak": True} and len(msg) == 1
                  and re.search(r"config\.json 现在读不了（第 1 行.*），先用 \d\d:\d\d 读到的那一份", msg[0]) is not None)
            cfg.write_bytes(b'{"newPerDay": 62}')
            check("config.json 又改好了：不再提示，用新的", "config.json" not in " ".join(server.load_state(prog)["errors"]) and server.load_state(prog)["config"]["newPerDay"] == 62)
        finally:
            server.CONTENT, server.CONFIG = old
        cfg.write_text("{坏的", encoding="utf-8")
        port = free_port()
        s = run_server(str(prog), port, env={"NIHONGO_CONFIG": str(cfg)})

        def state_at():
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/state", timeout=15) as r:
                    return r.status, json.loads(r.read())
            except urllib.error.HTTPError as e:
                return e.code, json.loads(e.read())
        try:
            check("config.json 读不了：启动时打印一句", "设置有问题" in s["out"] and "config.json 读不了" in s["out"])
            c1, j1 = state_at()
            cfg.write_bytes(b'{"newPerDay": 33}')
            c2, j2 = state_at()
            cfg.write_text("{又坏了", encoding="utf-8")
            c3, j3 = state_at()
            check(f"走服务：起的时候 config.json 就坏了，/api/state 回 503 和改好再刷新的话；改好以后 200；再坏了 200、接着用 33 那一份并提示（{j1.get('error')}）",
                  c1 == 503 and "config.json 读不了" in j1["error"] and "改好它再刷新页面" in j1["error"]
                  and c2 == 200 and j2["config"]["newPerDay"] == 33 and c3 == 200 and j3["config"]["newPerDay"] == 33
                  and any("先用" in e and "读到的那一份" in e for e in j3["errors"]))
        finally:
            s["p"].kill(); s["p"].wait()

    # 备份只认自己的文件；网盘那份比内容
    with tempfile.TemporaryDirectory() as tmp:
        prog, dest, mirror = Path(tmp) / "p", Path(tmp) / "b", Path(tmp) / "m"
        prog.mkdir(); dest.mkdir(); mirror.mkdir()
        log = prog / "reviews.jsonl"
        log.write_bytes(b'{"a":1}\n')
        odd = ["reviews-2099-01-01.jsonl", "reviews-２０２６-１１-０１.jsonl", "reviews-2026-02-30.jsonl", "reviews-2026-11-1.jsonl", "Reviews-2026-11-01.jsonl"]
        for name in odd:
            (dest / name).write_bytes(b'{"x":0}\n{"x":0}\n')
        bk = server.Backup(prog, dest, mirror)
        bk.ensure("2026-11-14")
        bk.wait_mirror()   # 等它在后台把网盘那份放完：下面另起一个 Backup，两个线程同时往同一个 .tmp 写会互相打架（服务里只有一个 Backup，不会这样）
        check("备份文件夹里名字不对、日期是假的、日期在今天以后的文件：不当成备份，不比、不删", bk.status["error"] is None
              and (dest / "reviews-2026-11-14.jsonl").read_bytes() == b'{"a":1}\n' and all((dest / n).exists() for n in odd)
              and [f.name for f in bk.snapshots()] == ["reviews-2026-11-14.jsonl"])
        check("今天以后的日期不算：is_backup_name", server.is_backup_name("reviews-2026-11-14.jsonl", "2026-11-14")
              and not server.is_backup_name("reviews-2026-11-15.jsonl", "2026-11-14") and not server.is_backup_name("reviews-2026-11-14.jsonl\n", "2026-11-14"))
        (mirror / "reviews-2026-11-14.jsonl").write_bytes(b'{"a":9}\n')   # 一样长、内容不同
        again = server.Backup(prog, dest, mirror)
        again.ensure("2026-11-14")
        again.wait_mirror()   # 第 4 批第 8 条起网盘那份在后台线程里放
        check(f"网盘里同名的那份一样长、内容不同：换成本机的（{again.status['mirrorError']}）", (mirror / "reviews-2026-11-14.jsonl").read_bytes() == b'{"a":1}\n' and again.status["mirrorError"] is None)


def _raises(fn):
    try:
        fn()
    except ValueError:
        return True
    return False


def get_h(path, headers):
    req = urllib.request.Request(BASE + path, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def run_server(data_dir, port, env=None):
    """起一个服务，读它打印的头几行，直到打印出地址。返回 {p, out}。"""
    import os
    p = subprocess.Popen([sys.executable, str(ROOT / "server.py"), "--port", str(port), "--data", data_dir, "--no-open"],
                         stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env={**os.environ, "PYTHONIOENCODING": "utf-8", **(env or {})})
    out = []
    for _ in range(30):
        ln = p.stdout.readline().decode("utf-8", "replace")
        if not ln:
            break
        out.append(ln)
        if "训练台地址" in ln:
            break
    return {"p": p, "out": "".join(out)}


def phone_merge(check):
    """tools/phone_merge.mjs：有服务在听就经过 /api/merge 写；没有才直接写。一律带 --via，不碰 8765。"""
    tool = str(ROOT / "tools" / "phone_merge.mjs")
    base = {"d": "2026-11-12", "ok": True, "ans": "x", "ms": 900}

    def run(dump, log, bak, via, write=True):
        cmd = ["node", tool, "--dump", str(dump), "--log", str(log), "--via", via] + (["--write", "--backup", str(bak)] if write else [])
        r = subprocess.run(cmd, capture_output=True)
        return r.returncode, (r.stdout + r.stderr).decode("utf-8", "replace")

    with tempfile.TemporaryDirectory() as tmp:
        t = Path(tmp)
        prog, other, dump, bak = t / "p", t / "o", t / "dump", t / "bak"
        for d in (prog, other, dump):
            d.mkdir()
        log = prog / "reviews.jsonl"
        orig = b"".join(server.encode_line({"t": 1794480000000 + i, **base, "item": f"pc-{i}"}) for i in range(3))
        log.write_bytes(orig)
        phone = [{"t": 1794480000000 + 10 + i, **base, "item": f"ph-{i}"} for i in range(3)] + [{"t": 1794480000000, **base, "item": "pc-0"}]
        early = {"t": 1794400000000, **base, "item": "ph-early"}
        (dump / "a.json").write_text(json.dumps({"recs": phone + [early, {"t": "x"}]}), encoding="utf-8")
        nobody = f"http://127.0.0.1:{free_port()}"

        code, out = run(dump, log, bak, nobody, write=False)
        check("并手机记录，只看：列出要加 4 条、有 1 条比最后一条早，什么都没写", code == 0 and "要追加 4 条" in out and "1 条比电脑上最后一条" in out and log.read_bytes() == orig)
        code, out = run(dump, log, bak, nobody)
        check("没有服务在听、要直接写：比最后一条早的照旧不写，整份不动", code == 3 and log.read_bytes() == orig and "没有写入" in out)

        s = run_server(str(other), free_port())
        try:
            via = f"http://127.0.0.1:{s['out'].split('127.0.0.1:')[1].split('/')[0]}"
            code, out = run(dump, log, bak, via)
            check("服务写的是另一份记录：停下，不写", code == 5 and "不是同一个文件" in out and log.read_bytes() == orig and not (other / "reviews.jsonl").exists())
        finally:
            s["p"].kill(); s["p"].wait()

        s = run_server(str(prog), free_port())
        try:
            via = f"http://127.0.0.1:{s['out'].split('127.0.0.1:')[1].split('/')[0]}"
            code, out = run(dump, log, bak, via)
            after = log.read_bytes()
            added = [json.loads(x) for x in after[len(orig):].split(b"\n") if x]
            baks = list(bak.glob("reviews-并回之前-*.jsonl"))
            check("有服务在听：经过 /api/merge 写，比最后一条早的照写并说出来；先备份，原来的一个字节没变，多出来的正是这 4 条",
                  code == 0 and "经过" in out and "1 条比电脑上最后一条" in out and after.startswith(orig)
                  and sorted(r["item"] for r in added) == ["ph-0", "ph-1", "ph-2", "ph-early"] and len(baks) == 1 and baks[0].read_bytes() == orig)
            code, out = run(dump, log, bak, via)
            check("再并一次：没有要追加的，什么都没写", code == 0 and "没有要追加的" in out and log.read_bytes() == after)
        finally:
            s["p"].kill(); s["p"].wait()

        log.write_bytes(orig)
        (dump / "a.json").write_text(json.dumps({"recs": phone}), encoding="utf-8")
        code, out = run(dump, log, bak, nobody)
        check("没有服务在听、都比最后一条晚：直接追加（原来的做法）", code == 0 and "直接追加了 3 条" in out
              and log.read_bytes().startswith(orig) and len([x for x in log.read_bytes().split(b"\n") if x]) == 6)

        # 第 4 批第 2 条：ans 按字截，截不出半个字；原来就有的半个字换成 U+FFFD，整条照并
        log.write_bytes(orig)
        long_ans = "あ" * 199 + "\U0001F600" + "い"
        (dump / "a.json").write_text('{"recs": [' + json.dumps({"t": 1794480000000 + 20, **base, "item": "ph-long", "ans": long_ans}) + ", "
                                     + '{"t": 1794480000021, "d": "2026-11-12", "ok": false, "item": "ph-half", "ans": "\\u8cb7\\u3063\\ud83d"}]}', encoding="utf-8")
        code, out = run(dump, log, bak, nobody)
        added = [json.loads(x) for x in log.read_bytes()[len(orig):].split(b"\n") if x]
        check("并手机记录：ans 第 200 个字是四个字节的字也不丢整条（按码点截），带半个字的换成 U+FFFD 照并",
              code == 0 and "直接追加了 2 条" in out and [r["item"] for r in added] == ["ph-long", "ph-half"]
              and added[0]["ans"] == "あ" * 199 + "\U0001F600" and added[1]["ans"] == "買っ�" and added[1]["ok"] is False)


class Svc:
    """一个测试服务（自己的端口、自己的 --data），可以带环境变量。输出整份留着，最后查有没有漏出口令和令牌。"""

    def __init__(self, data_dir, env=None, script=None):
        import os
        self.data, self.port = Path(data_dir), free_port()
        self.base = f"http://127.0.0.1:{self.port}"
        self.p = subprocess.Popen([sys.executable, str(script or ROOT / "server.py"), "--port", str(self.port), "--data", str(data_dir), "--no-open"],
                                  stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                  env={**os.environ, "PYTHONIOENCODING": "utf-8", "NIHONGO_SYNC_EVERY": "3600", **(env or {})})
        for _ in range(100):
            try:
                urllib.request.urlopen(self.base + "/api/sync", timeout=5).read()
                return
            except OSError:
                time.sleep(0.1)
        self.p.kill()
        raise RuntimeError("服务没起来")

    def req(self, method, path, obj=None, timeout=20):
        data = None if obj is None else json.dumps(obj, ensure_ascii=False).encode("utf-8")
        r = urllib.request.Request(self.base + path, data=data, method=method, headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(r, timeout=timeout) as resp:
                return resp.status, json.loads(resp.read() or b"null")
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read() or b"null")

    def state(self):
        return self.req("GET", "/api/state")[1]

    def now(self):
        return self.req("POST", "/api/sync/now", {})[1]["sync"]

    def login(self, email, password, **extra):
        return self.req("POST", "/api/sync/login", {"email": email, "password": password, **extra})[1]

    def answer(self, item, d=None, t=None, ok=True):
        rec = {"t": t or now_ms(), "d": d or time.strftime("%Y-%m-%d"), "item": item, "ok": ok, "ans": "x", "ms": 1500}
        assert self.req("POST", "/api/review", rec)[0] == 200
        return rec

    def lines(self, name="reviews.jsonl"):
        p = self.data / name
        return [x for x in p.read_bytes().split(b"\n") if x.strip()] if p.exists() else []

    def stop(self):
        self.p.kill()
        out = self.p.stdout.read().decode("utf-8", "replace")
        self.p.wait()
        return out


def wait_until(fn, timeout=8.0):
    end = time.time() + timeout
    while time.time() < end:
        if fn():
            return True
        time.sleep(0.1)
    return bool(fn())


def sync_tests(check):
    """同步（docs/同步的约定.md）：一律对着 tests/fake_supabase.py 的本机假后端，不碰真的 Supabase。邮箱、口令都是编的。"""
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from fake_supabase import FakeSupabase, key_of
    EMAIL, PASSWORD = "cyrus.fake@example.com", "fake-PASS-word-73519"
    today = time.strftime("%Y-%m-%d")
    yesterday = time.strftime("%Y-%m-%d", time.localtime(time.time() - 86400))
    fake = FakeSupabase()
    uid = fake.add_user(EMAIL, PASSWORD)
    other = fake.add_user("someone.else@example.com", "other-fake-pass-1")
    shown = []   # 服务给出去的东西（状态、回应、输出），最后查有没有口令和令牌
    tmp_root = tempfile.TemporaryDirectory()
    root = Path(tmp_root.name)
    svcs = []

    def svc(name, env=None, cfg=True, url=None):
        d = root / name
        d.mkdir(exist_ok=True)
        if cfg:
            (d / "sync.json").write_text(json.dumps({"url": url or fake.url, "key": fake.key}), encoding="utf-8")
        s = Svc(d, env)
        svcs.append(s)
        return s

    def keep(x):
        shown.append(json.dumps(x, ensure_ascii=False))
        return x

    def rec(item, d=None, t=None, ok=True):
        return {"t": t or now_ms(), "d": d or today, "item": item, "ok": ok, "ans": "phone", "ms": 800}

    try:
        # ---- 没有 sync.json：一切照旧 ----
        a = svc("off", cfg=False)
        st = keep(a.state())
        check("同步：没有 sync.json，状态里只多一个 sync: {on: false}，/api/sync 一样，现在同步回 404，存题照常",
              st["sync"] == {"on": False} and a.req("GET", "/api/sync") == (200, {"on": False})
              and a.req("POST", "/api/sync/now", {})[0] == 404 and a.req("POST", "/api/sync/login", {"email": EMAIL, "password": PASSWORD})[0] == 404
              and a.answer("te-01") and len(a.lines()) == 1 and fake.count() == 0)
        shown.append(a.stop())

        # ---- 有 sync.json、没登录 ----
        a = svc("a")
        st = keep(a.state())["sync"]
        check("同步：有 sync.json、没登录：on 是真、login 是假，一个请求都不发", st["on"] and not st["login"] and not st["needLogin"] and fake.count() == 0)
        bad = keep(a.login(EMAIL, "wrong-fake-pass"))
        cfg = json.loads((a.data / "sync.json").read_text(encoding="utf-8"))
        empty = a.req("POST", "/api/sync/login", {"email": EMAIL, "password": ""})   # 页面的输入框写「密码」：服务回的话也写「密码」
        check(f"同步：密码错：说「邮箱或密码不对」，sync.json 里没有令牌，状态还是没登录；密码是空的回 400「密码不对」（{empty}）",
              bad["ok"] is False and bad["error"] == "邮箱或密码不对" and "refresh" not in cfg and not bad["sync"]["login"]
              and empty == (400, {"error": "记录格式不对：密码不对"}))
        good = keep(a.login(EMAIL, PASSWORD))
        cfg = json.loads((a.data / "sync.json").read_text(encoding="utf-8"))
        check("同步：登录成功：sync.json 存着续期令牌、user、邮箱，不存口令和访问令牌；状态说已登录",
              good["ok"] is True and good["sync"]["login"] and good["sync"]["email"] == EMAIL and cfg.get("user") == uid
              and cfg.get("refresh", "").startswith("rt-") and PASSWORD not in json.dumps(cfg) and "at-" not in json.dumps(cfg))

        # ---- 推 ----
        r1 = a.answer("te-01")
        pushed = wait_until(lambda: len(fake.visible("sync_reviews", uid)) == 1)
        row = fake.visible("sync_reviews", uid)[0] if pushed else {}
        check("同步：存一条作答以后，后端有了这一条（键是 int(t)|item，rec 和文件里的一模一样）",
              pushed and row["key"] == f"{r1['t']}|te-01" and server.encode_line(row["rec"]).strip() == a.lines()[-1])
        flag = {"t": now_ms(), "d": today, "item": "te-01", "kind": "audio", "ans": "x"}
        a.req("POST", "/api/flag", flag)
        check("同步：标记一样推上去（sync_flags）", wait_until(lambda: [r["rec"] for r in fake.visible("sync_flags", uid)] == [flag]))

        # ---- 拉：后端多了三条（一条不合格），本机文件末尾多了合格的那三条，经过校验 ----
        n0 = a.lines()
        phone = [rec("ph-1", t=now_ms() - 3000), rec("ph-2", t=now_ms() - 2000), rec("ph-3", t=now_ms() - 1000)]
        fake.insert("sync_reviews", uid, phone + [{"t": now_ms(), "d": "2026-02-30", "item": "ph-bad", "ok": True}])
        fake.insert("sync_reviews", other, [rec("not-mine")])
        st = keep(a.now())
        got = a.lines()
        tail = [json.loads(x) for x in got[len(n0):]]
        check("同步：拉下来三条，追加在文件末尾、原来的一个字节不动；不合格的（2 月 30 日）和别人的不收，状态里报「1 条收不了」",
              got[:len(n0)] == n0 and [r["item"] for r in tail] == ["ph-1", "ph-2", "ph-3"] and st["pulled"] == 3 and st["badPull"] == 1 and st["error"] is None
              and all(server.encode_line(server.clean_review(r)).strip() == x for r, x in zip(tail, got[len(n0):])))
        rows0 = len(fake.visible("sync_reviews", uid))
        st1, st2 = keep(a.now()), keep(a.now())
        check("同步：再同步两次：本机一条不多，后端一行不多（推回去的重复键被忽略）",
              a.lines() == got and len(fake.visible("sync_reviews", uid)) == rows0 and st1["error"] is None and st2["pulled"] == 0)
        cfg = json.loads((a.data / "sync.json").read_text(encoding="utf-8"))
        cfg.pop("cursor")
        (a.data / "sync.json").write_text(json.dumps(cfg), encoding="utf-8")
        st = keep(a.now())
        check("同步：游标丢了（整份重推、重拉）：照样不重复", st["error"] is None and a.lines() == got and len(fake.visible("sync_reviews", uid)) == rows0)

        # ---- 断网时答的题，联网以后补上 ----
        fake.stop()
        off = [a.answer("off-1"), a.answer("off-2")]
        st = keep(a.now())
        check("同步：后端连不上：存题照常，状态里写连不上和系统给的原因（kind net）",
              len(a.lines()) == len(got) + 2 and st["kind"] == "net" and "连不上" in st["error"] and st["last"] is not None)
        fake.start()
        st = keep(a.now())
        check("同步：联网以后断网时答的两条补上去，错误消失",
              st["error"] is None and {f"{r['t']}|{r['item']}" for r in off} <= {r["key"] for r in fake.visible("sync_reviews", uid)})

        a.req("POST", "/api/review", {**rec("nul-1"), "ans": "a\u0000b"})
        a.answer("after-nul")
        st = keep(a.now())
        items = {r["rec"]["item"] for r in fake.visible("sync_reviews", uid)}
        check("同步：答案里有空字符的那一行（后端的 jsonb 存不了，会整批被拒）留在本机不推，同一批别的照常推上去",
              st["error"] is None and "nul-1" not in items and "after-nul" in items and any(json.loads(x)["item"] == "nul-1" for x in a.lines()))

        # ---- 很慢、回 500、掐断：做题和存记录照常，状态里有原因；页面最多等 5 秒 ----
        b = svc("b", env={"NIHONGO_SYNC_EVERY": "0"})
        keep(b.login(EMAIL, PASSWORD))
        for mode, word in (("slow", "没有回应"), ("500", "500"), ("drop", "连不上")):
            fake.mode = mode
            t0 = time.time()
            code = b.req("POST", "/api/review", rec(f"m-{mode}"))[0]
            t_save = time.time() - t0
            t0 = time.time()
            st = keep(b.state())["sync"]
            t_state = time.time() - t0
            if mode == "slow":   # 那一轮还在后台等；等它停下再看原因
                wait_until(lambda: not b.req("GET", "/api/sync")[1]["busy"], 15)
                st = keep(b.req("GET", "/api/sync")[1])
            fake.mode = "ok"
            check(f"同步：后端{ {'slow': '很慢（8 秒）', '500': '回 500', 'drop': '掐断连接'}[mode] }：存题马上回 200（{t_save:.2f} 秒），"
                  f"页面要状态最多等 5 秒多一点（{t_state:.1f} 秒），状态里有原因",
                  code == 200 and t_save < 1.5 and t_state < 6.5 and st["error"] and word in st["error"])
            time.sleep(0.2)
        wait_until(lambda: not b.req("GET", "/api/sync")[1]["busy"], 15)
        st = keep(b.now())
        check("同步：后端好了以后照常", st["error"] is None and f"m-slow" in {r["rec"]["item"] for r in fake.visible("sync_reviews", uid)})
        n_req = fake.count("GET", "/rest/v1/sync_reviews")
        keep(b.state())
        check("同步：页面要状态时离上一轮超过设定的秒数（平时 60 秒，这里设成 0）就先同步一轮", fake.count("GET", "/rest/v1/sync_reviews") > n_req)
        n_req = fake.count()
        keep(a.state())   # a 设的是 3600 秒
        check("同步：离上一轮不到设定的秒数：要状态不联网", fake.count() == n_req)

        # ---- 启动时那一轮还在联网：第一次要状态要等它，交出去的记录里要有拉下来的 ----
        g = svc("g")
        keep(g.login(EMAIL, PASSWORD))
        shown.append(g.stop())
        fake.insert("sync_reviews", uid, [rec("boot-pull", t=now_ms() - 1000)])
        fake.mode, fake.slow = "slow", 0.4   # 每个请求慢 0.4 秒：启动那一轮要一秒多
        try:
            g = Svc(g.data)
            svcs.append(g)
            t0 = time.time()
            st = keep(g.state())
            t_first = time.time() - t0
        finally:
            fake.mode, fake.slow = "ok", 8.0
        check(f"同步：启动时那一轮还没做完，第一次要状态等它做完（{t_first:.1f} 秒），交出去的记录里有刚拉下来的",
              any(r["item"] == "boot-pull" for r in st["log"]) and t_first < 6.5 and st["sync"]["error"] is None)

        # ---- 两台电脑各答三题 ----
        c1, c2 = svc("c1"), svc("c2")
        keep(c1.login(EMAIL, PASSWORD)); keep(c2.login(EMAIL, PASSWORD))
        for i in range(3):
            c1.answer(f"pc1-{i}", t=now_ms() - 10000 + i)
            c2.answer(f"pc2-{i}", t=now_ms() - 5000 + i)
        for s in (c1, c2, c1):
            keep(s.now())
        mine = lambda s: sorted(x for x in s.lines() if json.loads(x)["item"].startswith(("pc1-", "pc2-")))
        check("同步：两台电脑（两个服务、两份 --data）各答三题，同步以后两边都有这六条、内容一字不差",
              len(mine(c1)) == 6 and mine(c1) == mine(c2) and sorted(c1.lines()) == sorted(c2.lines()))

        # ---- 令牌过期自己续上；续期令牌一换就存下 ----
        old_rt = json.loads((c1.data / "sync.json").read_text(encoding="utf-8"))["refresh"]
        fake.reuse = 0   # 用过的续期令牌马上作废，才看得出服务有没有存下新的
        fake.expire_access()
        c1.answer("exp-1")
        st = keep(c1.now())
        new_rt = json.loads((c1.data / "sync.json").read_text(encoding="utf-8"))["refresh"]
        check("同步：访问令牌过期：数据接口回 401，服务续期一次再试，推上去了；新的续期令牌存进 sync.json",
              st["error"] is None and st["login"] and new_rt != old_rt and any(r["rec"]["item"] == "exp-1" for r in fake.visible("sync_reviews", uid)))
        shown.append(c1.stop())
        c1 = Svc(c1.data)   # 重启：只靠 sync.json 里存的那一个续期令牌
        svcs.append(c1)
        c1.answer("exp-2")
        st = keep(c1.now())
        check("同步：重启服务以后用存下的新续期令牌照常同步（旧的那个已经作废）",
              st["error"] is None and any(r["rec"]["item"] == "exp-2" for r in fake.visible("sync_reviews", uid)))
        fake.revoke_sessions()
        fake.expire_access()
        code = c1.req("POST", "/api/review", rec("after-revoke"))[0]
        st = keep(c1.now())
        cfg = json.loads((c1.data / "sync.json").read_text(encoding="utf-8"))
        st2 = keep(c1.state())["sync"]
        check("同步：续不了（会话被踢掉）：状态写「要重新登录」和后端的原话，sync.json 里的续期令牌清掉，存题照常",
              code == 200 and st["needLogin"] and st["kind"] == "login" and "要重新登录" in st["error"] and "refresh" not in cfg
              and st2["needLogin"] and not st2["login"] and json.loads(c1.lines()[-1])["item"] == "after-revoke")
        good = keep(c1.login(EMAIL, PASSWORD))
        check("同步：重新登录以后照常，没推上去的那一条补上",
              good["ok"] and not good["sync"]["needLogin"] and wait_until(lambda: any(r["rec"]["item"] == "after-revoke" for r in fake.visible("sync_reviews", uid))))
        fake.reuse = 10.0

        # ---- 超过 1000 行：翻页拉全；后端一页给得比要的少也拉全 ----
        big_uid = fake.add_user("big.fake@example.com", PASSWORD)
        base_t = now_ms() - 3600000
        fake.insert("sync_reviews", big_uid, [rec(f"pg-{i}", t=base_t + i) for i in range(2500)])
        d1 = svc("d1")
        keep(d1.login("big.fake@example.com", PASSWORD))
        wait_until(lambda: not d1.req("GET", "/api/sync")[1]["busy"], 15)
        g0 = fake.count("GET", "/rest/v1/sync_reviews")
        st = keep(d1.now())
        lines = d1.lines()
        check(f"同步：后端 2500 行（一页最多 1000）：翻页拉全，一行不少、一行不多（{len(lines)} 行）",
              st["error"] is None and len(lines) == 2500 and len({json.loads(x)["item"] for x in lines}) == 2500)
        fake.max_rows = 300
        d2 = svc("d2")
        keep(d2.login("big.fake@example.com", PASSWORD))
        wait_until(lambda: not d2.req("GET", "/api/sync")[1]["busy"], 15)
        check(f"同步：后端一页只给 300 行（比要的 1000 少）：照样翻到空页、拉全（{len(d2.lines())} 行）", len(d2.lines()) == 2500)
        fake.max_rows = 1000

        # ---- 序号小的晚提交：游标不越过它 ----
        e = svc("e")
        keep(e.login(EMAIL, PASSWORD))
        pull_cur = lambda: json.loads((e.data / "sync.json").read_text(encoding="utf-8"))["cursor"]["reviews"]["pull"]
        top = lambda: max(r["seq"] for r in fake.visible("sync_reviews", uid))
        fake.clock = 600   # 服务器的钟先拨快十分钟：已有的行都到达五分钟以上了，游标走到最大的序号
        keep(e.now())
        cur0, top0 = pull_cur(), top()
        fake.clock = 0
        fake.insert("sync_reviews", uid, [rec("late-commit", t=now_ms() - 500)], visible=False)   # 占了序号、还没提交
        fake.insert("sync_reviews", uid, [rec("early-commit")])                                   # 序号更大，先提交
        time.sleep(1.2)   # 回应的 Date 头只精确到秒：隔开一秒多，「刚到」就不会因为取整碰巧算成「已经到达」
        keep(e.now())
        saw_early, cur1 = any(json.loads(x)["item"] == "early-commit" for x in e.lines()), pull_cur()
        fake.reveal("sync_reviews")
        keep(e.now())
        check(f"同步：两台设备同时写，序号小的那一批晚提交：这一轮先拉到序号大的，游标停在 {cur1}（没越过还没提交的那一行），下一轮照样拉到它",
              cur0 == top0 and saw_early and cur1 == cur0 and any(json.loads(x)["item"] == "late-commit" for x in e.lines()))
        fake.clock = 600
        keep(e.now())
        cur2 = pull_cur()
        fake.clock = 0
        check(f"同步：拉的游标只挪到到达五分钟以上的行：刚到的时候停在 {cur1}，十分钟后挪到最大的序号 {cur2}", cur1 < top() and cur2 == top())

        # ---- 拉下来的更早日期的记录不换掉今天的课表（晚到的规矩） ----
        f = svc("f")
        fuid = fake.add_user("late.fake@example.com", PASSWORD)
        keep(f.login("late.fake@example.com", PASSWORD))
        s0 = f.state()
        plan0 = plan_of(root, s0)
        for i, it in enumerate(plan0["new"][3:6]):
            f.answer(it, t=now_ms() - 60000 + i)          # 今天先答三题
        s1 = f.state()
        before = plan_of(root, s1)
        early = plan0["new"][:3]                           # 今天课表里排在最前的三道新题：手机昨天答过它们
        fake.insert("sync_reviews", fuid, [rec(it, d=yesterday, t=now_ms() - 86400000 + i) for i, it in enumerate(early)])
        keep(f.now())
        s2 = f.state()
        after = plan_of(root, s2)
        full = plan_of(root, s2, use_full=True)
        last3 = [json.loads(x) for x in f.lines()[-3:]]
        check("同步：今天做到一半时拉下来三条昨天的记录：追加在今天的记录后面，整理时认成今天晚到的（late 3），今天的课表一题不变",
              [r["item"] for r in last3] == early and all(r["d"] == yesterday for r in last3)
              and after["late"] == 3 and after["ids"] == before["ids"] and before["late"] == 0)
        check("同步：（对照）不按晚到的规矩、用全部记录排，课表会变：上面那条守住的是真的会变的情况", full["ids"] != before["ids"])

        # ======== 复核以后加的（2026-11-15） ========
        # ---- 1. 用 --data 的测试服务：sync.json 的地址不是本机，一个请求都不发 ----
        real_url = "https://nsqsucdmgdabnlroidya.supabase.co"
        copied = {"url": real_url, "key": "sb_publishable_copiedKEY123", "refresh": "rt-copied-from-real-progress", "authUrl": real_url, "user": "u-real"}

        def guard_probe(test_mode):
            """在这个进程里直接用 server.Sync：发请求的函数换成一发就记一笔的。返回 (记下的地址, 状态, 登录的回话, sync.json 原样不动, 有没有建锁文件)。"""
            with tempfile.TemporaryDirectory() as t1:
                tp = Path(t1)
                (tp / "sync.json").write_text(json.dumps(copied), encoding="utf-8")
                (tp / "reviews.jsonl").write_bytes(server.encode_line(rec("copied-1")))
                sent = []

                def record(method, url, headers, body=None, **kw):
                    sent.append(url)
                    raise server.SyncError("net", "测试：不许发")
                sy = server.Sync(tp, test_mode=test_mode)
                sy.http = record
                sy.run(True); sy.run(False)
                said = sy.login(EMAIL, PASSWORD)
                st = sy.status()
                same = json.loads((tp / "sync.json").read_text(encoding="utf-8")) == copied
                locked = (tp / "sync.lock").exists()
                if sy.lockfh is not None:
                    import os
                    os.close(sy.lockfh)
                return sent, st, said, same, locked
        sent, st, said, same, locked = guard_probe(True)
        check("同步（复核 1）：--data 的测试服务、sync.json 指着真的后端（带着复制过来的续期令牌）：推、拉、登录一个请求都没发，"
              "状态写「测试进度不同步」，sync.json 原样不动",
              sent == [] and st["kind"] == "test" and "测试进度不同步" in st["error"] and "测试进度不同步" in said and same and not locked)
        sent2, _, _, _, _ = guard_probe(False)
        check(f"同步（复核 1，对照）：同样的设置、不是测试服务时，上面那个记录的函数确实会被叫到（{len(sent2)} 次），所以上一条的 0 次是闸挡下的",
              len(sent2) > 0 and all(u.startswith(real_url) for u in sent2))
        hdir = root / "h"
        hdir.mkdir()
        cfg_h = {"url": "https://sync-guard.invalid", "key": fake.key, "refresh": "rt-copied-two", "authUrl": "https://sync-guard.invalid", "user": "u"}
        (hdir / "sync.json").write_text(json.dumps(cfg_h), encoding="utf-8")
        h = Svc(hdir)
        svcs.append(h)
        st_h, now_h, login_h = keep(h.state())["sync"], keep(h.now()), keep(h.login(EMAIL, PASSWORD))
        out_h = h.stop()
        shown.append(out_h)
        check("同步（复核 1）：起一个真的测试服务（--data，地址是外面的）：状态、现在同步、登录都说「测试进度不同步」，sync.json 原样，启动时也照实打印",
              st_h["kind"] == "test" and now_h["kind"] == "test" and not login_h["ok"] and "测试进度不同步" in login_h["error"]
              and json.loads((h.data / "sync.json").read_text(encoding="utf-8")) == cfg_h and "测试进度不同步" in out_h)

        # ---- 2. 记录文件从备份恢复：拉的游标也归零，备份之后拉下来的行补回来 ----
        rr = svc("restore")
        keep(rr.login(EMAIL, PASSWORD))
        for i in range(3):
            rr.answer(f"rs-{i}", t=now_ms() - 9000 + i)
        keep(rr.now())
        backup_bytes = (rr.data / "reviews.jsonl").read_bytes()
        fake.insert("sync_reviews", uid, [rec("rs-phone-1", t=now_ms() - 3000), rec("rs-phone-2", t=now_ms() - 2000)])
        keep(rr.now())
        fake.clock = 600   # 拨快十分钟：游标走到最大的序号，越过刚拉下来的两行
        keep(rr.now())
        fake.clock = 0
        cur_r = json.loads((rr.data / "sync.json").read_text(encoding="utf-8"))["cursor"]["reviews"]["pull"]
        had = any(json.loads(x)["item"] == "rs-phone-1" for x in rr.lines())
        (rr.data / "reviews.jsonl").write_bytes(backup_bytes)   # 从备份恢复一份旧的
        st = keep(rr.now())
        back = [json.loads(x)["item"] for x in rr.lines()]
        check(f"同步（复核 2）：记录文件换成备份以后（拉的游标原来已经到 {cur_r}）：推和拉的游标都归零，备份之后从手机拉下来的两行补回来，不重复",
              had and cur_r > 0 and st["error"] is None and "rs-phone-1" in back and "rs-phone-2" in back and len(back) == len(set(back)))

        # ---- 3. 同一个进度文件夹上起两个服务：第 4 批第 7 条起第二个根本起不来（server.lock）；先起的被杀以后马上能起 ----
        t1 = svc("two")
        keep(t1.login(EMAIL, PASSWORD))
        t1.answer("two-from-1")
        st1 = keep(t1.now())
        far = free_port()
        while far <= t1.port <= far + 9:   # 补修第五条起，开着的那个在它问的十个端口里就会被找到、退出码 0：这里要的是找不到的那一种
            far = free_port()
        r_two = subprocess.run([sys.executable, str(ROOT / "server.py"), "--port", str(far), "--data", str(t1.data), "--no-open"],
                               capture_output=True, timeout=120, env={**__import__("os").environ, "PYTHONIOENCODING": "utf-8"})
        out_two = r_two.stdout.decode("utf-8", "replace")
        shown.append(out_two)
        check(f"同步（复核 3，第 4 批第 7 条改）：同一个 --data、别的端口上起第二个服务：它不启动（退出码 {r_two.returncode}），说这个文件夹已经有一个服务开着；第一个照常同步",
              r_two.returncode == 3 and "这个进度文件夹已经有一个服务开着，但没找到它在哪个端口" in out_two and "训练台地址" not in out_two
              and st1["error"] is None and any(r["rec"]["item"] == "two-from-1" for r in fake.visible("sync_reviews", uid)))
        shown.append(t1.stop())   # 先起的被杀（进程没了，锁跟着没了）
        t2 = Svc(t1.data)          # 马上在同一个文件夹上再起：起得来
        svcs.append(t2)
        t2.answer("two-from-2")
        st2 = keep(t2.now())
        check("同步（复核 3，第 4 批第 7 条改）：先起的那个被杀以后马上再起一个：起得来，照常同步，它答的那一条推上去",
              st2["error"] is None and any(r["rec"]["item"] == "two-from-2" for r in fake.visible("sync_reviews", uid)))
        shown.append(t2.stop())

        # sync.lock 那道锁还在（旧版的服务不拿 server.lock，和新版开在同一个文件夹上时靠它）：拿测试进程自己拿着 sync.lock 来模拟
        import os as _os2
        hold_dir = root / "two-held"
        hold_dir.mkdir()
        (hold_dir / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
        hfd = _os2.open(hold_dir / "sync.lock", _os2.O_RDWR | _os2.O_CREAT)
        msvcrt.locking(hfd, msvcrt.LK_NBLCK, 1)
        try:
            t3 = Svc(hold_dir)
            svcs.append(t3)
            st3 = keep(t3.now())
            login3 = keep(t3.login(EMAIL, PASSWORD))
        finally:
            _os2.lseek(hfd, 0, _os2.SEEK_SET)
            msvcrt.locking(hfd, msvcrt.LK_UNLCK, 1)
            _os2.close(hfd)
        check("同步（复核 3，第 4 批第 7 条改）：sync.lock 被别的进程拿着（比如旧版的服务）：这个服务不同步，状态写「另一个服务正在同步这个文件夹」",
              st3["kind"] == "other" and "另一个服务正在同步这个文件夹" in st3["error"] and "另一个服务" in (login3.get("error") or ""))
        keep(t3.login(EMAIL, PASSWORD))
        t3.answer("two-from-3")
        st3 = keep(t3.now())
        check("同步（复核 3）：拿着 sync.lock 的那个放掉以后，这个服务接上：错误消失，它答的那一条推上去",
              st3["error"] is None and any(r["rec"]["item"] == "two-from-3" for r in fake.visible("sync_reviews", uid)))
        tried2 = st3.get("tried") or {}
        out2 = t3.stop()
        shown.append(out2)
        check("同步（第四轮）：被跳过的那一轮在窗口里印了一行原因；做成的那一轮状态里写着「上一次试：做成了」",
              "这一轮没同步：另一个服务正在同步这个文件夹" in out2 and tried2.get("result") == "ok" and tried2.get("what") == "推和拉")

        # ---- 5. 续期换来的新令牌存不进 sync.json：先用内存里的，之后补存 ----
        import os
        import stat
        w = svc("ro")
        keep(w.login(EMAIL, PASSWORD))
        sj = w.data / "sync.json"
        rt0 = json.loads(sj.read_text(encoding="utf-8"))["refresh"]
        fake.reuse = 0   # 旧的续期令牌一用过就作废，再用整个会话吊销
        os.chmod(sj, stat.S_IREAD)
        try:
            fake.expire_access()
            w.answer("ro-1")
            keep(w.now()); wait_until(lambda: not w.req("GET", "/api/sync")[1]["busy"], 20)
            st_a = keep(w.req("GET", "/api/sync")[1])
            fake.expire_access()
            w.answer("ro-2")
            keep(w.now()); wait_until(lambda: not w.req("GET", "/api/sync")[1]["busy"], 20)
            st_b = keep(w.req("GET", "/api/sync")[1])
            still_old = json.loads(sj.read_text(encoding="utf-8"))["refresh"] == rt0
        finally:
            os.chmod(sj, stat.S_IREAD | stat.S_IWRITE)
        st_c = keep(w.now())
        rt1 = json.loads(sj.read_text(encoding="utf-8"))["refresh"]
        items = {r["rec"]["item"] for r in fake.visible("sync_reviews", uid)}
        check("同步（复核 5）：sync.json 写不进时续期：状态里说新令牌先用着内存里的；再过期再续，用的是内存里的新令牌（旧的已经作废），两条都推上去",
              st_a["error"] is None and st_a["warn"] and "内存" in st_a["warn"] and st_b["error"] is None and not st_b["needLogin"]
              and still_old and {"ro-1", "ro-2"} <= items)
        check("同步（复核 5）：sync.json 又能写了：下一轮把新令牌存进去，提示消失", st_c["error"] is None and not st_c["warn"] and rt1 != rt0 and rt1 in fake.refresh)
        fake.garble = 1   # 续期请求到了、令牌换了，回应却读不懂
        fake.reuse = 10.0
        fake.expire_access()
        w.answer("garble-1")
        st_g = keep(w.now())
        check("同步（复核 5）：续期的回应读不懂：马上用同一个旧令牌再试一次（10 秒宽限之内），照常推上去，不用重新登录",
              st_g["error"] is None and st_g["login"] and any(r["rec"]["item"] == "garble-1" for r in fake.visible("sync_reviews", uid)))

        # ---- 6. sync.json 的地址改了：不把续期令牌发给新地址 ----
        fake2 = FakeSupabase(key=fake.key)
        try:
            cfg_w = json.loads(sj.read_text(encoding="utf-8"))
            cfg_w["url"] = fake2.url
            sj.write_text(json.dumps(cfg_w), encoding="utf-8")
            st_u = keep(w.now())
            cfg_w2 = json.loads(sj.read_text(encoding="utf-8"))
            check("同步（复核 6）：sync.json 的地址被改成别的：新地址一个请求都没收到，续期令牌清掉，状态写要重新登录、地址改过了",
                  fake2.count() == 0 and st_u["needLogin"] and "地址改过了" in st_u["error"] and "refresh" not in cfg_w2)
        finally:
            fake2.stop()

        # ---- 7. 同一批推里有重复的键：本地先去掉 ----
        dd = svc("dups")
        keep(dd.login(EMAIL, PASSWORD))
        twin = server.encode_line({"t": now_ms() - 777, "d": today, "item": "twin", "ok": True})
        with (dd.data / "reviews.jsonl").open("ab") as fh:
            fh.write(twin + twin + b'{"t": 1794480000000, "d": "2026-02-30", "item": "bad-day", "ok": true}\n')
        d0 = fake.batch_dups
        st_d = keep(dd.now())
        check("同步（复核 7、4）：文件里同一条记录写了两遍：送给后端的那一批里没有重复的键，后端只有一行；不合格的那一行不推，状态里报「本机 1 条推不了」",
              st_d["error"] is None and st_d["badPush"] == 1 and fake.batch_dups == d0 and sum(r["rec"]["item"] == "twin" for r in fake.visible("sync_reviews", uid)) == 1)

        # ---- 9. 上次写到一半留下的 sync.json.tmp（里面可能有令牌）：启动时删掉 ----
        tdir = root / "tmpleft"
        tdir.mkdir()
        (tdir / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
        (tdir / "sync.json.tmp").write_text('{"refresh": "rt-left-behind"}', encoding="utf-8")
        tl = Svc(tdir)
        svcs.append(tl)
        check("同步（复核 9）：进度文件夹里留着上次写到一半的 sync.json.tmp：服务启动、拿到锁以后删掉",
              wait_until(lambda: not (tdir / "sync.json.tmp").exists(), 8))

        # ---- 第四轮（真的服务上三个多小时一轮都没做、状态里什么都没留）----
        # 1. 又双击了一次「启动.bat」：同一个进度文件夹已经有服务开着，不再起第二个
        one = svc("again")
        keep(one.login(EMAIL, PASSWORD))
        p2 = subprocess.Popen([sys.executable, str(ROOT / "server.py"), "--port", str(one.port), "--data", str(one.data), "--no-open"],
                              stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env={**__import__("os").environ, "PYTHONIOENCODING": "utf-8"})
        try:
            p2.wait(timeout=30)
        except subprocess.TimeoutExpired:
            pass
        nobody_next = True
        try:
            urllib.request.urlopen(f"http://127.0.0.1:{one.port + 1}/api/sync", timeout=3)
            nobody_next = False
        except OSError:
            pass
        code_again = p2.poll()   # 30 秒还没退出（另起了一个服务）就是 None
        if code_again is None:
            p2.kill(); p2.wait()
        out_again = p2.stdout.read().decode("utf-8", "replace")
        shown.append(out_again)
        r2 = type("R", (), {"returncode": code_again})
        one.answer("again-1")
        st_one = keep(one.now())
        check("同步（第四轮）：同一个进度文件夹上又起一次服务：它认出已经有一个开着，说出地址就退出，不在下一个端口另起一个；原来那个照常同步",
              r2.returncode == 0 and f"训练台已经开着  http://127.0.0.1:{one.port}/" in out_again and "训练台地址" not in out_again
              and nobody_next and st_one["error"] is None and any(r["rec"]["item"] == "again-1" for r in fake.visible("sync_reviews", uid)))

        # 2. 同步线程里没料到的错：写进状态（遮掉令牌）、线程接着等下一轮；线程真不在了，下一次 kick 重新起一个并留痕
        with tempfile.TemporaryDirectory() as t6:
            tp = Path(t6)
            (tp / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
            sy = server.Sync(tp)
            sy.say = lambda msg: None
            sy.remember("rt-secret-in-error-123")
            ran = []

            def boom(full):
                raise RuntimeError("故意的 rt-secret-in-error-123")
            sy.run = boom
            ok1 = sy.kick(False).wait(5)
            st_b1 = sy.status()

            def die(full):
                raise SystemExit(3)
            sy.run = die
            ok2 = sy.kick(False).wait(5)
            time.sleep(0.2)
            st_b2 = sy.status()
            sy.run = lambda full: ran.append(full)
            ok3 = sy.kick(True).wait(5)
            check("同步（第四轮）：同步线程里抛了没料到的错（RuntimeError、连 SystemExit 也算）：状态写出错的类型和原话（令牌遮掉），线程还活着，下一轮照做",
                  ok1 and ok2 and ok3 and st_b1["kind"] == "bug" and "RuntimeError" in st_b1["error"] and "故意的" in st_b1["error"]
                  and "rt-secret-in-error-123" not in st_b1["error"] and st_b1["tried"]["result"] == "error"
                  and "SystemExit" in st_b2["error"] and st_b2["worker"] == "running" and ran == [True])
            dead = threading.Thread(target=lambda: None)
            dead.start(); dead.join()
            sy.thread = dead
            ok4 = sy.kick(False).wait(5)
            st_b3 = sy.status()
            check("同步（第四轮）：同步线程不在了：下一次存作答（kick）重新起一个、这一轮照做，状态里写「线程不在了」",
                  ok4 and ran == [True, False] and "线程不在了" in st_b3["error"] and st_b3["worker"] == "running")

        # 3. 页面要状态时怎么定的、上一次试的结果：每一种都留痕
        lt = svc("trace", env={"NIHONGO_SYNC_EVERY": "3600"})
        st_t0 = keep(lt.state())["sync"]
        keep(lt.login(EMAIL, PASSWORD))
        st_t1 = keep(lt.state())["sync"]
        check("同步（第四轮）：没登录时那一轮写「跳过：没登录」；登录以后再要状态，写着「离上一轮只有几秒，这次不同步」，上一次试是做成了",
              (st_t0["tried"] or {}).get("result") == "skipped" and st_t0["tried"]["why"] == "没登录"
              and "这次不同步" in (st_t1["checked"] or {}).get("did", "") and st_t1["tried"]["result"] == "ok")

        # ---- 第三轮：临时文件只在拿到锁以后删；状态函数读到一半文件没了不出错 ----
        with tempfile.TemporaryDirectory() as t3:
            tp = Path(t3)
            (tp / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
            first = server.Sync(tp)
            got_first = first.own()
            (tp / "sync.json.tmp").write_text('{"refresh": "rt-being-written"}', encoding="utf-8")   # 先起的那个刚写好、还没改名
            second = server.Sync(tp)
            second.run(True)
            kept = (tp / "sync.json.tmp").exists()
            st_second = second.status()
            import os as _os
            _os.close(first.lockfh)
            if second.lockfh is not None:
                _os.close(second.lockfh)
        check("同步（第三轮 3）：同一个文件夹上后起的服务拿不到锁：不删先起的那个刚写好、还没改名的 sync.json.tmp",
              got_first and kept and second.lockfh is None and st_second["kind"] == "other")
        with tempfile.TemporaryDirectory() as t4:
            tp = Path(t4)
            (tp / "sync.json").write_text(json.dumps({"url": "https://sync-guard.invalid", "key": fake.key, "refresh": "rt-x", "authUrl": "https://sync-guard.invalid"}), encoding="utf-8")
            (tp / "sync.json.tmp").write_text('{"refresh": "rt-left"}', encoding="utf-8")
            sy = server.Sync(tp, test_mode=True)
            sy.run(True)
            check("同步（第三轮 3）：带 --data 被闸拦下时不删 sync.json.tmp，也不建锁文件",
                  (tp / "sync.json.tmp").exists() and not (tp / "sync.lock").exists() and sy.lockfh is None)
        with tempfile.TemporaryDirectory() as t5:
            tp = Path(t5)
            (tp / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
            sy = server.Sync(tp, test_mode=True)
            sy.read = lambda: (None, None)   # exists() 刚说文件在，读的时候没了
            try:
                st_gone, crashed = sy.status(), None
            except Exception as e:
                st_gone, crashed = None, type(e).__name__
        check(f"同步（第三轮 4）：状态函数刚看到文件在、读的时候文件没了：不出错（{crashed or '没出错'}），照常回一个状态",
              crashed is None and st_gone["on"] is True and st_gone["login"] is False)

        # ---- 假后端本身照文档的样子（不是给 server.py 看的，是给手机那一头下一次照着写的） ----
        def raw(method, path, headers, body=None):
            r = urllib.request.Request(fake.url + path, data=None if body is None else json.dumps(body).encode(), method=method, headers=headers)
            try:
                with urllib.request.urlopen(r, timeout=10) as resp:
                    return resp.status, resp.read()
            except urllib.error.HTTPError as e:
                return e.code, e.read()
        tok = json.loads(raw("POST", "/auth/v1/token?grant_type=password", {"apikey": fake.key, "Content-Type": "application/json"},
                             {"email": EMAIL, "password": PASSWORD})[1])["access_token"]
        H = {"apikey": fake.key, "Authorization": f"Bearer {tok}", "Content-Type": "application/json"}
        r0 = rec("raw-1")
        check("假后端：没带 apikey 回 401；只带公开密钥（没登录）读写都回 401；口令错回 400",
              raw("GET", "/rest/v1/sync_reviews?select=seq", {})[0] == 401
              and raw("GET", "/rest/v1/sync_reviews?select=seq", {"apikey": fake.key})[0] == 401
              and raw("POST", "/rest/v1/sync_reviews", {"apikey": fake.key, "Authorization": f"Bearer {fake.key}", "Content-Type": "application/json"}, [{"key": key_of(r0), "rec": r0}])[0] == 401
              and raw("POST", "/auth/v1/token?grant_type=password", {"apikey": fake.key, "Content-Type": "application/json"}, {"email": EMAIL, "password": "x"})[0] == 400)
        check("假后端：重复的键不带 Prefer 回 409，带上就忽略；填 user_id（往别人名下）回 403；改、删回 403；别人的行读不到",
              raw("POST", "/rest/v1/sync_reviews?on_conflict=user_id,key", {**H, "Prefer": "resolution=ignore-duplicates"}, [{"key": key_of(r0), "rec": r0}])[0] == 201
              and raw("POST", "/rest/v1/sync_reviews", H, [{"key": key_of(r0), "rec": r0}])[0] == 409
              and raw("POST", "/rest/v1/sync_reviews?on_conflict=user_id,key", {**H, "Prefer": "resolution=ignore-duplicates"}, [{"key": key_of(r0), "rec": r0}])[0] == 201
              and raw("POST", "/rest/v1/sync_reviews", H, [{"key": "1|x", "rec": rec("x", t=1), "user_id": other}])[0] == 403
              and raw("PATCH", "/rest/v1/sync_reviews?seq=gt.0", H, {"rec": {}})[0] == 403 and raw("DELETE", "/rest/v1/sync_reviews?seq=gt.0", H)[0] == 403
              and not any(r["rec"].get("item") == "not-mine" for r in json.loads(raw("GET", "/rest/v1/sync_reviews?select=rec&seq=gt.0&order=seq.asc&limit=100000", H)[1])))
        check("假后端：键对不上内容、内容太大，整批拒收（400，23514）",
              json.loads(raw("POST", "/rest/v1/sync_reviews?on_conflict=user_id,key", {**H, "Prefer": "resolution=ignore-duplicates"},
                             [{"key": "1|wrong", "rec": rec("ok-1")}])[1])["code"] == "23514"
              and raw("POST", "/rest/v1/sync_reviews?on_conflict=user_id,key", {**H, "Prefer": "resolution=ignore-duplicates"},
                      [{"key": key_of(rec("big", t=5)), "rec": {**rec("big", t=5), "ans": "あ" * 2000}}])[0] == 400)
    finally:
        fake.mode = "ok"
        for s in svcs:
            if s.p.poll() is None:
                shown.append(s.stop())
        fake.stop()

    # ---- 口令和令牌：服务的输出、给页面的状态里都没有；sync.json 里只有续期令牌 ----
    everything = "\n".join(shown)
    access = [x for x in fake.issued if x.startswith("at-")]
    refresh = [x for x in fake.issued if x.startswith("rt-")]
    files = "\n".join(p.read_text(encoding="utf-8") for p in root.glob("*/sync.json"))
    check(f"同步：服务的输出和给页面的状态（{len(shown)} 份）里找不到口令、{len(access)} 个访问令牌、{len(refresh)} 个续期令牌、公开密钥",
          PASSWORD not in everything and "other-fake-pass" not in everything and not any(x in everything for x in access + refresh) and fake.key not in everything)
    check("同步：sync.json 里没有口令和访问令牌", PASSWORD not in files and not any(x in files for x in access))
    tmp_root.cleanup()


def sync_stuck_tests(check):
    """卡住了看得出、自己恢复（2026-11-15：真的服务上一个进程开着三个多小时一轮都没做、状态里什么都没留）。
    复核做出来的三种卡法（卡在锁上、卡在开始联网之前、线程被 SystemExit 结束），加上联网卡在域名解析上、没人叫同步。
    在这个进程里直接用 server.Sync，把「卡住」的门槛调短；一律对着本机假后端。"""
    import queue
    import socket as _socket
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from fake_supabase import FakeSupabase
    EMAIL, PASSWORD = "stuck.fake@example.com", "fake-PASS-stuck-90211"
    fake = FakeSupabase()
    uid = fake.add_user(EMAIL, PASSWORD)
    keep_consts = {k: getattr(server, k) for k in ("SYNC_STUCK", "SYNC_TICK", "SYNC_SELFCHECK", "SYNC_HARD")}
    server.SYNC_STUCK, server.SYNC_TICK, server.SYNC_SELFCHECK, server.SYNC_HARD = 1.0, 0.2, 0.6, 2.0
    tmp = tempfile.TemporaryDirectory()
    root = Path(tmp.name)
    seen = []          # 状态、窗口里印的字，最后查有没有口令和令牌
    syncs = []

    def fresh(name, login=True):
        d = root / name
        d.mkdir()
        (d / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
        sy = server.Sync(d, test_mode=True)
        sy.out = queue.Queue()   # 窗口里要印的字收进这个队列（不起印字的线程），测试来读
        syncs.append(sy)
        if login:
            assert sy.login(EMAIL, PASSWORD) is None
            sy.now()
        return d, sy

    def printed(sy):
        got = []
        while True:
            try:
                got.append(sy.out.get_nowait())
            except queue.Empty:
                break
        seen.extend(got)
        return "\n".join(got)

    def status(sy):
        st = sy.status()
        seen.append(json.dumps(st, ensure_ascii=False))
        return st

    def rec(i, tag):
        return {"t": now_ms() - 5000 + i, "d": time.strftime("%Y-%m-%d"), "item": f"{tag}-{i}", "ok": True, "ans": "x", "ms": 700}

    def on_backend(tag, n):
        return sum(r["rec"]["item"].startswith(tag + "-") for r in fake.visible("sync_reviews", uid)) == n

    try:
        # ---- ① 锁被别人一直拿着：同步的一轮等锁带超时，状态里写等了多久、谁拿着、从几点拿到现在；放开以后自己补上 ----
        d, sy = fresh("lock")
        assert sy.grab("测试里拿着", 1)
        for i in range(3):
            server.append_review(d, rec(i, "lk"))
            sy.kick(False)
        time.sleep(1.8)
        st = status(sy)
        out = printed(sy)
        w = st.get("waiting") or {}
        stacks = (st.get("stuck") or {}).get("stacks") or {}
        sy.drop()
        ok_after = wait_until(lambda: on_backend("lk", 3), 8) and wait_until(lambda: sy.holder is None and sy.want is None, 8)
        st2 = status(sy)
        check(f"同步（第五轮 ①）：锁被别人拿着：状态写「等锁等了 {w.get('seconds')} 秒，锁在『测试里拿着』手里，从几点拿到现在」，"
              "调用栈记下同步线程停在等锁、拿着锁的线程停在哪；窗口里印了；放开以后三条自己推上去",
              w.get("holder", {}).get("who") == "测试里拿着" and w.get("seconds", 0) >= 1 and "等锁等了" in (st.get("warn") or "")
              and any("grab" in f for f in stacks.get("同步线程", [])) and any(k.startswith("拿着锁的线程") for k in stacks)
              and "卡住了" in out and "等锁" in out and ok_after and st2["waiting"] is None and st2["holder"] is None and not st2["warn"])

        # ---- ② 卡在开始联网之前（读 sync.json 卡住）：看得出是哪一步；另一轮排着没人接手也写出来；放开以后自己补上 ----
        d, sy = fresh("before-busy")
        gate = threading.Event()
        real_read = sy.read

        def slow_read():
            if threading.current_thread().name == "sync":
                gate.wait(30)
            return real_read()
        sy.read = slow_read
        server.append_review(d, rec(0, "bb"))
        sy.kick(False)
        time.sleep(0.3)
        server.append_review(d, rec(1, "bb"))
        sy.kick(False)            # 第一轮卡着，这一轮排着没人接手
        time.sleep(1.8)
        st = status(sy)
        out = printed(sy)
        stacks = (st.get("stuck") or {}).get("stacks") or {}
        gate.set()
        ok_after = wait_until(lambda: on_backend("bb", 2), 8)
        check("同步（第五轮 ②）：卡在开始联网之前：状态写「『同步的一轮』拿着锁几秒了还没放（还没开始联网）」，busy 是假、上一次试是 running，"
              "调用栈停在 slow_read（读 sync.json 那一步）；后面排着的一轮写「还没有被接手」；放开以后两条都推上去",
              st["busy"] is False and (st.get("tried") or {}).get("result") == "running" and "还没开始联网" in (st.get("warn") or "")
              and "还没有被接手" in (st.get("warn") or "") and (st.get("queued") or {}).get("at", 0) > (st.get("picked") or {}).get("at", 0)
              and any("slow_read" in f for f in stacks.get("同步线程", [])) and "slow_read" in out and ok_after)

        # ---- ③ 线程被 SystemExit 结束：状态里写 kind bug 和 SystemExit；下一次存题自己补上 ----
        d, sy = fresh("sysexit")
        real_push, boom = sy.push, [True]

        def bad_push(*a):
            if boom[0]:
                boom[0] = False
                raise SystemExit("测试里的 SystemExit")
            return real_push(*a)
        sy.push = bad_push
        server.append_review(d, rec(0, "se"))
        sy.kick(False).wait(5)
        st = status(sy)
        out = printed(sy)
        server.append_review(d, rec(1, "se"))
        sy.kick(False).wait(8)
        check("同步（第五轮 ③）：同步线程里抛 SystemExit：状态写 kind bug、SystemExit 和原话，窗口里印了，线程还在；下一次存题两条都推上去",
              st["kind"] == "bug" and "SystemExit" in st["error"] and st["worker"] == "running" and "SystemExit" in out and on_backend("se", 2))

        # ---- ④ 联网卡在域名解析上：登录、同步的一轮拿着锁都有上限；状态写原因；被放弃的请求醒过来什么都不发；之后照常 ----
        d, sy = fresh("dns")
        hang = threading.Event()
        real_gai = _socket.getaddrinfo

        def stuck_gai(*a, **k):
            if threading.current_thread().name == "sync-net":
                hang.wait(60)
            return real_gai(*a, **k)
        _socket.getaddrinfo = stuck_gai
        server.SYNC_SELFCHECK = 999   # 这一段不让定时自查排一轮，才看得出被放弃的请求醒过来有没有发东西
        try:
            t0 = time.time()
            said = sy.login(EMAIL, PASSWORD)
            t_login = time.time() - t0
            free_after_login = sy.holder is None and sy.lock.acquire(timeout=0.1)
            if free_after_login:
                sy.lock.release()
            server.append_review(d, rec(0, "dn"))
            t1 = time.time()
            sy.kick(False).wait(15)
            t_round = time.time() - t1
            st = status(sy)
            n_req = fake.count()
        finally:
            _socket.getaddrinfo = real_gai
            hang.set()
        time.sleep(1.0)   # 被放弃的那几个请求这时醒过来
        quiet = fake.count() == n_req
        server.SYNC_SELFCHECK = 0.6
        sy.kick(False).wait(8)
        st2 = status(sy)
        check(f"同步（第五轮 ④）：域名解析一直不回来：登录 {t_login:.1f} 秒就放开锁、说没有回应；同步的一轮 {t_round:.1f} 秒收尾（登录那个请求还在路上就不发新的）、状态写原因、锁放开；"
              "被放弃的请求醒过来一个都没发；解析好了以后那一条推上去",
              said and "没有回应" in said and t_login < 5 and free_after_login and t_round < 10 and st["kind"] == "net" and ("没有回应" in st["error"] or "上一个请求还没回来" in st["error"])
              and st["holder"] is None and quiet and st2["error"] is None and on_backend("dn", 1))

        # ---- ⑤ 定时自查：别的工具直接往记录末尾追加、没人叫同步，也会推上去；线程不在了自己重起 ----
        d, sy = fresh("selfcheck")
        with (d / "reviews.jsonl").open("ab") as fh:
            fh.write(server.encode_line(rec(0, "sc")))
        ok_sc = wait_until(lambda: on_backend("sc", 1), 6)
        st = status(sy)
        dead = threading.Thread(target=lambda: None)
        dead.start(); dead.join()
        sy.thread = dead
        with (d / "reviews.jsonl").open("ab") as fh:
            fh.write(server.encode_line(rec(1, "sc")))
        ok_restart = wait_until(lambda: on_backend("sc", 2), 6)
        st2 = status(sy)
        check("同步（第五轮 ⑤）：没人叫同步、记录文件末尾多了一行：定时自查排一轮只推的，推上去；同步线程不在了，定时自查重起它，照样推上去",
              ok_sc and (st.get("tried") or {}).get("what") == "只推" and ok_restart and st2["worker"] == "running")
        quiet_dirs = []
        d2, sy2 = fresh("no-login", login=False)
        sy2.kick(False).wait(5)
        d3 = root / "blocked"
        d3.mkdir()
        (d3 / "sync.json").write_text(json.dumps({"url": "https://sync-guard.invalid", "key": "k123456", "refresh": "rt-x", "authUrl": "https://sync-guard.invalid"}), encoding="utf-8")
        sy3 = server.Sync(d3, test_mode=True)
        sy3.out = queue.Queue()
        sy3.kick(False).wait(5)
        d4 = root / "no-file"
        d4.mkdir()
        sy4 = server.Sync(d4, test_mode=True)
        sy4.kick(False)
        time.sleep(0.5)
        check("同步（第五轮 ⑤）：没登录、测试进度被闸拦下、没有 sync.json：定时自查的线程都不起",
              sy2.ticker is None and sy3.ticker is None and sy4.ticker is None)

        # ---- ⑥ 起服务时认人用只读的 /api/whoami：对方不会因此同步、备份；对方是旧版（没有这个接口）退回问 /api/state ----
        with tempfile.TemporaryDirectory() as t7:
            dd = Path(t7)
            (dd / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
            a = Svc(dd, env={"NIHONGO_SYNC_EVERY": "0"})
            try:
                a.login(EMAIL, PASSWORD)
                time.sleep(0.5)
                c0 = fake.count()
                same = server.serving_same(a.port, dd)
                c1 = fake.count()
                other = server.serving_same(a.port, root)
                whoami = a.req("GET", "/api/whoami")
            finally:
                shown_a = a.stop()
            seen.append(shown_a)
        from http.server import BaseHTTPRequestHandler as _B, ThreadingHTTPServer as _T
        hits = []

        class Old(_B):
            def log_message(self, *x):
                pass

            def do_GET(self):
                hits.append(self.path)
                if self.path == "/api/state":
                    body = json.dumps({"progressDir": str(root)}).encode()
                    self.send_response(200)
                else:
                    body = b'{"error": "nope"}'
                    self.send_response(404)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
        old = _T(("127.0.0.1", 0), Old)
        threading.Thread(target=old.serve_forever, daemon=True).start()
        try:
            old_same = server.serving_same(old.server_address[1], root)
        finally:
            old.shutdown(); old.server_close()
        check("同步（第五轮 ⑥）：认人用 /api/whoami（只回进度文件夹）：认得出同一个文件夹、认得出不是；问的时候对方没有同步（后端请求数不变）；"
              "对方是旧版、没有 /api/whoami：退回问 /api/state",
              same and not other and c0 == c1 and whoami == (200, {"app": "nihongo", "progressDir": str(dd), "version": server.SERVER_VERSION, "build": server.SERVER_BUILD})
              and old_same and hits == ["/api/whoami", "/api/state"])
    finally:
        for k, v in keep_consts.items():
            setattr(server, k, v)
        for sy in syncs:
            if sy.lockfh is not None:
                try:
                    import os as _os
                    _os.close(sy.lockfh)
                except OSError:
                    pass
        fake.stop()
        tmp.cleanup()

    everything = "\n".join(seen)
    toks = [x for x in fake.issued]
    check(f"同步（第五轮）：新加的字段（queued、picked、holder、waiting、stuck）、窗口里印的字、调用栈（{len(seen)} 份）里找不到口令和 {len(toks)} 个令牌",
          PASSWORD not in everything and not any(x in everything for x in toks) and "stacks" in everything)


def sync_r6_tests(check):
    """第六轮（复核实测出来的）：被放弃的请求过后还发出去、小线程越积越多、定时自查没有退避、bug 很快被盖掉、
    被开着的旧版服务骗、定时自查可能起两条、假后端少了续期的第二条例外。在这个进程里直接用 server.Sync，一律对着本机假后端。"""
    import queue
    import socket as _socket
    from urllib import request as _ur
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from fake_supabase import FakeSupabase
    EMAIL, PASSWORD = "r6.fake@example.com", "fake-PASS-r6-55120"
    fake, fake2 = FakeSupabase(), FakeSupabase()
    uid = fake.add_user(EMAIL, PASSWORD)
    uid2 = fake2.add_user(EMAIL, PASSWORD)
    keep_consts = {k: getattr(server, k) for k in ("SYNC_STUCK", "SYNC_TICK", "SYNC_SELFCHECK", "SYNC_HARD")}
    server.SYNC_STUCK, server.SYNC_TICK, server.SYNC_SELFCHECK, server.SYNC_HARD = 1.0, 0.1, 999.0, 2.0
    tmp = tempfile.TemporaryDirectory()
    root = Path(tmp.name)
    seen, syncs = [], []

    def fresh(name, fk=fake):
        d = root / name
        d.mkdir()
        (d / "sync.json").write_text(json.dumps({"url": fk.url, "key": fk.key}), encoding="utf-8")
        sy = server.Sync(d, test_mode=True)
        sy.out = queue.Queue()
        syncs.append(sy)
        assert sy.login(EMAIL, PASSWORD) is None
        sy.now()
        return d, sy

    def status(sy):
        st = sy.status()
        seen.append(json.dumps(st, ensure_ascii=False))
        while True:
            try:
                seen.append(sy.out.get_nowait())
            except queue.Empty:
                break
        return st

    def rec(i, tag):
        return {"t": now_ms() - 5000 + i, "d": time.strftime("%Y-%m-%d"), "item": f"{tag}-{i}", "ok": True, "ans": "x", "ms": 700}

    def on_backend(fk, u, tag, n):
        return sum(r["rec"]["item"].startswith(tag + "-") for r in fk.visible("sync_reviews", u)) == n

    refreshes = lambda fk: fk.count("POST", "/auth/v1/token?grant_type=refresh_token")
    try:
        # ---- 1a. 续期请求已经发出去、回应迟到（后端已经换了令牌）：迟到的新令牌照样存下，不拿旧令牌再续；两种后端行为下都过 ----
        for parent_ok in (True, False):
            fake.parent_ok, fake.reuse = parent_ok, 0
            d, sy = fresh(f"late-{parent_ok}")
            tag = f"lt{int(parent_ok)}"
            sy.access = None
            fake.delay_refresh = 3.0
            n0 = refreshes(fake)
            server.append_review(d, rec(0, tag))
            sy.kick(False).wait(10)
            st1 = status(sy)
            time.sleep(2.0)            # 迟到的回应这时回来了
            fake.delay_refresh = 0.0
            sy.kick(False).wait(10)
            st2 = status(sy)
            cfg = json.loads((d / "sync.json").read_text(encoding="utf-8"))
            rt = cfg.get("refresh")
            check(f"同步（第六轮 1）：续期的回应迟到（后端{'有' if parent_ok else '没有'}「上一个令牌换回当前令牌」那条例外）：这一轮按连不上收尾；"
                  "下一轮收下迟到的新令牌（存进 sync.json），不再拿旧令牌去续（一共只发了 1 个续期请求），那一条推上去",
                  st1["kind"] == "net" and st2["error"] is None and not st2["needLogin"] and refreshes(fake) - n0 == 1
                  and rt in fake.refresh and fake.refresh[rt]["used"] is None and on_backend(fake, uid, tag, 1))
        fake.parent_ok, fake.reuse = True, 10.0

        # ---- 1b. 卡在做 opener 那一步（还没发）：这边不等了，放开以后什么都不发 ----
        d, sy = fresh("gate")
        hold = threading.Event()
        real_bo = _ur.build_opener

        def slow_bo(*a, **k):
            if threading.current_thread().name == "sync-net":
                hold.wait(30)
            return real_bo(*a, **k)
        _ur.build_opener = slow_bo
        try:
            sy.access = None
            server.append_review(d, rec(0, "gt"))
            n0 = refreshes(fake)
            sy.kick(False).wait(10)
            st1 = status(sy)
        finally:
            _ur.build_opener = real_bo
            hold.set()
        time.sleep(1.5)
        quiet = refreshes(fake) == n0
        sy.kick(False).wait(10)
        st2 = status(sy)
        check("同步（第六轮 1）：卡在做 opener 那一步、这边不等了：放开以后那条小线程看到不等了，一个续期请求都没发；下一轮照常续期、推上去",
              st1["kind"] == "net" and quiet and st2["error"] is None and on_backend(fake, uid, "gt", 1))

        # ---- 2. 域名解析一直卡着：同一时间只有一个请求在路上，小线程不越积越多；状态写「上一个请求还没回来」；解析好了照常 ----
        d, sy = fresh("one", fake2)
        hang, entered = threading.Event(), []
        real_gai = _socket.getaddrinfo

        def stuck_gai(host, port, *a, **k):
            if threading.current_thread().name == "sync-net" and port == fake2.port:
                entered.append(1)
                hang.wait(60)
            return real_gai(host, port, *a, **k)
        _socket.getaddrinfo = stuck_gai
        try:
            server.append_review(d, rec(0, "on"))
            for _ in range(8):
                sy.kick(False).wait(5)
            st = status(sy)
            alive = sum(1 for th in threading.enumerate() if th.name == "sync-net" and th.is_alive())
        finally:
            _socket.getaddrinfo = real_gai
            hang.set()
        time.sleep(0.5)
        sy.kick(False).wait(10)
        st2 = status(sy)
        check(f"同步（第六轮 2）：域名解析一直卡着、排了 8 轮：只开过 {len(entered)} 个请求，状态写「上一个请求还没回来」和在路上的是哪个；解析好了以后推上去",
              len(entered) == 1 and "上一个请求还没回来" in (st["error"] or "") and st["inflight"] is not None and st2["error"] is None
              and on_backend(fake2, uid2, "on", 1))

        # ---- 3. 定时自查的退避：一直失败时间隔翻倍；存题触发的一轮不受影响，并把间隔拉回去 ----
        d, sy = fresh("backoff", fake2)
        server.SYNC_SELFCHECK = 0.3
        with (d / "reviews.jsonl").open("ab") as fh:
            fh.write(server.encode_line(rec(0, "bo")))
        fake2.mode = "500"
        p0 = fake2.count("POST", "/rest/v1/sync_reviews")
        time.sleep(5.0)
        tries = fake2.count("POST", "/rest/v1/sync_reviews") - p0
        st = status(sy)
        fake2.mode = "ok"
        server.append_review(d, rec(1, "bo"))
        sy.kick(False).wait(10)
        st2 = status(sy)
        server.SYNC_SELFCHECK = 999.0
        check(f"同步（第六轮 3）：后端一直回 500：5 秒里定时自查只试了 {tries} 次（间隔一路翻倍到 {st['selfcheckEvery']:g} 秒）；"
              f"存题那一轮照常做、推上去，间隔回到 {st2['selfcheckEvery']:g} 秒",
              2 <= tries <= 6 and st["selfcheckEvery"] >= 2.4 and st2["error"] is None and st2["selfcheckEvery"] == 0.3 and on_backend(fake2, uid2, "bo", 2))

        # ---- 4. bug 不被后来成功的一轮盖掉：lastBug 留着 ----
        d, sy = fresh("lastbug")
        server.SYNC_SELFCHECK = 0.3
        real_push, boom = sy.push, [True]

        def bad_push(*a):
            if boom[0]:
                boom[0] = False
                raise SystemExit("第六轮的 SystemExit")
            return real_push(*a)
        sy.push = bad_push
        server.append_review(d, rec(0, "lb"))
        sy.kick(False).wait(5)
        ok_later = wait_until(lambda: on_backend(fake, uid, "lb", 1) and sy.status()["error"] is None, 6)
        st = status(sy)
        server.SYNC_SELFCHECK = 999.0
        check("同步（第六轮 4）：线程里抛 SystemExit、随后定时自查补推成功：error 清掉了，lastBug 还留着那一次的时间和原话",
              ok_later and st["error"] is None and (st.get("lastBug") or {}).get("msg", "").find("SystemExit") >= 0)

        # ---- 6. 定时自查不会起两条 ----
        d6 = root / "ticker"
        d6.mkdir()
        (d6 / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key, "refresh": "rt-not-used", "authUrl": fake.url}), encoding="utf-8")
        sy6 = server.Sync(d6, test_mode=True)
        started = []

        def fake_tick():
            started.append(1)
            time.sleep(3)
        sy6._tick = fake_tick
        bar = threading.Barrier(30)

        def race():
            bar.wait()
            sy6.start_ticker()
        ths = [threading.Thread(target=race) for _ in range(30)]
        for th in ths:
            th.start()
        for th in ths:
            th.join()
        check(f"同步（第六轮 6）：30 条线程同时叫起定时自查：只起了 {len(started)} 条", len(started) == 1)

        # ---- 7. 假后端：拿「当前有效令牌的上一个」来续，交回当前那一个；关掉这条例外就是作废 ----
        def tok(body):
            r = urllib.request.Request(fake.url + "/auth/v1/token?grant_type=" + ("password" if "email" in body else "refresh_token"),
                                       data=json.dumps(body).encode(), method="POST", headers={"apikey": fake.key, "Content-Type": "application/json"})
            try:
                with urllib.request.urlopen(r, timeout=10) as resp:
                    return resp.status, json.loads(resp.read())
            except urllib.error.HTTPError as e:
                return e.code, json.loads(e.read())
        fake.reuse = 0
        res = {}
        for parent_ok in (True, False):
            fake.parent_ok = parent_ok
            rt1 = tok({"email": EMAIL, "password": PASSWORD})[1]["refresh_token"]
            rt2 = tok({"refresh_token": rt1})[1]["refresh_token"]
            res[parent_ok] = tok({"refresh_token": rt1})
            res[(parent_ok, "rt2")] = rt2
        fake.parent_ok, fake.reuse = True, 10.0
        check("假后端（第六轮 7）：拿当前有效令牌的上一个来续，交回当前那一个（文档的第二条例外）；关掉这条例外、过了宽限，就整个作废",
              res[True][0] == 200 and res[True][1]["refresh_token"] == res[(True, "rt2")]
              and res[False][0] == 400 and res[False][1].get("error_code") == "refresh_token_already_used")
    finally:
        fake.delay_refresh = 0.0
        fake2.mode = "ok"
        for k, v in keep_consts.items():
            setattr(server, k, v)
        for sy in syncs:
            if sy.lockfh is not None:
                try:
                    import os as _os
                    _os.close(sy.lockfh)
                except OSError:
                    pass
        fake.stop()
        fake2.stop()
        tmp.cleanup()

    # ---- 5. 起服务时对方是旧版：照实说，打开那一页、退出，不去关别人 ----
    from http.server import BaseHTTPRequestHandler as _B, ThreadingHTTPServer as _T
    outs = {}
    with tempfile.TemporaryDirectory() as t9:
        dd = Path(t9)
        B = server.SERVER_BUILD
        for label, whoami in (("没有 whoami", None), ("版本旧", (server.SERVER_VERSION - 1, B)), ("版本一样", (server.SERVER_VERSION, B)),
                              ("版本一样、没有 build", (server.SERVER_VERSION, None)), ("版本一样、build 不同", (server.SERVER_VERSION, "0123456789ab"))):
            class Stub(_B):
                def log_message(self, *x):
                    pass

                def do_GET(self, whoami=whoami):
                    if self.path == "/api/whoami" and whoami is not None:
                        info = {"app": "nihongo", "progressDir": str(dd), "version": whoami[0], **({"build": whoami[1]} if whoami[1] else {})}
                        body, code = json.dumps(info).encode(), 200
                    elif self.path == "/api/state":
                        body, code = json.dumps({"progressDir": str(dd)}).encode(), 200
                    else:
                        body, code = b'{"error": "nope"}', 404
                    self.send_response(code)
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)
            stub = _T(("127.0.0.1", 0), Stub)
            threading.Thread(target=stub.serve_forever, daemon=True).start()
            try:
                r = subprocess.run([sys.executable, str(ROOT / "server.py"), "--port", str(stub.server_address[1]), "--data", str(dd), "--no-open"],
                                   capture_output=True, timeout=60, env={**__import__("os").environ, "PYTHONIOENCODING": "utf-8"})
                outs[label] = (r.returncode, r.stdout.decode("utf-8", "replace"))
            finally:
                stub.shutdown(); stub.server_close()
    seen.extend(o for _, o in outs.values())
    old = ("没有 whoami", "版本旧", "版本一样、没有 build", "版本一样、build 不同")
    check("同步（第六轮 5）、B-server-9：开着的不是这一份代码（没有 /api/whoami、版本比自己旧、不报 build、build 不一样）："
          "窗口里照实说「跑的不是这一份 server.py……先关掉开着的那个黑窗口」，印出两边的 build，照旧退出；版本和 build 都一样时不说",
          all(outs[k][0] == 0 and "跑的不是这一份 server.py" in outs[k][1] and "先关掉开着的那个黑窗口" in outs[k][1]
              and "训练台已经开着" in outs[k][1] and server.SERVER_BUILD in outs[k][1] for k in old)
          and "0123456789ab" in outs["版本一样、build 不同"][1]
          and outs["版本一样"][0] == 0 and "跑的不是这一份" not in outs["版本一样"][1] and "训练台已经开着" in outs["版本一样"][1])
    src_bytes = (ROOT / "server.py").read_bytes()
    lf, crlf = src_bytes.replace(b"\r\n", b"\n"), src_bytes.replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")
    check("B-server-9：build 是这一份 server.py 内容（CRLF 先换成 LF）的 sha256 前 12 位，启动时算好；同一份内容的 LF 版和 CRLF 版一样，改一个字就不一样",
          len(server.SERVER_BUILD) == 12 and server.SERVER_BUILD == hashlib.sha256(lf).hexdigest()[:12]
          and server.build_of(lf) == server.build_of(crlf) == server.SERVER_BUILD and lf != crlf
          and server.build_of(lf.replace(b"SERVER_VERSION", b"SERVER_VERSIOM", 1)) != server.SERVER_BUILD)

    everything = "\n".join(seen)
    toks = list(fake.issued) + list(fake2.issued)
    check(f"同步（第六轮）：状态的新字段（lastBug、inflight、selfcheckEvery）、窗口里印的字（{len(seen)} 份）里找不到口令和 {len(toks)} 个令牌",
          PASSWORD not in everything and not any(x in everything for x in toks) and "selfcheckEvery" in everything)


def publish_tests(check):
    """发布内容给安卓 App（POST /api/publish，docs/同步的约定.md 第 15 节）：对着本机假后端，第一次传全部、没改动一个不传、改一个只传一个、不该有的拒发、后端拒收说真话。"""
    import shutil
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from fake_supabase import FakeSupabase
    EMAIL, PASSWORD = "publish.fake@example.com", "fake-PASS-publish-4471"
    fake = FakeSupabase()
    fake.add_user(EMAIL, PASSWORD)
    tmp_root = tempfile.TemporaryDirectory()
    root = Path(tmp_root.name)
    svcs = []
    try:
        www = root / "www"
        r = subprocess.run(["node", str(ROOT / "android" / "make_web.mjs"), "--out", str(www)], capture_output=True)
        check("发布：make_web.mjs 做得出要发布的网页", r.returncode == 0 and (www / "index.html").is_file())
        src = root / "src"
        shutil.copytree(www, src)
        d = root / "pub"
        d.mkdir()
        (d / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
        s = Svc(d, {"NIHONGO_PUBLISH_DIR": str(src)})
        svcs.append(s)
        # 客户端最多等 300 秒（原来 120）：第一次要传 1400 多个文件、一个文件一个请求，机器忙时 120 秒不够。
        # 2026-12-06 晚在同一台忙的机器上量过：main 的 server.py 141.6 秒、第 4 批的 146.9 秒，都超过 120。300 还在整套的 590 秒之内
        pub = lambda body=None: s.req("POST", "/api/publish", body or {}, timeout=300)[1]
        j0 = pub()
        check("发布：没登录时不发，说「没登录」，后端一个请求都没收到", not j0["ok"] and "没登录" in j0["error"] and fake.count() == 0)
        s.login(EMAIL, PASSWORD)
        files = [p for p in src.rglob("*") if p.is_file() and p.name != ".android-web"]
        uniq = len({hashlib.sha256(p.read_bytes()).hexdigest() for p in files})
        t_pub = time.time()
        j1 = pub()
        t_pub = time.time() - t_pub
        check(f"发布：第一次把全部 {uniq} 个不同的文件传上去（{j1['files']} 个路径），插一行发布记录，清单里的每个文件桶里都有、内容一样（出错时：{j1.get('error')}；传了 {j1.get('uploaded')} 个；用了 {t_pub:.0f} 秒）",
              j1["ok"] and j1["uploaded"] == uniq and len(fake.uploads) == uniq and len(fake.releases) == 1 and j1["release"]["seq"] == 1
              and all(fake.objects.get("blobs/" + v["sha256"]) == (src / k).read_bytes() for k, v in fake.releases[0]["manifest"]["files"].items()))
        check("发布：清单里没有不该发的（content-private、paudio、いろどり、_ab、作答记录、sync.json），带 seed-log.json 但它是空的",
              not any(server.CONTENT_FORBID.search(k) for k in fake.releases[0]["manifest"]["files"])
              and (src / "seed-log.json").read_bytes().strip() == b"[]")
        n_up = len(fake.uploads)
        j2 = pub()
        check("发布：没改动再发一次，一个文件都不传，也不插新的发布记录", j2["ok"] and j2["unchanged"] and j2["uploaded"] == 0 and len(fake.uploads) == n_up and len(fake.releases) == 1)
        st = src / "state.json"
        st.write_bytes(st.read_bytes() + b" ")
        j3 = pub()
        check("发布：改了一个文件，只传那一个，插第 2 版", j3["ok"] and j3["uploaded"] == 1 and len(fake.uploads) == n_up + 1 and len(fake.releases) == 2 and j3["release"]["seq"] == 2)
        j3b = pub({"minShell": 9})
        check("发布：只改要求的壳的版本也算新的一版，一个文件都不传", j3b["ok"] and j3b["uploaded"] == 0 and fake.releases[-1]["min_shell"] == 9)
        reqs = fake.count()
        (src / "content-private").mkdir()
        (src / "content-private" / "x.json").write_text("{}", encoding="utf-8")
        j4 = pub()
        shutil.rmtree(src / "content-private")
        (src / "seed-log.json").write_text('[{"t": 1, "d": "2026-11-15", "item": "a", "ok": true}]', encoding="utf-8")
        j5 = pub()
        (src / "seed-log.json").write_text("[]", encoding="utf-8")
        cfg = json.loads((d / "sync.json").read_text(encoding="utf-8"))
        (src / "leak.txt").write_text("x" + cfg["refresh"] + "x", encoding="utf-8")
        j6 = pub()
        (src / "leak.txt").unlink()
        check("发布：清单里有 content-private、seed-log.json 里有作答记录、文件里有续期令牌，都整次不发，后端一个请求都没收到，原因里不带令牌",
              not j4["ok"] and "content-private" in j4["error"] and not j5["ok"] and "作答记录" in j5["error"]
              and not j6["ok"] and "令牌" in j6["error"] and cfg["refresh"] not in json.dumps(j6) and fake.count() == reqs)
        st.write_bytes(st.read_bytes() + b" ")
        fake.mode = "500"
        j7 = pub()
        fake.mode = "ok"
        check(f"发布：后端回 500 时照实说（{j7['error']}），不插发布记录", not j7["ok"] and "500" in j7["error"] and len(fake.releases) == 3)
        code, _ = s.req("POST", "/api/publish", {"minShell": 0})
        check("发布：minShell 不对回 400", code == 400)
        bad = urllib.request.Request(s.base + "/api/publish", data=b"{}", method="POST", headers={"Content-Type": "application/json", "Host": "evil.example"})
        try:
            urllib.request.urlopen(bad, timeout=10)
            hc = 200
        except urllib.error.HTTPError as e:
            hc = e.code
        check("发布：主机名不对回 403（和别的写接口一样只认本机）", hc == 403)
        j8 = pub()
        check("发布：后端恢复以后再发，只传改了的那一个", j8["ok"] and j8["uploaded"] == 1 and len(fake.releases) == 4)
        # 第四样：做好的页面里有一段脚本语法错（半截函数），整次不发（代码审查 C1-sync-2 的重现办法）
        reqs = fake.count()
        idx = src / "index.html"
        good_html = idx.read_bytes()
        cut = good_html.rfind(b"</script>")
        idx.write_bytes(good_html[:cut] + b"\nfunction half( {\n" + good_html[cut:])
        j8b = pub()
        idx.write_bytes(good_html)
        check(f"发布：做好的页面里最后一段脚本是半截函数：不发（{j8b['error']}），后端一个请求都没收到",
              not j8b["ok"] and j8b["error"].startswith("不发：") and "第 4 段" in j8b["error"] and "语法错" in j8b["error"] and fake.count() == reqs)
        out = s.stop()
        svcs.remove(s)
        check("发布：窗口里的输出没有令牌", not any(t in out for t in fake.issued))
        # 不给测试用的文件夹：服务自己跑 make_web.mjs 做出网页再发（和第一次发的那份一样，所以一个不传）
        d2 = root / "pub2"
        d2.mkdir()
        (d2 / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
        s2 = Svc(d2)
        svcs.append(s2)
        s2.login(EMAIL, PASSWORD)
        # 这条路先查仓库：在工作树里、不在 main、有没提交的改动时照实不发（跑这份测试的地方多半是工作树）；干净的主文件夹 main 上才真的做网页再发
        expect = server.publish_repo_problem(ROOT)
        reqs = fake.count()
        j9 = s2.req("POST", "/api/publish", {}, timeout=300)[1]
        if expect:
            check(f"发布：服务自己做网页再发那条路：跑测试的这份代码不在干净的主文件夹 main 上，照实不发（{j9['error']}），后端一个请求都没收到",
                  not j9["ok"] and j9["error"] == "不发：" + expect and fake.count() == reqs)
        else:
            check(f"发布：服务自己跑 make_web.mjs 做出的网页和装进安装包的同一份：{j9['files']} 个文件，桶里都有了，一个不传", j9["ok"] and j9["uploaded"] == 0 and j9["files"] == len(files))
        # 真的发布那条路走一遍：临时建一个 git 仓库（main、干净），把服务、页面、题库拷进去提交，从那里起服务
        G = ["-c", "user.name=测试", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false"]
        repo = root / "临时主文件夹"

        def g(*a):
            r = subprocess.run(["git", "-C", str(repo), *G, *a], capture_output=True)
            assert r.returncode == 0, r.stderr.decode("utf-8", "replace")
        for rel in ("server.py", "config.json", "android/make_web.mjs", "android/web/android.js", "android/shell_version.txt",
                    "app/index.html", "app/app.js", "app/core.js", "app/style.css", "app/audio/perfect.mp3"):
            (repo / rel).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(ROOT / rel, repo / rel)
        shutil.copytree(ROOT / "content", repo / "content")
        for sub in ("sfx", "lines", "read", "items"):
            (repo / "app" / "audio" / sub).mkdir(parents=True, exist_ok=True)
        (repo / "app" / "audio" / "items" / "index.json").write_text("{}", encoding="utf-8")
        subprocess.run(["git", "init", "-q", "-b", "main", str(repo)], capture_output=True, check=True)
        g("config", "core.autocrlf", "false")
        g("add", "-A")
        g("commit", "-q", "-m", "init")
        d3 = root / "pub3"
        d3.mkdir()
        (d3 / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
        s3 = Svc(d3, script=repo / "server.py")
        svcs.append(s3)
        s3.login(EMAIL, PASSWORD)
        n_rel = len(fake.releases)
        j10 = s3.req("POST", "/api/publish", {}, timeout=300)[1]
        check(f"发布：从干净的主文件夹 main 上起的服务：查过四样，自己做网页、发出去（{j10['files']} 个文件，新插第 {len(fake.releases)} 版）",
              j10["ok"] and len(fake.releases) == n_rel + 1 and j10["files"] > 3)
        with open(repo / "app" / "app.js", "a", encoding="utf-8") as fh:
            fh.write("\n// 没提交的一行\n")
        reqs = fake.count()
        j11 = s3.req("POST", "/api/publish", {}, timeout=300)[1]
        g("checkout", "-q", "--", "app/app.js")
        with open(repo / "app" / "app.js", "a", encoding="utf-8") as fh:
            fh.write("\nfunction half( {\n")
        g("commit", "-q", "-am", "半截函数")
        j12 = s3.req("POST", "/api/publish", {}, timeout=300)[1]
        check(f"发布：同一个服务，app/app.js 有没提交的改动不发（{j11['error']}）；提交了一个半截函数，做出来的页面过不了语法检查也不发（{j12['error']}）；"
              "两次后端都一个请求没收到",
              not j11["ok"] and j11["error"].startswith("不发：有没提交的改动") and "app/app.js" in j11["error"]
              and not j12["ok"] and j12["error"].startswith("不发：") and "语法错" in j12["error"] and fake.count() == reqs and len(fake.releases) == n_rel + 1)
    finally:
        for x in svcs:
            x.stop()
        fake.stop()
        tmp_root.cleanup()


def real_progress_tests(check):
    """--data 指到真的进度文件夹时拒绝启动（代码审查 H-tests-2）。用临时造的假主文件夹（拷一份 server.py，没有 .git，main_checkout 就是它自己），绝不碰真的主文件夹。"""
    import os
    import shutil
    tmp = tempfile.TemporaryDirectory()
    base = Path(tmp.name)
    procs = []
    try:
        fm = base / "假主文件夹"
        (fm / "progress").mkdir(parents=True)
        shutil.copy2(ROOT / "server.py", fm / "server.py")
        real = fm / "progress"

        def run(data=None, env=None):
            port = free_port()
            cmd = [sys.executable, str(fm / "server.py"), "--port", str(port), "--no-open"] + (["--data", data] if data is not None else [])
            e = {k: v for k, v in os.environ.items() if k != "NIHONGO_DATA"}
            e.update({"PYTHONIOENCODING": "utf-8", **(env or {})})
            try:
                r = subprocess.run(cmd, capture_output=True, timeout=30, env=e)
            except subprocess.TimeoutExpired:
                return None, "", port
            return r.returncode, r.stdout.decode("utf-8", "replace"), port

        def port_free(port):
            s = socket.socket()
            try:
                s.bind(("127.0.0.1", port))
                return True
            except OSError:
                return False
            finally:
                s.close()

        spellings = {"原样": str(real), "大写": str(real).upper(), "末尾带斜杠": str(real) + "\\", "正斜杠": str(real).replace("\\", "/"),
                     "带 ..": str(fm / "progress" / ".." / "progress")}
        junction = base / "联接"
        mk = subprocess.run(["cmd", "/c", "mklink", "/J", str(junction), str(real)], capture_output=True)
        if mk.returncode == 0:
            spellings["目录联接"] = str(junction)
        outs = {k: run(v) for k, v in spellings.items()}
        outs["环境变量 NIHONGO_DATA"] = run(None, {"NIHONGO_DATA": str(real).lower()})
        check(f"真的进度文件夹：--data 指到假主文件夹的 progress（{'、'.join(outs)}）都拒绝启动：退出码 2，说明里有原因和该怎么做",
              mk.returncode == 0 and all(rc == 2 and "真的进度文件夹" in out and "新建的空文件夹" in out for rc, out, _ in outs.values()))
        env_out, data_out = outs["环境变量 NIHONGO_DATA"][1], outs["原样"][1]
        check(f"真的进度文件夹：说明照来源说：环境变量那一句叫人先去掉它，不出现「用了 环境变量」；--data 那一句叫人换掉 --data（{env_out.strip()}）",
              "设了这个环境变量就是测试进度" in env_out and "先去掉这个环境变量" in env_out and "用了 " not in env_out
              and "带了 --data 就是测试进度" in data_out and "--data 换成一个新建的空文件夹" in data_out)
        check("真的进度文件夹：被拒时没开端口、progress 里没建任何文件（没备份、没同步、没锁文件）、假主文件夹里也没多东西",
              all(port_free(port) for _, _, port in outs.values()) and list(real.iterdir()) == []
              and sorted(x.name for x in fm.iterdir()) == ["progress", "server.py"])
        # 别的文件夹（包括真记录的副本：有 sync.json、有记录）照常是测试模式
        copy = base / "真记录的副本"
        copy.mkdir()
        (copy / "reviews.jsonl").write_text("".join(json.dumps({"t": 1794480000000 + i, "d": "2026-11-12", "item": f"x{i}", "ok": True}) + "\n" for i in range(500)), encoding="utf-8")
        (copy / "sync.json").write_text(json.dumps({"url": "https://sync-guard.invalid", "key": "k123456"}), encoding="utf-8")
        a = Svc(copy)
        procs.append(a)
        st = a.state()
        check("真的进度文件夹：别的文件夹（真记录的副本：有 sync.json、有 500 条记录）照常起、照常是测试模式",
              st["testMode"] is True and len(st["log"]) == 500 and Path(st["progressDir"]).resolve() == copy.resolve())
        check("真的进度文件夹：判断是按文件系统认的：大小写、斜杠、末尾斜杠、.. 都认得出；别的文件夹、不在的文件夹不算",
              all(server.same_folder(v, real) for v in spellings.values()) and not server.same_folder(copy, real)
              and not server.same_folder(base / "没有这个", real) and server.same_folder(str(base / "没有这个") + "\\", base / "没有这个"))
    finally:
        for x in procs:
            x.stop()
        if (base / "联接").exists():
            os.rmdir(base / "联接")   # 只删联接本身，不进去
        tmp.cleanup()


def identity_tests(check):
    """CYR-91：同一个进度文件夹上不许悄悄换成另一个帐号同步（多人使用检查的第一处修补，不是完整的多人隔离）。
    一律对着 tests/fake_supabase.py 的本机假后端、临时文件夹，两三个编的帐号。"""
    import os
    import queue
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from fake_supabase import FakeSupabase
    EA, PA = "id-a.fake@example.com", "fake-PASS-id-a-4410"
    EB, PB = "id-b.fake@example.com", "fake-PASS-id-b-8826"
    EC, PC = "id-c.fake@example.com", "fake-PASS-id-c-1337"
    fake, fake2 = FakeSupabase(), FakeSupabase()
    ua, ub, uc = fake.add_user(EA, PA), fake.add_user(EB, PB), fake.add_user(EC, PC)
    fake2.add_user(EA, PA)
    tmp = tempfile.TemporaryDirectory()
    root = Path(tmp.name)
    svcs, syncs, shown = [], [], []
    today = time.strftime("%Y-%m-%d")

    def items(table, uid):
        return {r["rec"]["item"] for r in fake.visible(table, uid)}

    def local(d, name):
        p = Path(d) / name
        return {json.loads(x)["item"] for x in p.read_bytes().split(b"\n") if x.strip()} if p.exists() else set()

    def svc(name, cfg=None):
        d = root / name
        d.mkdir()
        (d / "sync.json").write_text(json.dumps(cfg or {"url": fake.url, "key": fake.key}), encoding="utf-8")
        s = Svc(d)
        svcs.append(s)
        return s

    def flag(s, item):
        assert s.req("POST", "/api/flag", {"t": now_ms(), "d": today, "item": item, "kind": "audio", "ans": "x"})[0] == 200

    def inproc(name, cfg):
        d = root / name
        d.mkdir()
        (d / "sync.json").write_text(json.dumps(cfg), encoding="utf-8")
        sy = server.Sync(d, test_mode=True)
        sy.out = queue.Queue()
        syncs.append(sy)
        return d, sy

    def sj(d):
        return json.loads((Path(d) / "sync.json").read_text(encoding="utf-8"))

    def write_rec(d, item):
        with (Path(d) / "reviews.jsonl").open("ab") as fh:
            fh.write(server.encode_line({"t": now_ms(), "d": today, "item": item, "ok": True}))

    def session_raw(uid, user=True):
        with fake.lock:
            out = fake.session_for(uid)
        if user is not True:
            out["user"] = user
        return json.dumps(out).encode("utf-8")

    try:
        # ---- 一、真的服务走一遍：A 的文件夹上用 B 登录 ----
        a = svc("A")
        good_a = a.login(EA, PA)
        a.answer("A-rev-1")
        flag(a, "A-flag-1")
        st_a0 = a.now()
        b = svc("B")   # B 自己的文件夹，全新：第一次登录照常
        good_b = b.login(EB, PB)
        b.answer("B-rev-1")
        flag(b, "B-flag-1")
        st_b0 = b.now()
        check("身份（CYR-91）：A、B 各在自己全新的文件夹第一次登录照常，作答和标记各自推到自己名下",
              good_a["ok"] and good_b["ok"] and st_a0["error"] is None and st_b0["error"] is None
              and items("sync_reviews", ua) == {"A-rev-1"} and items("sync_flags", ua) == {"A-flag-1"}
              and items("sync_reviews", ub) == {"B-rev-1"} and items("sync_flags", ub) == {"B-flag-1"})
        before = (a.data / "sync.json").read_bytes()
        n_auth = fake.count("POST", "/auth/v1/token?grant_type=password")
        swap = a.login(EB, PB)
        shown.append(json.dumps(swap, ensure_ascii=False))
        check(f"身份（CYR-91）：A 的文件夹上用 B 登录：不收下，说「已经和另一个帐号绑在一起」，sync.json 一个字节不变，状态还是 A 登录着（{swap.get('error')}）",
              swap["ok"] is False and "已经和另一个帐号绑在一起" in (swap.get("error") or "")
              and fake.count("POST", "/auth/v1/token?grant_type=password") == n_auth + 1
              and (a.data / "sync.json").read_bytes() == before and swap["sync"]["login"] and swap["sync"]["email"] == EA)
        a.answer("A-rev-2")
        flag(a, "A-flag-2")
        st_a1 = a.now()
        b.answer("B-rev-2")
        st_b1 = b.now()
        check("身份（CYR-91）：拒绝以后 A 照常同步，新答的推到 A 名下；A 的作答和标记一条都没进 B 名下",
              st_a1["error"] is None and {"A-rev-1", "A-rev-2"} <= items("sync_reviews", ua) and {"A-flag-1", "A-flag-2"} <= items("sync_flags", ua)
              and not any(i.startswith("A-") for i in items("sync_reviews", ub) | items("sync_flags", ub)))
        check("身份（CYR-91）：B 名下已有的作答和标记一条都没进 A 的文件夹和 A 名下；B 的文件夹里也没有 A 的",
              st_b1["error"] is None and not any(i.startswith("B-") for i in local(a.data, "reviews.jsonl") | local(a.data, "flags.jsonl"))
              and not any(i.startswith("B-") for i in items("sync_reviews", ua) | items("sync_flags", ua))
              and not any(i.startswith("A-") for i in local(b.data, "reviews.jsonl") | local(b.data, "flags.jsonl")))
        cur0 = sj(a.data)["cursor"]
        again = a.login(EA, PA)
        st_a2 = a.now()
        cfg_a = sj(a.data)
        size = (a.data / "reviews.jsonl").stat().st_size
        check("身份（CYR-91）：A 在自己的文件夹上重新登录照常：user 还是 A、游标的 bound 不变、推的游标没有归零，之后同步照常、后端不多重复的行",
              again["ok"] and cfg_a["user"] == ua and cfg_a["cursor"]["bound"] == cur0["bound"] == f"{fake.url}|{ua}"
              and cfg_a["cursor"]["reviews"]["push"] == size and st_a2["error"] is None
              and len(fake.visible("sync_reviews", ua)) == len(items("sync_reviews", ua)))
        out_a = a.stop()
        shown.append(out_a)
        check("身份（CYR-91）：服务窗口里印了「这次登录没有收下」，没有印口令和令牌",
              "这次登录没有收下" in out_a and PB not in out_a and PA not in out_a and not any(t in out_a for t in fake.issued))

        # 一直只在本机用的文件夹第一次登录：照旧，本机原有的记录推到这个帐号名下
        c = svc("C-offline")
        c.answer("C-off-1")
        good_c = c.login(EC, PC, choice="adopt")   # CYR-95：访客档案里已有记录，第一次登录要明说并进这个帐号
        st_c = c.now()
        check("身份（CYR-91）：一直只在本机用（没有任何绑定线索）的文件夹第一次登录照旧，原有的记录推到这个帐号名下",
              good_c["ok"] and st_c["error"] is None and items("sync_reviews", uc) == {"C-off-1"})
        for s in (b, c):
            shown.append(s.stop())

        # ---- 二、回应里的 user.id 缺了、空白、格式不对：哪种情况都不收 ----
        for tag, bad in (("缺了", None), ("空白", {"id": "   "}), ("格式不对", {"id": "not-a-uuid"}), ("不是字符串", {"id": 12})):
            d, sy = inproc(f"nouser-{len(syncs)}", {"url": fake.url, "key": fake.key})
            real_auth = sy.auth

            def auth(cfg, grant, body, real_auth=real_auth, bad=bad):
                code, raw, h = real_auth(cfg, grant, body)
                j = json.loads(raw)
                if bad is None:
                    j.pop("user", None)
                else:
                    j["user"] = bad
                return code, json.dumps(j).encode("utf-8"), h
            sy.auth = auth
            said = sy.login(EA, PA)
            cfg = sj(d)
            check(f"身份（CYR-91）：全新文件夹、登录回应里 user.id {tag}：不收下，sync.json 里没有令牌、没有 user、没有邮箱（{said}）",
                  said and "认的帐号编号" in said and "refresh" not in cfg and "user" not in cfg and "email" not in cfg)
        d, sy = inproc("nouser-renew", {"url": fake.url, "key": fake.key})
        assert sy.login(EA, PA) is None
        write_rec(d, "nr-1")
        cfg0 = sj(d)
        real_auth = sy.auth

        def auth_strip(cfg, grant, body):
            code, raw, h = real_auth(cfg, grant, body)
            j = json.loads(raw)
            j.pop("user", None)
            return code, json.dumps(j).encode("utf-8"), h
        sy.auth = auth_strip
        fake.expire_access()
        n_ref = fake.count("POST", "/auth/v1/token?grant_type=refresh_token")
        with sy.lock:
            sy.run(True)
        st = sy.status()
        check(f"身份（CYR-91）：续期回应里没有 user.id：不收下、不再拿旧令牌续第二次、这一轮一行都不推，sync.json 不变（{st['error']}）",
              st["kind"] == "identity" and fake.count("POST", "/auth/v1/token?grant_type=refresh_token") == n_ref + 1
              and "nr-1" not in items("sync_reviews", ua) and sj(d) == cfg0)

        # ---- 三、续期回来的是别的帐号（不该发生，模拟）：不收下，原来的令牌、user、游标都不动 ----
        d, sy = inproc("renew-swap", {"url": fake.url, "key": fake.key})
        assert sy.login(EA, PA) is None
        sy.now()
        write_rec(d, "rs-1")
        cfg0 = sj(d)
        real_auth = sy.auth

        def auth_swap(cfg, grant, body):
            code, raw, h = real_auth(cfg, grant, body)
            if grant == "refresh_token":
                j = json.loads(raw)
                j["user"] = {"id": ub}
                raw = json.dumps(j).encode("utf-8")
            return code, raw, h
        sy.auth = auth_swap
        fake.expire_access()
        with sy.lock:
            sy.run(True)
        st = sy.status()
        check(f"身份（CYR-91）：续期回来的帐号不是绑着的那个：不收下，状态写明原因，sync.json 不变，这一条不推到任何人名下（{st['error']}）",
              st["kind"] == "identity" and "不是同一个" in st["error"] and sj(d) == cfg0
              and "rs-1" not in items("sync_reviews", ua) | items("sync_reviews", ub))

        # ---- 四、迟到的续期回应：是别的帐号的不收，是原来的照收 ----
        d, sy = inproc("late", {"url": fake.url, "key": fake.key})
        assert sy.login(EA, PA) is None
        cfg = sj(d)
        dead = threading.Thread(target=lambda: None)
        dead.start(); dead.join()
        sy.late = {"t": dead, "box": {"r": (200, session_raw(ub), {})}, "url": fake.url, "old": cfg["refresh"]}
        sy.adopt_late(cfg)
        same = sj(d) == cfg and cfg.get("user") == ua
        sy.late = {"t": dead, "box": {"r": (200, session_raw(ua), {})}, "url": fake.url, "old": cfg["refresh"]}
        rt0 = cfg["refresh"]
        sy.adopt_late(cfg)
        check("身份（CYR-91）：迟到的续期回应是别的帐号的：不收下，sync.json 不变；是原来那个帐号的：照收（对照）",
              same and sj(d)["refresh"] != rt0 and sj(d)["user"] == ua)

        # ---- 五、sync.json 里记的帐号前后对不上：不登录、不同步、游标不归零 ----
        d, sy = inproc("conflict", {"url": fake.url, "key": fake.key})
        assert sy.login(EA, PA) is None
        sy.now()
        cfg = sj(d)
        cfg["cursor"]["bound"] = f"{fake.url}|{ub}"   # 游标说是 B，user 说是 A
        (d / "sync.json").write_text(json.dumps(cfg), encoding="utf-8")
        write_rec(d, "cf-1")
        n0 = fake.count()
        with sy.lock:
            sy.run(True)
        st = sy.status()
        said_a, said_b = sy.login(EA, PA), sy.login(EB, PB)
        check(f"身份（CYR-91）：user 和游标记的帐号对不上：这一轮一个请求都不发、游标不归零，A、B 登录都不收下，sync.json 不变（{st['error']}）",
              st["kind"] == "identity" and fake.count() == n0 + 2 and sj(d) == cfg
              and said_a and "前后对不上" in said_a and said_b and "前后对不上" in said_b and "cf-1" not in items("sync_reviews", ua) | items("sync_reviews", ub))

        # ---- 六、游标里有东西、bound 缺了或读不懂，又没有 user：不当成全新的 ----
        for tag, cur in (("bound 缺了", {"reviews": {"push": 10, "tail": "", "pull": 3}}), ("bound 读不懂", {"bound": "乱写", "reviews": {"push": 10, "tail": "", "pull": 3}}),
                         ("bound 的 user 是空的", {"bound": f"{fake.url}|"}), ("bound 的 user 格式不对", {"bound": f"{fake.url}|bogus"})):
            d, sy = inproc(f"cur-{len(syncs)}", {"url": fake.url, "key": fake.key, "cursor": cur})
            write_rec(d, "cur-1")
            cfg0 = sj(d)
            said = sy.login(EB, PB)
            check(f"身份（CYR-91）：没有 user、游标{tag}：用密码登录不收下，sync.json 不变（{said}）",
                  said is not None and sj(d) == cfg0 and "refresh" not in sj(d))

        # ---- 七、旧的 sync.json：拿着续期令牌、没记下 user：推之前先拿这个令牌续一次，认出是谁再推 ----
        d, sy = inproc("old-rt", {"url": fake.url, "key": fake.key})
        assert sy.login(EA, PA) is None
        cfg = sj(d)
        cfg.pop("user"); cfg.pop("cursor", None)
        (d / "sync.json").write_text(json.dumps(cfg), encoding="utf-8")
        sy.access = None
        write_rec(d, "old-1")
        said_b = sy.login(EB, PB)
        unchanged = sj(d) == cfg
        order = []
        real_http = sy.http

        def spy(method, url, *a, **kw):
            order.append(("auth" if "/auth/v1/" in url else method) + (" refresh" if "refresh_token" in url else ""))
            return real_http(method, url, *a, **kw)
        sy.http = spy
        with sy.lock:
            sy.run(True)
        st, cfg1 = sy.status(), sj(d)
        check(f"身份（CYR-91）：旧的 sync.json 只有续期令牌、没有 user：用别的帐号密码登录不收下；同步那一轮先续期认出是 A（第一个请求是续期），再推到 A 名下（{order[:2]}）",
              said_b is not None and "没记下是哪个帐号" in said_b and unchanged and order and order[0] == "auth refresh"
              and st["error"] is None and cfg1["user"] == ua and "old-1" in items("sync_reviews", ua) and "old-1" not in items("sync_reviews", ub))
        check("身份（CYR-91）：补记了 user 以后，A 用密码重新登录照常、B 照样不收下",
              sy.login(EA, PA) is None and "绑在一起" in (sy.login(EB, PB) or ""))
        d, sy = inproc("old-rt-dead", {"url": fake.url, "key": fake.key, "refresh": "rt-gone-long-ago", "authUrl": fake.url})
        write_rec(d, "dead-1")
        with sy.lock:
            sy.run(True)
        st = sy.status()
        check(f"身份（CYR-91）：只有续期令牌、令牌已经作废：续不成，一行都不推，要重新登录（{st['error']}）",
              st["needLogin"] and "dead-1" not in items("sync_reviews", ua) | items("sync_reviews", ub) | items("sync_reviews", uc))
        # 令牌作废被清掉以后只剩 relogin、authUrl（没有 user、没有游标）：仍算归属不明，B 不能接手；重启、重新读盘也一样（CYR-91 最后复核）
        with (d / "flags.jsonl").open("ab") as fh:
            fh.write(server.encode_line({"t": now_ms(), "d": today, "item": "dead-flag-1", "kind": "audio", "ans": "x"}))
        cfg_dead = sj(d)
        said_dead = sy.login(EB, PB)
        with sy.lock:
            sy.run(True)
        os.close(sy.lockfh); sy.lockfh = None
        sy2 = server.Sync(d, test_mode=True)   # 重启：新的一份，从盘上重新读
        sy2.out = queue.Queue()
        syncs.append(sy2)
        said_dead2 = sy2.login(EB, PB)
        with sy2.lock:
            sy2.run(True)
        os.close(sy2.lockfh); sy2.lockfh = None
        sd = Svc(d)   # 再起一个真的服务（别的进程）读这个文件夹
        svcs.append(sd)
        said_dead3 = sd.login(EB, PB)
        st_dead3 = sd.now()
        shown.append(json.dumps([said_dead3, st_dead3], ensure_ascii=False))
        shown.append(sd.stop())
        b_all = items("sync_reviews", ub) | items("sync_flags", ub)
        check(f"身份（CYR-91）：续期令牌作废、只剩 relogin 和 authUrl：B 用密码登录不收下；重启（重新读盘）后、另起一个服务再登录也不收下；"
              f"sync.json 不变，B 名下没有这里的作答和标记（{said_dead}｜{said_dead3.get('error')}）",
              "refresh" not in cfg_dead and cfg_dead.get("relogin") and "user" not in cfg_dead and "cursor" not in cfg_dead
              and said_dead and "没记下是哪个帐号" in said_dead and said_dead2 and "没记下是哪个帐号" in said_dead2
              and said_dead3["ok"] is False and "没记下是哪个帐号" in (said_dead3.get("error") or "") and not st_dead3["login"]
              and sj(d) == cfg_dead and not ({"dead-1", "dead-flag-1"} & b_all)
              and not ({"dead-1", "dead-flag-1"} & (items("sync_reviews", ua) | items("sync_flags", ua) | items("sync_reviews", uc) | items("sync_flags", uc))))
        d, sy = inproc("relogin-known", {"url": fake.url, "key": fake.key})   # 已经记下 user、令牌作废要重新登录：原来的人照常重登，B 不行
        assert sy.login(EA, PA) is None
        cfg = sj(d)
        cfg.pop("refresh"); cfg["relogin"] = "Invalid Refresh Token: Refresh Token Not Found"
        (d / "sync.json").write_text(json.dumps(cfg), encoding="utf-8")
        said_rb, said_ra = sy.login(EB, PB), sy.login(EA, PA)
        check("身份（CYR-91）：记着 user、令牌作废要重新登录：B 不收下，A 重新登录照常（relogin 清掉、user 不变）",
              said_rb and "绑在一起" in said_rb and said_ra is None and "relogin" not in sj(d) and sj(d)["user"] == ua and sj(d).get("refresh"))
        nb = svc("B-fresh-2")   # 对照：B 在全新的文件夹登录照常
        good_nb = nb.login(EB, PB)
        nb.answer("B-fresh-1")
        st_nb = nb.now()
        shown.append(nb.stop())
        check("身份（CYR-91）：（对照）B 在另一个全新的文件夹登录照常，新答的推到 B 名下，拉下来的也没有那份归属不明的记录",
              good_nb["ok"] and st_nb["error"] is None and "B-fresh-1" in items("sync_reviews", ub)
              and not ({"dead-1", "dead-flag-1"} & (local(nb.data, "reviews.jsonl") | local(nb.data, "flags.jsonl"))))

        # ---- 八、sync.json 改指别的项目：那边同一个邮箱也不收下（项目地址是身份的一部分） ----
        d, sy = inproc("moved", {"url": fake.url, "key": fake.key})
        assert sy.login(EA, PA) is None
        sy.now()
        cfg = sj(d)
        cfg["url"] = fake2.url
        (d / "sync.json").write_text(json.dumps(cfg), encoding="utf-8")
        with sy.lock:
            sy.run(True)   # 地址改过了：续期令牌清掉、要重新登录（原来就有的闸）
        cfg_m = sj(d)
        said = sy.login(EA, PA)
        check(f"身份（CYR-91）：sync.json 改指别的项目，在那边用同一个邮箱登录：不收下，那边只收到这一次登录、没有数据请求，user、authUrl 不变（{said}）",
              said and "另一个同步项目" in said and fake2.count("POST", "/auth/v1/") == 1 and fake2.count("GET", "/rest/") + fake2.count("POST", "/rest/") == 0
              and sj(d) == cfg_m and cfg_m["user"] == ua and cfg_m["authUrl"] == fake.url)

        # ---- 九、几种绑定状态（纯函数） ----
        U = fake.url
        bo = server.Sync.bound_of
        check("身份（CYR-91）：bound_of 认得出全新、认得出是谁、对不上、没记下是谁几种",
              bo({"url": U})[0] == "none" and bo({"url": U, "cursor": {}})[0] == "none"
              and bo({"url": U, "user": ua, "authUrl": U}) == ("known", U, ua)
              and bo({"url": U, "user": ua}) == ("known", U, ua)
              and bo({"url": U, "cursor": {"bound": f"{U}|{ua}"}}) == ("known", U, ua)
              and bo({"url": U, "user": ua, "authUrl": U, "cursor": {"bound": f"{U}|{ub}"}})[0] == "conflict"
              and bo({"url": U, "user": "  "})[0] == "conflict" and bo({"url": U, "user": 5})[0] == "conflict"
              and bo({"url": U, "refresh": "rt-x"})[0] == "unknown" and bo({"url": U, "cursor": "乱写"})[0] == "unknown"
              and bo({"url": U, "relogin": "要重新登录"})[0] == "unknown" and bo({"url": U, "authUrl": U})[0] == "unknown"
              and bo({"url": U, "email": EA})[0] == "unknown" and bo({"url": U, "email": EA, "user": ua, "relogin": "x"}) == ("known", U, ua)
              and not server.user_id_ok(" " + ua) and not server.user_id_ok("") and server.user_id_ok(ua.upper()))
    finally:
        for s in svcs:
            try:
                if s.p.poll() is None:
                    shown.append(s.stop())
            except Exception:
                pass
        for sy in syncs:
            if sy.lockfh is not None:
                os.close(sy.lockfh)
            while sy.out is not None:
                try:
                    shown.append(sy.out.get_nowait())
                except queue.Empty:
                    break
        fake.stop(); fake2.stop()
        tmp.cleanup()
    text = "\n".join(shown)
    check("身份（CYR-91）：给出去的回话、状态、窗口输出里没有口令和令牌",
          not any(p in text for p in (PA, PB, PC)) and not any(t in text for t in fake.issued + fake2.issued))


def publish_gate_tests(check):
    """发布之前查的四样（代码审查 C1-sync-2）：拿临时建的 git 仓库试前三样，拿临时造的页面试第四样。不碰真的主文件夹。"""
    import os
    import shutil
    tmp = tempfile.TemporaryDirectory()
    base = Path(tmp.name)
    git = shutil.which("git")
    G = ["-c", "user.name=测试", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", "-c", "core.autocrlf=false"]

    def g(repo, *a):
        r = subprocess.run([git, "-C", str(repo), *G, *a], capture_output=True)
        assert r.returncode == 0, r.stderr.decode("utf-8", "replace")
        return r.stdout.decode("utf-8", "replace")
    try:
        repo = base / "主文件夹"
        for rel, text in {"app/app.js": "let a = 1;\n", "content/题库.json": "{}\n", "config.json": "{}\n", "android/make_web.mjs": "//\n",
                          "android/web/android.js": "//\n", "docs/说明.md": "x\n", "server.py": "#\n"}.items():
            (repo / rel).parent.mkdir(parents=True, exist_ok=True)
            (repo / rel).write_text(text, encoding="utf-8")
        g(repo, "init", "-q", "-b", "main")
        g(repo, "config", "core.autocrlf", "false")
        g(repo, "add", "-A")
        g(repo, "commit", "-q", "-m", "init")
        P = server.publish_repo_problem
        clean = P(repo)
        # 只读：被跟踪的文件内容不变、时间改了（.git/index 里记的不对了），查一遍以后 .git/index 一个字节不变、时间不变。
        # 对照：不带 --no-optional-locks 的 git status 会顺手把 .git/index 重写一遍
        idx = repo / ".git" / "index"
        for rel in ("app/app.js", "config.json"):
            os.utime(repo / rel, (time.time() + 120, time.time() + 120))
        snap = lambda: (idx.read_bytes(), idx.stat().st_mtime_ns)
        i0 = snap()
        still_clean = P(repo)
        i1 = snap()
        subprocess.run([git, "-C", str(repo), "status", "--porcelain"], capture_output=True)
        i2 = snap()
        check("发布前查仓库是真的只读：被跟踪的文件时间改了，查一遍以后 .git/index 不变（对照：普通的 git status 会重写它）",
              still_clean is None and i1 == i0 and i2 != i0)
        (repo / "docs" / "草稿.md").write_text("y\n", encoding="utf-8")
        (repo / "工具.txt").write_text("y\n", encoding="utf-8")
        other_untracked = P(repo)
        (repo / "content" / "新题库.json").write_text("{}\n", encoding="utf-8")
        untracked_content = P(repo)
        (repo / "content" / "新题库.json").unlink()
        (repo / "app" / "assets" / "img").mkdir(parents=True)
        (repo / "app" / "assets" / "img" / "海 1.webp").write_bytes(b"x")
        untracked_app = P(repo)
        shutil.rmtree(repo / "app" / "assets")
        (repo / "android" / "web" / "新.js").write_text("//\n", encoding="utf-8")
        untracked_web = P(repo)
        (repo / "android" / "web" / "新.js").unlink()
        (repo / "app" / "app.js").write_text("let a = 2;\n", encoding="utf-8")
        modified = P(repo)
        g(repo, "checkout", "-q", "--", "app/app.js")
        (repo / "docs" / "说明.md").write_text("改了\n", encoding="utf-8")
        g(repo, "add", "docs/说明.md")
        staged_elsewhere = P(repo)
        g(repo, "reset", "-q", "--hard")
        g(repo, "checkout", "-q", "-b", "功能")
        branch = P(repo)
        g(repo, "checkout", "-q", "--detach")
        detached = P(repo)
        g(repo, "checkout", "-q", "main")
        wt = base / "工作树"
        g(repo, "worktree", "add", "-q", "-b", "wt", str(wt))
        worktree = P(wt)
        no_git = P(repo, git=str(base / "没有这个" / "git.exe"))
        not_repo_dir = base / "不是仓库"
        not_repo_dir.mkdir()
        not_repo = P(not_repo_dir)
        check("发布前查仓库：干净的 main 照常通过；仓库别处（docs/、根目录）没跟踪的文件不管", clean is None and other_untracked is None)
        check(f"发布前查仓库：content/、app/（中文名、带空格）、android/web/ 底下有没跟踪的文件都不发（{untracked_content}）",
              all(x and "没跟踪" in x for x in (untracked_content, untracked_app, untracked_web)) and "新题库.json" in untracked_content
              and "海 1.webp" in untracked_app)
        check(f"发布前查仓库：被跟踪的文件有改动（工作区的、暂存了的、在 docs/ 里的也算）不发（{modified}）",
              modified and "没提交的改动" in modified and "app/app.js" in modified and staged_elsewhere and "docs/说明.md" in staged_elsewhere)
        check(f"发布前查仓库：不在 main（别的分支、分离状态）不发（{branch}）", branch and "main" in branch and "功能" in branch and detached and "main" in detached)
        check(f"发布前查仓库：从工作树起的服务不发（{worktree}）", worktree and "工作树" in worktree)
        check(f"发布前查仓库：找不到 git、git 报错时不发，原因写明是 git、跑的是什么命令（{no_git}；{not_repo}）",
              no_git and "git" in no_git and not_repo and "git" in not_repo and "rev-parse" in not_repo)

        # ---- 第四样：做出来的页面里每一段内联 JS 过得了语法检查 ----
        def page(name, *scripts):
            d = base / name
            d.mkdir()
            (d / "index.html").write_text("<!doctype html><html><head><title>x</title></head><body>\n"
                                          + "".join(f"<script{attr}>\n{code}\n</script>\n" for attr, code in scripts) + "</body></html>\n", encoding="utf-8")
            return d
        J = server.page_script_problem
        ok_page = page("好", ("", "let a = 1;"), (' type="application/json"', '{"a": 1}'), (' type="module"', "export const b = 2;"),
                       (' src="x.js"', ""), ("", "<!-- 旧写法的注释\nvar c = 3;"))
        bad_page = page("坏", ("", "let a = 1;"), ("", "function half( {"))
        module_bad = page("模块坏", (' type="module"', "export const = 2;"))
        none_page = page("没有脚本", (' type="application/json"', "{}"))
        top_return = page("顶层 return", ("", "return 1;"))
        bad = J(bad_page)
        check("发布前查页面：普通脚本、type=\"module\"、旧写法的 <!-- 注释照常通过；JSON 段（拿 JS 的规矩看是语法错）跳过不查；带 src 的不查",
              J(ok_page) is None)
        check(f"发布前查页面：有一段语法错（半截函数）就不发，写明是第几段（{bad}）", bad and "第 2 段" in bad and "SyntaxError" in bad)
        check("发布前查页面：module 段语法错、浏览器不认的顶层 return 都不发；一段 JS 都没找到也不发",
              J(module_bad) and J(top_return) and J(none_page) and "一段" in J(none_page))
        data_src = J(page("data-src", (' data-src="x.js"', "function half( {")))
        data_type = J(page("data-type", (' data-type="application/json"', "function half( {")))
        both = J(page("两个都有", (' data-src="x.js" type="text/javascript"', "let ok = 1;"), (' data-type="module"\tsrc="y.js"', "function half( {")))
        check(f"发布前查页面：data-src、data-type 不算 src、type：这样的内联脚本照样查，语法错就不发（{data_src}）；真的 src（前面是 Tab）照样跳过",
              data_src and "语法错" in data_src and data_type and "语法错" in data_type and both is None)
        nn = J(ok_page, node=str(base / "没有这个" / "node.exe"))
        check(f"发布前查页面：找不到 node 时不发，原因写明是 node（{nn}）", nn and "node" in nn)
    finally:
        tmp.cleanup()


def build_tests(check):
    """B-server-9：换了 server.py（不碰同步）又双击，新起的认出开着的是旧代码。用临时拷的 server.py，不碰仓库里的。"""
    import os
    import shutil
    tmp = tempfile.TemporaryDirectory()
    base = Path(tmp.name)
    a = None
    try:
        fm = base / "假主文件夹"
        fm.mkdir()
        shutil.copy2(ROOT / "server.py", fm / "server.py")
        data = base / "data"
        data.mkdir()
        a = Svc(data, script=fm / "server.py")
        w0 = a.req("GET", "/api/whoami")[1]
        with open(fm / "server.py", "a", encoding="utf-8") as fh:
            fh.write("\n# 合并了一处不碰同步的改动\n")
        new = server.build_of((fm / "server.py").read_bytes())
        w1 = a.req("GET", "/api/whoami")[1]
        r = subprocess.run([sys.executable, str(fm / "server.py"), "--port", str(a.port), "--data", str(data), "--no-open"],
                           capture_output=True, timeout=60, env={**os.environ, "PYTHONIOENCODING": "utf-8"})
        out = r.stdout.decode("utf-8", "replace")
        check(f"B-server-9：开着的服务报的 build 是它启动那一刻的代码（{w0.get('build')}），文件改了也不变；"
              f"改过的 server.py（{new}）在同一个文件夹、同一个端口上又起一次：照实说开着的不是这一份，打开开着的那一页、退出码 0、不起第二个",
              w0.get("build") == server.SERVER_BUILD and w1.get("build") == w0.get("build") and w0.get("version") == server.SERVER_VERSION
              and r.returncode == 0 and "跑的不是这一份 server.py" in out and new in out and w0["build"] in out and "训练台已经开着" in out
              and "训练台地址" not in out)
    finally:
        if a:
            a.stop()
        tmp.cleanup()


def real_record_tests(check):
    """从导出副本（没有 .git）起服务、--data 指到真的进度文件夹：靠正常启动时记下的位置认出来（补修第 2 条）。
    「真的进度文件夹」和记它的文件都是临时造的，不读写真的 ~/.nihongo-trainer/。"""
    import os
    import shutil
    check("记真进度位置的文件，这份测试里换到了临时文件夹（不碰真的那一个）",
          Path(server.REAL_RECORD).resolve().is_relative_to(Path(_REAL_RECORD_DIR.name).resolve()))
    tmp = tempfile.TemporaryDirectory()
    base = Path(tmp.name)
    procs = []
    try:
        export = base / "导出副本"
        export.mkdir()
        shutil.copy2(ROOT / "server.py", export / "server.py")
        real = base / "他的真进度"
        real.mkdir()
        (real / "reviews.jsonl").write_text(json.dumps({"t": 1794480000000, "d": "2026-11-12", "item": "x", "ok": True}) + "\n", encoding="utf-8")
        record = base / "记录" / "real-progress.txt"
        werr = server.remember_real_progress(real, record)
        text = record.read_text(encoding="utf-8") if record.is_file() else None
        blocked = base / "是文件"
        blocked.write_text("x", encoding="utf-8")
        check("正常启动时记下的：只有真进度解析后的完整路径一行；写不进（上一级是个文件）回原因、不抛错",
              werr is None and text == str(real.resolve()) + "\n" and server.remember_real_progress(real, blocked / "real-progress.txt") is not None)

        def run(data, rec):
            port = free_port()
            e = {k: v for k, v in os.environ.items() if k != "NIHONGO_DATA"}
            e.update({"PYTHONIOENCODING": "utf-8", "NIHONGO_REAL_RECORD": str(rec)})
            r = subprocess.run([sys.executable, str(export / "server.py"), "--port", str(port), "--data", data, "--no-open"],
                               capture_output=True, timeout=30, env=e)
            return r.returncode, r.stdout.decode("utf-8", "replace")
        before = sorted(p.name for p in real.iterdir()), (real / "reviews.jsonl").read_bytes()
        outs = {k: run(v, record) for k, v in {"原样": str(real), "大写": str(real).upper(), "末尾带斜杠": str(real) + "\\"}.items()}
        check(f"导出副本（没有 .git）带 --data 指到记下的真进度（{'、'.join(outs)}）：都拒绝启动，退出码 2，说明里有原因；真进度里什么都没多、没改",
              all(rc == 2 and "真的进度文件夹" in out and str(real) in out for rc, out in outs.values())
              and (sorted(p.name for p in real.iterdir()), (real / "reviews.jsonl").read_bytes()) == before)
        copy = base / "真进度的副本"
        shutil.copytree(real, copy)
        a = Svc(copy, env={"NIHONGO_REAL_RECORD": str(record)}, script=export / "server.py")
        procs.append(a)
        st = a.state()
        check("导出副本带 --data 指到真进度的副本：照常起、是测试模式", st["testMode"] is True and len(st["log"]) == 1)
        hits = {
            "记下的": server.real_progress_hit(str(real), root=export, record=record),
            "副本": server.real_progress_hit(str(copy), root=export, record=record),
            "没记": server.real_progress_hit(str(real), root=export, record=base / "没有这个文件.txt"),
        }
        garbage = base / "坏的.txt"
        garbage.write_bytes(b"\xff\xfe\x00 not a path")
        hits["记的是乱码"] = server.real_progress_hit(str(real), root=export, record=garbage)
        empty = base / "空的.txt"
        empty.write_text("", encoding="utf-8")
        hits["记的是空的"] = server.real_progress_hit(str(real), root=export, record=empty)
        check("判断：和记下的是同一个文件夹才算；副本不算；记的文件不在、读不了、是空的，就跳过这一道",
              hits["记下的"] is not None and same_path(hits["记下的"], real) and all(hits[k] is None for k in ("副本", "没记", "记的是乱码", "记的是空的")))
    finally:
        for x in procs:
            x.stop()
        tmp.cleanup()


def real_record_b4_tests(check):
    """第 4 批第 15 条：REAL_RECORD 一行一个文件夹、只追加、同一个不重写、最多 20 行、读不了改名重写；
    第 16 条：被拒时那句话指对路。直接调函数，起的服务只是「导出副本」（没有 .git），被拒的文件夹都是临时造的，不碰真的进度。"""
    import os
    tmp = tempfile.TemporaryDirectory()
    base = Path(tmp.name)
    try:
        export = base / "导出副本"
        export.mkdir()
        shutil.copy2(ROOT / "server.py", export / "server.py")
        folders = []
        for i in range(22):
            f = base / f"进度{i:02d}"
            f.mkdir()
            folders.append(f)
        hit = lambda d, rec: server.real_progress_hit(str(d), root=export, record=rec)
        lines = lambda rec: rec.read_text(encoding="utf-8").splitlines()

        rec = base / "记录" / "real-progress.txt"
        e1 = server.remember_real_progress(folders[0], rec)
        e2 = server.remember_real_progress(folders[1], rec)
        check(f"记两个文件夹：两行都在，--data 指哪一个都拒（{lines(rec)}）",
              e1 is None and e2 is None and len(lines(rec)) == 2 and same_path(hit(folders[0], rec), folders[0]) and same_path(hit(folders[1], rec), folders[1])
              and hit(folders[2], rec) is None)
        for spelling in (str(folders[0]).upper(), str(folders[0]) + "\\", str(folders[0]).replace("\\", "/")):
            server.remember_real_progress(spelling, rec)
        check(f"同一个文件夹换写法（大写、末尾带斜杠、正斜杠）再记：不多一行（{len(lines(rec))} 行）", len(lines(rec)) == 2)

        rec21 = base / "记 21 个" / "real-progress.txt"
        for f in folders[:21]:
            server.remember_real_progress(f, rec21)
        got = lines(rec21)
        check(f"记 21 个：只剩最后 20 个（{len(got)} 行），最早的那个不再拦，最后一个拦",
              len(got) == 20 and same_path(got[0], folders[1]) and same_path(got[-1], folders[20])
              and hit(folders[0], rec21) is None and same_path(hit(folders[20], rec21), folders[20]))

        old = base / "旧格式" / "real-progress.txt"
        old.parent.mkdir()
        old.write_text(str(folders[3].resolve()), encoding="utf-8")   # 第 3 批写的那一行（这里故意不带换行）
        hit_old = hit(folders[3], old)
        server.remember_real_progress(folders[4], old)
        check(f"第 3 批的一行旧格式照样认得；再记一个是追加在后面，旧的那行原样留着（{lines(old)}）",
              same_path(hit_old, folders[3]) and lines(old) == [str(folders[3].resolve()), str(folders[4].resolve())]
              and same_path(hit(folders[3], old), folders[3]) and same_path(hit(folders[4], old), folders[4]))

        bad = base / "乱码" / "real-progress.txt"
        bad.parent.mkdir()
        bad.write_bytes(b"\xff\xfe\x00 not a path")
        skipped = hit(folders[5], bad)
        werr = server.remember_real_progress(folders[5], bad)
        kept = sorted(p.name for p in bad.parent.iterdir())
        check(f"记录文件读不了：带 --data 时跳过这一道；正常启动把它改名留着（原名.坏了-时分秒）再重新写一份，之后照常拦（{kept}）",
              skipped is None and werr is None and len(kept) == 2 and any(re.fullmatch(r"real-progress\.txt\.坏了-\d{6}", n) for n in kept)
              and lines(bad) == [str(folders[5].resolve())] and same_path(hit(folders[5], bad), folders[5])
              and (bad.parent / next(n for n in kept if "坏了" in n)).read_bytes() == b"\xff\xfe\x00 not a path")

        # ---- 第 16 条：被拒时那句话 ----
        def run(args, env_extra=None):
            port = free_port()
            e = {k: v for k, v in os.environ.items() if k != "NIHONGO_DATA"}
            e.update({"PYTHONIOENCODING": "utf-8", "NIHONGO_REAL_RECORD": str(rec)}, **(env_extra or {}))
            r = subprocess.run([sys.executable, str(export / "server.py"), "--port", str(port), "--no-open", *args], capture_output=True, timeout=30, env=e)
            return r.returncode, r.stdout.decode("utf-8", "replace")
        rc_other, out_other = run(["--data", str(folders[1])])
        rc_env, out_env = run([], {"NIHONGO_DATA": str(folders[1])})
        own = export / "progress"
        own.mkdir()
        rc_own, out_own = run(["--data", str(own)])
        check(f"被拒的是记下的别处的真进度：说真的进度在哪、回到那个项目文件夹双击「启动.bat」，不叫人「什么都不带直接启动」；退出码 2（{out_other.strip()}）",
              rc_other == 2 and f"真的进度在 {folders[1].resolve()}" in out_other and f"回到 {folders[1].resolve().parent} 这个项目文件夹" in out_other
              and "启动.bat" in out_other and "什么都不带直接启动" not in out_other and "要测试，--data 换成一个新建的空文件夹" in out_other)
        check(f"环境变量 NIHONGO_DATA 指到别处的真进度：同样指对路（{out_env.strip()}）",
              rc_env == 2 and "先去掉这个环境变量" in out_env and f"真的进度在 {folders[1].resolve()}" in out_env and "要测试，把它换成一个新建的空文件夹" in out_env)
        check(f"被拒的就是这一份自己的 progress：照旧说「什么都不带直接启动」（{out_own.strip()}）",
              rc_own == 2 and "什么都不带直接启动" in out_own and "要测试，--data 换成一个新建的空文件夹" in out_own and "回到" not in out_own)
        check("被拒的几次：记录文件一行都没多、没改", lines(rec) == [str(folders[0].resolve()), str(folders[1].resolve())])
    finally:
        tmp.cleanup()


def same_path(a, b):
    return Path(a).resolve() == Path(b).resolve()


def raw_get(port, path):
    """原样发出请求行里的路径（urllib 会替你改写 //、%00 这类），回 (状态码, Content-Type, 正文)。"""
    import http.client
    c = http.client.HTTPConnection("127.0.0.1", port, timeout=15)
    try:
        c.putrequest("GET", path, skip_host=True, skip_accept_encoding=True)
        c.putheader("Host", f"127.0.0.1:{port}")
        c.endheaders()
        r = c.getresponse()
        return r.status, r.getheader("Content-Type"), r.read()
    finally:
        c.close()


def static_tests(check):
    """静态文件（代码审查 B-server-6）：新素材的扩展名、百分号解码、解码以后碰文件系统之前就拒掉的路径；make_web.mjs 拷 app/assets/。
    新素材放在临时造的假主文件夹里（server.py、make_web.mjs 和页面拷一份过去），不碰仓库里的 app/。"""
    import os
    import shutil
    # ---- 纯函数：只看字符串就拒，不碰文件系统 ----
    evil = ["/%2e%2e/server.py", "/..%2fserver.py", "/%2E%2E%5Cserver.py", "/a/%2e%2e/%2e%2e/server.py", "/..%5cserver.py",
            "/%5C%5Chost%5Cshare%5Ccore.js", "/%5c%5c127.0.0.1%5cc$%5ccore.js", "/%2F%2Fhost/core.js", "//host/core.js", "///core.js",
            "/C:/Windows/win.ini", "/C%3A%5CWindows%5Cwin.ini", "/c%3a/core.js", "/core.js%00.png", "/core.js%00", "/core.js::$DATA",
            "/sample/%2e%2e/config.json", "/sample/%2F%2Fhost/home.html", "/app/%2F%2Fhost/core.js", "/x/.../core.js", "/x/..%20/core.js", "/%ff.js"]
    touched = []
    keep = (server.Path.resolve, server.Path.is_file, server.os.stat)
    try:
        server.Path.resolve = lambda self, *a, **k: touched.append(("resolve", str(self))) or keep[0](self, *a, **k)
        server.Path.is_file = lambda self, *a, **k: touched.append(("is_file", str(self))) or keep[1](self, *a, **k)
        server.os.stat = lambda *a, **k: touched.append(("stat", a)) or keep[2](*a, **k)
        got = {p: server.static_rel(p) for p in evil}
    finally:
        server.Path.resolve, server.Path.is_file, server.os.stat = keep
    check(f"静态文件：编码过的 ..、反斜杠、//主机、盘符、NUL、备用数据流、坏的 UTF-8 这 {len(evil)} 种路径，解码以后只看字符串就拒掉，一次都没碰文件系统",
          all(v is None for v in got.values()) and touched == [])
    good = {"/": ("app", "index.html"), "/?selftest": ("app", "index.html"), "/core.js": ("app", "core.js"),
            "/assets/img/%E6%B5%B7%201.webp": ("app", "assets/img/海 1.webp"), "/sample/home.html": ("sample", "home.html"),
            "/app/audio/perfect.mp3": ("app", "audio/perfect.mp3"), "/assets/fonts/X.WOFF2#a": ("app", "assets/fonts/X.WOFF2"),
            "http://127.0.0.1:8765/core.js": ("app", "core.js")}
    check("静态文件：正常的路径照旧（默认页、带查询、样张、../app/ 引的配音），带空格和中文的解码成文件名",
          all(server.static_rel(p) == v for p, v in good.items()))

    tmp = tempfile.TemporaryDirectory()
    base = Path(tmp.name)
    p = None
    try:
        fr = base / "假主文件夹"   # 没有 .git，main_checkout 就是它自己
        (fr / "android" / "web").mkdir(parents=True)
        shutil.copy2(ROOT / "server.py", fr / "server.py")
        shutil.copy2(ROOT / "config.json", fr / "config.json")
        shutil.copy2(ROOT / "android" / "make_web.mjs", fr / "android" / "make_web.mjs")
        shutil.copy2(ROOT / "android" / "web" / "android.js", fr / "android" / "web" / "android.js")
        shutil.copytree(ROOT / "content", fr / "content")
        for f in ("index.html", "app.js", "core.js", "style.css"):
            (fr / "app").mkdir(exist_ok=True)
            shutil.copy2(ROOT / "app" / f, fr / "app" / f)
        for d in ("sfx", "lines", "read", "items"):
            (fr / "app" / "audio" / d).mkdir(parents=True)
        (fr / "app" / "audio" / "items" / "index.json").write_text("{}", encoding="utf-8")
        shutil.copy2(ROOT / "app" / "audio" / "perfect.mp3", fr / "app" / "audio" / "perfect.mp3")
        (fr / "style-sample").mkdir()
        (fr / "style-sample" / "home.html").write_text("<title>样张</title>", encoding="utf-8")
        assets = {"assets/fonts/x.woff2": b"wOF2 fake font", "assets/img/Y.WEBP": b"RIFF fake webp", "assets/img/海 1.webp": b"RIFF sea",
                  "assets/img/a b.png": b"\x89PNG fake", "assets/img/sub/z.jpg": b"\xff\xd8 fake jpg", "assets/img/notes.txt": b"not an asset"}
        for rel, b in assets.items():
            (fr / "app" / rel).parent.mkdir(parents=True, exist_ok=True)
            (fr / "app" / rel).write_bytes(b)
        data = base / "data"
        data.mkdir()
        port = free_port()
        p = subprocess.Popen([sys.executable, str(fr / "server.py"), "--port", str(port), "--data", str(data), "--no-open"],
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env={**os.environ, "PYTHONIOENCODING": "utf-8"})
        for _ in range(100):
            try:
                if raw_get(port, "/api/whoami")[0] == 200:
                    break
            except OSError:
                time.sleep(0.1)
        r = {u: raw_get(port, u) for u in ("/assets/fonts/x.woff2", "/assets/img/Y.WEBP", "/assets/img/%E6%B5%B7%201.webp",
                                            "/assets/img/a%20b.png", "/assets/img/sub/z.jpg", "/assets/img/notes.txt")}
        check("静态文件：.woff2、大写的 .WEBP、.jpg 回对的类型；带空格、中文名的文件取得到，内容一样；.txt 照旧 404",
              r["/assets/fonts/x.woff2"] == (200, "font/woff2", b"wOF2 fake font") and r["/assets/img/Y.WEBP"] == (200, "image/webp", b"RIFF fake webp")
              and r["/assets/img/%E6%B5%B7%201.webp"] == (200, "image/webp", b"RIFF sea") and r["/assets/img/a%20b.png"] == (200, "image/png", b"\x89PNG fake")
              and r["/assets/img/sub/z.jpg"] == (200, "image/jpeg", b"\xff\xd8 fake jpg") and r["/assets/img/notes.txt"][0] == 404)
        # 请求行里原样以 // 开头的，Python 自己的 http.server 先把开头的几个斜杠并成一个（gh-87389），到不了 static_rel：
        # //host/core.js 成了 /host/core.js（没有这个文件），///core.js 成了 /core.js（还在 app 里）。所以走服务只测别的
        codes = {u: raw_get(port, u)[0] for u in evil if not u.startswith("//")}
        check(f"静态文件：同样那些路径（请求行开头不是 // 的 {len(codes)} 种）走服务都回 404（server.py、core.js、config.json 在假主文件夹里都真的有）；//host/core.js 也是 404",
              all(c == 404 for c in codes.values()) and raw_get(port, "//host/core.js")[0] == 404 and raw_get(port, "/core.js")[0] == 200 and raw_get(port, "/sample/home.html")[0] == 200
              and raw_get(port, "/app/audio/perfect.mp3")[:2] == (200, "audio/mpeg") and raw_get(port, "/")[0] == 200)
        www = base / "www"
        mk = subprocess.run(["node", str(fr / "android" / "make_web.mjs"), "--out", str(www)], capture_output=True)
        copied = sorted(q.relative_to(www).as_posix() for q in (www / "assets").rglob("*") if q.is_file()) if (www / "assets").is_dir() else []
        said = mk.stdout.decode("utf-8", "replace")
        check(f"make_web.mjs：整个 app/assets/ 连子文件夹照原样拷，内容一样；不是字体、图、录音的（.txt）不拷；结尾那句录音和素材分开数（{said.strip()[-80:]}）",
              mk.returncode == 0 and copied == sorted(k for k in assets if not k.endswith(".txt")) and "录音 1 个，素材 5 个。" in said
              and all((www / k).read_bytes() == v for k, v in assets.items() if not k.endswith(".txt")))
        shutil.rmtree(fr / "app" / "assets")
        shutil.rmtree(www)
        mk = subprocess.run(["node", str(fr / "android" / "make_web.mjs"), "--out", str(www)], capture_output=True)
        said = mk.stdout.decode("utf-8", "replace")
        check("make_web.mjs：没有 app/assets/ 时照常做出来，也没有 assets 文件夹；结尾那句照旧只写录音",
              mk.returncode == 0 and (www / "index.html").is_file() and not (www / "assets").exists() and "录音 1 个。" in said and "素材" not in said)
    finally:
        if p:
            p.kill()
            p.wait()
        tmp.cleanup()


def frame_tests(check):
    """第 4 批第 1 条（B-server-2）：每个回应都带「不许被别的网站套进 iframe」的两个头；CSP 只有 frame-ancestors 这一条。"""
    tmp = tempfile.TemporaryDirectory()
    a = None
    try:
        a = Svc(tmp.name)

        def heads(method, path, body=None, headers=None):
            data = None if body is None else (body if isinstance(body, bytes) else json.dumps(body).encode("utf-8"))
            r = urllib.request.Request(a.base + path, data=data, method=method, headers={"Content-Type": "application/json", **(headers or {})})
            try:
                with urllib.request.urlopen(r, timeout=20) as resp:
                    resp.read()
                    return resp.status, resp.headers
            except urllib.error.HTTPError as e:
                e.read()
                return e.code, e.headers
        good = {"t": now_ms(), "d": time.strftime("%Y-%m-%d"), "item": "fr-01", "ok": True}
        hits = {
            "页面": heads("GET", "/"), "脚本": heads("GET", "/core.js"), "录音": heads("GET", "/audio/perfect.mp3"),
            "样张": heads("GET", "/sample/home.html"), "状态": heads("GET", "/api/state"), "whoami": heads("GET", "/api/whoami"),
            "404": heads("GET", "/no-such-file.html"), "存作答": heads("POST", "/api/review", good), "400": heads("POST", "/api/review", {"x": 1}),
            "主机名不对 403": heads("GET", "/", headers={"Host": "evil.example"}),
            # 基类自己回的：没写的方法回 501（不走 send()，原来不带这两个头）
            "PUT 501": heads("PUT", "/api/review", good), "HEAD 501": heads("HEAD", "/"), "DELETE 501": heads("DELETE", "/"),
        }
        bad = [k for k, (code, h) in hits.items() if h.get("X-Frame-Options") != "DENY" or h.get("Content-Security-Policy") != "frame-ancestors 'none'"]
        codes = {k: v[0] for k, v in hits.items()}
        check(f"不许被套进 iframe：页面、脚本、录音、样张、接口、404、400、403、基类自己回的 501 都带 X-Frame-Options: DENY 和 CSP frame-ancestors 'none'（没带的：{bad or '无'}）",
              not bad and codes["页面"] == 200 and codes["录音"] == 200 and codes["样张"] == 200 and codes["存作答"] == 200
              and codes["404"] == 404 and codes["400"] == 400 and codes["主机名不对 403"] == 403
              and codes["PUT 501"] == codes["HEAD 501"] == codes["DELETE 501"] == 501)
        check("CSP 只有 frame-ancestors 一条指令（不加别的，免得挡掉页面里的内联脚本）",
              all(len(h.get_all("Content-Security-Policy") or []) == 1 and ";" not in h.get("Content-Security-Policy", ";") for _, h in hits.values()))
    finally:
        if a:
            a.stop()
        tmp.cleanup()


def future_read_tests(check):
    """第 4 批第 3 条（B-server-4）：给页面读记录只查形状，不拿「现在加一天」筛；新收进来的照旧查上限。
    模拟「系统时钟往回调了」：文件里已经有 t 比现在晚三天的作答和标记。"""
    tmp = tempfile.TemporaryDirectory()
    a = None
    try:
        data = Path(tmp.name)
        later_t = now_ms() + 3 * server.DAY_MS
        later_d = time.strftime("%Y-%m-%d", time.localtime(later_t / 1000))
        rec = {"t": later_t, "d": later_d, "item": "fut-01", "ok": True, "ans": "x"}
        flag = {"t": later_t, "d": later_d, "item": "fut-01", "kind": "unclear"}
        (data / "reviews.jsonl").write_bytes(server.encode_line({"t": now_ms() - 1000, "d": time.strftime("%Y-%m-%d"), "item": "now-01", "ok": True})
                                             + server.encode_line(rec) + b'{"t": ' + b"9" * 400 + b', "d": "2026-11-12", "item": "huge", "ok": true}\n')
        (data / "flags.jsonl").write_bytes(server.encode_line(flag))
        a = Svc(data)
        st = a.state()
        errs = " ".join(st["errors"])
        check("文件里 t 比现在晚三天的作答、标记（钟往回调过）：照样交给页面，不算读不了；t 是 400 位整数的照旧算坏行",
              [r["item"] for r in st["log"]] == ["now-01", "fut-01"] and st["flags"] == [flag] and "1 行读不了" in errs and "「这题有问题」" not in errs)
        before = a.lines()
        code_r = a.req("POST", "/api/review", {**rec, "item": "fut-02"})[0]
        code_f = a.req("POST", "/api/flag", {**flag, "item": "fut-02"})[0]
        code_m, res_m = a.req("POST", "/api/merge", {"recs": [{**rec, "item": "fut-03"}]})
        check("新收进来的照旧查上限：存作答、存标记回 400，合并接口算拒收的，文件没变",
              code_r == 400 and code_f == 400 and code_m == 200 and res_m["bad"] == 1 and res_m["added"] == 0 and a.lines() == before)
        check("推出去那一路照旧查上限：clean_review 收不下比现在晚两天的（推送走的是它）",
              _raises(lambda: server.clean_review(rec)) and _raises(lambda: server.clean_flag(flag)))
    finally:
        if a:
            a.stop()
        tmp.cleanup()


def backup_b4_tests(check):
    """第 4 批第 4 条（B-server-5）：备份的临时文件先刷盘再改名；最新一份坏了而第二新的对得上时照常备份；临时失败隔一段再试。"""
    import os
    tmp = tempfile.TemporaryDirectory()
    base = Path(tmp.name)
    try:
        # ---- 先刷盘再改名 ----
        prog, dest = base / "p1", base / "b1"
        prog.mkdir()
        (prog / "reviews.jsonl").write_bytes(b'{"a":1}\n')
        seq, real_fsync, real_replace = [], os.fsync, os.replace

        def spy_fsync(fd):
            seq.append(("fsync",))
            return real_fsync(fd)

        def spy_replace(a, b):
            seq.append(("replace", Path(a).name, Path(b).name))
            return real_replace(a, b)
        os.fsync, os.replace = spy_fsync, spy_replace
        try:
            server.Backup(prog, dest).ensure("2026-11-14")
        finally:
            os.fsync, os.replace = real_fsync, real_replace
        rep = [i for i, s in enumerate(seq) if s[0] == "replace" and s[2] == "reviews-2026-11-14.jsonl"]
        check(f"备份：临时文件先刷盘（fsync）再改名成今天的备份（顺序：{seq}）",
              len(rep) == 1 and any(s[0] == "fsync" for s in seq[:rep[0]]) and (dest / "reviews-2026-11-14.jsonl").read_bytes() == b'{"a":1}\n')

        # ---- 最新一份坏了（长度对、内容是零），第二新的对得上 ----
        prog, dest = base / "p2", base / "b2"
        prog.mkdir(); dest.mkdir()
        log = prog / "reviews.jsonl"
        log.write_bytes(b'{"a":1}\n{"a":2}\n{"a":3}\n')
        (dest / "reviews-2026-11-12.jsonl").write_bytes(b'{"a":1}\n')
        (dest / "reviews-2026-11-13.jsonl").write_bytes(b"\0" * len(b'{"a":1}\n{"a":2}\n'))
        bk = server.Backup(prog, dest)
        bk.ensure("2026-11-14")
        err = bk.status["error"] or ""
        # 补修第四条：第二新的对得上只证明记录的前半截没变，所以不说「记录本身没问题」，只说记录和再前一份备份对得上
        check(f"备份：最新一份坏了、第二新的对得上：提示说那份备份坏了、记录和再前一份备份（点名）对得上，不说「记录本身没问题」，今天照常备份，坏的那份不删（{err}）",
              "最新一份备份（reviews-2026-11-13.jsonl）坏了。" in err and "记录和再前一份备份（reviews-2026-11-12.jsonl）对得上。" in err
              and "没问题" not in err and "对不上" not in err and "可能" not in err
              and (dest / "reviews-2026-11-14.jsonl").read_bytes() == log.read_bytes() and (dest / "reviews-2026-11-13.jsonl").read_bytes() == b"\0" * 16
              and bk.status["last"] == "2026-11-14")

        # CYR-68：最新一份读得了、只是和记录对不上（记录在那之后被改过），第二新的对得上：不说「坏了」，说对不上，照常备份
        prog, dest = base / "p2b", base / "b2b"
        prog.mkdir(); dest.mkdir()
        log = prog / "reviews.jsonl"
        log.write_bytes(b'{"a":1}\n{"a":9}\n{"a":3}\n')
        (dest / "reviews-2026-11-12.jsonl").write_bytes(b'{"a":1}\n')
        (dest / "reviews-2026-11-13.jsonl").write_bytes(b'{"a":1}\n{"a":2}\n')
        bk = server.Backup(prog, dest)
        bk.ensure("2026-11-14")
        err = bk.status["error"] or ""
        check(f"备份（CYR-68）：最新一份读得了、只是和记录对不上：说「和现在的记录对不上」，不说「坏了」，今天照常备份，那份不删（{err}）",
              "最新一份备份（reviews-2026-11-13.jsonl）和现在的记录对不上" in err and "坏了" not in err
              and "记录和再前一份备份（reviews-2026-11-12.jsonl）对得上。" in err
              and (dest / "reviews-2026-11-14.jsonl").read_bytes() == log.read_bytes()
              and (dest / "reviews-2026-11-13.jsonl").read_bytes() == b'{"a":1}\n{"a":2}\n')
        (dest / "x.jsonl").write_bytes(b'{"a":1}\n{"a"\n')
        (dest / "y.jsonl").write_bytes(b"\xff\xfe")
        check("备份（CYR-68）：unparsable 认得出零、乱码、不是 JSON 的行，正常的 JSONL 不算",
              server.unparsable(base / "b2" / "reviews-2026-11-13.jsonl") and server.unparsable(dest / "x.jsonl")
              and server.unparsable(dest / "y.jsonl") and not server.unparsable(dest / "reviews-2026-11-13.jsonl"))

        # 坏的正好是今天的文件名：先改名留着，再做今天的；改了名的不算进备份
        prog, dest = base / "p3", base / "b3"
        prog.mkdir(); dest.mkdir()
        log = prog / "reviews.jsonl"
        log.write_bytes(b'{"a":1}\n{"a":2}\n')
        (dest / "reviews-2026-11-13.jsonl").write_bytes(b'{"a":1}\n')
        (dest / "reviews-2026-11-14.jsonl").write_bytes(b"\0" * 16)
        bk = server.Backup(prog, dest)
        bk.ensure("2026-11-14")
        kept = sorted(f.name for f in dest.iterdir())
        broken = [n for n in kept if n.startswith("reviews-2026-11-14.jsonl.坏了-")]
        check(f"备份：坏的正好是今天的文件名：改名成「原名.坏了-时分秒」留着，再做今天的；改了名的不算备份（{kept}）",
              len(broken) == 1 and (dest / broken[0]).read_bytes() == b"\0" * 16 and (dest / "reviews-2026-11-14.jsonl").read_bytes() == log.read_bytes()
              and [f.name for f in bk.snapshots()] == ["reviews-2026-11-13.jsonl", "reviews-2026-11-14.jsonl"] and "坏了" in (bk.status["error"] or ""))
        many = [f"reviews-2026-10-{i:02d}.jsonl" for i in range(1, 20)]
        for n in many:
            (dest / n).write_bytes(b'{"a":1}\n')
        bk2 = server.Backup(prog, dest)
        bk2.ensure("2026-11-15")
        check("备份：留 14 份时不算改了名的坏备份，它也不被删", len(bk2.snapshots()) == server.KEEP_BACKUPS and (dest / broken[0]).exists())

        # 两份都对不上：照旧不备份、照旧提示
        prog, dest = base / "p4", base / "b4"
        prog.mkdir(); dest.mkdir()
        (prog / "reviews.jsonl").write_bytes(b'{"x":1}\n')
        (dest / "reviews-2026-11-12.jsonl").write_bytes(b'{"a":1}\n')
        (dest / "reviews-2026-11-13.jsonl").write_bytes(b'{"a":1}\n{"a":2}\n')
        bk = server.Backup(prog, dest)
        bk.ensure("2026-11-14")
        check("备份：两份都对不上：照旧不做备份，照旧说记录和备份对不上",
              "对不上" in (bk.status["error"] or "") and not (dest / "reviews-2026-11-14.jsonl").exists() and len(list(dest.iterdir())) == 2)

        # ---- 临时失败：不设 day，隔一段再试 ----
        prog, dest = base / "p5", base / "b5"
        prog.mkdir()
        (prog / "reviews.jsonl").write_bytes(b'{"a":1}\n')
        dest.write_bytes(b"not a folder")   # 备份文件夹的位置被一个文件占着：建不了
        bk = server.Backup(prog, dest)
        bk.ensure("2026-11-14")
        first = bk.status["error"] or ""
        dest.unlink()
        bk.ensure("2026-11-14")   # 刚失败过：不马上再试
        soon = not dest.exists()
        bk.retry_at = 0           # 到了再试的时候
        bk.ensure("2026-11-14")
        check(f"备份：一次临时失败当天会再试：失败时说明、隔 {server.BACKUP_RETRY // 60} 分钟内不马上再试，到点再试就做成了（{first}）",
              first.startswith("进度备份失败") and soon and (dest / "reviews-2026-11-14.jsonl").read_bytes() == b'{"a":1}\n'
              and bk.status["error"] is None and bk.day == "2026-11-14")
    finally:
        tmp.cleanup()


def mirror_fsync_tests(check):
    """第 4 批补修第一条：网盘那份（Google Drive 桌面版挂出来的盘可能不支持 fsync）的 fsync 抛 OSError 时照样改名、不算失败；
    本机那份 fsync 抛错照旧算失败。一律用临时文件夹，fsync 在测试进程里换成会抛错的假函数，不碰真的 G 盘。"""
    import os
    tmp = tempfile.TemporaryDirectory()
    base = Path(tmp.name)
    real_fsync = os.fsync
    calls = []

    def mirror_fails(fd):   # 网盘那份在名叫「网盘备份」的后台线程里复制：只在那条线程里抛
        if threading.current_thread().name == "网盘备份":
            calls.append("mirror")
            raise OSError(22, "Invalid argument")
        calls.append("local")
        return real_fsync(fd)

    def always_fails(fd):
        calls.append("fail")
        raise OSError(22, "Invalid argument")
    try:
        prog, dest, drive = base / "p1", base / "b1", base / "drive1"
        prog.mkdir(); drive.mkdir()
        mirror = drive / "m"
        log = prog / "reviews.jsonl"
        log.write_bytes(b'{"a":1}\n{"a":2}\n')
        os.fsync = mirror_fails
        try:
            bk = server.Backup(prog, dest, mirror)
            bk.ensure("2026-11-14")
            done = bk.wait_mirror()   # 线程做完再把 fsync 换回来
        finally:
            os.fsync = real_fsync
        target = mirror / "reviews-2026-11-14.jsonl"
        check(f"网盘那份的 fsync 抛 OSError：照样改名成正式的那份，内容和本机备份一样，不算失败（mirrorError 是 {bk.status['mirrorError']!r}，fsync 调用 {calls}）",
              done and calls.count("mirror") == 1 and "local" in calls and target.is_file() and target.read_bytes() == log.read_bytes()
              and (dest / "reviews-2026-11-14.jsonl").read_bytes() == log.read_bytes() and bk.status["mirrorError"] is None
              and bk.status["mirrorLast"] == "2026-11-14" and bk.status["error"] is None and not list(mirror.glob("*.tmp")))
        calls.clear()
        os.fsync = always_fails
        try:
            try:
                server.mirror_copy(log, base / "direct.tmp")
                direct = None
            except OSError as e:
                direct = e
        finally:
            os.fsync = real_fsync
        check(f"mirror_copy 本身：fsync 抛错时不抛出，文件照样写全（{direct!r}）",
              direct is None and calls == ["fail"] and (base / "direct.tmp").read_bytes() == log.read_bytes())

        # 本机那份的 fsync 抛错：照旧算失败（不改名、当天隔一段再试），网盘那份也不放
        prog, dest, drive = base / "p2", base / "b2", base / "drive2"
        prog.mkdir(); drive.mkdir()
        mirror = drive / "m"
        (prog / "reviews.jsonl").write_bytes(b'{"a":1}\n')
        calls.clear()
        os.fsync = always_fails
        try:
            bk = server.Backup(prog, dest, mirror)
            bk.ensure("2026-11-14")
            bk.wait_mirror()
        finally:
            os.fsync = real_fsync
        err = bk.status["error"] or ""
        check(f"本机那份的 fsync 抛 OSError：照旧算失败，没有今天的备份，当天隔一段再试，网盘那份不放（{err}）",
              err.startswith("进度备份失败") and calls == ["fail"] and not (dest / "reviews-2026-11-14.jsonl").exists()
              and bk.day is None and bk.retry_at > 0 and not mirror.exists())
    finally:
        os.fsync = real_fsync
        tmp.cleanup()


def config_gone_tests(check):
    """第 4 批补修第二条：config.json 这个进程里读成功过、后来整个不见了（被删、被改名、编辑器先删后建）：
    和写坏了一样，接着用上一份、errors 里说一句，不悄悄换成默认设置。从没读成功过、文件又不在：照旧用默认的、不提示。"""
    tmp = tempfile.TemporaryDirectory()
    base = Path(tmp.name)
    cdir, prog = base / "content", base / "p"
    cdir.mkdir(); prog.mkdir()
    (cdir / "b.json").write_text('{"items": []}', encoding="utf-8")
    old = server.CONTENT, server.CONFIG
    try:
        server.CONTENT = cdir
        server.CONFIG = cfg = base / "gone" / "config.json"
        cfg.parent.mkdir()
        cfg.write_bytes(b'{"newPerDay": 44, "engine": {"weak": true}}')
        st1 = server.load_state(prog)
        cfg.unlink()
        st2 = server.load_state(prog)
        msg = [e for e in st2["errors"] if "config.json" in e]
        check(f"config.json 读成功过、后来整个不见了：接着用上一份（不是默认的），errors 里说「现在读不了（文件不在），先用 时分 读到的那一份」（{msg}）",
              st1["config"]["newPerDay"] == 44 and st2["config"]["newPerDay"] == 44 and st2["config"]["engine"] == {"weak": True}
              and len(msg) == 1 and re.fullmatch(r"config\.json 现在读不了（文件不在），先用 \d\d:\d\d 读到的那一份", msg[0]) is not None)
        cfg.write_bytes(b'{"newPerDay": 45}')
        st3 = server.load_state(prog)
        check("config.json 又放回来了：不再提示，用放回来的", st3["config"]["newPerDay"] == 45 and not any("config.json" in e for e in st3["errors"]))
        server.CONFIG = never = base / "never" / "config.json"   # 这个进程里从没读成功过的另一个位置
        st4 = server.load_state(prog)
        check("从没读成功过、文件又不在：照旧全用默认设置，不提示", not never.exists()
              and st4["config"]["newPerDay"] == server.DEFAULT_CONFIG["newPerDay"] and not any("config.json" in e for e in st4["errors"]))
    finally:
        server.CONTENT, server.CONFIG = old
        tmp.cleanup()


def clip_index_tests(check):
    """第 4 批第 5 条（B-server-7）：听力录音的登记表读不了、解析不了时，errors 里说一句（哪个文件、什么错），录音照旧当没有。"""
    real_dir = server.CLIP_DIR
    tmp = tempfile.TemporaryDirectory()
    try:
        base = Path(tmp.name)
        prog = base / "prog"
        prog.mkdir()
        cd = base / "items"
        cd.mkdir()
        (cd / "ls-01.mp3").write_bytes(b"ID3")
        good = json.dumps({"ls-01": {"file": "ls-01.mp3", "text": "こんにちは。"}}, ensure_ascii=False)
        server.CLIP_DIR = cd
        errs = lambda: [e for e in server.load_state(prog)["errors"] if "index.json" in e]

        (cd / "index.json").write_text(good, encoding="utf-8")
        st = server.load_state(prog)
        ok_case = st["clips"] == {"ls-01": {"file": "audio/items/ls-01.mp3", "text": "こんにちは。"}} and errs() == []
        (cd / "index.json").write_text("{坏的", encoding="utf-8")
        e_bad, c_bad = errs(), server.load_state(prog)["clips"]
        (cd / "index.json").write_bytes(b'{"ls-01": "\xff\xfe"}')
        e_utf = errs()
        (cd / "index.json").unlink()
        e_gone = errs()
        (cd / "index.json").write_text(good, encoding="utf-8")
        e_back = errs()
        check(f"录音登记表好的时候 errors 里没有它；坏了（JSON 写坏、不是 UTF-8、不见了）各说一句哪个文件、什么错，录音当没有；改好就不再说（{e_bad}｜{e_utf}｜{e_gone}）",
              ok_case and c_bad == {} and len(e_bad) == 1 and "app/audio/items/index.json" in e_bad[0] and "第 1 行" in e_bad[0]
              and len(e_utf) == 1 and "UTF-8" in e_utf[0] and len(e_gone) == 1 and "不在" in e_gone[0] and e_back == [])
    finally:
        server.CLIP_DIR = real_dir
        tmp.cleanup()


def folder_lock_tests(check):
    """第 4 批第 7 条（B-server-11）：同一个进度文件夹只许开一个服务（progress/server.lock，锁在句柄上，进程没了系统放掉）。"""
    import os
    tmp = tempfile.TemporaryDirectory()
    base = Path(tmp.name)
    a = None
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    try:
        data = base / "data"
        data.mkdir()
        a = Svc(data)
        bk = base / "b-backup"
        far = free_port()
        while far <= a.port <= far + 9:   # 开着的那个不在新起的这个会去问的十个端口里（在的话会找到它、退出码 0，见 folder_lock_scan_tests）
            far = free_port()
        r = subprocess.run([sys.executable, str(ROOT / "server.py"), "--port", str(far), "--data", str(data), "--no-open", "--backup", str(bk)],
                           capture_output=True, timeout=120, env=env)
        out = r.stdout.decode("utf-8", "replace")
        check(f"同一个进度文件夹、别的端口上再起一个（开着的那个不在它问的端口里）：不启动，退出码 3（{r.returncode}），"
              f"说「已经有一个服务开着，但没找到它在哪个端口」；它在拿锁之前什么都没做（没建备份文件夹、没开始服务）",
              r.returncode == 3 and "这个进度文件夹已经有一个服务开着，但没找到它在哪个端口" in out and "训练台地址" not in out
              and not bk.exists() and a.req("GET", "/api/whoami")[0] == 200)
        a.answer("lock-1")
        a.stop()
        t0 = time.time()
        a = Svc(data)   # 被杀以后马上再起
        took = time.time() - t0
        a.answer("lock-2")
        check(f"服务被杀以后马上在同一个文件夹上再起一个：起得来（{took:.1f} 秒），记录照常追加",
              [json.loads(x)["item"] for x in a.lines()] == ["lock-1", "lock-2"])
        other = base / "other"
        other.mkdir()
        b = Svc(other)
        ok_other = b.req("GET", "/api/whoami")[0] == 200
        b.stop()
        check("别的进度文件夹上同时开一个：照常起得来（锁只管同一个文件夹）", ok_other)
    finally:
        if a:
            a.stop()
        tmp.cleanup()


def free_pair():
    """两个挨着、现在都没人听的端口里的头一个 P（P 和 P+1 都空着），P 到 P+9 里没有 8765、8791 和主测试服务的端口。"""
    while True:
        p = free_port()
        if p + 9 > 65535 or any(p <= x <= p + 9 for x in (8765, 8791, PORT)):
            continue
        s = socket.socket()
        try:
            s.bind(("127.0.0.1", p + 1))
        except OSError:
            continue
        finally:
            s.close()
        return p


def folder_lock_scan_tests(check):
    """第 4 批补修第五条：同一个进度文件夹已经有服务开着、但不在这次起的端口上（比如 8765 当时被别的程序占着，它落在 8766），
    新起的这个拿不到 server.lock：挨个问 --port 起的十个端口的 /api/whoami，找到同一个进度文件夹的就说出来、打开那一页、退出码 0；
    找不到照旧退出码 3，说「已经有一个服务开着，但没找到它在哪个端口」。一律 --no-open，不起浏览器。"""
    import os
    tmp = tempfile.TemporaryDirectory()
    base = Path(tmp.name)
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    running, lock_fd = [], None

    def run_at(port, data, bk):
        t0 = time.time()
        r = subprocess.run([sys.executable, str(ROOT / "server.py"), "--port", str(port), "--data", str(data), "--no-open", "--backup", str(bk)],
                           capture_output=True, timeout=120, env=env)
        return r.returncode, r.stdout.decode("utf-8", "replace"), time.time() - t0
    try:
        data = base / "data"
        data.mkdir()
        p = free_pair()
        a = run_server(str(data), p + 1)   # 开着的那个在 P+1
        running.append(a)
        bk = base / "bk1"
        code, out, took = run_at(p, data, bk)
        check(f"同一个进度文件夹的服务开在 {p + 1}，新起的从 {p} 起：拿不到锁以后问到它，说「训练台已经开着」和它的地址，退出码 0（{code}，用了 {took:.1f} 秒）；"
              f"自己没开始服务、没建备份文件夹",
              f"127.0.0.1:{p + 1}/" in a["out"] and code == 0 and f"训练台已经开着  http://127.0.0.1:{p + 1}/" in out
              and "训练台地址" not in out and "不启动" not in out and "注意" not in out and not bk.exists())
        a["p"].kill(); a["p"].wait()
        running.remove(a)

        # server.lock 由测试进程自己拿着（不是服务，哪个端口上都问不到它）；旁边 P+1 上开着的是别的进度文件夹的服务，不能认它
        lock_fd = os.open(data / "server.lock", os.O_RDWR | os.O_CREAT)
        os.lseek(lock_fd, 0, os.SEEK_SET)
        msvcrt.locking(lock_fd, msvcrt.LK_NBLCK, 1)
        other = base / "other"
        other.mkdir()
        b = run_server(str(other), p + 1)
        running.append(b)
        bk2 = base / "bk2"
        code, out, took = run_at(p, data, bk2)
        check(f"拿不到锁、{p} 到 {p + 9} 上没有同一个进度文件夹的服务（{p + 1} 上是别的文件夹的）：不打开别人的那一页，退出码 3（{code}，用了 {took:.1f} 秒），"
              f"说「已经有一个服务开着，但没找到它在哪个端口」和问过哪些端口",
              f"127.0.0.1:{p + 1}/" in b["out"] and code == 3 and "这个进度文件夹已经有一个服务开着，但没找到它在哪个端口" in out
              and f"{p} 到 {p + 9}" in out and "训练台已经开着" not in out and "训练台地址" not in out and not bk2.exists())
    finally:
        if lock_fd is not None:
            os.lseek(lock_fd, 0, os.SEEK_SET)
            msvcrt.locking(lock_fd, msvcrt.LK_UNLCK, 1)
            os.close(lock_fd)
        for s in running:
            s["p"].kill(); s["p"].wait()
        tmp.cleanup()


def review_dedupe_tests(check):
    """第 4 批第 8 条（RC-record-1）第一部分：/api/review 同一条发两遍只写一行，第二遍照样回 200。
    「同一条」是「int(t)|题目」相同并且每个字段都一样（页面重发的就是存着的那一条）。键相同、内容不同的照写：
    页面自检在快进的时钟下会在同一毫秒里先答错、再答对同一题，只比键会把答对的那条吞掉。"""
    tmp = tempfile.TemporaryDirectory()
    a = None
    try:
        data = Path(tmp.name)
        a = Svc(data)
        rec = {"t": now_ms() - 5000 + 0.25, "d": time.strftime("%Y-%m-%d"), "item": "dup-01", "ok": True, "ans": "x", "ms": 900}
        c1, j1 = a.req("POST", "/api/review", rec)
        c2, j2 = a.req("POST", "/api/review", rec)
        items = [json.loads(x)["item"] for x in a.lines()]
        check(f"同一条作答发两遍（页面超时重发）：两遍都回 200（{j1}、{j2}），第二遍是 dup，文件里只有一行",
              c1 == 200 and c2 == 200 and j1 == {"ok": True} and j2 == {"ok": True, "dup": True} and items == ["dup-01"])
        same_ms = {**rec, "ok": False, "ans": "まちがい", "ms": 0}
        c3, j3 = a.req("POST", "/api/review", same_ms)   # 同一毫秒、同一题，对错和答案不一样：是另一条
        got = [json.loads(x) for x in a.lines()]
        check(f"同一毫秒、同一题，内容不一样（先答错再答对）：是两条，照常追加、不是 dup（{j3}）",
              c3 == 200 and j3 == {"ok": True} and len(got) == 2 and got[1]["ok"] is False and got[1]["ans"] == "まちがい")
        c4, _ = a.req("POST", "/api/review", {**rec, "t": rec["t"] + 1})
        c5, _ = a.req("POST", "/api/review", {**rec, "item": "dup-02"})
        check("时间差一毫秒、或者题目不同：是两条，照常追加", c4 == 200 and c5 == 200 and len(a.lines()) == 4)
        # 存进文件的和收到的正文不一样时（服务先整理：t、ms 取整，ans 截到 200 个字、半个字换成 U+FFFD，不合格的 plays 丢掉），
        # 页面原样重发的那一条照样认得是重发：比的是整理以后的样子
        raw_body = json.dumps({"t": now_ms() - 3000 + 0.75, "d": time.strftime("%Y-%m-%d"), "item": "dup-raw", "ok": False,
                               "ans": "\ud800" + "あ" * 250, "ms": 1234.5, "plays": -3}).encode("ascii")   # \ud800 写成转义，正文本身是合法的 UTF-8

        def post_raw(body):
            r = urllib.request.Request(a.base + "/api/review", data=body, method="POST", headers={"Content-Type": "application/json"})
            with urllib.request.urlopen(r, timeout=20) as resp:
                return resp.status, json.loads(resp.read())
        n0 = len(a.lines())
        r1, r2 = post_raw(raw_body), post_raw(raw_body)
        stored = json.loads(a.lines()[-1])
        check(f"收到的正文和存下来的不一样（t 带小数、ans 带半个字又超过 200 个字、ms 带小数、plays 不合格）：原样重发一遍照样是 dup，只写一行（{r1}、{r2}）",
              r1 == (200, {"ok": True}) and r2 == (200, {"ok": True, "dup": True}) and len(a.lines()) == n0 + 1
              and stored["item"] == "dup-raw" and stored["ans"] == "�" + "あ" * 199 and stored["ms"] == 1234 and "plays" not in stored)
        # 文件尾巴 64KB 以外的旧记录不比（只看尾巴，不每次读整份）
        old = {"t": now_ms() - 86400000, "d": time.strftime("%Y-%m-%d", time.localtime(time.time() - 86400)), "item": "old-01", "ok": True}
        pad_t0 = now_ms() - 80000000
        with (data / "reviews.jsonl").open("ab") as fh:
            fh.write(server.encode_line(old))
            for i in range(800):
                fh.write(server.encode_line({"t": pad_t0 + i, "d": old["d"], "item": f"pad-{i:03d}", "ok": True, "ans": "y" * 60}))
        size0 = (data / "reviews.jsonl").stat().st_size
        c6, _ = a.req("POST", "/api/review", {"t": pad_t0 + 799, "d": old["d"], "item": "pad-799", "ok": True, "ans": "y" * 60})
        tail_dup = (data / "reviews.jsonl").stat().st_size == size0
        c7, _ = a.req("POST", "/api/review", old)
        check(f"刚写进去的 pad-799 再发一遍：在尾巴里，不重复写；64KB 以前的 old-01 再发一遍不比、照常追加（文件 {size0} 字节）",
              size0 > 70000 and c6 == 200 and tail_dup and c7 == 200 and json.loads(a.lines()[-1])["item"] == "old-01")
        c_m, j_m = a.req("POST", "/api/merge", {"recs": [rec, {**rec, "item": "dup-03"}]})
        check("/api/merge 照旧：整份去重，重复的算 dup", c_m == 200 and j_m["added"] == 1 and j_m["dup"] == 1)
    finally:
        if a:
            a.stop()
        tmp.cleanup()


SLOW_MIRROR = '''# 测试用：网盘那份复制要睡 N 秒（网盘卡住）。新版换 server.mirror_copy；旧版没有它，就只把往网盘文件夹的 shutil.copyfile 换慢
import os, shutil, sys, time
sys.path.insert(0, {root!r})
import server
secs = float(os.environ.get("FAKE_MIRROR_SLEEP", {default!r}))
mirror = {mirror!r}
if hasattr(server, "mirror_copy"):
    real = server.mirror_copy
    def slow(a, b):
        time.sleep(secs)
        real(a, b)
    server.mirror_copy = slow
else:
    real = shutil.copyfile
    def slow(a, b, *k, **kw):
        if str(b).startswith(mirror):
            time.sleep(secs)
        return real(a, b, *k, **kw)
    server.shutil.copyfile = slow
sys.argv += ["--backup", {backup!r}, "--mirror", mirror]
sys.exit(server.main())
'''


def slow_mirror_tests(check):
    """第 4 批第 8 条（RC-record-1）第二部分：网盘那份在后台线程里复制。网盘卡住（复制要睡几秒，证据那一遍是 30 秒）时，
    存作答、读状态都不用等它；状态里写「网盘那份正在复制（已经 N 秒）」；复制完照样记下结果。"""
    import os
    # 默认睡 15 秒（补修第六条）：比 MIRROR_SLOW_FOR_TEST 的 12 秒多留 3 秒，「过了 10 秒页面顶上也说」那一条默认就跑；
    # 那一条在第 11 秒左右看，复制在第 15 秒左右才完，机器忙的时候也不会先复制完
    secs = float(os.environ.get("FAKE_MIRROR_SLEEP", SLOW_MIRROR_DEFAULT))
    tmp = tempfile.TemporaryDirectory()
    a = None
    try:
        base = Path(tmp.name)
        data, bk, mroot = base / "data", base / "bk", base / "drive"
        data.mkdir(); mroot.mkdir()
        mirror = mroot / "m"
        (data / "reviews.jsonl").write_bytes(server.encode_line({"t": now_ms() - 86400000, "d": time.strftime("%Y-%m-%d", time.localtime(time.time() - 86400)),
                                                                 "item": "before", "ok": True}))
        wrapper = base / "slow_mirror.py"
        wrapper.write_text(SLOW_MIRROR.format(root=str(ROOT), mirror=str(mirror), backup=str(bk), default=SLOW_MIRROR_DEFAULT), encoding="utf-8")
        t0 = time.time()
        a = Svc(data, script=wrapper)
        up = time.time() - t0
        took, codes = [], []
        for i in range(5):
            t1 = time.time()
            codes.append(a.req("POST", "/api/review", {"t": now_ms(), "d": time.strftime("%Y-%m-%d"), "item": f"slow-{i}", "ok": True}, timeout=60)[0])
            took.append(time.time() - t1)
        t1 = time.time()
        st = a.state()
        took_state = time.time() - t1
        busy = st["backup"].get("mirrorBusy")
        check(f"网盘卡住（复制要睡 {secs:.0f} 秒）：服务 {up:.1f} 秒就起来了；存 5 条作答最慢 {max(took):.2f} 秒、读状态 {took_state:.2f} 秒，都不等网盘；"
              f"状态里写「{busy}」，本机备份已经做好",
              up < min(secs, 10) and all(c == 200 for c in codes) and max(took) < 2 and took_state < 2 and busy and busy.startswith("网盘那份正在复制（已经")
              and len(list(bk.glob("reviews-*.jsonl"))) == 1 and st["backup"]["error"] is None)
        if secs >= MIRROR_SLOW_FOR_TEST:
            wait_until(lambda: (time.time() - t0) > server.MIRROR_SLOW + 1, server.MIRROR_SLOW + 5)
            errs = a.state()["errors"]
            check(f"复制过了 {server.MIRROR_SLOW} 秒还没完：页面顶上（errors）也说一句（{[e for e in errs if '网盘' in e]}）",
                  any(e.startswith("网盘那份正在复制（已经") and "网盘可能卡住了" in e for e in errs))
        done = wait_until(lambda: not a.state()["backup"].get("mirrorBusy"), secs + 15)
        st2 = a.state()
        cloud = sorted(mirror.glob("reviews-*.jsonl"))
        check("复制完：网盘里有那一份（内容是启动时做好的本机备份），mirrorLast 记下，没有出错，后来存的 5 条都在记录里",
              done and len(cloud) == 1 and cloud[0].read_bytes() == sorted(bk.glob("reviews-*.jsonl"))[0].read_bytes()
              and st2["backup"]["mirrorLast"] == st2["backup"]["last"] and st2["backup"]["mirrorError"] is None and len(a.lines()) == 6)
    finally:
        if a:
            a.stop()
        tmp.cleanup()


MIRROR_SLOW_FOR_TEST = 12   # 网盘那份睡这么久以上，才查「过了 10 秒页面顶上也说」
SLOW_MIRROR_DEFAULT = "15"  # 不设 FAKE_MIRROR_SLEEP 时网盘那份睡几秒（补修第六条起默认就跑上面那一条）


def publish_b4_tests(check):
    """第 4 批第 9、10 条（C1-sync-4、C1-sync-5）：清单按后端存的样子量，超过上限一个请求都不发；
    只读最新那一行发布记录；上传的等待时间跟着文件大小走；出错写明哪一步、等了多久。都在本进程里对着本机假后端。"""
    import os
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from fake_supabase import FakeSupabase
    EMAIL, PASSWORD = "publish.b4@example.com", "fake-PASS-publish-b4-1"
    fake = FakeSupabase()
    fake.add_user(EMAIL, PASSWORD)
    tmp = tempfile.TemporaryDirectory()
    sy = None
    try:
        base = Path(tmp.name)
        prog = base / "prog"
        prog.mkdir()
        (prog / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
        sy = server.Sync(prog)
        sy.login(EMAIL, PASSWORD)

        # ---- 第 9 条：清单大小 ----
        tiny = {"ア/い.txt": {"sha256": "ab" * 32, "size": 3}, "x\n.js": {"sha256": "cd" * 32, "size": 12}}
        by_hand = ('{"files": {"ア/い.txt": {"sha256": "' + "ab" * 32 + '", "size": 3}, "x\\n.js": {"sha256": "' + "cd" * 32 + '", "size": 12}}}').encode("utf-8")
        check(f"清单的大小照后端存的样子量（jsonb 转成文字：逗号、冒号后面一个空格，中日文按 UTF-8 不转义）：{server.manifest_bytes(tiny)} 字节和手写的一样",
              server.manifest_bytes(tiny) == len(by_hand) and server.CONTENT_MANIFEST_MAX == 262144)
        big = base / "big"
        big.mkdir()
        (big / "index.html").write_text("<!doctype html><title>x</title>", encoding="utf-8")
        (big / "seed-log.json").write_text("[]", encoding="utf-8")
        for i in range(1100):
            (big / f"{'长' * 60}-{i:04d}.txt").write_text(str(i), encoding="utf-8")
        n = server.manifest_bytes(server.content_manifest(big)[0])
        reqs = fake.count()
        jb = sy.publish(big, 1)
        check(f"清单超过上限（{n} 字节）：不发，说「清单 N 字节，超过后端的上限 262144」，后端一个请求都没收到，桶里一个文件都没多",
              not jb["ok"] and f"清单 {n} 字节，超过后端的上限 262144" in jb["error"] and n > 262144 and fake.count() == reqs and not fake.uploads)

        # ---- 第 10 条：只读最新一行；传文件的等待跟着大小走 ----
        site = base / "site"
        site.mkdir()
        (site / "index.html").write_text("<!doctype html><title>a</title>", encoding="utf-8")
        (site / "seed-log.json").write_text("[]", encoding="utf-8")
        (site / "a.txt").write_text("one", encoding="utf-8")
        j1 = sy.publish(site, 1)
        (site / "b.txt").write_text("two", encoding="utf-8")
        j2 = sy.publish(site, 1)
        (site / "b.txt").unlink()   # 第 3 版回到只有 a：a 在第 1 版里有，第 2 版清单里也有
        (site / "c.txt").write_text("three", encoding="utf-8")
        before = len(fake.requests)
        j3 = sy.publish(site, 1)
        reads = [p for m, p in fake.requests[before:] if m == "GET" and p.startswith("/rest/v1/content_releases")]
        check(f"读发布记录只读最新那一行（{reads}）；最新那一版里有的不再传，只传新的那个",
              j1["ok"] and j2["ok"] and j3["ok"] and len(reads) == 1 and "order=seq.desc" in reads[0] and "limit=1" in reads[0]
              and j3["uploaded"] == 1 and j3["release"]["seq"] == 3)
        (site / "b.txt").write_text("two", encoding="utf-8")   # 第 2 版传过、最新一版（第 3 版）清单里没有：照传，后端回 409 Duplicate 认作已经有了
        n_up = len(fake.uploads)
        j4 = sy.publish(site, 1)
        check("最新一版里没有、更早的版本传过的文件：照传，后端回 409 认作已经有了（had），不算出错，插第 4 版",
              j4["ok"] and j4["had"] >= 1 and len(fake.uploads) == n_up and j4["release"]["seq"] == 4)
        check(f"传文件最多等多久跟着大小走：空文件 {server.upload_wait(0):g} 秒、256KB {server.upload_wait(256 * 1024):g} 秒、"
              f"1MB {server.upload_wait(1 << 20):g} 秒、10MB {server.upload_wait(10 << 20):g} 秒",
              server.upload_wait(0) == 6 and server.upload_wait(256 * 1024) == 7 and server.upload_wait(1 << 20) == 10 and server.upload_wait(10 << 20) == 46)

        real_open = server.Sync.open_url
        slow_for = {}

        def slow_open(opener, req, wait=server.SYNC_WAIT):
            s = slow_for.get("s") if "/storage/" in req.full_url else None
            if s:
                time.sleep(s)
            return real_open(opener, req, wait)
        sy.open_url = slow_open
        (site / "d.bin").write_bytes(os.urandom(1 << 20))   # 1MB：最多等 10 秒
        slow_for["s"] = 7.5
        t0 = time.time()
        j5 = sy.publish(site, 1)
        took5 = time.time() - t0
        check(f"传 1MB 的文件、后端 7.5 秒才回：等得起（最多等 {server.upload_wait(1 << 20):g} 秒），发布成功（用了 {took5:.1f} 秒；原来一律等 5 秒就算连不上）",
              j5["ok"] and j5["uploaded"] == 1, )
        (site / "e.txt").write_text("five", encoding="utf-8")   # 很小：最多等 6 秒
        slow_for["s"] = 9
        j6 = sy.publish(site, 1)
        check(f"传很小的文件、后端 9 秒还没回：不等了，出错写明哪一步、等了多久（{j6['error']}）",
              not j6["ok"] and "传文件 e.txt" in j6["error"] and "这一步最多等 7 秒" in j6["error"] and re.search(r"等了 [67]\.\d 秒", j6["error"]) is not None)
        wait_until(lambda: sy.inflight is None or not sy.inflight["t"].is_alive(), 15)
        sy.open_url = real_open
        fake.mode, fake.slow = "slow", 7.5
        j7 = sy.publish(site, 1)
        fake.mode = "ok"
        check(f"读发布记录那一步后端一直不回：出错写明是读发布记录、等了多久（{j7['error']}）",
              not j7["ok"] and j7["error"].startswith("读发布记录没做成（这一步最多等 6 秒，等了 ")
              and ("等了 5 秒没有回应" in j7["error"] or "等了 6 秒还没有回应" in j7["error"]))
        wait_until(lambda: sy.inflight is None or not sy.inflight["t"].is_alive(), 15)
    finally:
        if sy is not None and sy.lockfh is not None:
            os.close(sy.lockfh)
        fake.stop()
        tmp.cleanup()


def file_rt_tests(check):
    """第 4 批第 11 条（C1-sync-7）：续期换来的新令牌第一次存不进、下一轮补存成功、这一轮续期又存不进：
    再下一轮还要能用内存里最新的那个续期，不要求重新登录。本进程里对着本机假后端，旧令牌一用过就作废（不给宽限）。"""
    import os
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from fake_supabase import FakeSupabase
    EMAIL, PASSWORD = "file.rt@example.com", "fake-PASS-file-rt-1"
    fake = FakeSupabase()
    uid = fake.add_user(EMAIL, PASSWORD)
    tmp = tempfile.TemporaryDirectory()
    sy = None
    try:
        prog = Path(tmp.name)
        (prog / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
        sy = server.Sync(prog)
        err = sy.login(EMAIL, PASSWORD)
        fake.reuse, fake.parent_ok = 0, False   # 用过的续期令牌马上作废、也不认「当前令牌的上一个」：存错了哪个令牌马上看得出
        real_save, real_take = sy.save, sy.take_session
        plan, seen, inside = [], [], {"take": False}

        def take(cfg, raw):
            inside["take"] = True
            try:
                return real_take(cfg, raw)
            finally:
                inside["take"] = False

        def save(cfg):
            # sync.json 被别的程序占着一阵：续期以后那一次写不进，这一轮后面（存游标）也都写不进；下一轮开头又写得进了
            if inside["take"] and plan:
                ok = plan.pop(0)
                seen.append(ok)
                if not ok:
                    inside["busy"] = True
            if inside.get("busy"):
                sy.save_err = "测试：sync.json 这一阵写不进"
                return False
            return real_save(cfg)
        sy.take_session, sy.save = take, save
        rts = lambda: json.loads((prog / "sync.json").read_text(encoding="utf-8")).get("refresh")

        def round_(item):
            with (prog / "reviews.jsonl").open("ab") as fh:
                fh.write(server.encode_line({"t": now_ms(), "d": time.strftime("%Y-%m-%d"), "item": item, "ok": True}))
            fake.expire_access()   # 这一轮一定要续期
            inside["busy"] = False
            with sy.lock:
                sy.run(True)
            return sy.status()

        plan[:] = [False]
        s1, rt_a = round_("rt-1"), rts()       # 续期 rt0 → rt1，存不进：文件里还是 rt0
        plan[:] = [False]
        s2, rt_b = round_("rt-2"), rts()       # 开头把 rt1 补存进文件；这一轮续期 rt1 → rt2，又存不进
        plan[:] = [True]
        s3, rt_c = round_("rt-3"), rts()       # 要用 rt2 续期（rt1 已经作废）
        pushed = sorted(r["rec"]["item"] for r in fake.visible("sync_reviews", uid))
        check(f"续期的新令牌：第一次存不进、下一轮补存成功、这一轮续期又存不进：再下一轮照样续期，不要求重新登录，三轮的记录都推上去了"
              f"（三轮的出错：{s1['error']}｜{s2['error']}｜{s3['error']}；要不要登录：{s3['needLogin']}）",
              err is None and seen == [False, False, True] and rt_a != rt_b and rt_c not in (rt_a, rt_b)
              and not s3["needLogin"] and s3["login"] and s3["error"] is None and pushed == ["rt-1", "rt-2", "rt-3"])
    finally:
        if sy is not None and sy.lockfh is not None:
            os.close(sy.lockfh)
        fake.stop()
        tmp.cleanup()


def deep_pull_tests(check):
    """第 4 批第 12 条（C1-sync-8）：后端有一行 rec 嵌套六千层（这台机器的 json.loads 五千层就抛 RecursionError，一千一百层还解得开）。
    拉的时候先查深度：那一行跳过、算「校验不收」，这张表照旧往下拉别的行，游标走过它，下一轮不再卡在它上面。
    假后端的 json.dumps 也编不出这么深的东西：那一行存一个记号，回应时把记号换成六千层的原文。服务在子进程里跑。"""
    from datetime import datetime as _dt, timedelta as _td, timezone as _tz
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from fake_supabase import FakeSupabase
    EMAIL, PASSWORD = "deep.pull@example.com", "fake-PASS-deep-pull-1"
    fake = FakeSupabase()
    uid = fake.add_user(EMAIL, PASSWORD)
    tmp = tempfile.TemporaryDirectory()
    s = None
    H = fake.httpd.RequestHandlerClass   # 只是这个假后端自己的子类，改它不影响别的测试
    real_reply = H.reply
    MARK = "@@deep-nest@@"
    DEEP = ('{"a":' * 6000 + "{}" + "}" * 6000).encode("utf-8")

    def reply(self, code, obj=None, extra=None):
        body = None if obj is None else json.dumps(obj, ensure_ascii=False).encode("utf-8")
        if body is None or MARK.encode() not in body:
            return real_reply(self, code, obj, extra)
        body = body.replace(json.dumps(MARK).encode(), DEEP)
        self.drain(code)
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
    H.reply = reply
    try:
        d = Path(tmp.name)
        (d / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
        s = Svc(d)
        s.login(EMAIL, PASSWORD)
        today = time.strftime("%Y-%m-%d")
        rec = lambda item, dt: {"t": now_ms() - dt, "d": today, "item": item, "ok": True, "ans": "phone", "ms": 800}
        deep = rec("deep", 3000)
        deep["x"] = MARK
        past = _dt.now(_tz.utc) - _td(minutes=10)   # 早就到了的行：游标能走过它们
        fake.insert("sync_reviews", uid, [rec("dp-1", 4000), deep, rec("dp-2", 2000)], arrived=past)
        st1 = s.now()
        items1 = [json.loads(x)["item"] for x in s.lines()]
        cur1 = (json.loads((d / "sync.json").read_text(encoding="utf-8")).get("cursor") or {}).get("reviews", {}).get("pull")
        fake.insert("sync_reviews", uid, [rec("dp-3", 1000)], arrived=past)
        st2 = s.now()
        items2 = [json.loads(x)["item"] for x in s.lines()]
        check(f"后端有一行嵌套六千层：这一轮不出错（{st1['error']}），那一行算校验不收（badPull {st1['badPull']}），前后两行都拉下来，"
              f"游标走过它（{cur1}）；下一轮新来的照常拉（{st2['error']}，{items2}）",
              st1["error"] is None and st1["badPull"] == 1 and sorted(items1) == ["dp-1", "dp-2"] and cur1 == 3
              and st2["error"] is None and st2["badPull"] == 0 and sorted(items2) == ["dp-1", "dp-2", "dp-3"])
    finally:
        H.reply = real_reply
        if s:
            s.stop()
        fake.stop()
        tmp.cleanup()


def nits_b4_tests(check):
    """第 4 批第 14 条的几个小毛病：B-server-12（GET /api/* 不答 cross-site）、B-server-13（浏览器中途断开不印调用栈）、
    C1-sync-9（要遮的密钥只留现在的和最近几个）、C1-sync-11（sync.lock 打不开和别的服务拿着分开说）。B-server-15 在 hardening 里。"""
    import contextlib
    import io
    import os
    import socket as _socket
    import struct
    from http.server import BaseHTTPRequestHandler
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from fake_supabase import FakeSupabase

    # ---- B-server-12 ----
    with tempfile.TemporaryDirectory() as td:
        s = Svc(td)
        try:
            def get(path, site):
                h = {} if site is None else {"Sec-Fetch-Site": site}
                try:
                    with urllib.request.urlopen(urllib.request.Request(s.base + path, headers=h), timeout=20) as r:
                        return r.status
                except urllib.error.HTTPError as e:
                    return e.code
            got = {site: get("/api/state", site) for site in (None, "same-origin", "none", "same-site", "cross-site", "Cross-Site")}
            got_static = get("/", "cross-site")
            got_sync = get("/api/sync", "cross-site")
            check(f"GET /api/* 带 Sec-Fetch-Site: cross-site（还有另一个端口的本机网页 same-site）回 403；没有这个头、same-origin、none 照旧 200；"
                  f"不是 /api/ 的照旧（{got}，/ 是 {got_static}，/api/sync 是 {got_sync}）",
                  got == {None: 200, "same-origin": 200, "none": 200, "same-site": 403, "cross-site": 403, "Cross-Site": 403}
                  and got_static == 200 and got_sync == 403)
            post_ok = s.req("POST", "/api/review", {"t": now_ms(), "d": time.strftime("%Y-%m-%d"), "item": "after-403", "ok": True})[0]
            check("GET 回 403 以后，页面自己存作答照常", post_ok == 200)

            # ---- B-server-13：真的中途断开（发完请求马上掐断连接，不读回应） ----
            for _ in range(40):
                c = _socket.create_connection(("127.0.0.1", s.port), timeout=5)
                c.setsockopt(_socket.SOL_SOCKET, _socket.SO_LINGER, struct.pack("ii", 1, 0))   # 关的时候发 RST，不是正常的 FIN
                c.sendall(f"GET /app.js HTTP/1.1\r\nHost: 127.0.0.1:{s.port}\r\n\r\n".encode())
                c.close()
            time.sleep(1.0)
            alive = get("/api/sync", None)
        finally:
            out = s.stop()
    check(f"浏览器中途断开 40 次：黑窗口里没有「Exception occurred」和调用栈，服务照常答（{alive}）",
          "Traceback" not in out and "Exception occurred" not in out and alive == 200)

    srv = server.Server(("127.0.0.1", 0), BaseHTTPRequestHandler, bind_and_activate=False)
    printed = {}
    try:
        for exc in (ConnectionAbortedError, ConnectionResetError, BrokenPipeError, ValueError, OSError):
            buf = io.StringIO()
            try:
                raise exc("测试")
            except Exception:
                with contextlib.redirect_stderr(buf):
                    srv.handle_error(None, ("127.0.0.1", 1))
            printed[exc.__name__] = "Traceback" in buf.getvalue()
    finally:
        srv.server_close()
    check(f"连接被掐断的三种错不印，别的错照旧印整段调用栈（{printed}）",
          printed == {"ConnectionAbortedError": False, "ConnectionResetError": False, "BrokenPipeError": False, "ValueError": True, "OSError": True})

    # ---- C1-sync-9 ----
    EMAIL, PASSWORD = "secrets.keep@example.com", "fake-PASS-secrets-1"
    fake = FakeSupabase()
    uid = fake.add_user(EMAIL, PASSWORD)
    tmp = tempfile.TemporaryDirectory()
    sy = None
    try:
        prog = Path(tmp.name)
        (prog / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
        sy = server.Sync(prog)
        sy.say = lambda msg: None
        err = sy.login(EMAIL, PASSWORD)
        first_rt = sy.pinned.get("refresh")
        sizes = []
        for i in range(12):
            fake.expire_access()
            with sy.lock:
                sy.run(True)
            sizes.append(len(sy.secrets))
        cfg_now = json.loads((prog / "sync.json").read_text(encoding="utf-8"))
        cur = {fake.key, cfg_now.get("refresh"), sy.access}
        check(f"续期十二次以后，要遮的只有现在的公开密钥、续期令牌、访问令牌和最近 {server.SECRETS_KEEP} 个（每轮的个数：{sizes}），"
              f"口令登录完就不在里面了，最早的续期令牌已经不在",
              err is None and max(sizes) <= 3 + server.SECRETS_KEEP and cur <= sy.secrets and PASSWORD not in sy.secrets
              and first_rt not in sy.secrets and sy.status()["error"] is None)
        sy.pinned["refresh"] = "rt-pinned-current-0001"
        sy.remember(*[f"old-token-{i:04d}" for i in range(20)])
        msg = sy.scrub("rt-pinned-current-0001 old-token-0019 old-token-0000")
        check(f"现在用着的续期令牌不会被最近见过的挤掉；最近的照样遮（{msg}）",
              "rt-pinned-current-0001" in sy.secrets and msg.startswith("… … ") and "old-token-0000" in msg)

        # ---- C1-sync-11：sync.lock 是个文件夹（打不开），不是被别的服务拿着 ----
        with tempfile.TemporaryDirectory() as t2:
            p2 = Path(t2)
            (p2 / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
            (p2 / "sync.lock").mkdir()
            sy2 = server.Sync(p2)
            sy2.say = lambda msg: None
            why_open = sy2.login(EMAIL, PASSWORD)
            check(f"打不开 sync.lock（这里它是个文件夹）：说「打不开 sync.lock」，不说「另一个服务正在同步」（{why_open}）",
                  why_open is not None and "打不开进度文件夹里的 sync.lock" in why_open and "另一个服务" not in why_open)
        with tempfile.TemporaryDirectory() as t3:
            p3 = Path(t3)
            (p3 / "sync.json").write_text(json.dumps({"url": fake.url, "key": fake.key}), encoding="utf-8")
            holder = server.Sync(p3)
            took = holder.own()
            sy3 = server.Sync(p3)
            sy3.say = lambda msg: None
            why_busy = sy3.login(EMAIL, PASSWORD)
            if holder.lockfh is not None:
                os.close(holder.lockfh)
            check(f"别的服务拿着 sync.lock：照旧说「另一个服务正在同步这个文件夹」（{why_busy}）",
                  took and why_busy is not None and "另一个服务正在同步这个文件夹" in why_busy)
    finally:
        if sy is not None and sy.lockfh is not None:
            os.close(sy.lockfh)
        fake.stop()
        tmp.cleanup()


def make_web_private_tests(check):
    """第 4 批第 14 条 C1-sync-10：content/ 里文件名带 private 的题库，make_web 停下报错，不并进去。
    在临时文件夹里搭一份最小的项目（make_web.mjs 照项目根目录找文件），不往工作树的 content/ 里放东西。"""
    with tempfile.TemporaryDirectory() as td:
        r = Path(td) / "proj"
        for rel in ("android/make_web.mjs", "android/web/android.js", "app/index.html", "app/app.js", "app/style.css", "app/core.js", "config.json",
                    "content/class-grammar.json"):
            (r / rel).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / rel, r / rel)
        shutil.copyfile(ROOT / "content/class-grammar.json", r / "content/private-test.json")
        p = subprocess.run(["node", str(r / "android/make_web.mjs"), "--out", str(Path(td) / "out")], capture_output=True, timeout=120)
        err = p.stderr.decode("utf-8", "replace")
        check(f"make_web：content/ 里有 private-test.json：停下报错，退出码不是 0，什么都没写（{err.strip()[:120]}，退出码 {p.returncode}）",
              p.returncode != 0 and "只限私人使用" in err and "private-test.json" in err and "at " not in err and not (Path(td) / "out").exists())


def plan_of(root, state, use_full=False):
    """用页面同一套核心函数算今天的课表：Core.tidyLog 整理记录，按「给今天挑题的那一份」（或全部）排 buildPlan。"""
    sf = root / f"state-{time.time_ns()}.json"
    sf.write_text(json.dumps(state, ensure_ascii=False), encoding="utf-8")
    script = root / "plan_of.cjs"
    script.write_text("""
const Core = require(process.argv[2]);
const s = JSON.parse(require('fs').readFileSync(process.argv[3], 'utf8'));
const today = Core.localDay(new Date());
const tidy = Core.tidyLog(s.log, {today});
const items = Core.mergePacks(s.packs).items;
const log = process.argv[4] === 'full' ? tidy.log : Core.pickLog(tidy, today);
const plan = Core.buildPlan(items, log, today, s.config, 0);
const ids = plan.phases.map(p => p.key + ':' + p.items.map(i => i.id).join(','));
const fresh = plan.phases.filter(p => p.key !== 'review').flatMap(p => p.items.map(i => i.id)).filter(id => !s.log.some(r => r.item === id));
console.log(JSON.stringify({ids, late: tidy.late, new: fresh}));
""", encoding="utf-8")
    out = subprocess.run(["node", str(script), str(ROOT / "app" / "core.js"), str(sf), "full" if use_full else "pick"], capture_output=True)
    if out.returncode:
        raise RuntimeError(out.stderr.decode("utf-8", "replace"))
    return json.loads(out.stdout)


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
            # 三条的时间各差 1 毫秒：第 4 批第 8 条起「时间|题目」相同、内容也一样的当成同一条重发，只写一行。
            # 后两条的 plays、slow 不对会被丢掉，丢完两条一模一样，时间不错开就只剩一行
            codes = [post("/api/review", {**listen, "plays": 3, "slow": 1})[0],
                     post("/api/review", {**listen, "t": listen["t"] + 1, "plays": "三次", "slow": -1})[0],
                     post("/api/review", {**listen, "t": listen["t"] + 2, "plays": True, "slow": 2.5})[0]]
            recs = [json.loads(x) for x in (Path(tmp) / "reviews.jsonl").read_text(encoding="utf-8").splitlines()]
            check("听力的播放次数和慢速次数会记下", codes[0] == 200 and recs[2].get("plays") == 3 and recs[2].get("slow") == 1)
            check("加练的标记 drill 也收", server.clean_review({**listen, "drill": 1}).get("drill") == 1 and "drill" not in server.clean_review({**listen, "drill": "是"}))
            check("摸底的标记 place 也收，类型不对只丢掉它", server.clean_review({**listen, "place": 1}).get("place") == 1
                  and "place" not in server.clean_review({**listen, "place": "是"}) and "place" not in server.clean_review({**listen, "place": True})
                  and server.clean_review({**listen, "place": "是"})["item"] == "lw-01")
            dk_rec = {**good, "t": good["t"] + 5000, "item": "te-03", "ok": False, "ans": "不知道", "dk": 1}
            dk_code = post("/api/review", dk_rec)[0]
            check("不知道的标记 dk 存得下、读得回，类型或范围不对只丢掉它", dk_code == 200
                  and server.clean_review({**listen, "dk": 1}).get("dk") == 1
                  and "dk" not in server.clean_review({**listen, "dk": "是"}) and "dk" not in server.clean_review({**listen, "dk": True})
                  and "dk" not in server.clean_review({**listen, "dk": -1}) and "dk" not in server.clean_review({**listen, "dk": 1.5})
                  and server.clean_review({**listen, "dk": "是"})["item"] == "lw-01")
            check("「差一点」的标记 near 也收，类型或范围不对只丢掉它（CYR-81）", server.clean_review({**listen, "near": 1}).get("near") == 1
                  and "near" not in server.clean_review({**listen, "near": "是"}) and "near" not in server.clean_review({**listen, "near": True})
                  and "near" not in server.clean_review({**listen, "near": -1}) and "near" not in server.clean_review({**listen, "near": 1.5})
                  and server.clean_review({**listen, "near": "是"})["item"] == "lw-01" and "near" not in server.clean_review(listen))
            check("次数不对只丢掉这两个字段，整条记录照收", codes[1:] == [200, 200] and len(recs) == 5
                  and all("plays" not in r and "slow" not in r for r in recs[3:]) and "plays" not in recs[0])

            (Path(tmp) / "reviews.jsonl").open("a", encoding="utf-8").write("这一行坏了\n")
            st = json.loads(get("/api/state")[1])
            check("坏掉的行会跳过并提示，好的行照常读出", len(st["log"]) == 6 and len(st["errors"]) == 1 and st["log"][1]["ok"] is False
                  and st["log"][5].get("dk") == 1 and st["log"][5].get("ans") == "不知道")
        finally:
            p.kill(); p.wait()

        p = start(tmp)
        try:
            st = json.loads(get("/api/state")[1])
            check("重启后记录还在", len(st["log"]) == 6 and st["log"][0]["item"] == "te-01" and st["log"][2]["plays"] == 3 and st["log"][5].get("dk") == 1)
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
            check("状态里报出服务认得哪些可选字段（页面靠它判断服务是不是新的）", set(st.get("accepts") or []) >= {"plays", "slow", "drill", "place", "dk", "near"})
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
        bk.wait_mirror()   # 第 4 批第 8 条起网盘那份在后台线程里放；这一段每次 ensure 以后都等它放完再看
        st = bk.status
        check("网盘没连上：本机照常备份，网盘那份报告出来，不新建上层文件夹",
              (dest / "reviews-2026-11-13.jsonl").exists() and st["error"] is None and bool(st["mirrorError"]) and st["mirrorLast"] is None and not drive.exists())
        drive.mkdir()
        bk.ensure("2026-11-13")
        bk.wait_mirror()
        check("刚试过不会马上再试", not mirror.exists() and bool(bk.status["mirrorError"]))
        server.MIRROR_RETRY = 0
        bk.ensure("2026-11-13")
        bk.wait_mirror()
        check("网盘连上后同一天内自动补上，提示消失", (mirror / "reviews-2026-11-13.jsonl").read_bytes() == b'{"a":1}\n'
              and bk.status["mirrorError"] is None and bk.status["mirrorLast"] == "2026-11-13" and not list(mirror.glob("*.tmp")))
        with log.open("ab") as fh:
            fh.write(b'{"a":2}\n')
        bk.ensure("2026-11-14")
        bk.wait_mirror()
        check("第二天两边都有新的一份", (mirror / "reviews-2026-11-14.jsonl").read_bytes() == (dest / "reviews-2026-11-14.jsonl").read_bytes() == b'{"a":1}\n{"a":2}\n'
              and (mirror / "reviews-2026-11-13.jsonl").read_bytes() == b'{"a":1}\n')
        again = server.Backup(prog, dest, mirror)   # 相当于同一天重启服务
        with log.open("ab") as fh:
            fh.write(b'{"a":3}\n')
        again.ensure("2026-11-14")
        again.wait_mirror()
        check("同一天重启：两边当天的那份都换成更长的", (mirror / "reviews-2026-11-14.jsonl").read_bytes() == log.read_bytes() == (dest / "reviews-2026-11-14.jsonl").read_bytes())
        (mirror / "reviews-2026-11-15.jsonl").write_bytes(log.read_bytes() + b'{"a":99}\n')
        bk.ensure("2026-11-15")
        bk.wait_mirror()
        check("网盘上同名的那份更长：不覆盖并报告", bool(bk.status["mirrorError"]) and (mirror / "reviews-2026-11-15.jsonl").read_bytes().endswith(b'{"a":99}\n') and bk.status["error"] is None)
        (mirror / "reviews-2026-11-15.jsonl").unlink()
        for i in range(1, 21):
            (mirror / f"reviews-2026-10-{i:02d}.jsonl").write_bytes(b"")
        (mirror / "别的文件.txt").write_text("x", encoding="utf-8")
        bk.ensure("2026-11-16")
        bk.wait_mirror()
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
        settled = lambda st: not st["backup"]["mirrorBusy"] and (st["backup"]["mirrorLast"] or st["backup"]["mirrorError"])
        try:
            wait_until(lambda: settled(json.loads(get("/api/state")[1])), 10)   # 网盘那份在后台放（第 4 批第 8 条），等它放完
            st = json.loads(get("/api/state")[1])
            local, cloud = sorted(Path(bdir).glob("reviews-*.jsonl")), sorted(mdir.glob("reviews-*.jsonl"))
            check("带网盘位置启动：两边各有一份，内容和进度记录一样", len(local) == 1 and len(cloud) == 1 and cloud[0].name == local[0].name
                  and cloud[0].read_bytes() == (Path(tmp) / "reviews.jsonl").read_bytes() and st["backup"]["mirrorError"] is None and st["backup"]["mirrorLast"] == st["backup"]["last"])
        finally:
            p.kill(); p.wait()
        p = start(tmp, bdir, str(Path(mroot) / "没有这个盘" / "m"))
        try:
            wait_until(lambda: settled(json.loads(get("/api/state")[1])), 10)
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

    static_tests(check)
    real_progress_tests(check)
    real_record_tests(check)
    hardening(check)
    phone_merge(check)
    sync_tests(check)
    sync_stuck_tests(check)
    sync_r6_tests(check)
    identity_tests(check)
    publish_gate_tests(check)
    build_tests(check)
    publish_tests(check)
    frame_tests(check)
    future_read_tests(check)
    backup_b4_tests(check)
    mirror_fsync_tests(check)
    config_gone_tests(check)
    clip_index_tests(check)
    folder_lock_tests(check)
    folder_lock_scan_tests(check)
    review_dedupe_tests(check)
    slow_mirror_tests(check)
    publish_b4_tests(check)
    file_rt_tests(check)
    deep_pull_tests(check)
    nits_b4_tests(check)
    make_web_private_tests(check)
    real_record_b4_tests(check)

    bad = [n for n, ok in checks if not ok]
    print(f"\n{len(checks) - len(bad)}/{len(checks)} 通过")
    return 1 if bad else 0


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass
    sys.exit(main())
