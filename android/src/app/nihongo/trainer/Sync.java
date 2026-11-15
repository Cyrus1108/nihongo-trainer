package app.nihongo.trainer;

import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.os.SystemClock;
import android.util.Log;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.math.BigInteger;
import java.net.HttpURLConnection;
import java.net.Proxy;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;

/**
 * 手机这一头的同步（docs/同步的约定.md，第 12.1 节是这里的做法）。照电脑上 server.py 的 Sync 再做一遍。
 * 整个进程只有一个（get），一条工作线程，同一时间只有一轮；续期也只在这一轮里做。页面重新加载、Activity 重建都打不断它。
 * 后端的地址和公开密钥在安装包的 assets/sync-config.json（构建时写进去，页面读不到）；没有这个文件就什么都不做，状态只报 {"on": false}。
 * 续期令牌、游标在 App 私有的 files/sync.json；访问令牌只在内存里；口令只在登录那一下用。三样都不写日志、不进状态。
 * 闸（都在唯一发请求的 http() 之前）：可调试的安装包只连本机（10.0.2.2、127.0.0.1、localhost）；正式版只用 https。
 */
final class Sync {
    static final String TAG = "nihongo";
    static final int WAIT_MS = 5000;           // 每个请求最多等这么久
    static final long EVERY_MS = 60000;        // 页面要状态、切回 App 时，离上一轮推和拉开始超过这么久才再同步
    static final int SETTLE_S = 300;           // 拉的游标只挪到到达时间早于「服务器现在减这么多秒」的行
    static final int PAGE = 1000, BATCH = 500, PAGES_MAX = 2000;
    static final long EARLY_MS = 60000;        // 访问令牌离过期不到这么久就先续期
    static final int READ_MAX = 32 * 1024 * 1024;
    static final String[][] TABLES = {{"reviews", "sync_reviews", "reviews.jsonl"}, {"flags", "sync_flags", "flags.jsonl"}};
    static final Set<String> RELOGIN = new HashSet<>(Arrays.asList("refresh_token_not_found", "refresh_token_already_used", "session_expired",
        "session_not_found", "user_not_found", "bad_jwt", "invalid_grant"));
    static final Set<String> LOCAL = new HashSet<>(Arrays.asList("10.0.2.2", "127.0.0.1", "localhost"));
    static final String NAME = "sync.json";

    private static Sync one;

    static synchronized Sync get(Context c) {
        if (one == null) one = new Sync(c.getApplicationContext());
        return one;
    }

    final File dir, file, tmp;
    final boolean debuggable;
    final String url, key, build, host, scheme, cfgErr;   // url 为 null：安装包里没有同步设置，不同步
    final AtomicLong httpCalls = new AtomicLong();          // 发过几个请求（给核对用：测试版指着外面时必须一直是 0）

    // 排轮次（拿着 this）
    private String want;                 // null、"push"、"full"
    private long queued = 1, done = 0;   // 下一轮的号、做完的最后一轮的号
    private long fullTicket = 0;         // 排着或正在做的那一轮推和拉的号
    private long lastFull = 0;           // 上一轮推和拉开始的时间（elapsedRealtime），0 是还没有
    private Thread worker;
    private String loginEmail, loginPass;
    private long loginId, loginSeq;
    private final Map<Long, String[]> loginResults = new HashMap<>();   // 按登录自己的号

    // 给页面看的（拿着 st）
    private final Object st = new Object();
    private boolean busy;
    private Long last;
    private int pushed, pulled, badPush, badPull;
    private String error, kind;

    // 只在工作线程里碰
    private String access;
    private long accessUntil;
    private String[] live;               // 续期换来的新令牌没存进 sync.json：{url, 文件里那个旧的, 新的}
    private String fileRt;
    private volatile String saveErr;
    private volatile boolean liveOn;
    private final Set<String> secrets = Collections.synchronizedSet(new HashSet<String>());
    private final Object fileLock = new Object();

    private static final ScheduledThreadPoolExecutor DOG = new ScheduledThreadPoolExecutor(1, new ThreadFactory() {
        @Override public Thread newThread(Runnable r) { Thread t = new Thread(r, "sync-timeout"); t.setDaemon(true); return t; }
    });

    private Sync(Context c) {
        dir = c.getFilesDir();
        file = new File(dir, NAME);
        tmp = new File(dir, NAME + ".tmp");
        debuggable = (c.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        tmp.delete();   // 上次写到一半被杀留下的，里面可能有令牌。一个 App 只有一个进程，不会删到别人正在写的
        String u = null, k = null, b = null, h = null, sc = null, err = null;
        boolean have = false;
        try {
            InputStream in = c.getAssets().open("sync-config.json");
            have = true;
            Object o = Json.parse(utf8(readAll(in, 65536)), 4);
            if (!(o instanceof Map)) throw new Json.Bad("不是一组设置");
            Map<?, ?> m = (Map<?, ?>) o;
            Object ou = m.get("url"), ok = m.get("key"), ob = m.get("build");
            if (!(ou instanceof String)) throw new Json.Bad("没有地址");
            URI x = new URI((String) ou);
            sc = x.getScheme();
            h = x.getHost();
            String p = x.getRawPath();
            if (h == null || x.getRawUserInfo() != null || x.getRawQuery() != null || x.getRawFragment() != null || (p != null && !p.isEmpty() && !p.equals("/"))
                || !("https".equals(sc) || "http".equals(sc)) || ((String) ou).matches(".*\\s.*"))
                throw new Json.Bad("地址不对：要 https:// 开头，只写到域名");
            h = h.toLowerCase(java.util.Locale.ROOT);
            if (!(ok instanceof String) || ((String) ok).isEmpty() || ((String) ok).length() > 4096 || !((String) ok).matches("[\\x21-\\x7e]+"))
                throw new Json.Bad("没有公开密钥");
            u = ((String) ou).replaceAll("/+$", "");
            k = (String) ok;
            b = ob instanceof String ? (String) ob : "";
        } catch (IOException e) {
            if (have) err = "安装包里的同步设置读不了（" + why(e) + "）";
        } catch (Exception e) {
            err = "安装包里的同步设置不对（" + why(e) + "）";
            u = u == null ? "" : u;
        }
        if (err != null && u == null) u = "";
        url = u; key = k; build = b == null ? "" : b; host = h; scheme = sc; cfgErr = err;
        if (key != null) secrets.add(key);
    }

    boolean on() { return url != null; }

    /** 能不能发请求：返回不同步的原因（kind, 话），能发返回 null。只看安装包本身，不看页面说什么。 */
    String[] gate() {
        if (cfgErr != null) return new String[]{"config", cfgErr};
        boolean localOnly = debuggable || !"release".equals(build);
        if (localOnly && !LOCAL.contains(host))
            return new String[]{"test", "测试版不同步：可调试的安装包只连本机的假后端（10.0.2.2），打进包的地址不是本机"};
        if (!localOnly && !"https".equals(scheme))
            return new String[]{"config", "正式版只用 https，打进包的地址不是 https"};
        return null;
    }

    /* ---------- 排一轮、等一轮（给接线用，都马上返回） ---------- */

    synchronized long kick(boolean full) {
        if (!on()) return 0;
        if (worker == null) {
            worker = new Thread(new Runnable() { @Override public void run() { loop(); } }, "sync");
            worker.setDaemon(true);
            worker.start();
        }
        want = full || "full".equals(want) ? "full" : "push";
        long t = queued;
        if (full) fullTicket = t;
        notifyAll();
        return t;
    }

    /** 页面要状态：有一轮推和拉排着或正在做，等它；不然离上一轮开始超过 60 秒，排一轮。返回要等的号，0 是不用等。 */
    synchronized long before() {
        if (!on()) return 0;
        if (fullTicket > done) return fullTicket;
        if (lastFull == 0 || SystemClock.elapsedRealtime() - lastFull >= EVERY_MS) return kick(true);
        return 0;
    }

    /** 切回 App（也包括刚打开）：离上一轮超过 60 秒，在后台推和拉一轮，不等。 */
    synchronized void resumed() {
        if (on() && fullTicket <= done && (lastFull == 0 || SystemClock.elapsedRealtime() - lastFull >= EVERY_MS)) kick(true);
    }

    synchronized boolean isDone(long t) { return done >= t; }

    /** 登录：排进下一轮，这一轮先登录再推和拉。口令只放到工作线程拿走为止。
     *  回 {这一次登录自己的号, 那一轮的号}。每次登录一个号：还没轮到就被后一次顶掉的，马上给它一个结果（说被后一次取代了），不让它一直等。 */
    synchronized long[] login(String email, String password) {
        if (!on()) return new long[]{0, 0};
        if (loginEmail != null && !loginResults.containsKey(loginId))
            loginResults.put(loginId, new String[]{"", "又点了一次登录，这一次不算，看后一次的结果"});
        loginId = ++loginSeq;
        loginEmail = email;
        loginPass = password;
        long t = kick(true);
        return new long[]{loginId, t};
    }

    /** 那一次登录（按登录自己的号）的结果：还没有回 null，成了回 {"ok"}，不成回 {"", 原因}。 */
    synchronized String[] loginResult(long id) { return loginResults.get(id); }

    private void loop() {
        while (true) {
            boolean full;
            long id, lid = 0;
            String em = null, pw = null;
            synchronized (this) {
                while (want == null) { try { wait(); } catch (InterruptedException e) { return; } }
                full = "full".equals(want);
                want = null;
                id = queued++;
                if (full) lastFull = SystemClock.elapsedRealtime();
                if (loginEmail != null) {   // 排着的登录一律在这一轮做（它的号一定是这一轮或更早的）
                    em = loginEmail; pw = loginPass; lid = loginId;
                    loginEmail = null; loginPass = null;
                }
            }
            try {
                if (em != null) {
                    String err = doLogin(em, pw);
                    pw = null;
                    synchronized (this) { loginResults.put(lid, err == null ? new String[]{"ok"} : new String[]{"", err}); }
                }
                run(full);
            } catch (Throwable e) {   // 没料到的错也只写进状态
                setErr("同步出了没料到的错：" + e.getClass().getSimpleName(), "net", null);
                Log.w(TAG, "sync unexpected " + e.getClass().getSimpleName());
                synchronized (this) { if (em != null && !loginResults.containsKey(lid)) loginResults.put(lid, new String[]{"", "登录时出了没料到的错：" + e.getClass().getSimpleName()}); }
            } finally {
                synchronized (st) { busy = false; }
                synchronized (this) { done = id; notifyAll(); }
            }
        }
    }

    /* ---------- 给页面的样子（第 10 节），没有口令、令牌、公开密钥 ---------- */

    String status() {
        JSONObject o = new JSONObject();
        try {
            if (!on()) { o.put("on", false); return o.toString(); }
            JSONObject loc = readLocal(false);
            boolean refresh = !loc.optString("refresh").isEmpty();
            boolean needLogin = !refresh && !loc.optString("relogin").isEmpty();
            o.put("on", true);
            o.put("login", refresh || liveOn);
            o.put("needLogin", needLogin);
            o.put("email", loc.optString("email").isEmpty() ? JSONObject.NULL : loc.optString("email"));
            synchronized (st) {
                o.put("busy", busy);
                o.put("last", last == null ? JSONObject.NULL : last);
                o.put("pushed", pushed); o.put("pulled", pulled); o.put("badPush", badPush); o.put("badPull", badPull);
                o.put("error", error == null ? JSONObject.NULL : error);
                o.put("kind", kind == null ? JSONObject.NULL : kind);
            }
            String warn = null;
            if (liveOn) warn = "续期换来的新令牌没存进 App 的同步记录（" + (saveErr != null ? saveErr : "写不进") + "），先用着内存里的；存进去之前关掉 App 就要重新登录";
            else if (saveErr != null) warn = saveErr + "，同步到哪儿了没记下，下一轮会多推、多拉一遍";
            o.put("warn", warn == null ? JSONObject.NULL : warn);
            String[] g = gate();
            if (g != null) { o.put("error", g[1]); o.put("kind", g[0]); if ("config".equals(g[0])) o.put("login", false); }
            else if (needLogin && o.isNull("error")) { o.put("error", scrub(loc.optString("relogin"))); o.put("kind", "login"); }
        } catch (Exception e) {
            return "{\"on\": true, \"login\": false, \"error\": \"同步的状态读不了\", \"kind\": \"config\"}";
        }
        return o.toString();
    }

    private void setErr(String msg, String k, int[] n) {
        synchronized (st) {
            error = msg; kind = k;
            if (n != null) { pushed = n[0]; pulled = n[1]; badPush = n[2]; badPull = n[3]; }
        }
        Log.i(TAG, "sync " + k + " " + msg);   // 已经遮掉口令和令牌；地址、状态码、后端的原话
    }

    String scrub(String msg) {
        if (msg == null) return null;
        List<String> s;
        synchronized (secrets) { s = new ArrayList<>(secrets); }
        Collections.sort(s, new java.util.Comparator<String>() { @Override public int compare(String a, String b) { return b.length() - a.length(); } });
        for (String x : s) if (x != null && x.length() >= 6) msg = msg.replace(x, "…");
        return msg;
    }

    /* ---------- App 私有的 sync.json ---------- */

    /** 读不了（坏了）时当作没登录，并写明要重新登录。 */
    JSONObject readLocal(boolean forWork) {
        synchronized (fileLock) {
            if (!file.exists()) return new JSONObject();
            try {
                JSONObject o = new JSONObject(utf8(readAll(new FileInputStream(file), 1 << 20)));
                Object r = o.opt("refresh");
                if (r != null && !(r instanceof String)) o.remove("refresh");
                if (o.has("refresh")) secrets.add(o.optString("refresh"));
                return o;
            } catch (Exception e) {
                JSONObject o = new JSONObject();
                try { o.put("relogin", "App 里存的同步记录读不了（" + e.getClass().getSimpleName() + "）"); } catch (Exception x) { }
                return o;
            }
        }
    }

    /** 先写临时文件、fsync、再改名。写不进返回 false，原因记在 saveErr。 */
    boolean save(JSONObject o) {
        synchronized (fileLock) {
            try {
                FileOutputStream out = new FileOutputStream(tmp);
                try { out.write(o.toString(1).getBytes(StandardCharsets.UTF_8)); out.flush(); out.getFD().sync(); } finally { out.close(); }
                if (!tmp.renameTo(file)) throw new IOException("改名没成");
                saveErr = null;
                return true;
            } catch (Exception e) {
                saveErr = "App 的同步记录写不进（" + why(e) + "）";
                tmp.delete();
                return false;
            }
        }
    }

    /* ---------- 一轮 ---------- */

    private String[] prepare(JSONObject loc) throws Exception {
        String[] g = gate();
        if (g != null) return g;
        fileRt = loc.optString("refresh", null);
        if (fileRt != null && fileRt.isEmpty()) fileRt = null;
        String[] lv = live;
        if (lv != null) {
            if (lv[0].equals(url) && eq(fileRt, lv[1])) {   // 文件里还是那个用掉的旧令牌：换成内存里的新的，再试着存
                loc.put("refresh", lv[2]);
                if (save(loc)) setLive(null);
            } else setLive(null);
        }
        if (!loc.optString("refresh").isEmpty() && !url.equals(loc.optString("authUrl"))) {   // 地址和登录时的对不上：旧令牌不发给新地址
            String was = loc.optString("authUrl");
            loc.remove("refresh");
            loc.put("relogin", "安装包里的同步地址改过了（登录时是 " + (was.isEmpty() ? "别的地址" : was) + "）");
            access = null;
            setLive(null);
            save(loc);
            return new String[]{"login", "要重新登录（" + loc.optString("relogin") + "）"};
        }
        return null;
    }

    private void setLive(String[] v) { live = v; liveOn = v != null; }

    private void run(boolean full) throws Exception {
        JSONObject loc = readLocal(true);
        String[] stop = prepare(loc);
        if (stop != null) { setErr(stop[1], stop[0], null); return; }
        if (loc.optString("refresh").isEmpty() && live == null) return;   // 没登录：什么都不做
        synchronized (st) { busy = true; }
        int[] n = new int[4];   // pushed, pulled, badPush, badPull
        try {
            JSONObject cur = cursor(loc);
            for (String[] t : TABLES) push(loc, cur.getJSONObject(t[0]), t[1], t[2], n);
            if (full) for (String[] t : TABLES) pull(loc, cur.getJSONObject(t[0]), t[1], t[2], n);
        } catch (SyncErr e) {
            setErr(scrub(e.getMessage()), e.kind, n);
            return;
        }
        synchronized (st) {
            last = System.currentTimeMillis(); error = null; kind = null;
            pushed = n[0]; pulled = n[1]; badPush = n[2]; badPull = n[3];
        }
        Log.i(TAG, "sync ok pushed=" + n[0] + " pulled=" + n[1] + " badPush=" + n[2] + " badPull=" + n[3]);
        if (full) checkContent(loc);
    }

    /** 推和拉做完以后：查最新的发布记录，有比正在用的、已经下好的都新的，就在后台下载（docs/同步的约定.md 第 15 节）。
     *  只下本机没有的文件，逐个核对 sha256；全部到齐才写 pending.json，下次打开 App 才换上。出错只记在 Content.error，不算同步出错，现在用的那一份不动。 */
    private void checkContent(JSONObject loc) {
        if (Content.dir == null) return;
        long seq = 0;
        try {
            Resp r = rest(loc, "GET", "/rest/v1/content_releases?select=seq,manifest,min_shell,published&order=seq.desc&limit=1", null, null);
            if (r.code < 200 || r.code >= 300) throw failed(r.code, r.body, "查不到新内容");
            org.json.JSONArray a = new org.json.JSONArray(utf8(r.body));
            if (a.length() == 0) { Content.error = null; return; }
            JSONObject row = a.getJSONObject(0);
            seq = row.getLong("seq");
            if (seq <= Math.max(Content.activeSeq, Content.pendingSeq)) { Content.error = null; return; }
            int min = row.optInt("min_shell", 1);
            if (min > Content.shell) { Content.needSeq = seq; Content.needMin = min; Content.error = null; return; }
            JSONObject files = row.getJSONObject("manifest").getJSONObject("files");
            int got = 0;
            for (java.util.Iterator<String> it = files.keys(); it.hasNext(); ) {
                JSONObject f = files.getJSONObject(it.next());
                String sha = f.getString("sha256");
                long size = f.getLong("size");
                if (!sha.matches("[0-9a-f]{64}")) throw new IOException("清单里的 sha256 不对");
                if (Content.haveBlob(sha, size)) continue;
                Resp b = rest(loc, "GET", "/storage/v1/object/authenticated/content/blobs/" + sha, null, null);
                if (b.code < 200 || b.code >= 300) throw failed(b.code, b.body, "下载不了 " + sha.substring(0, 12));
                Content.putBlob(sha, size, b.body);
                got++;
            }
            JSONObject rel = new JSONObject();
            rel.put("seq", seq);
            rel.put("published", row.optString("published", ""));
            rel.put("minShell", min);
            rel.put("files", files);
            Content.verify(rel, false);
            Content.markPending(rel);
            Content.error = null;
            Log.i(TAG, "content " + seq + " ready, downloaded " + got);
        } catch (Exception e) {
            Content.error = "新内容" + (seq > 0 ? "（第 " + seq + " 版）" : "") + "没下载完：" + scrub(why(e)) + "，继续用现在这一份";
            Log.i(TAG, "content " + Content.error);
        }
    }

    /** 游标绑在「地址加登录的人」上：换了就归零。 */
    private JSONObject cursor(JSONObject loc) throws Exception {
        String bound = url + "|" + loc.optString("user");
        JSONObject cur = loc.optJSONObject("cursor");
        if (cur == null || !bound.equals(cur.optString("bound", null))) {
            cur = new JSONObject();
            cur.put("bound", bound);
            loc.put("cursor", cur);
        }
        for (String[] t : TABLES) {
            JSONObject c = cur.optJSONObject(t[0]);
            boolean ok = c != null && c.opt("push") instanceof Number && c.opt("pull") instanceof Number && c.optLong("push", -1) >= 0 && c.optLong("pull", -1) >= 0
                && c.opt("tail") instanceof String && c.optString("tail").matches("(?:[0-9a-f]{2}){0,32}");
            if (!ok) {
                c = new JSONObject();
                c.put("push", 0L); c.put("tail", ""); c.put("pull", 0L);
                cur.put(t[0], c);
            }
        }
        return cur;
    }

    /* ---------- 联网 ---------- */

    static final class SyncErr extends Exception {
        final String kind;
        SyncErr(String kind, String msg) { super(msg); this.kind = kind; }
    }

    static final class Resp {
        int code; byte[] body; String date;
    }

    /** 唯一发请求的地方。闸在最前面；不跟跳转；本机的假后端不走代理；最多等 WAIT_MS（连、读各一次，外加一个总闸）。 */
    Resp http(String method, String u, Map<String, String> headers, String body) throws SyncErr {
        String[] g = gate();
        if (g != null || !u.startsWith(url + "/")) throw new SyncErr(g != null ? g[0] : "config", g != null ? g[1] : "要发的地址不是打进包的那一个");
        httpCalls.incrementAndGet();
        final AtomicBoolean late = new AtomicBoolean();
        HttpURLConnection c = null;
        ScheduledFuture<?> dog = null;
        try {
            URL x = new URL(u);
            c = (HttpURLConnection) (LOCAL.contains(host) ? x.openConnection(Proxy.NO_PROXY) : x.openConnection());
            final HttpURLConnection cc = c;
            dog = DOG.schedule(new Runnable() { @Override public void run() { late.set(true); cc.disconnect(); } }, WAIT_MS + 500, TimeUnit.MILLISECONDS);
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            c.setConnectTimeout(WAIT_MS);
            c.setReadTimeout(WAIT_MS);
            c.setRequestMethod(method);
            for (Map.Entry<String, String> e : headers.entrySet()) c.setRequestProperty(e.getKey(), e.getValue());
            // 连接照安卓默认的留着复用。试过每个请求都带 Connection: close：模拟器里对着本机的假后端，六轮里有一轮
            // 读回应时连接先断了（unexpected end of stream），复用的时候一次都没有，所以不带
            if (body != null) {
                byte[] b = body.getBytes(StandardCharsets.UTF_8);
                c.setDoOutput(true);
                c.setFixedLengthStreamingMode(b.length);
                OutputStream out = c.getOutputStream();
                try { out.write(b); } finally { out.close(); }
            }
            Resp r = new Resp();
            r.code = c.getResponseCode();
            InputStream in = r.code >= 400 ? c.getErrorStream() : c.getInputStream();
            r.body = in == null ? new byte[0] : readAll(in, READ_MAX);
            r.date = c.getHeaderField("Date");
            return r;
        } catch (IOException e) {
            String why = late.get() || e instanceof SocketTimeoutException ? "等了 " + (WAIT_MS / 1000) + " 秒没有回应" : e.getClass().getSimpleName() + (e.getMessage() != null ? "：" + e.getMessage() : "");
            throw new SyncErr("net", "连不上 " + host + portOf(u) + "（" + why + "）");
        } finally {
            if (dog != null) dog.cancel(false);
            if (c != null) c.disconnect();
        }
    }

    private static String portOf(String u) { try { int p = new URI(u).getPort(); return p > 0 ? ":" + p : ""; } catch (Exception e) { return ""; } }

    private Resp auth(String grant, Map<String, Object> body) throws SyncErr {
        Map<String, String> h = new LinkedHashMap<>();
        h.put("apikey", key);
        h.put("Content-Type", "application/json");
        return http("POST", url + "/auth/v1/token?grant_type=" + grant, h, Json.dumps(body));
    }

    /** 登录、续期成功的回应：新的续期令牌先写回，访问令牌只放内存。写不进时新令牌留在内存里用。 */
    private Map<?, ?> takeSession(JSONObject loc, byte[] raw) throws SyncErr {
        Map<?, ?> j;
        String at, rt;
        double exp = 3600;
        try {
            Object o = Json.parse(utf8(raw), 64);
            if (!(o instanceof Map)) throw new Json.Bad("");
            j = (Map<?, ?>) o;
            Object a = j.get("access_token"), r = j.get("refresh_token"), e = j.get("expires_in");
            if (!(a instanceof String) || ((String) a).isEmpty() || !(r instanceof String) || ((String) r).isEmpty()) throw new Json.Bad("");
            at = (String) a; rt = (String) r;
            if (isNum(e)) { double d = ((Number) e).doubleValue(); if (d > 0 && d < 1e7) exp = d; }
        } catch (Exception e) {
            throw new SyncErr("net", "登录接口回的内容读不懂");
        }
        secrets.add(at); secrets.add(rt);
        try {
            Object u = j.get("user");
            if (u instanceof Map && ((Map<?, ?>) u).get("id") instanceof String && !((String) ((Map<?, ?>) u).get("id")).isEmpty()) loc.put("user", ((Map<?, ?>) u).get("id"));
            loc.put("refresh", rt);
            loc.put("authUrl", url);
            loc.remove("relogin");
        } catch (Exception e) { throw new SyncErr("net", "登录接口回的内容读不懂"); }
        access = at;
        accessUntil = SystemClock.elapsedRealtime() + (long) (exp * 1000);
        if (save(loc)) setLive(null); else setLive(new String[]{url, fileRt, rt});
        return j;
    }

    private String token(JSONObject loc, boolean force) throws Exception {
        if (access != null && !force && SystemClock.elapsedRealtime() < accessUntil - EARLY_MS) return access;
        access = null;
        String rt = loc.optString("refresh");
        if (rt.isEmpty() && live != null) rt = live[2];
        Resp r = null;
        for (int attempt = 0; attempt < 2; attempt++) {
            try {
                Map<String, Object> b = new LinkedHashMap<>();
                b.put("refresh_token", rt);
                r = auth("refresh_token", b);
                if (r.code >= 200 && r.code < 300) { takeSession(loc, r.body); return access; }
            } catch (SyncErr e) {   // 发出去以后连不上、回应读不懂：后端可能已经换了令牌，马上用同一个旧的再试一次（10 秒的宽限之内）
                if (attempt == 0 && "net".equals(e.kind)) continue;
                throw e;
            }
            break;
        }
        String why = bodyMsg(r.body);
        if (why.isEmpty()) why = String.valueOf(r.code);
        if ((r.code == 400 || r.code == 401 || r.code == 403) && RELOGIN.contains(bodyCode(r.body))) {
            loc.remove("refresh");
            loc.put("relogin", why);
            setLive(null);
            save(loc);
            throw new SyncErr("login", "要重新登录（" + why + "）");
        }
        throw new SyncErr("net", "续期没成功：后端回了 " + r.code + "（" + why + "）");
    }

    private Resp rest(JSONObject loc, String method, String path, String body, String prefer) throws Exception {
        Resp r = null;
        for (int attempt = 0; attempt < 2; attempt++) {
            Map<String, String> h = new LinkedHashMap<>();
            h.put("apikey", key);
            h.put("Authorization", "Bearer " + token(loc, attempt == 1));
            h.put("Accept", "application/json");
            if (body != null) h.put("Content-Type", "application/json");
            if (prefer != null) h.put("Prefer", prefer);
            r = http(method, url + path, h, body);
            if (r.code == 401 && attempt == 0) continue;
            return r;
        }
        return r;
    }

    private static SyncErr failed(int code, byte[] raw, String what) {
        String why = bodyMsg(raw);
        boolean net = code >= 500 || code == 401 || code == 408 || code == 429 || code < 200;
        if (net) return new SyncErr("net", what + "：后端回了 " + code + (why.isEmpty() ? "" : "（" + why + "）"));
        return new SyncErr("reject", what + "：后端拒收（" + code + (why.isEmpty() ? "" : "，" + why) + "）");
    }

    static String bodyMsg(byte[] raw) {
        Object o;
        try { o = Json.parse(utf8(raw), 64); }
        catch (Exception e) { String t = new String(raw, 0, Math.min(raw.length, 200), StandardCharsets.UTF_8).trim(); return t; }
        if (!(o instanceof Map)) return "";
        for (String k : new String[]{"msg", "message", "error_description", "error"}) {
            Object v = ((Map<?, ?>) o).get(k);
            if (v instanceof String && !((String) v).trim().isEmpty()) { String t = ((String) v).trim(); return t.length() > 300 ? t.substring(0, 300) : t; }
        }
        return "";
    }

    static String bodyCode(byte[] raw) {
        try {
            Object o = Json.parse(utf8(raw), 64);
            if (!(o instanceof Map)) return "";
            Object v = ((Map<?, ?>) o).get("error_code");
            if (v == null || v == Json.NULL || "".equals(v)) v = ((Map<?, ?>) o).get("error");
            return v == null || v == Json.NULL ? "" : String.valueOf(v);
        } catch (Exception e) { return ""; }
    }

    /* ---------- 推（第 5 节） ---------- */

    private void push(JSONObject loc, JSONObject c, String table, String fname, int[] n) throws Exception {
        File f = new File(dir, fname);
        boolean review = "reviews.jsonl".equals(fname);
        long off = c.getLong("push");
        byte[] data;
        long size;
        try { synchronized (MainActivity.Bridge.LOCK) {
            size = f.exists() ? f.length() : 0;
            if (off > size || (off > 0 && !tailOk(f, off, c.getString("tail")))) {
                // 文件被换过、变短了：整份重推，拉的游标也归零（备份之后拉下来的行，序号都在拉的游标以下）
                off = 0;
                c.put("push", 0L); c.put("pull", 0L); c.put("tail", "");
            }
            if (off >= size) return;
            data = new byte[(int) (size - off)];
            RandomAccessFile r = new RandomAccessFile(f, "r");
            try { r.seek(off); r.readFully(data); } finally { r.close(); }
        } } catch (IOException e) { throw new SyncErr("net", "App 的 " + fname + " 读不了（" + why(e) + "）"); }
        int end = 0;
        for (int i = data.length - 1; i >= 0; i--) if (data[i] == '\n') { end = i + 1; break; }
        if (end == 0) return;   // 写到一半的行下次再说
        List<Object> rows = new ArrayList<>();
        List<Integer> ends = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        long now = System.currentTimeMillis();
        int pos = 0;
        while (pos < end) {
            int nl = pos;
            while (data[nl] != '\n') nl++;
            int a = pos, b = nl;
            pos = nl + 1;
            while (a < b && isSpace(data[a])) a++;
            while (b > a && isSpace(data[b - 1])) b--;
            if (a == b) continue;
            Map<String, Object> rec;
            try {
                Object o = Json.parse(strictUtf8(data, a, b - a), 32);
                rec = review ? cleanReview(o, now) : cleanFlag(o, now);
            } catch (Exception e) { n[2]++; continue; }   // 坏行不推，游标照样往后走
            boolean nul = false;
            for (Object v : rec.values()) if (v instanceof String && ((String) v).indexOf('\u0000') >= 0) nul = true;
            if (nul) { n[2]++; continue; }   // jsonb 存不了空字符：留在本机，不推
            String k = keyOf(rec);
            if (!seen.add(k)) continue;
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("key", k);
            row.put("rec", rec);
            rows.add(row);
            ends.add(pos);
        }
        for (int i = 0; i < rows.size(); i += BATCH) {
            List<Object> batch = rows.subList(i, Math.min(rows.size(), i + BATCH));
            Resp r = rest(loc, "POST", "/rest/v1/" + table + "?on_conflict=user_id,key", Json.dumps(batch), "resolution=ignore-duplicates,return=minimal");
            if (r.code < 200 || r.code >= 300) throw failed(r.code, r.body, "推不上去");
            movePush(c, f, off + ends.get(i + batch.size() - 1));
            save(loc);
            n[0] += batch.size();
        }
        if (c.getLong("push") != off + end) {   // 最后几行是坏行、空行或重复的：游标也越过它们
            movePush(c, f, off + end);
            save(loc);
        }
    }

    private static boolean isSpace(byte b) { return b == ' ' || b == '\t' || b == '\n' || b == '\r' || b == 0x0b || b == 0x0c; }

    /** 推的游标挪到 off，记下它前面最多 32 个字节。 */
    private static void movePush(JSONObject c, File f, long off) throws Exception {
        int k = (int) Math.min(32, off);
        byte[] b = new byte[k];
        synchronized (MainActivity.Bridge.LOCK) {
            RandomAccessFile r = new RandomAccessFile(f, "r");
            try { r.seek(off - k); r.readFully(b); } finally { r.close(); }
        }
        StringBuilder h = new StringBuilder();
        for (byte x : b) h.append(String.format("%02x", x & 0xff));
        c.put("tail", h.toString());
        c.put("push", off);
    }

    /** 调用时拿着 Bridge.LOCK。 */
    private static boolean tailOk(File f, long off, String tail) throws IOException {
        if (tail.length() / 2 != Math.min(32, off)) return false;
        byte[] b = new byte[tail.length() / 2];
        RandomAccessFile r = new RandomAccessFile(f, "r");
        try { r.seek(off - b.length); r.readFully(b); } finally { r.close(); }
        for (int i = 0; i < b.length; i++) if ((b[i] & 0xff) != Integer.parseInt(tail.substring(2 * i, 2 * i + 2), 16)) return false;
        return true;
    }

    /* ---------- 拉（第 6、7 节） ---------- */

    private void pull(JSONObject loc, JSONObject c, String table, String fname, int[] n) throws Exception {
        long after = c.getLong("pull");
        List<Map<?, ?>> rows = new ArrayList<>();
        Instant serverNow = null;
        int pages = 0;
        while (true) {
            if (++pages > PAGES_MAX) throw new SyncErr("net", "拉不下来：翻了 " + PAGES_MAX + " 页还没完");
            Resp r = rest(loc, "GET", "/rest/v1/" + table + "?select=seq,rec,arrived&seq=gt." + after + "&order=seq.asc&limit=" + PAGE, null, null);
            if (r.code < 200 || r.code >= 300) throw failed(r.code, r.body, "拉不下来");
            Object page;
            try { page = Json.parse(strictUtf8(r.body, 0, r.body.length), 512); } catch (Exception e) { page = null; }
            if (!(page instanceof List)) throw new SyncErr("reject", "拉不下来：后端回的不是一列记录");
            Instant d = parseTime(r.date);
            if (d != null) serverNow = d;
            List<?> p = (List<?>) page;
            if (p.isEmpty()) break;
            for (Object x : p) {
                Object seq = x instanceof Map ? ((Map<?, ?>) x).get("seq") : null;
                if (!(seq instanceof Long) || (Long) seq <= after) throw new SyncErr("reject", "拉不下来：后端给的序号不是从小到大");
                after = (Long) seq;
                rows.add((Map<?, ?>) x);
            }
        }
        if (rows.isEmpty()) return;
        boolean review = "reviews.jsonl".equals(fname);
        long now = System.currentTimeMillis();
        StringBuilder lines = new StringBuilder();
        for (Map<?, ?> row : rows) {
            try {
                Map<String, Object> rec = review ? cleanReview(row.get("rec"), now) : cleanFlag(row.get("rec"), now);
                lines.append(Json.dumps(rec)).append('\n');
            } catch (Json.Bad e) { n[3]++; }   // 收不了的（比如那台设备的钟快了一天以上）：不追加，照实报
        }
        File f = new File(dir, fname);
        long[] res;
        try { res = MainActivity.Bridge.appendMissingLines(f, lines.toString(), true); }   // 去重、按（日期，时间）排好再一次追加。回 {加了几条, 追加前多长, 追加后多长}
        catch (IOException e) { throw new SyncErr("net", "拉下来的记录写不进 App 的 " + fname + "（" + why(e) + "）"); }
        n[1] += (int) res[0];
        if (res[0] > 0 && c.getLong("push") == res[1]) movePush(c, f, res[2]);   // 推的游标原来在末尾：跟着挪
        Instant limit = (serverNow != null ? serverNow : Instant.now()).minusSeconds(SETTLE_S);
        long settled = -1;
        for (Map<?, ?> row : rows) {
            Instant a = parseTime(row.get("arrived") instanceof String ? (String) row.get("arrived") : null);
            if (a != null && !a.isAfter(limit)) settled = Math.max(settled, (Long) row.get("seq"));
        }
        if (settled >= 0) c.put("pull", Math.max(c.getLong("pull"), settled));
        save(loc);
    }

    static Instant parseTime(String s) {
        if (s == null || s.isEmpty()) return null;
        try { return OffsetDateTime.parse(s.replace("Z", "+00:00").replace(' ', 'T')).toInstant(); } catch (Exception e) { }
        try { return LocalDateTime.parse(s.replace(' ', 'T')).toInstant(ZoneOffset.UTC); } catch (Exception e) { }
        try { return OffsetDateTime.parse(s, DateTimeFormatter.RFC_1123_DATE_TIME).toInstant(); } catch (Exception e) { }
        return null;
    }

    /* ---------- 登录 ---------- */

    private String doLogin(String email, String password) {
        secrets.add(password);
        try {
            String[] g = gate();
            if (g != null) return g[1];
            JSONObject loc = readLocal(true);
            fileRt = loc.optString("refresh", null);
            Resp r;
            try {
                Map<String, Object> b = new LinkedHashMap<>();
                b.put("email", email);
                b.put("password", password);
                r = auth("password", b);
            } catch (SyncErr e) { return scrub(e.getMessage()); }
            if (r.code >= 200 && r.code < 300) {
                try {
                    loc.put("email", email);
                    takeSession(loc, r.body);
                } catch (SyncErr e) { return scrub(e.getMessage()); }
                catch (Exception e) { return "登录以后存不下来（" + e.getClass().getSimpleName() + "）"; }
                synchronized (st) { error = null; kind = null; }
                return null;
            }
            String ec = bodyCode(r.body);
            if ("invalid_credentials".equals(ec) || "invalid_grant".equals(ec)) return "邮箱或口令不对";
            if ("email_not_confirmed".equals(ec)) return "这个邮箱还没确认";
            String m = bodyMsg(r.body);
            return scrub("登录不上：后端回了 " + r.code + (m.isEmpty() ? "" : "（" + m + "）"));
        } finally {
            secrets.remove(password);
        }
    }

    /* ---------- 记录的校验和写法：照 server.py 的 clean_review、clean_flag ---------- */

    static final long T_MIN = 1577836800000L, DAY_MS = 86400000L;
    static final String[] COUNTS = {"plays", "slow", "drill", "place"};
    static final Set<String> FLAG_KINDS = new HashSet<>(Arrays.asList("answer", "audio", "unclear"));

    static boolean isNum(Object x) {
        if (x instanceof Long || x instanceof BigInteger) return true;
        return x instanceof Double && !((Double) x).isNaN() && !((Double) x).isInfinite();
    }

    /** x 和 v 比大小（x 是 isNum 的），和 Python 里整数、小数直接比一样。 */
    static int cmp(Object x, long v) {
        if (x instanceof Long) return Long.compare((Long) x, v);
        if (x instanceof BigInteger) return ((BigInteger) x).compareTo(BigInteger.valueOf(v));
        double d = (Double) x, w = v;   // 不用 Double.compare：它认为 -0.0 比 0 小，Python 认为一样（0 <= -0.0）
        return d < w ? -1 : d > w ? 1 : 0;
    }

    static long trunc(Object x) {
        if (x instanceof Long) return (Long) x;
        if (x instanceof BigInteger) return ((BigInteger) x).longValue();
        return (long) (double) (Double) x;   // 往零截断，和 Python 的 int() 一样
    }

    static boolean goodT(Object t, long now) { return isNum(t) && cmp(t, T_MIN) >= 0 && cmp(t, now + DAY_MS) <= 0; }

    static boolean isDay(Object s) {
        if (!(s instanceof String) || ((String) s).length() != 10 || !((String) s).matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")) return false;
        String d = (String) s;
        int y = Integer.parseInt(d.substring(0, 4)), m = Integer.parseInt(d.substring(5, 7)), dd = Integer.parseInt(d.substring(8));
        if (y < 1) return false;
        try { LocalDate.of(y, m, dd); return true; } catch (Exception e) { return false; }
    }

    static int cpLen(String s) { return s.codePointCount(0, s.length()); }

    static String head(String s, int n) { return cpLen(s) <= n ? s : s.substring(0, s.offsetByCodePoints(0, n)); }

    static boolean lone(String s) {
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (Character.isHighSurrogate(c)) { if (i + 1 < s.length() && Character.isLowSurrogate(s.charAt(i + 1))) i++; else return true; }
            else if (Character.isLowSurrogate(c)) return true;
        }
        return false;
    }

    private static boolean goodItem(Object x) { return x instanceof String && !((String) x).isEmpty() && cpLen((String) x) <= 100; }

    private static Map<String, Object> noLone(Map<String, Object> rec) throws Json.Bad {
        for (Object v : rec.values()) if (v instanceof String && lone((String) v)) throw new Json.Bad("里面有存不成 UTF-8 的字符");
        return rec;
    }

    static Map<String, Object> cleanReview(Object o, long now) throws Json.Bad {
        if (!(o instanceof Map)) throw new Json.Bad("不是对象");
        Map<?, ?> b = (Map<?, ?>) o;
        Object item = b.get("item"), d = b.get("d"), ok = b.get("ok"), t = b.get("t");
        if (!goodItem(item)) throw new Json.Bad("item 不对");
        if (!isDay(d)) throw new Json.Bad("d 不对");
        if (!(ok instanceof Boolean)) throw new Json.Bad("ok 不对");
        if (!goodT(t, now)) throw new Json.Bad("t 不对");
        Map<String, Object> rec = new LinkedHashMap<>();
        rec.put("t", trunc(t)); rec.put("d", d); rec.put("item", item); rec.put("ok", ok);
        Object ans = b.get("ans"), ms = b.get("ms");
        if (ans instanceof String) rec.put("ans", head((String) ans, 200));
        if (isNum(ms) && cmp(ms, 0) >= 0 && cmp(ms, DAY_MS) <= 0) rec.put("ms", trunc(ms));
        for (String k : COUNTS) {
            Object v = b.get(k);
            if (v instanceof Long && (Long) v >= 0 && (Long) v <= 999) rec.put(k, v);
        }
        return noLone(rec);
    }

    static Map<String, Object> cleanFlag(Object o, long now) throws Json.Bad {
        if (!(o instanceof Map)) throw new Json.Bad("不是对象");
        Map<?, ?> b = (Map<?, ?>) o;
        Object item = b.get("item"), d = b.get("d"), t = b.get("t"), k = b.get("kind");
        if (!goodItem(item)) throw new Json.Bad("item 不对");
        if (!isDay(d)) throw new Json.Bad("d 不对");
        if (!goodT(t, now)) throw new Json.Bad("t 不对");
        if (!(k instanceof String) || !FLAG_KINDS.contains(k)) throw new Json.Bad("kind 不对");
        Map<String, Object> rec = new LinkedHashMap<>();
        rec.put("t", trunc(t)); rec.put("d", d); rec.put("item", item); rec.put("kind", k);
        if (b.get("ans") instanceof String) rec.put("ans", head((String) b.get("ans"), 200));
        return noLone(rec);
    }

    static String keyOf(Map<String, Object> rec) { return rec.get("t") + "|" + rec.get("item"); }

    /** 文件里一行的「时间|题目」，和 server.py 的 existing_keys 一样宽：只要解得出 t 和 item 就算（坏行、不合格的也拿来去重）。解不出返回 null。 */
    static String lineKey(byte[] b, int off, int len) {
        try {
            Object o = Json.parse(strictUtf8(b, off, len), 32);
            if (!(o instanceof Map)) return null;
            Object t = ((Map<?, ?>) o).get("t"), item = ((Map<?, ?>) o).get("item");
            if (!isNum(t) || !(item instanceof String)) return null;
            if (t instanceof BigInteger) return ((BigInteger) t).toString() + "|" + item;
            return trunc(t) + "|" + item;
        } catch (Exception e) { return null; }
    }

    /* ---------- 小工具 ---------- */

    static byte[] readAll(InputStream in, int max) throws IOException {
        try {
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) { b.write(buf, 0, n); if (b.size() > max) throw new IOException("太大了"); }
            return b.toByteArray();
        } finally { in.close(); }
    }

    static String utf8(byte[] b) throws CharacterCodingException { return strictUtf8(b, 0, b.length); }

    /** 不合法的 UTF-8 一律报错（和 Python 的 decode("utf-8") 一样），不悄悄换成问号。 */
    static String strictUtf8(byte[] b, int off, int len) throws CharacterCodingException {
        return StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT)
            .decode(ByteBuffer.wrap(b, off, len)).toString();
    }

    static String why(Exception e) { return e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName(); }

    private static boolean eq(String a, String b) { return a == null ? b == null : a.equals(b); }
}
