package app.nihongo.trainer;

import android.content.Context;
import android.net.Uri;
import android.speech.tts.TextToSpeech;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileDescriptor;
import java.io.FileOutputStream;
import java.io.InputStreamReader;
import java.io.PrintStream;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * CYR-94 / CYR-97 第 1、2 阶段的 JVM 合成测试的手（tests/android_identity_test.py 起它）：
 * 在 JVM 上直接编译并运行安装包里真的 MainActivity.java（含 Bridge、onResume、Local）、
 * ProfileStore.java、Sync.java、Identity.java、Json.java、Content.java，
 * 安卓框架类换成 stubs/ 里的替身。
 * 标准输入一行一个 JSON 命令，标准输出一行一个 JSON 结果。只连测试给的本机假后端，不进安装包。
 */
final class IdentityHarness {
    static final class BridgeBox {
        final MainActivity activity;
        final ProfileStore store;
        final MainActivity.Bridge bridge;
        final MainActivity.Local local;
        BridgeBox(MainActivity activity, ProfileStore store, MainActivity.Bridge bridge, MainActivity.Local local) {
            this.activity = activity;
            this.store = store;
            this.bridge = bridge;
            this.local = local;
        }
    }

    static final Map<String, Sync> syncs = new HashMap<>();
    static final Map<String, ProfileStore> stores = new HashMap<>();
    static final Map<String, BridgeBox> bridges = new HashMap<>();

    public static void main(String[] args) throws Exception {
        BufferedReader in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
        PrintStream out = new PrintStream(new FileOutputStream(FileDescriptor.out), true, "UTF-8");
        String line;
        while ((line = in.readLine()) != null) {
            if (line.trim().isEmpty()) continue;
            Map<String, Object> res = new LinkedHashMap<>();
            try {
                Map<?, ?> cmd = (Map<?, ?>) Json.parse(line, 64);
                handle(cmd, res);
                res.put("ok", true);
            } catch (Throwable e) {
                res.put("ok", false);
                res.put("err", e.toString());
            }
            out.println(Json.dumps(res));
        }
    }

    static String s(Map<?, ?> m, String k) { Object v = m.get(k); return v instanceof String ? (String) v : null; }

    static Sync sync(Map<?, ?> cmd) {
        Sync x = syncs.get(s(cmd, "name"));
        if (x == null) throw new IllegalStateException("没有 " + s(cmd, "name"));
        return x;
    }

    static ProfileStore store(Map<?, ?> cmd) {
        ProfileStore p = stores.get(s(cmd, "name"));
        if (p == null) throw new IllegalStateException("没有 ProfileStore " + s(cmd, "name"));
        return p;
    }

    static Context makeContext(Map<?, ?> cmd) {
        Map<String, byte[]> assets = new HashMap<>();
        if (!Boolean.TRUE.equals(cmd.get("offline"))) {
            Map<String, Object> conf = new LinkedHashMap<>();
            conf.put("url", s(cmd, "url"));
            conf.put("key", s(cmd, "key"));
            conf.put("build", cmd.get("build") instanceof String ? s(cmd, "build") : "");
            assets.put("sync-config.json", Json.dumps(conf).getBytes(StandardCharsets.UTF_8));
        }
        String seedLog = s(cmd, "seedLog");
        if (seedLog != null) {
            assets.put("www/seed-log.json", seedLog.getBytes(StandardCharsets.UTF_8));
        }
        assets.put("www/index.html", "<!doctype html><html></html>".getBytes(StandardCharsets.UTF_8));
        return new Context(new File(s(cmd, "dir")), assets, !Boolean.FALSE.equals(cmd.get("debuggable")));
    }

    static BridgeBox bridgeBox(Map<?, ?> cmd) {
        BridgeBox b = bridges.get(s(cmd, "name"));
        if (b == null) throw new IllegalStateException("没有 Bridge " + s(cmd, "name"));
        return b;
    }

    /** Json.parse 读出来的 NULL 换成 Java 的 null（和 Python 的 cfg.get 一样：null 等于没有），对象里的也换。 */
    @SuppressWarnings("unchecked")
    static Object plain(Object v) {
        if (v == Json.NULL) return null;
        if (v instanceof Map) {
            Map<String, Object> m = new LinkedHashMap<>();
            for (Map.Entry<String, Object> e : ((Map<String, Object>) v).entrySet()) m.put(e.getKey(), plain(e.getValue()));
            return m;
        }
        if (v instanceof List) { List<Object> l = new ArrayList<>(); for (Object x : (List<Object>) v) l.add(plain(x)); return l; }
        return v;
    }

    @SuppressWarnings("unchecked")
    static Map<String, Object> cfg(Object v) {
        Map<String, Object> m = (Map<String, Object>) plain(v);
        Map<String, Object> out = new HashMap<>();
        for (Map.Entry<String, Object> e : m.entrySet()) if (e.getValue() != null) out.put(e.getKey(), e.getValue());
        return out;
    }

    static List<Object> bound(Identity.Bound b) {
        List<Object> l = new ArrayList<>();
        l.add(b.state); l.add(b.url); l.add(b.user);
        return l;
    }

    static void waitDone(Sync x, long t) throws InterruptedException {
        if (t <= 0) return;
        long end = System.currentTimeMillis() + 60000;
        while (!x.isDone(t)) {
            if (System.currentTimeMillis() > end) throw new IllegalStateException("等了 60 秒那一轮还没做完");
            Thread.sleep(10);
        }
    }

    @SuppressWarnings("unchecked")
    static ProfileStore.ProfileSlot getSlot(ProfileStore ps, String pid) throws Exception {
        Field f = ProfileStore.class.getDeclaredField("slots");
        f.setAccessible(true);
        synchronized (ProfileStore.PROFILE_LOCK) {
            return ((Map<String, ProfileStore.ProfileSlot>) f.get(ps)).get(pid);
        }
    }

    static Object parseJsonText(String s) throws Exception {
        return s == null ? Json.NULL : Json.parse(s, 32);
    }

    static void putProfileErr(Map<String, Object> res, ProfileStore.ProfileErr e) throws Exception {
        res.put("status", (long) e.httpStatus);
        res.put("body", parseJsonText(e.body.toString()));
    }

    static void handle(Map<?, ?> cmd, Map<String, Object> res) throws Exception {
        String op = s(cmd, "op");
        if ("new".equals(op)) {
            Context c = makeContext(cmd);
            Constructor<Sync> k = Sync.class.getDeclaredConstructor(Context.class);
            k.setAccessible(true);
            syncs.put(s(cmd, "name"), k.newInstance(c));
            return;
        }
        if ("login".equals(op)) {
            Sync x = sync(cmd);
            String choice = s(cmd, "choice");
            long[] r = choice == null ? x.login(s(cmd, "email"), s(cmd, "password"))
                                      : x.login(s(cmd, "email"), s(cmd, "password"), choice);
            waitDone(x, r[1]);
            String[] lr = x.loginResult(r[0]);
            List<Object> l = new ArrayList<>();
            if (lr != null) for (String v : lr) l.add(v);
            res.put("login", lr == null ? Json.NULL : l);
            Sync.LoginResult detail = x.loginResultDetail(r[0]);
            res.put("detail", detail == null ? Json.NULL : parseJsonText(detail.toEnvelopeJson().toString()));
            res.put("status", Json.parse(x.status(), 16));
            res.put("calls", x.httpCalls.get());
            return;
        }
        if ("sync".equals(op)) {
            Sync x = sync(cmd);
            long t = x.kick(!Boolean.FALSE.equals(cmd.get("full")));
            waitDone(x, t);
            res.put("status", Json.parse(x.status(), 16));
            res.put("calls", x.httpCalls.get());
            return;
        }
        if ("sync_logout".equals(op)) {
            Sync x = sync(cmd);
            String err = x.logout();
            res.put("error", err == null ? Json.NULL : err);
            res.put("status", Json.parse(x.status(), 16));
            return;
        }
        if ("status".equals(op)) {
            Sync x = sync(cmd);
            res.put("status", Json.parse(x.status(), 16));
            res.put("calls", x.httpCalls.get());
            return;
        }
        if ("has_guest".equals(op)) {
            res.put("hasGuest", ProfileStore.hasGuestData(new File(s(cmd, "dir"))));
            return;
        }
        if ("bound".equals(op)) {
            res.put("bound", bound(Identity.of(s(cmd, "url"), cfg(cmd.get("cfg")))));
            return;
        }
        if ("refusal".equals(op)) {
            String why = Identity.refusal(s(cmd, "url"), cfg(cmd.get("cfg")), plain(cmd.get("user")), Boolean.TRUE.equals(cmd.get("password")));
            res.put("refusal", why == null ? Json.NULL : why);
            return;
        }
        if ("view".equals(op)) {
            res.put("bound", bound(Identity.of(s(cmd, "url"), Sync.idView(new JSONObject(s(cmd, "text"))))));
            return;
        }
        if ("userid".equals(op)) {
            res.put("userid", Identity.userIdOk(plain(cmd.get("v"))));
            return;
        }
        if ("take_session".equals(op)) {
            Sync x = sync(cmd);
            JSONObject loc = new JSONObject(s(cmd, "loc"));
            byte[] raw = s(cmd, "raw").getBytes(StandardCharsets.UTF_8);
            boolean password = Boolean.TRUE.equals(cmd.get("password"));
            String email = s(cmd, "email");
            Method m = Sync.class.getDeclaredMethod("takeSession", JSONObject.class, byte[].class, boolean.class, String.class);
            m.setAccessible(true);
            boolean threw = false;
            String kind = null, err = null;
            try {
                m.invoke(x, loc, raw, password, email);
            } catch (InvocationTargetException e) {
                Throwable c = e.getCause();
                if (c instanceof Sync.SyncErr) {
                    threw = true;
                    kind = ((Sync.SyncErr) c).kind;
                    err = c.getMessage();
                } else if (c instanceof Exception) {
                    throw (Exception) c;
                } else {
                    throw new RuntimeException(c);
                }
            }
            Field fa = Sync.class.getDeclaredField("access");
            fa.setAccessible(true);
            Field fl = Sync.class.getDeclaredField("live");
            fl.setAccessible(true);
            res.put("threw", threw);
            res.put("kind", kind == null ? Json.NULL : kind);
            res.put("error", err == null ? Json.NULL : err);
            res.put("loc", Json.parse(loc.toString(), 64));
            res.put("accessNull", fa.get(x) == null);
            res.put("liveNull", fl.get(x) == null);
            return;
        }

        /* ---------- ProfileStore 命令（CYR-97 第 1 阶段） ---------- */
        if ("ps_new".equals(op)) {
            String name = s(cmd, "name");
            ProfileStore old = stores.get(name);
            if (old != null) old.closeAllForTest();
            ProfileStore ps = new ProfileStore(makeContext(cmd)).load();
            stores.put(name, ps);
            ProfileStore.ProfileSession cur = ps.current();
            res.put("recovery", ps.isRecovery());
            res.put("recoveryProblem", ps.recoveryProblem() == null ? Json.NULL : ps.recoveryProblem());
            res.put("note", ps.note() == null ? Json.NULL : ps.note());
            res.put("volatile", ps.isVolatile());
            res.put("current", cur == null ? Json.NULL : cur.pid);
            res.put("open", cur == null ? Json.NULL : cur.openValue());
            res.put("legacy", cur != null && cur.isLegacy());
            res.put("profiles", parseJsonText(ps.profilesResponse().toString()));
            return;
        }
        if ("ps_profiles".equals(op)) {
            ProfileStore ps = store(cmd);
            res.put("resp", parseJsonText(ps.profilesResponse().toString()));
            return;
        }
        if ("ps_state".equals(op)) {
            ProfileStore ps = store(cmd);
            String tok = Boolean.TRUE.equals(cmd.get("hasOpen")) ? (s(cmd, "open") == null ? "" : s(cmd, "open")) : null;
            try {
                ProfileStore.ProfileSession sess = ps.checkState(tok);
                res.put("status", 200L);
                res.put("current", sess == null ? Json.NULL : sess.pid);
                res.put("open", sess == null ? Json.NULL : sess.openValue());
                res.put("legacy", sess != null && sess.isLegacy());
                res.put("sync", sess == null ? parseJsonText("{\"on\":false}") : parseJsonText(sess.slot.sync.status()));
            } catch (ProfileStore.ProfileErr e) {
                putProfileErr(res, e);
            }
            return;
        }
        if ("ps_sync_status".equals(op)) {
            ProfileStore ps = store(cmd);
            String tok = Boolean.TRUE.equals(cmd.get("hasOpen")) ? (s(cmd, "open") == null ? "" : s(cmd, "open")) : null;
            res.put("resp", parseJsonText(ps.syncStatusResponse(tok).toString()));
            return;
        }
        if ("ps_open".equals(op)) {
            ProfileStore ps = store(cmd);
            try {
                ProfileStore.ProfileSession sess = ps.open(s(cmd, "pid"), s(cmd, "open"));
                if (!Boolean.FALSE.equals(cmd.get("wait"))) waitDone(sess.slot.sync, sess.slot.sync.currentFullTicket());
                res.put("status", 200L);
                res.put("current", sess.pid);
                res.put("open", sess.openValue());
                res.put("legacy", sess.isLegacy());
                res.put("sync", parseJsonText(sess.slot.sync.status()));
                res.put("profiles", parseJsonText(ps.listingJson().toString()));
            } catch (ProfileStore.ProfileErr e) {
                putProfileErr(res, e);
            }
            return;
        }
        if ("ps_close".equals(op)) {
            ProfileStore ps = store(cmd);
            try {
                ps.close(s(cmd, "open"));
                res.put("status", 200L);
                res.put("profiles", parseJsonText(ps.listingJson().toString()));
            } catch (ProfileStore.ProfileErr e) {
                putProfileErr(res, e);
            }
            return;
        }
        if ("ps_create".equals(op)) {
            ProfileStore ps = store(cmd);
            try {
                String pid = ps.newProfile(s(cmd, "pname"), s(cmd, "open"));
                res.put("status", 200L);
                res.put("id", pid);
                res.put("profiles", parseJsonText(ps.listingJson().toString()));
            } catch (ProfileStore.ProfileErr e) {
                putProfileErr(res, e);
            }
            return;
        }
        if ("ps_read".equals(op)) {
            ProfileStore ps = store(cmd);
            String tok = Boolean.TRUE.equals(cmd.get("hasOpen")) ? (s(cmd, "open") == null ? "" : s(cmd, "open")) : null;
            try {
                String text = ps.readDataFile(tok, s(cmd, "file"));
                res.put("status", 200L);
                res.put("text", text);
            } catch (ProfileStore.ProfileErr e) {
                putProfileErr(res, e);
            }
            return;
        }
        if ("ps_append".equals(op)) {
            ProfileStore ps = store(cmd);
            try {
                ps.appendDataFile(s(cmd, "open"), s(cmd, "file"), s(cmd, "text"));
                res.put("status", 200L);
            } catch (ProfileStore.ProfileErr e) {
                putProfileErr(res, e);
            }
            return;
        }
        if ("ps_seed".equals(op)) {
            ProfileStore ps = store(cmd);
            try {
                long[] r = ps.appendSeedIfAllowed(s(cmd, "open"), s(cmd, "file"), s(cmd, "text"));
                res.put("status", 200L);
                res.put("added", r[0]);
            } catch (ProfileStore.ProfileErr e) {
                putProfileErr(res, e);
            }
            return;
        }
        if ("ps_login".equals(op)) {
            ProfileStore ps = store(cmd);
            Sync.LoginResult r = ps.login(s(cmd, "open"), s(cmd, "email"), s(cmd, "password"), s(cmd, "choice"), s(cmd, "pname"));
            if (!Boolean.FALSE.equals(cmd.get("wait")) && r.ok && r.syncTicket > 0) {
                ProfileStore.ProfileSession cur = ps.current();
                if (cur != null) waitDone(cur.slot.sync, r.syncTicket);
                r = r.withSyncStatus(cur != null ? cur.slot.sync.status() : r.syncStatusJson);
            }
            res.put("resp", parseJsonText(r.toEnvelopeJson().toString()));
            res.put("syncTicket", r.syncTicket);
            return;
        }
        if ("ps_login_start".equals(op)) {
            ProfileStore ps = store(cmd);
            String ticket = ps.startLogin(s(cmd, "open"), s(cmd, "email"), s(cmd, "password"), s(cmd, "choice"), s(cmd, "pname"));
            res.put("ticket", ticket);
            return;
        }
        if ("ps_login_poll".equals(op)) {
            ProfileStore ps = store(cmd);
            String raw = ps.pollLogin(s(cmd, "ticket"));
            res.put("done", !raw.isEmpty());
            if (!raw.isEmpty()) res.put("result", parseJsonText(raw));
            return;
        }
        if ("ps_logout".equals(op)) {
            ProfileStore ps = store(cmd);
            res.put("resp", parseJsonText(ps.logout(s(cmd, "open")).toString()));
            return;
        }
        if ("ps_sync".equals(op)) {
            ProfileStore ps = store(cmd);
            try {
                String kind = s(cmd, "kind");
                if (kind == null) kind = Boolean.FALSE.equals(cmd.get("full")) ? "push" : "full";
                ProfileStore.ProfileSession sess = ps.checkWrite(s(cmd, "open"));
                long t = ps.syncStart(s(cmd, "open"), kind);
                if (!Boolean.FALSE.equals(cmd.get("wait"))) waitDone(sess.slot.sync, t);
                res.put("status", 200L);
                res.put("ticket", t);
                res.put("pid", sess.pid);
                res.put("sync", parseJsonText(sess.slot.sync.status()));
            } catch (ProfileStore.ProfileErr e) {
                putProfileErr(res, e);
            }
            return;
        }
        if ("ps_slot_wait".equals(op)) {
            ProfileStore ps = store(cmd);
            ProfileStore.ProfileSlot slot = getSlot(ps, s(cmd, "pid"));
            if (slot != null) {
                long t = ((Number) cmd.get("ticket")).longValue();
                waitDone(slot.sync, t);
                res.put("sync", parseJsonText(slot.sync.status()));
            } else {
                res.put("sync", Json.NULL);
            }
            return;
        }
        if ("ps_resumed".equals(op)) {
            ProfileStore ps = store(cmd);
            ps.resumed();
            return;
        }
        if ("ps_close_all".equals(op)) {
            ProfileStore ps = store(cmd);
            ps.closeAllForTest();
            return;
        }

        /* ---------- 真实 MainActivity.Bridge / onResume / Local 命令（CYR-97 第 2 阶段） ---------- */
        if ("br_new".equals(op)) {
            String name = s(cmd, "name");
            BridgeBox old = bridges.get(name);
            if (old != null) old.store.closeAllForTest();
            Context c = makeContext(cmd);
            MainActivity act = new MainActivity();
            act.attachBaseContext(c);
            act.tts = new TextToSpeech(act, null);
            ProfileStore ps = new ProfileStore(c).load();
            act.store = ps;
            MainActivity.Bridge br = new MainActivity.Bridge(act);
            MainActivity.Local loc = new MainActivity.Local(act);
            bridges.put(name, new BridgeBox(act, ps, br, loc));
            res.put("bridgeVersion", (long) br.bridgeVersion());
            res.put("recovery", ps.isRecovery());
            return;
        }
        if ("br_call".equals(op)) {
            BridgeBox box = bridgeBox(cmd);
            MainActivity.Bridge br = box.bridge;
            String m = s(cmd, "method");
            if ("bridgeVersion".equals(m)) { res.put("val", (long) br.bridgeVersion()); return; }
            if ("profileList".equals(m)) { res.put("raw", br.profileList()); return; }
            if ("profileState".equals(m)) {
                String tok = Boolean.TRUE.equals(cmd.get("hasOpen")) ? (s(cmd, "open") == null ? "" : s(cmd, "open")) : null;
                res.put("raw", br.profileState(tok)); return;
            }
            if ("profileRead".equals(m)) {
                String tok = Boolean.TRUE.equals(cmd.get("hasOpen")) ? (s(cmd, "open") == null ? "" : s(cmd, "open")) : null;
                res.put("raw", br.profileRead(tok, s(cmd, "file"))); return;
            }
            if ("profileAppend".equals(m)) { res.put("raw", br.profileAppend(s(cmd, "open"), s(cmd, "file"), s(cmd, "text"))); return; }
            if ("profileAppendSeed".equals(m)) { res.put("raw", br.profileAppendSeed(s(cmd, "open"), s(cmd, "file"), s(cmd, "text"))); return; }
            if ("profileOpen".equals(m)) { res.put("raw", br.profileOpen(s(cmd, "open"), s(cmd, "pid"))); return; }
            if ("profileClose".equals(m)) { res.put("raw", br.profileClose(s(cmd, "open"))); return; }
            if ("profileNew".equals(m)) { res.put("raw", br.profileNew(s(cmd, "open"), s(cmd, "pname"))); return; }
            if ("profileSyncStatus".equals(m)) {
                String tok = Boolean.TRUE.equals(cmd.get("hasOpen")) ? (s(cmd, "open") == null ? "" : s(cmd, "open")) : null;
                res.put("raw", br.profileSyncStatus(tok)); return;
            }
            if ("profileSyncStart".equals(m)) { res.put("raw", br.profileSyncStart(s(cmd, "open"), s(cmd, "kind"))); return; }
            if ("profileSyncDone".equals(m)) { res.put("raw", br.profileSyncDone(s(cmd, "open"), s(cmd, "ticket"))); return; }
            if ("profileLoginStart".equals(m)) {
                res.put("raw", br.profileLoginStart(s(cmd, "open"), s(cmd, "email"), s(cmd, "password"), s(cmd, "choice"), s(cmd, "pname")));
                return;
            }
            if ("profileLoginPoll".equals(m)) {
                String tok = Boolean.TRUE.equals(cmd.get("hasOpen")) ? (s(cmd, "open") == null ? "" : s(cmd, "open")) : null;
                res.put("raw", br.profileLoginPoll(tok, s(cmd, "ticket"))); return;
            }
            if ("profileLogout".equals(m)) { res.put("raw", br.profileLogout(s(cmd, "open"))); return; }
            if ("read".equals(m)) { res.put("raw", br.read(s(cmd, "file"))); return; }
            if ("append".equals(m)) { res.put("val", br.append(s(cmd, "file"), s(cmd, "text"))); return; }
            if ("appendMissing".equals(m)) { res.put("raw", br.appendMissing(s(cmd, "file"), s(cmd, "text"))); return; }
            if ("syncStatus".equals(m)) { res.put("raw", br.syncStatus()); return; }
            if ("syncStart".equals(m)) { res.put("val", br.syncStart(s(cmd, "kind"))); return; }
            if ("syncDone".equals(m)) { res.put("val", br.syncDone(s(cmd, "ticket"))); return; }
            if ("syncLogin".equals(m)) { res.put("val", br.syncLogin(s(cmd, "email"), s(cmd, "password"))); return; }
            if ("syncLoginResult".equals(m)) { res.put("raw", br.syncLoginResult(s(cmd, "ticket"))); return; }
            if ("syncHttpCalls".equals(m)) { res.put("val", br.syncHttpCalls()); return; }
            throw new IllegalArgumentException("不认识的 Bridge 方法 " + m);
        }
        if ("br_resume".equals(op)) {
            BridgeBox box = bridgeBox(cmd);
            if (Boolean.TRUE.equals(cmd.get("ageAll"))) {
                Field fs = ProfileStore.class.getDeclaredField("slots");
                fs.setAccessible(true);
                Field flf = Sync.class.getDeclaredField("lastFull");
                flf.setAccessible(true);
                synchronized (ProfileStore.PROFILE_LOCK) {
                    @SuppressWarnings("unchecked")
                    Map<String, ProfileStore.ProfileSlot> sm = (Map<String, ProfileStore.ProfileSlot>) fs.get(box.store);
                    for (ProfileStore.ProfileSlot sl : sm.values()) {
                        synchronized (sl.sync) { flf.setLong(sl.sync, 0L); }
                    }
                }
            }
            box.activity.onResume();
            if (Boolean.TRUE.equals(cmd.get("waitCurrent"))) {
                Sync curSync = box.store.currentSync();
                if (curSync != null) waitDone(curSync, curSync.currentFullTicket());
            }
            return;
        }
        if ("br_intercept".equals(op)) {
            BridgeBox box = bridgeBox(cmd);
            final Uri u = Uri.parse(s(cmd, "url"));
            WebResourceRequest req = new WebResourceRequest() {
                @Override public Uri getUrl() { return u; }
            };
            WebResourceResponse resp = box.local.shouldInterceptRequest(null, req);
            res.put("status", (long) resp.getStatusCode());
            res.put("mime", resp.getMimeType());
            res.put("text", new String(Sync.readAll(resp.getData(), 1 << 20), StandardCharsets.UTF_8));
            return;
        }
        if ("br_tts_stops".equals(op)) {
            BridgeBox box = bridgeBox(cmd);
            res.put("stops", (long) box.activity.tts.stopCount);
            return;
        }
        if ("br_slot_wait".equals(op)) {
            BridgeBox box = bridgeBox(cmd);
            ProfileStore.ProfileSlot slot = getSlot(box.store, s(cmd, "pid"));
            if (slot != null) {
                long t = cmd.get("ticket") instanceof Number ? ((Number) cmd.get("ticket")).longValue() : slot.sync.currentFullTicket();
                waitDone(slot.sync, t);
            }
            return;
        }
        if ("br_close_all".equals(op)) {
            BridgeBox box = bridgeBox(cmd);
            box.store.closeAllForTest();
            return;
        }
        throw new IllegalArgumentException("不认识的命令 " + op);
    }
}
