# -*- coding: utf-8 -*-
"""起 tests/fake_supabase.py 那个假后端（固定端口，只听 127.0.0.1），再开一个本机控制口，让验证脚本遥控它。
给模拟器里核对同步用（android/sync_walk.mjs）。模拟器里连它用 http://10.0.2.2:<假后端端口>（模拟器的 Wi-Fi 要关掉，走 eth0：
2026-11-15 量到 Wi-Fi 那条路上连得上、数据却过不去）。
用法：python android/fake_backend.py <假后端端口> <控制口端口>
控制口（都是 JSON）：
  GET  /info                    请求数、各表的行数
  GET  /rows?table=sync_reviews  看得见的行（rec、seq、arrived、user_id）
  GET  /requests                 每个请求 (方法, 路径)
  GET  /issued                   发出去的令牌（验证脚本拿来搜日志，不打印）
  POST /user {email,password}    建帐号，回 uid
  POST /set {mode?, slow?, clock?, max_rows?}
  POST /insert {table, email, recs, visible?}
  POST /revoke  /expire  /stop  /start  /reveal {table}
"""
import json
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qsl, urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tests"))
from fake_supabase import FakeSupabase  # noqa: E402

port, cport = int(sys.argv[1]), int(sys.argv[2])
fake = FakeSupabase()
fake.stop()
fake.port = port
fake.start()
uids = {}


class C(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def out(self, obj, code=200):
        b = json.dumps(obj, ensure_ascii=False, default=str).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        u = urlparse(self.path)
        q = dict(parse_qsl(u.query))
        if u.path == "/info":
            return self.out({"requests": len(fake.requests), "mode": fake.mode, "clock": fake.clock, "running": fake.httpd is not None,
                             "rows": {t: len(fake.visible(t)) for t in ("sync_reviews", "sync_flags")}, "batch_dups": fake.batch_dups,
                             "objects": len(fake.objects), "releases": [{"seq": r["seq"], "min_shell": r["min_shell"], "files": len(r["manifest"].get("files", {}))} for r in fake.releases],
                             "storage_gets": sum(1 for m, q in list(fake.requests) if m == "GET" and q.startswith("/storage/"))})
        if u.path == "/rows":
            return self.out([{k: (v.isoformat() if k == "arrived" else v) for k, v in r.items()} for r in fake.visible(q.get("table", "sync_reviews"))])
        if u.path == "/requests":
            return self.out(list(fake.requests))
        if u.path == "/issued":
            return self.out(list(fake.issued))
        self.out({"error": "?"}, 404)

    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        b = json.loads(self.rfile.read(n).decode("utf-8")) if n else {}
        p = urlparse(self.path).path
        if p == "/user":
            uids[b["email"]] = fake.add_user(b["email"], b["password"])
            return self.out({"uid": uids[b["email"]]})
        if p == "/set":
            for k in ("mode", "slow", "clock", "max_rows", "storage_get_limit"):
                if k in b:
                    setattr(fake, k, b[k])
            return self.out({"ok": True})
        if p == "/insert":
            fake.insert(b["table"], uids[b["email"]], b["recs"], visible=b.get("visible", True))
            return self.out({"ok": True})
        if p == "/corrupt":   # 桶里的一个文件换成别的内容（核对 sha256 用）
            name = "blobs/" + b["sha"]
            fake.objects[name] = fake.objects[name][:-1] + bytes([fake.objects[name][-1] ^ 1])
            return self.out({"ok": True})
        if p == "/reveal":
            fake.reveal(b["table"])
            return self.out({"ok": True})
        if p == "/revoke":
            fake.revoke_sessions()
            return self.out({"ok": True})
        if p == "/expire":
            fake.expire_access()
            return self.out({"ok": True})
        if p == "/stop":
            fake.stop()
            return self.out({"ok": True})
        if p == "/start":
            if fake.httpd is None:
                fake.start()
            return self.out({"ok": True})
        self.out({"error": "?"}, 404)


ctl = ThreadingHTTPServer(("127.0.0.1", cport), C)
print(f"fake on {fake.url}, control on http://127.0.0.1:{cport}", flush=True)
ctl.serve_forever()
