"""句型辞典只读接口的测试：只用临时目录里合成的素材库，不读真的教材、不碰真的进度。

跑法：python tests/patterns_test.py   （端口默认 19742，可用环境变量 PATTERNS_TEST_PORT 改）
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import server  # noqa: E402

PORT = int(os.environ.get("PATTERNS_TEST_PORT") or 19742)
PNG = server.PNG_SIG + b"\x00\x00\x00\rIHDR" + b"fake-png-body"


def make_lib(base: Path, records=None, pages=(1, 62, 850)) -> Path:
    """在 base 下做一个合成的素材库：查阅/课内对照.json 和几张假页图。"""
    lib = base / "合成素材 库"
    (lib / "查阅" / "页图").mkdir(parents=True)
    for n in pages:
        (lib / "查阅" / "页图" / f"rjx{n:04d}.png").write_bytes(PNG + str(n).encode())
    if records is None:
        records = [
            {"pointId": "t3-81", "title": "〜うちに", "key": "うちに", "scan": 62, "printedPage": 63, "section": "右栏 1",
             "summary": "趁着……的时候。", "heading": "うち", "status": "页图已核", "secret": "不该透出去"},
            {"pointId": "t3-81", "title": "〜うちに", "key": "うちに", "scan": 62, "printedPage": 63, "section": "右栏 1",
             "summary": "趁着……的时候。", "heading": "うち", "status": "页图已核"},   # 重复：只留一条
            {"pointId": "t3-81", "key": "うち", "scan": 63, "status": "待核义项"},        # 没核：不要
            {"pointId": "t3-82", "key": "ながら", "scan": 850, "printedPage": 851, "section": "左栏", "summary": "  一边……一边……  ",
             "status": "页图已核"},
            {"pointId": "t3-83", "key": "によって", "scan": 851, "printedPage": 852, "section": "左栏", "summary": "超出页数", "status": "页图已核"},
            {"pointId": "t3-84", "key": "によって", "scan": "12", "printedPage": 13, "section": "左栏", "summary": "scan 是字符串", "status": "页图已核"},
            {"pointId": "t3-85", "key": "x", "scan": 5, "printedPage": 6, "section": "左栏", "summary": "", "status": "页图已核"},
            {"pointId": "t3-86", "key": "x", "scan": True, "printedPage": 6, "section": "左栏", "summary": "布尔", "status": "页图已核"},
            {"pointId": "../evil", "key": "x", "scan": 5, "printedPage": 6, "section": "左栏", "summary": "坏 id", "status": "页图已核"},
            "不是对象",
        ]
    (lib / "查阅" / "课内对照.json").write_text(json.dumps(records, ensure_ascii=False), encoding="utf-8")
    return lib


class Tmp(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp(prefix="patterns-test-"))

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)


class DictTest(Tmp):
    def test_entries_only_checked_and_five_fields(self):
        pd = server.PatternDict(str(make_lib(self.tmp)))
        self.assertTrue(pd.ok)
        self.assertEqual(pd.entries("t3-81"), [{"key": "うちに", "scan": 62, "printedPage": 63, "section": "右栏 1", "summary": "趁着……的时候。"}])
        self.assertEqual(pd.entries("t3-82"), [{"key": "ながら", "scan": 850, "printedPage": 851, "section": "左栏", "summary": "一边……一边……"}])
        for bad in ("t3-83", "t3-84", "t3-85", "t3-86", "../evil", "nope", "", None, 5, "a" * 81):
            self.assertEqual(pd.entries(bad), [], bad)
        self.assertEqual(sorted(pd.points()), ["t3-81", "t3-82"])

    def test_entries_are_copies(self):
        pd = server.PatternDict(str(make_lib(self.tmp)))
        pd.entries("t3-81")[0]["summary"] = "改掉"
        self.assertEqual(pd.entries("t3-81")[0]["summary"], "趁着……的时候。")

    def test_page_rules(self):
        lib = make_lib(self.tmp)
        pd = server.PatternDict(str(lib))
        self.assertEqual(pd.page("62"), PNG + b"62")
        self.assertEqual(pd.page("1"), PNG + b"1")
        self.assertEqual(pd.page("850"), PNG + b"850")
        for bad in ("062", "0", "851", "1000", "-1", "+1", "6 2", "62.png", "６２", "", "..", "..%2f1", "1/", None, 62):
            self.assertIsNone(pd.page(bad), bad)
        self.assertIsNone(pd.page("63"))   # 合规的页号，但文件没有
        (lib / "查阅" / "页图" / "rjx0063.png").write_bytes(b"GIF89a not png")
        self.assertIsNone(pd.page("63"))   # 不是 PNG
        (lib / "查阅" / "页图" / "rjx0064.png").write_bytes(PNG + b"\0" * server.PATTERN_PAGE_MAX)
        self.assertIsNone(pd.page("64"))   # 太大
        (lib / "查阅" / "页图" / "rjx0065.png").mkdir()
        self.assertIsNone(pd.page("65"))   # 是文件夹

    def test_page_symlink_refused(self):
        lib = make_lib(self.tmp)
        outside = self.tmp / "outside.png"
        outside.write_bytes(PNG + b"outside")
        link = lib / "查阅" / "页图" / "rjx0070.png"
        try:
            os.symlink(outside, link)
        except (OSError, NotImplementedError):
            self.skipTest("这台电脑不许建符号链接")
        self.assertIsNone(server.PatternDict(str(lib)).page("70"))

    def test_pages_dir_junction_refused(self):
        real = make_lib(self.tmp / "real")
        lib = self.tmp / "lib"
        (lib / "查阅").mkdir(parents=True)
        shutil.copy(real / "查阅" / "课内对照.json", lib / "查阅" / "课内对照.json")
        target = lib / "查阅" / "页图"
        if os.name == "nt":
            r = subprocess.run(["cmd", "/c", "mklink", "/J", str(target), str(real / "查阅" / "页图")], capture_output=True)
            if r.returncode != 0:
                self.skipTest("建不了联接点")
        else:
            os.symlink(real / "查阅" / "页图", target)
        pd = server.PatternDict(str(lib))
        self.assertFalse(pd.ok)
        self.assertIsNone(pd.page("62"))
        self.assertEqual(pd.entries("t3-81"), [])

    def test_bad_roots(self):
        self.assertFalse(server.PatternDict("relative/path").ok)
        self.assertFalse(server.PatternDict(str(self.tmp / "missing")).ok)
        self.assertFalse(server.PatternDict("").ok)
        self.assertFalse(server.PatternDict(None).ok)
        self.assertFalse(server.PatternDict("C:/x\0y").ok)
        f = self.tmp / "file.txt"
        f.write_text("x")
        self.assertFalse(server.PatternDict(str(f)).ok)
        (self.tmp / "nopages" / "查阅").mkdir(parents=True)
        pd = server.PatternDict(str(self.tmp / "nopages"))
        self.assertFalse(pd.ok)
        self.assertNotIn(str(self.tmp), pd.problem or "")

    def test_map_missing_corrupt_then_fixed(self):
        lib = make_lib(self.tmp)
        m = lib / "查阅" / "课内对照.json"
        good = m.read_bytes()
        m.unlink()
        pd = server.PatternDict(str(lib))
        self.assertTrue(pd.ok)                       # 页图还能看
        self.assertEqual(pd.entries("t3-81"), [])
        self.assertEqual(pd.page("62"), PNG + b"62")
        m.write_text("{坏了", encoding="utf-8")
        self.assertEqual(pd.entries("t3-81"), [])
        m.write_text(json.dumps({"not": "a list"}), encoding="utf-8")
        self.assertEqual(pd.entries("t3-81"), [])
        m.write_bytes(good)
        os.utime(m, ns=(time.time_ns(), time.time_ns() + 10**9))
        self.assertEqual(len(pd.entries("t3-81")), 1)   # 改好了不用重启

    def test_map_reload_on_change(self):
        lib = make_lib(self.tmp)
        pd = server.PatternDict(str(lib))
        self.assertEqual(pd.entries("t9-1"), [])
        recs = [{"pointId": "t9-1", "key": "k", "scan": 9, "printedPage": 10, "section": "左栏", "summary": "新加的", "status": "页图已核"}]
        m = lib / "查阅" / "课内对照.json"
        m.write_text(json.dumps(recs, ensure_ascii=False), encoding="utf-8")
        os.utime(m, ns=(time.time_ns(), time.time_ns() + 2 * 10**9))
        self.assertEqual(pd.entries("t9-1")[0]["summary"], "新加的")
        self.assertEqual(pd.entries("t3-81"), [])

    def test_map_too_big(self):
        lib = make_lib(self.tmp)
        (lib / "查阅" / "课内对照.json").write_bytes(b"[" + b" " * server.PATTERN_MAP_MAX + b"]")
        self.assertEqual(server.PatternDict(str(lib)).entries("t3-81"), [])

    def test_utf8_bom_map(self):
        lib = make_lib(self.tmp)
        m = lib / "查阅" / "课内对照.json"
        m.write_bytes(b"\xef\xbb\xbf" + m.read_bytes())
        self.assertEqual(len(server.PatternDict(str(lib)).entries("t3-81")), 1)


class ConfigTest(Tmp):
    def test_read_config(self):
        cfg = self.tmp / "sentence-dictionary.json"
        self.assertEqual(server.read_pattern_config(None), (None, None))
        self.assertEqual(server.read_pattern_config(cfg), (None, None))        # 没有：不算错
        for raw in (b"{bad", b"[]", b"{}", b'{"root": 5}', b'{"root": "  "}', b'{"root": "a\\u0000b"}', b"\xff\xfe"):
            cfg.write_bytes(raw)
            root, err = server.read_pattern_config(cfg)
            self.assertIsNone(root, raw)
            self.assertTrue(err)
            self.assertNotIn(str(self.tmp), err)
        cfg.write_bytes(b"x" * (server.PATTERN_CONFIG_MAX + 1))
        self.assertIsNone(server.read_pattern_config(cfg)[0])
        cfg.write_bytes(b"\xef\xbb\xbf" + json.dumps({"root": "C:/lib"}).encode())
        self.assertEqual(server.read_pattern_config(cfg), ("C:/lib", None))
        cfg.unlink()
        cfg.mkdir()
        self.assertIsNone(server.read_pattern_config(cfg)[0])

    def test_config_path_uses_localappdata(self):
        old = os.environ.get("LOCALAPPDATA")
        try:
            os.environ["LOCALAPPDATA"] = str(self.tmp)
            self.assertEqual(server.pattern_config_path(), self.tmp / "NihongoTrainer" / "sentence-dictionary.json")
            del os.environ["LOCALAPPDATA"]
            self.assertIsNone(server.pattern_config_path())
        finally:
            if old is not None:
                os.environ["LOCALAPPDATA"] = old

    def test_dict_for_modes(self):
        lib = make_lib(self.tmp)
        cfg = self.tmp / "cfg.json"
        cfg.write_text(json.dumps({"root": str(lib)}, ensure_ascii=False), encoding="utf-8")
        # --data 不带 --sentence-dict：设置文件再好也不读
        self.assertEqual(server.pattern_dict_for("D:/test-data", None, cfg), (None, None))
        pd, note = server.pattern_dict_for("D:/test-data", str(lib), cfg)
        self.assertTrue(pd.ok)
        # 平常启动：读设置文件
        pd, note = server.pattern_dict_for(None, None, cfg)
        self.assertTrue(pd and pd.ok)
        self.assertEqual(len(pd.entries("t3-81")), 1)
        # 参数优先于设置文件
        pd, note = server.pattern_dict_for(None, str(self.tmp / "missing"), cfg)
        self.assertIsNone(pd)
        self.assertTrue(note)
        # 设置文件没有、坏了：不接，说明里不带路径
        self.assertEqual(server.pattern_dict_for(None, None, self.tmp / "none.json"), (None, None))
        cfg.write_text(json.dumps({"root": str(self.tmp / "gone")}), encoding="utf-8")
        pd, note = server.pattern_dict_for(None, None, cfg)
        self.assertIsNone(pd)
        self.assertNotIn(str(self.tmp), note)


class Live:
    """在临时目录里起一个 --data 服务；只关自己起的这个。"""

    def __init__(self, tmp: Path, extra=(), env_extra=None):
        self.data = tmp / "data"
        self.data.mkdir(exist_ok=True)
        env = dict(os.environ, NIHONGO_REAL_RECORD=str(tmp / "fake-real-record.txt"), PYTHONIOENCODING="utf-8",
                   NIHONGO_CONFIG=str(tmp / "no-config.json"))
        env.pop("NIHONGO_DATA", None)
        env.update(env_extra or {})
        self.p = subprocess.Popen([sys.executable, str(ROOT / "server.py"), "--no-open", "--data", str(self.data), "--port", str(PORT), *extra],
                                  stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=env)
        deadline = time.time() + 20
        while True:
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{PORT}/api/whoami", timeout=1)
                break
            except Exception:
                if self.p.poll() is not None or time.time() > deadline:
                    out = self.stop()
                    raise RuntimeError("服务没起来：" + out)
                time.sleep(0.1)
        self.out = ""

    def get(self, path, headers=None, method="GET", body=None):
        req = urllib.request.Request(f"http://127.0.0.1:{PORT}{path}", headers=headers or {}, method=method, data=body)
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                return r.status, r.headers, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.headers, e.read()

    def stop(self) -> str:
        if self.p.poll() is None:
            self.p.terminate()
        try:
            out = self.p.communicate(timeout=15)[0]
        except subprocess.TimeoutExpired:
            self.p.kill()
            out = self.p.communicate()[0]
        self.out = out.decode("utf-8", "replace")
        return self.out


def tree_text(folder: Path) -> str:
    parts = []
    for p in folder.rglob("*"):
        parts.append(str(p))
        if p.is_file():
            parts.append(p.read_bytes().decode("utf-8", "replace"))
    return "\n".join(parts)


class LiveTest(Tmp):
    def test_data_mode_without_flag_ignores_config(self):
        lib = make_lib(self.tmp)
        appdata = self.tmp / "appdata"
        (appdata / "NihongoTrainer").mkdir(parents=True)
        (appdata / "NihongoTrainer" / "sentence-dictionary.json").write_text(json.dumps({"root": str(lib)}, ensure_ascii=False), encoding="utf-8")
        s = Live(self.tmp, env_extra={"LOCALAPPDATA": str(appdata)})
        try:
            c, h, b = s.get("/api/patterns?point=t3-81")
            self.assertEqual((c, json.loads(b)), (200, {"entries": []}))
            self.assertEqual(s.get("/api/patterns/page/62")[0], 404)
            self.assertEqual(s.get("/api/state")[0], 200)
        finally:
            out = s.stop()
        self.assertNotIn("句型辞典", out)

    def test_live_with_flag(self):
        lib = make_lib(self.tmp)
        s = Live(self.tmp, ["--sentence-dict", str(lib)])
        seen = []
        try:
            c, h, b = s.get("/api/patterns?point=t3-81")
            seen.append(b)
            self.assertEqual(c, 200)
            self.assertEqual(h["Cache-Control"], "no-store")
            self.assertEqual(json.loads(b), {"entries": [{"key": "うちに", "scan": 62, "printedPage": 63, "section": "右栏 1", "summary": "趁着……的时候。"}]})
            c, h, b = s.get("/api/patterns?point=t3-81%20")   # URL 编码过的坏 id
            self.assertEqual(c, 400)
            c, h, b = s.get("/api/patterns?point=" + "t3-81".replace("-", "%2D"))   # 编码过的好 id 照样认
            self.assertEqual(len(json.loads(b)["entries"]), 1)
            for q in ("", "?point=", "?point=a&point=b", "?point=..%2F..%2Fx", "?point=t3-81/x"):
                c, h, b = s.get("/api/patterns" + q)
                seen.append(b)
                self.assertEqual(c, 400, q)
            c, h, b = s.get("/api/patterns/page/62")
            self.assertEqual((c, b), (200, PNG + b"62"))
            self.assertEqual(h["Content-Type"], "image/png")
            self.assertEqual(h["Cache-Control"], "no-store")
            self.assertEqual(h["X-Content-Type-Options"], "nosniff")
            self.assertEqual(h["X-Frame-Options"], "DENY")
            self.assertEqual(h["Cross-Origin-Resource-Policy"], "same-origin")
            for bad in ("062", "0", "851", "63", "%36%32", urllib.parse.quote("..%2F..%2F查阅%2F课内对照.json", safe="%"), "62/", "62%2F",
                        "..%2F..%2F..%2Fserver.py", "%2E%2E/1", "-1", "1e1", "62;x", "62%00"):
                c, h, b = s.get("/api/patterns/page/" + bad)
                seen.append(b)
                self.assertEqual(c, 404, bad)
            c, h, b = s.get("/api/patterns/page/62?x=../../1")   # 查询串不影响页号
            self.assertEqual((c, b), (200, PNG + b"62"))
            for p in ("/api/patterns?point=t3-81", "/api/patterns/page/62"):
                self.assertEqual(s.get(p, {"Sec-Fetch-Site": "cross-site"})[0], 403)
                self.assertEqual(s.get(p, {"Sec-Fetch-Site": "same-site"})[0], 403)
                self.assertEqual(s.get(p, {"Host": f"evil.example:{PORT}"})[0], 403)
                self.assertEqual(s.get(p, {"Sec-Fetch-Site": "same-origin"})[0], 200)
            self.assertEqual(s.get("/api/patterns?point=t3-81", method="POST", body=b"{}", headers={"Content-Type": "application/json"})[0], 404)
            # 运行中改对照表：不用重启
            m = lib / "查阅" / "课内对照.json"
            m.write_text(json.dumps([{"pointId": "t3-81", "key": "新", "scan": 1, "printedPage": 2, "section": "左栏", "summary": "改过",
                                      "status": "页图已核"}], ensure_ascii=False), encoding="utf-8")
            os.utime(m, ns=(time.time_ns(), time.time_ns() + 2 * 10**9))
            self.assertEqual(json.loads(s.get("/api/patterns?point=t3-81")[2])["entries"][0]["summary"], "改过")
            # 原有的接口照旧
            self.assertEqual(s.get("/api/state")[0], 200)
            self.assertEqual(s.get("/")[0], 200)
            self.assertEqual(s.get("/api/nothing")[0], 404)
        finally:
            out = s.stop()
        self.assertIn("句型辞典    已接上", out)
        for blob in seen:
            self.assertNotIn(str(lib).encode("utf-8"), blob)
            self.assertNotIn("合成素材".encode("utf-8"), blob)
        self.assertNotIn(str(lib), out)
        self.assertNotIn("合成素材", out)
        data_text = tree_text(s.data)   # 进度文件夹里不留素材、不留路径
        self.assertNotIn("合成素材", data_text)
        self.assertNotIn("PNG", data_text)

    def test_live_bad_flag_still_serves(self):
        s = Live(self.tmp, ["--sentence-dict", str(self.tmp / "missing lib")])
        try:
            self.assertEqual(json.loads(s.get("/api/patterns?point=t3-81")[2]), {"entries": []})
            self.assertEqual(s.get("/api/patterns/page/1")[0], 404)
            self.assertEqual(s.get("/api/state")[0], 200)
        finally:
            out = s.stop()
        self.assertIn("句型辞典    没接上", out)
        self.assertNotIn("missing lib", out)

    def test_material_removed_while_running(self):
        lib = make_lib(self.tmp)
        s = Live(self.tmp, ["--sentence-dict", str(lib)])
        try:
            self.assertEqual(s.get("/api/patterns/page/62")[0], 200)
            shutil.rmtree(lib)
            self.assertEqual(s.get("/api/patterns/page/62")[0], 404)
            c, h, b = s.get("/api/patterns?point=t3-81")
            self.assertEqual((c, json.loads(b)), (200, {"entries": []}))
            self.assertEqual(s.get("/api/state")[0], 200)
        finally:
            s.stop()


if __name__ == "__main__":
    unittest.main(verbosity=2)
