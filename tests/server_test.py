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


def start(data_dir):
    p = subprocess.Popen([sys.executable, str(ROOT / "server.py"), "--port", str(PORT), "--data", data_dir, "--no-open"],
                         stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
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
            (Path(tmp) / "reviews.jsonl").open("a", encoding="utf-8").write("这一行坏了\n")
            st = json.loads(get("/api/state")[1])
            check("坏掉的行会跳过并提示，好的行照常读出", len(st["log"]) == 2 and len(st["errors"]) == 1 and st["log"][1]["ok"] is False)
        finally:
            p.kill(); p.wait()

        p = start(tmp)
        try:
            st = json.loads(get("/api/state")[1])
            check("重启后记录还在", len(st["log"]) == 2 and st["log"][0]["item"] == "te-01")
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
