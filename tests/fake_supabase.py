# -*- coding: utf-8 -*-
"""给测试用的本机假后端：只听 127.0.0.1，照 Supabase 官方文档写的样子做两样接口（docs/同步的约定.md 第 4 到 6 节），
再照 tools/sync/schema.sql 做两张表的权限。不照 server.py 以为的样子做：这个项目栽过一次（假的东西照自己以为的做，测试全过，上线当天就坏）。

照着文档做的（出处在约定里）：
  登录接口 POST /auth/v1/token?grant_type=password|refresh_token：要 apikey；口令错回 400 invalid_credentials；
    续期令牌只能用一次，重用宽限 reuse 秒（默认 10），超出宽限再用旧的，整个会话作废（refresh_token_already_used）；会话没了回 refresh_token_not_found。
  数据接口 /rest/v1/<表>：要 apikey；没带用户令牌就是 anon，没有任何权限（401，42501）；令牌过期回 401（PGRST303 JWT expired）；
    插入一批是一条语句，一行不合格整批不进（检查 23514，权限 42501）；重复的键：带 on_conflict=user_id,key 和 Prefer: resolution=ignore-duplicates 才忽略，
    不然回 409（23505）；每一行都会用掉一个序号，被忽略的也是；只能插 key、rec 两列（填 user_id 回 403）；读只看得到自己的行（别人的不报错，只是没有）；
    一次最多给 max_rows 行（Supabase 默认 1000，可以设得更小）；改、删一律 403。
给测试的开关：mode（ok、slow、500、drop 掐断连接）、stop()/start()（连不上）、clock（服务器的钟往前拨几秒）、
  insert(...)（像别的设备写进来的行，可以先看不见、再 reveal()，模拟没提交的事务）、expire_access()、revoke_sessions()。"""
import json
import math
import secrets
import threading
import time
import uuid
from datetime import datetime, timedelta, timezone
from email.utils import format_datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qsl, urlparse

TABLES = ("sync_reviews", "sync_flags")
BUCKET, RELEASES = "content", "content_releases"   # 发布内容给安卓 App 用的桶和表
COLUMNS = ("seq", "user_id", "key", "rec", "arrived")


def key_of(rec):
    """和 schema.sql 的 key_matches 检查一样：取整的 t、竖线、item。t 不是数、item 不是字符串返回 None（检查不过）。"""
    if not isinstance(rec, dict):
        return None
    t, item = rec.get("t"), rec.get("item")
    if isinstance(t, bool) or not isinstance(t, (int, float)) or not isinstance(item, str) or (isinstance(t, float) and not math.isfinite(t)):
        return None
    return f"{int(t)}|{item}"


class Quiet(ThreadingHTTPServer):
    """测试里故意慢、故意掐断时，对方先走了，回应写不出去：不打印这种错。"""
    daemon_threads = True

    def handle_error(self, request, client_address):
        pass


class FakeSupabase:
    def __init__(self, key="sb_publishable_FAKEKEY0123456789", max_rows=1000, reuse=10.0, expires_in=3600):
        self.key, self.max_rows, self.reuse, self.expires_in = key, max_rows, reuse, expires_in
        self.lock = threading.Lock()
        self.users = {}            # 邮箱 -> {"id", "password"}
        self.rows = {t: [] for t in TABLES}   # 每行 {"seq","user_id","key","rec","arrived","visible"}
        self.seq = {t: 0 for t in TABLES}
        self.objects = {}          # 桶里的文件：路径 -> 内容
        self.uploads = []          # 每一次成功放进桶的路径（测试拿来数传了几个）
        self.releases = []         # 发布记录 {"seq","user_id","manifest","min_shell","published"}
        self.release_seq = 0
        self.storage_get_limit = None   # 不是 None 时：再成功给这么多个文件，之后的下载一律掐断
        self.access = {}           # 访问令牌 -> {"uid", "until"（单调时钟）}
        self.refresh = {}          # 续期令牌 -> {"uid", "session", "used": None 或用掉的时间, "child": 换出来的新令牌}
        self.sessions = {}         # 会话 -> 还有效吗
        self.mode, self.slow = "ok", 8.0
        self.clock = 0.0           # 服务器的钟往前拨几秒
        self.garble = 0            # 接下来几次续期：后端照常换了令牌，回应却是读不懂的（回应丢在半路的样子）
        self.batch_dups = 0        # 收到的插入里，同一批里重复的键一共几个
        # 续期的第二条例外（https://supabase.com/docs/guides/auth/sessions）：拿「当前有效令牌的上一个」来续，交回当前那一个（不管过了多久）。
        # 测试可以关掉它，看只有 10 秒宽限的后端上行不行
        self.parent_ok = True
        self.delay_refresh = 0.0   # 续期：令牌照常换掉，回应晚这么多秒才回（回应迟到的样子）
        self.requests = []         # (方法, 路径) 每个请求一条
        self.issued = []           # 发出去的每一个令牌（测试拿来查有没有漏到状态、输出里）
        self.httpd = None
        self.port = None
        self.start()

    # ---- 起停 ----
    def start(self):
        fake = self

        class H(Handler):
            pass
        H.fake = fake
        self.httpd = Quiet(("127.0.0.1", self.port or 0), H)
        self.port = self.httpd.server_address[1]
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def stop(self):
        if self.httpd:
            self.httpd.shutdown()
            self.httpd.server_close()
            self.httpd = None

    @property
    def url(self):
        return f"http://127.0.0.1:{self.port}"

    def now(self):
        return datetime.now(timezone.utc) + timedelta(seconds=self.clock)

    # ---- 测试用的手 ----
    def add_user(self, email, password):
        uid = str(uuid.uuid4())
        self.users[email] = {"id": uid, "password": password}
        return uid

    def insert(self, table, uid, recs, visible=True, arrived=None):
        """像别的设备（手机）写进来的行，不过检查（测试拿它放不合格的行）。visible=False 是还没提交的事务：序号已经占了，读的人看不见。"""
        with self.lock:
            at = arrived or self.now()
            for rec in recs:
                self.seq[table] += 1
                self.rows[table].append({"seq": self.seq[table], "user_id": uid, "key": key_of(rec) or f"bad|{self.seq[table]}",
                                         "rec": rec, "arrived": at, "visible": visible})

    def reveal(self, table):
        with self.lock:
            for r in self.rows[table]:
                r["visible"] = True

    def visible(self, table, uid=None):
        with self.lock:
            return [dict(r) for r in self.rows[table] if r["visible"] and (uid is None or r["user_id"] == uid)]

    def expire_access(self):
        with self.lock:
            for a in self.access.values():
                a["until"] = 0

    def revoke_sessions(self):
        with self.lock:
            for s in self.sessions:
                self.sessions[s] = False

    def count(self, method=None, prefix=""):
        return sum(1 for m, p in list(self.requests) if (method is None or m == method) and p.startswith(prefix))

    def session_for(self, uid, session=None):
        """发一对新的令牌。调用时要拿着 lock。"""
        session = session or secrets.token_hex(8)
        self.sessions.setdefault(session, True)
        at, rt = "at-" + secrets.token_urlsafe(24), "rt-" + secrets.token_urlsafe(18)
        self.access[at] = {"uid": uid, "until": time.monotonic() + self.expires_in}
        self.refresh[rt] = {"uid": uid, "session": session, "used": None, "child": None}
        self.issued += [at, rt]
        email = next((e for e, u in self.users.items() if u["id"] == uid), "")
        return {"access_token": at, "token_type": "bearer", "expires_in": self.expires_in,
                "expires_at": int(time.time()) + self.expires_in, "refresh_token": rt,
                "user": {"id": uid, "aud": "authenticated", "role": "authenticated", "email": email}}


class Handler(BaseHTTPRequestHandler):
    fake = None
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def date_time_string(self, timestamp=None):   # 回应的 Date 头用服务器的钟（可以被测试往前拨）
        return format_datetime(self.fake.now(), usegmt=True)

    def read_body(self) -> bytes:
        """这个请求的正文：gate() 一进来就按 Content-Length 读完了（只读一次），这里交回读到的那一份，读几次都一样。"""
        return getattr(self, "_body", b"")

    def take_body(self):
        """每个请求一进来先把正文读完。原来只在回错误码时补读（drain），回 200 的路靠各自去读：
        以后加一条回 200 却不读正文的路，没读完就回答、关连接，Windows 上客户端还在发的那一头会被掐断（ConnectionAbortedError）。"""
        n = int(self.headers.get("Content-Length") or 0)
        self._body = self.rfile.read(n) if n > 0 else b""

    def drain(self, code):
        """正文在 gate() 里已经读完了，这里什么都不用做（留着给 reply 调）。"""

    def reply_raw(self, code, body):
        self.drain(code)
        self.send_response(code)
        self.send_header("Content-Type", "text/html")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def reply(self, code, obj=None, extra=None):
        body = b"" if obj is None else json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.drain(code)
        self.send_response(code)
        if obj is not None:
            self.send_header("Content-Type", "application/json; charset=utf-8")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def body(self):
        raw = self.read_body()
        return json.loads(raw.decode("utf-8")) if raw else None

    def gate(self):
        """所有请求先过这里：记一笔、照测试设的样子出毛病、查 apikey。返回 False 表示已经回答了（或掐断了）。"""
        f = self.fake
        self.take_body()   # 新的一个请求（同一个连接上可能来好几个）：先把正文读完，后面都用这一份
        f.requests.append((self.command, self.path))
        if f.mode == "drop":
            self.close_connection = True
            try:
                self.connection.shutdown(2)
            except OSError:
                pass
            return False
        if f.mode == "slow":
            time.sleep(f.slow)
        if f.mode == "500":
            self.reply(500, {"message": "fake: upstream error"})
            return False
        key = self.headers.get("apikey")
        if not key:
            self.reply(401, {"message": "No API key found in request", "hint": "No `apikey` request header or url param was found."})
            return False
        if key != f.key:
            self.reply(401, {"message": "Invalid API key", "hint": "Double check your Supabase `anon` or `service_role` API key."})
            return False
        return True

    def do_POST(self):
        if not self.gate():
            return
        u = urlparse(self.path)
        if u.path == "/auth/v1/token":
            return self.token(dict(parse_qsl(u.query)).get("grant_type"))
        if u.path == "/rest/v1/" + RELEASES:
            return self.release_insert()
        if u.path.startswith("/rest/v1/"):
            return self.insert(u)
        if u.path.startswith("/storage/v1/object/"):
            return self.storage_put(u.path[len("/storage/v1/object/"):])
        self.reply(404, {"message": "not found"})

    def do_GET(self):
        if not self.gate():
            return
        u = urlparse(self.path)
        if u.path == "/rest/v1/" + RELEASES:
            return self.release_select(u)
        if u.path.startswith("/rest/v1/"):
            return self.select(u)
        if u.path.startswith("/storage/v1/object/authenticated/"):
            return self.storage_get(u.path[len("/storage/v1/object/authenticated/"):])
        self.reply(404, {"message": "not found"})

    # ---- 发布内容用的存储桶和发布记录（docs/同步的约定.md 第 15 节，照 tools/sync/content.sql 的权限）----
    # 桶：登录的人能读、能新放；同一个路径已经有了回 409 Duplicate（不带 x-upsert 时官方的样子）；改、删一律不行
    def storage_put(self, path):
        f = self.fake
        data = self.read_body()
        uid = self.user()
        if uid is None:
            return
        bucket, _, name = path.partition("/")
        if bucket != BUCKET or not name.startswith("blobs/"):
            return self.reply(403, {"statusCode": "403", "error": "Unauthorized", "message": "new row violates row-level security policy"})
        if (self.headers.get("x-upsert") or "").lower() == "true":
            return self.reply(403, {"statusCode": "403", "error": "Unauthorized", "message": "new row violates row-level security policy (upsert needs update)"})
        with f.lock:
            if name in f.objects:
                return self.reply(409, {"statusCode": "409", "error": "Duplicate", "message": "The resource already exists"})
            f.objects[name] = data
            f.uploads.append(name)
        self.reply(200, {"Key": f"{bucket}/{name}"})

    def storage_get(self, path):
        f = self.fake
        uid = self.user()
        if uid is None:
            return
        bucket, _, name = path.partition("/")
        with f.lock:
            data = f.objects.get(name) if bucket == BUCKET else None
            if data is not None and f.storage_get_limit is not None:
                if f.storage_get_limit <= 0:   # 下载到一半断网的样子：连接掐断
                    self.close_connection = True
                    try:
                        self.connection.shutdown(2)
                    except OSError:
                        pass
                    return
                f.storage_get_limit -= 1
        if data is None:
            return self.reply(400, {"statusCode": "404", "error": "not_found", "message": "Object not found"})
        self.send_response(200)
        self.send_header("Content-Type", "application/octet-stream")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def release_insert(self):
        f = self.fake
        try:
            body = self.body()
        except ValueError:
            return self.reply(400, {"code": "PGRST102", "message": "Empty or invalid json"})
        uid = self.user()
        if uid is None:
            return
        if not isinstance(body, dict):
            return self.reply(400, {"code": "PGRST102", "message": "Empty or invalid json"})
        for c in body:
            if c not in ("manifest", "min_shell"):   # 只授了 insert (manifest, min_shell)
                return self.reply(403, {"code": "42501", "message": f"permission denied for table {RELEASES}"})
        m, ms = body.get("manifest"), body.get("min_shell", 1)
        if not isinstance(m, dict) or len(json.dumps(m).encode()) > 262144 or not isinstance(ms, int) or not 1 <= ms <= 1000000:
            return self.reply(400, {"code": "23514", "message": f'new row for relation "{RELEASES}" violates check constraint'})
        with f.lock:
            f.release_seq += 1
            row = {"seq": f.release_seq, "user_id": uid, "manifest": m, "min_shell": ms, "published": f.now().isoformat()}
            f.releases.append(row)
        want = "return=representation" in (self.headers.get("Prefer") or "")
        self.reply(201, [dict(row)] if want else None)

    def release_select(self, u):
        f = self.fake
        uid = self.user()
        if uid is None:
            return
        cols, after, limit, desc = None, 0, None, False
        for k, v in parse_qsl(u.query, keep_blank_values=True):
            if k == "select":
                cols = v.split(",")
            elif k == "seq" and v.startswith("gt.") and v[3:].isdigit():
                after = int(v[3:])
            elif k == "order":
                desc = v == "seq.desc"
            elif k == "limit" and v.isdigit():
                limit = int(v)
            else:
                return self.reply(400, {"code": "PGRST100", "message": f"failed to parse filter ({k}={v})"})
        with f.lock:
            rows = [dict(r) for r in f.releases if r["user_id"] == uid and r["seq"] > after]
        rows.sort(key=lambda r: r["seq"], reverse=desc)
        rows = rows[:min(limit or f.max_rows, f.max_rows)]
        self.reply(200, [{c: r[c] for c in (cols or r)} for r in rows])

    def do_PATCH(self):
        self.no_change()

    def do_DELETE(self):
        self.no_change()

    def no_change(self):
        if not self.gate():
            return
        uid = self.user()
        if uid is None:
            return
        self.reply(403, {"code": "42501", "message": f"permission denied for table {urlparse(self.path).path.rsplit('/', 1)[-1]}"})

    # ---- 登录接口 ----
    def token(self, grant):
        f = self.fake
        try:
            b = self.body() or {}
        except ValueError:
            return self.reply(400, {"code": 400, "error_code": "bad_json", "msg": "Could not parse request body as JSON"})
        with f.lock:
            if grant not in ("password", "refresh_token"):
                return self.reply(400, {"code": 400, "error_code": "unsupported_grant_type", "msg": "unsupported_grant_type"})
            if grant == "password":
                u = f.users.get(b.get("email"))
                if not u or u["password"] != b.get("password"):
                    return self.reply(400, {"code": 400, "error_code": "invalid_credentials", "msg": "Invalid login credentials"})
                return self.reply(200, f.session_for(u["id"]))
            if grant == "refresh_token":
                rt = b.get("refresh_token")
                r = f.refresh.get(rt)
                if not r or not f.sessions.get(r["session"]):
                    return self.reply(400, {"code": 400, "error_code": "refresh_token_not_found", "msg": "Invalid Refresh Token: Refresh Token Not Found"})
                if r["used"] is not None:
                    cr = f.refresh.get(r["child"]) if r["child"] else None
                    parent_of_active = f.parent_ok and cr is not None and cr["used"] is None
                    if parent_of_active or (time.monotonic() - r["used"] <= f.reuse and r["child"]):   # 宽限之内、或者是当前有效令牌的上一个：给当前那一个
                        child = r["child"]
                        at = "at-" + secrets.token_urlsafe(24)
                        f.access[at] = {"uid": r["uid"], "until": time.monotonic() + f.expires_in}
                        f.issued.append(at)
                        out = f.session_for(r["uid"], r["session"])
                        out.update(access_token=at, refresh_token=child)
                        return self.reply(200, out)
                    f.sessions[r["session"]] = False   # 宽限以外重用：整个会话作废
                    return self.reply(400, {"code": 400, "error_code": "refresh_token_already_used", "msg": "Invalid Refresh Token: Already Used"})
                out = f.session_for(r["uid"], r["session"])
                r["used"], r["child"] = time.monotonic(), out["refresh_token"]
                if f.garble > 0:   # 令牌已经换了，回应却坏了
                    f.garble -= 1
                    return self.reply_raw(200, b"<html>gateway hiccup")
                delay = f.delay_refresh
                if not delay:
                    return self.reply(200, out)
            else:
                return self.reply(400, {"code": 400, "error_code": "unsupported_grant_type", "msg": "unsupported_grant_type"})
        time.sleep(delay)   # 令牌已经换了，回应晚一点才回（不拿着假后端的锁等）
        self.reply(200, out)

    # ---- 数据接口 ----
    def user(self):
        """当前请求是谁：返回用户 id；没登录、令牌不对或过期，已经回答了 401，返回 None。"""
        f = self.fake
        auth = self.headers.get("Authorization") or ""
        tok = auth[7:] if auth.startswith("Bearer ") else ""
        table = urlparse(self.path).path.rsplit("/", 1)[-1]
        if not tok or tok == f.key:   # 没有用户令牌就是 anon：表的权限都收回了
            self.reply(401, {"code": "42501", "details": None, "hint": None, "message": f"permission denied for table {table}"})
            return None
        with f.lock:
            a = f.access.get(tok)
            if not a:
                self.reply(401, {"code": "PGRST301", "details": None, "hint": None, "message": "No suitable key or wrong key type"})
                return None
            if time.monotonic() >= a["until"]:
                self.reply(401, {"code": "PGRST303", "details": None, "hint": None, "message": "JWT expired"})
                return None
            return a["uid"]

    def table(self, u):
        t = u.path[len("/rest/v1/"):]
        if t not in TABLES:
            self.reply(404, {"code": "PGRST205", "message": f"Could not find the table 'public.{t}' in the schema cache"})
            return None
        return t

    def select(self, u):
        f = self.fake
        t = self.table(u)
        if not t:
            return
        uid = self.user()
        if uid is None:
            return
        q = parse_qsl(u.query, keep_blank_values=True)
        cols, after, limit = list(COLUMNS), 0, None
        for k, v in q:
            if k == "select":
                cols = v.split(",")
                if any(c not in COLUMNS for c in cols):
                    return self.reply(400, {"code": "42703", "message": "column does not exist"})
            elif k == "seq" and v.startswith("gt.") and v[3:].lstrip("-").isdigit():
                after = int(v[3:])
            elif k == "order" and v in ("seq", "seq.asc"):
                pass
            elif k == "limit" and v.isdigit():
                limit = int(v)
            else:
                return self.reply(400, {"code": "PGRST100", "message": f"failed to parse filter ({k}={v})"})
        with f.lock:
            rows = sorted((r for r in f.rows[t] if r["visible"] and r["user_id"] == uid and r["seq"] > after), key=lambda r: r["seq"])
        n = f.max_rows if limit is None else min(limit, f.max_rows)
        out = [{c: (r[c].isoformat() if c == "arrived" else r[c]) for c in cols} for r in rows[:n]]
        self.reply(200, out)

    def insert(self, u):
        f = self.fake
        t = self.table(u)
        if not t:
            return
        uid = self.user()
        if uid is None:
            return
        q = dict(parse_qsl(u.query))
        prefer = {p.strip() for p in (self.headers.get("Prefer") or "").split(",") if p.strip()}
        ignore = "resolution=ignore-duplicates" in prefer
        conflict = q.get("on_conflict")
        try:
            body = self.body()
        except ValueError:
            return self.reply(400, {"code": "PGRST102", "message": "Empty or invalid json"})
        rows = body if isinstance(body, list) else [body]
        if not rows or any(not isinstance(r, dict) for r in rows):
            return self.reply(400, {"code": "PGRST102", "message": "Empty or invalid json"})
        keys = set(rows[0])
        if any(set(r) != keys for r in rows):
            return self.reply(400, {"code": "PGRST102", "message": "All object keys must match"})
        for c in keys:
            if c not in COLUMNS:
                return self.reply(400, {"code": "PGRST204", "message": f"Could not find the '{c}' column of '{t}' in the schema cache"})
            if c not in ("key", "rec"):   # 只授了 insert (key, rec)
                return self.reply(403, {"code": "42501", "message": f"permission denied for table {t}"})
        if ignore and conflict is not None and set(conflict.split(",")) != {"user_id", "key"}:
            return self.reply(400, {"code": "42P10", "message": "there is no unique or exclusion constraint matching the ON CONFLICT specification"})
        ks = [r.get("key") for r in rows]
        f.batch_dups += len(ks) - len(set(map(str, ks)))
        with f.lock:   # 一条语句：先全部检查，有一行不过整批不进；序号照样用掉
            at = f.now()
            have = {r["key"] for r in f.rows[t] if r["user_id"] == uid}
            add = []
            for r in rows:
                f.seq[t] += 1
                rec, key = r.get("rec"), r.get("key")
                if rec is None or key is None:
                    return self.reply(400, {"code": "23502", "message": "null value in column violates not-null constraint"})
                checks = {"rec_object": isinstance(rec, dict),
                          "rec_size": len(json.dumps(rec, ensure_ascii=False).encode("utf-8")) <= 4096,
                          "key_size": isinstance(key, str) and 3 <= len(key) <= 160,
                          "key_matches": key_of(rec) is not None and key == key_of(rec)}
                if "\\u0000" in json.dumps(rec):   # jsonb 存不了空字符：整条语句失败
                    return self.reply(400, {"code": "22P05", "message": "unsupported Unicode escape sequence", "details": "\\u0000 cannot be converted to text."})
                bad = [n for n, ok in checks.items() if not ok]
                if bad:
                    return self.reply(400, {"code": "23514", "message": f'new row for relation "{t}" violates check constraint "{t}_{bad[0]}"'})
                if key in have:
                    if ignore and conflict is not None:
                        continue
                    return self.reply(409, {"code": "23505", "message": f'duplicate key value violates unique constraint "{t}_one_key"'})
                have.add(key)
                add.append({"seq": f.seq[t], "user_id": uid, "key": key, "rec": rec, "arrived": at, "visible": True})
            f.rows[t] += add
        self.reply(201, None)
