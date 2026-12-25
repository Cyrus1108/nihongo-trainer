package app.nihongo.trainer;

import android.content.Context;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Pattern;

/**
 * 安卓端本机学习者档案管理（CYR-97 第 1 阶段，对齐 docs/档案接口.md 与 docs/安卓访客归属-目标与验收.md）。
 *
 * 职责：
 * - 管理 files/profiles.json（先写 .tmp、fsync、再原子改名）与 files/p-<16位小写hex>/ 档案目录；
 *   旧进度保留在 files/ 根目录（dir: "."，legacy: true），不搬、不改任何旧文件。
 * - 索引损坏、不可读、目录映射与编号不一致、或索引缺失但存在 p-* 痕迹时进入恢复态（recovery）：
 *   不打开任何档案、不读记录、不同步、不写入、不重建索引（读回 503，写回 409 kind="recovery"）。
 * - 进程内每份档案只有一个固定 dir 的 ProfileSlot 与 Sync 实例（A→B→A 复用同一实例）；
 *   切换时先原子写索引，再作废旧打开凭证、关闭旧 Sync、启用新凭证并唤醒目标 Sync。
 * - 统一锁顺序：Sync.workLock -> PROFILE_LOCK -> MainActivity.Bridge.LOCK -> Sync.fileLock，
 *   以及 PROFILE_LOCK -> Sync.this -> Sync.st。绝不在持有 PROFILE_LOCK 或 Bridge.LOCK 时等待网络。
 * - 提供访客记录保守检测 hasGuestData（同时查 reviews.jsonl 与 flags.jsonl，坏行或不可读均按有记录拦截）、
 *   跨档案 elsewhere 查重、登录三选一（含 choice="new" 与未带 choice 的 0 请求本地拦截）、退出同步与种子写入门禁。
 */
final class ProfileStore {
    static final String TAG = "nihongo";
    static final String PROFILES_NAME = "profiles.json";
    static final Pattern PROFILE_ID = Pattern.compile("[0-9a-f]{16}");
    static final int PROFILE_NAME_MAX = 40;
    static final int PROFILE_MAX = 50;
    static final int PROFILE_PARSE_MAX = 1000;
    static final long T_SHAPE_MAX = 253402300799999L;   // 9999-12-31T23:59:59.999Z
    static final String DEFAULT_LEGACY_NAME = "本机档案";
    static final String DEFAULT_NEW_NAME = "新档案";
    static final String GUEST_CHOICE_ERR =
        "这份档案里已经有作答或标记。登录前要选：并进这个帐号（adopt，推上去撤不回），"
        + "或者新建一份空档案再登录（new，这份原样留着）。这次没有登录";
    static final String ELSEWHERE_ERR =
        "这个帐号已经绑在本机另一份档案上，请切到那份档案再登录（这份档案没有改动）";

    /** 打开、关掉、新建、核对凭证、首次归属核对与 sync.json 落盘都在这把锁里；绝不在里面联网。 */
    static final Object PROFILE_LOCK = new Object();

    private static final SecureRandom RNG = new SecureRandom();
    private static ProfileStore one;

    static synchronized ProfileStore get(Context c) {
        if (one == null) one = new ProfileStore(c.getApplicationContext()).load();
        return one;
    }

    /** 档案层拒绝：httpStatus 对应电脑端契约状态码（400/404/409/500/503），body 含 error、kind 等结构化字段。 */
    static final class ProfileErr extends Exception {
        final int httpStatus;
        final String kind;
        final String need;
        final String gone;
        final JSONObject body;

        ProfileErr(int httpStatus, String kind, String error) {
            this(httpStatus, kind, null, null, error, null);
        }

        ProfileErr(int httpStatus, String kind, String need, String gone, String error, JSONObject extraBody) {
            super(error);
            this.httpStatus = httpStatus;
            this.kind = kind;
            this.need = need;
            this.gone = gone;
            JSONObject b = extraBody != null ? extraBody : new JSONObject();
            try {
                if (!b.has("ok")) b.put("ok", false);
                if (!b.has("error")) b.put("error", error);
                if (!b.has("kind") && kind != null) b.put("kind", kind);
                if (need != null && !b.has("need")) b.put("need", need);
                if (gone != null && !b.has("gone")) b.put("gone", gone);
            } catch (JSONException e) { }
            this.body = b;
        }
    }

    /** 进程内每份档案固定的一组对象：编号、目录、是否旧档案、独立的 Sync 实例。 */
    static final class ProfileSlot {
        final String pid;
        final File dir;
        final boolean legacy;
        final Sync sync;

        ProfileSlot(String pid, File dir, boolean legacy, Sync sync) {
            this.pid = pid;
            this.dir = dir;
            this.legacy = legacy;
            this.sync = sync;
        }
    }

    /** 一次打开档案生成的会话与打开凭证：切换或关闭后 alive 置 false，旧凭证一律回 409 kind="profile"。 */
    static final class ProfileSession {
        final ProfileSlot slot;
        final String pid;
        final String token;
        volatile boolean alive = true;

        ProfileSession(ProfileSlot slot, String token) {
            this.slot = slot;
            this.pid = slot.pid;
            this.token = token;
        }

        String openValue() { return pid + "." + token; }
        boolean isLegacy() { return slot.legacy; }
    }

    private static final class BadIndex extends Exception {
        BadIndex(String m) { super(m); }
    }

    final Context appContext;
    final File root;
    final File indexFile;
    final File indexTmp;

    // 受 PROFILE_LOCK 保护
    private Map<String, Object> index;
    private String recoveryProblem;
    private String note;
    private boolean volatileMode;
    private final Map<String, ProfileSlot> slots = new LinkedHashMap<>();
    private ProfileSession cur;

    // 异步登录任务表与会话绑定同步票据表（供第 2 阶段 Bridge 轮询，避免跨档案/旧会话票据串用）
    private static final class SyncTicket {
        final ProfileSession sess;
        final long rawTicket;
        SyncTicket(ProfileSession sess, long rawTicket) {
            this.sess = sess;
            this.rawTicket = rawTicket;
        }
    }

    private static final class LoginTask {
        final ProfileSession fromSession;
        final String fromOpen;
        final boolean isNewChoice;
        volatile boolean done;
        volatile String resultEnvelope;
        volatile String legacyEnvelope;

        LoginTask(ProfileSession fromSession, String fromOpen, boolean isNewChoice) {
            this.fromSession = fromSession;
            this.fromOpen = fromOpen;
            this.isNewChoice = isNewChoice;
        }
    }

    private static final class LegacyLoginTicket {
        final ProfileSession sess;
        final long rawLoginId;
        final String immediateBody;

        LegacyLoginTicket(ProfileSession sess, long rawLoginId, String immediateBody) {
            this.sess = sess;
            this.rawLoginId = rawLoginId;
            this.immediateBody = immediateBody;
        }
    }

    private final AtomicLong asyncSeq = new AtomicLong();
    private final Map<String, String> asyncResults = new LinkedHashMap<String, String>() {
        @Override protected boolean removeEldestEntry(Map.Entry<String, String> eldest) { return size() > 64; }
    };
    private final Map<String, LoginTask> loginTasks = new LinkedHashMap<String, LoginTask>() {
        @Override protected boolean removeEldestEntry(Map.Entry<String, LoginTask> eldest) { return size() > 64; }
    };
    private final AtomicLong syncTicketSeq = new AtomicLong();
    private final Map<String, SyncTicket> syncTickets = new LinkedHashMap<String, SyncTicket>() {
        @Override protected boolean removeEldestEntry(Map.Entry<String, SyncTicket> eldest) { return size() > 128; }
    };
    private final AtomicLong legacyLoginSeq = new AtomicLong();
    private final Map<String, LegacyLoginTicket> legacyLoginTickets = new LinkedHashMap<String, LegacyLoginTicket>() {
        @Override protected boolean removeEldestEntry(Map.Entry<String, LegacyLoginTicket> eldest) { return size() > 64; }
    };

    // 安装包级别的同步配置快照（只读 assets/sync-config.json，所有档案共享）
    private final Sync.Config syncCfg;

    ProfileStore(Context c) {
        this.appContext = c.getApplicationContext();
        this.root = this.appContext.getFilesDir();
        this.indexFile = new File(this.root, PROFILES_NAME);
        this.indexTmp = new File(this.root, PROFILES_NAME + ".tmp");
        this.syncCfg = Sync.readAppConfig(this.appContext);
    }

    /* ---------- 启动加载、临时文件清理与恢复态 ---------- */

    ProfileStore load() {
        synchronized (PROFILE_LOCK) {
            cleanupTempFiles();
            byte[] raw = null;
            boolean exists = indexFile.exists();
            if (exists) {
                if (!indexFile.isFile()) {
                    return enterRecovery("档案索引 " + PROFILES_NAME + " 读不了（不是普通文件）");
                }
                try {
                    raw = Sync.readAll(new FileInputStream(indexFile), 4 * 1024 * 1024);
                } catch (Exception e) {
                    return enterRecovery("档案索引 " + PROFILES_NAME + " 读不了（" + Sync.why(e) + "）");
                }
            }
            if (raw == null) {
                List<String> traces;
                try {
                    traces = findTraces();
                } catch (IOException e) {
                    return enterRecovery("看不了进度文件夹里有什么（" + Sync.why(e) + "），认不出有没有别的档案");
                }
                if (!traces.isEmpty()) {
                    StringBuilder sb = new StringBuilder();
                    int lim = Math.min(5, traces.size());
                    for (int i = 0; i < lim; i++) {
                        if (i > 0) sb.append("、");
                        sb.append(traces.get(i));
                    }
                    return enterRecovery("档案索引 " + PROFILES_NAME + " 不见了，目录里却还有 "
                        + traces.size() + " 份档案的痕迹（" + sb + "）");
                }
                // 首次单人升级：仅登记原有目录（dir: "."，legacy: true），不搬、不改任何已有文件
                String pid = newId(Collections.<String>emptySet());
                Map<String, Object> idx = new LinkedHashMap<>();
                idx.put("v", 1L);
                idx.put("active", pid);
                Map<String, Object> profs = new LinkedHashMap<>();
                Map<String, Object> entry = new LinkedHashMap<>();
                entry.put("name", DEFAULT_LEGACY_NAME);
                entry.put("dir", ".");
                entry.put("legacy", Boolean.TRUE);
                entry.put("created", System.currentTimeMillis());
                entry.put("closedAt", 0L);
                profs.put(pid, entry);
                idx.put("profiles", profs);
                index = idx;
                try {
                    saveIndex(index);
                } catch (IOException e) {
                    volatileMode = true;
                    note = "档案索引 " + PROFILES_NAME + " 没写进去（" + Sync.why(e)
                        + "），这次只用原来这一份进度；要新建档案，等这个文件写得进再说";
                }
            } else {
                try {
                    index = parseIndex(raw);
                } catch (BadIndex e) {
                    return enterRecovery("档案索引 " + PROFILES_NAME + " 坏了（" + e.getMessage() + "）");
                }
            }
            Map<String, Object> profs = profilesMap(index);
            if (profs.size() == 1) {
                // 只有 1 份档案时直接打开；2 份及以上启动停在选择页（cur 保持 null）
                String onlyPid = profs.keySet().iterator().next();
                try {
                    activateLocked(onlyPid, true);
                } catch (ProfileErr e) {
                    note = e.getMessage();
                }
            }
            return this;
        }
    }

    /** 启动时清理残留的 .tmp 临时文件（仅清理普通文件，不触碰目录）。 */
    private void cleanupTempFiles() {
        if (indexTmp.isFile()) indexTmp.delete();
        File rootSyncTmp = new File(root, Sync.NAME + ".tmp");
        if (rootSyncTmp.isFile()) rootSyncTmp.delete();
        File[] kids = root.listFiles();
        if (kids != null) {
            for (File k : kids) {
                if (k.isDirectory() && k.getName().toLowerCase(Locale.ROOT).startsWith("p-")) {
                    File st = new File(k, Sync.NAME + ".tmp");
                    if (st.isFile()) st.delete();
                }
            }
        }
    }

    private ProfileStore enterRecovery(String problem) {
        recoveryProblem = problem;
        index = null;
        cur = null;
        return this;
    }

    private List<String> findTraces() throws IOException {
        if (!root.exists()) return Collections.emptyList();
        String[] names = root.list();
        if (names == null) throw new IOException("目录读不了");
        List<String> out = new ArrayList<>();
        for (String n : names) {
            if (n.toLowerCase(Locale.ROOT).startsWith("p-")) out.add(n);
        }
        Collections.sort(out);
        return out;
    }

    boolean isRecovery() { synchronized (PROFILE_LOCK) { return recoveryProblem != null; } }
    String recoveryProblem() { synchronized (PROFILE_LOCK) { return recoveryProblem; } }
    String note() { synchronized (PROFILE_LOCK) { return note; } }
    boolean isVolatile() { synchronized (PROFILE_LOCK) { return volatileMode; } }

    int profileCount() {
        synchronized (PROFILE_LOCK) {
            return (recoveryProblem != null || index == null) ? 0 : profilesMap(index).size();
        }
    }

    ProfileSession current() { synchronized (PROFILE_LOCK) { return cur; } }

    Sync currentSync() {
        synchronized (PROFILE_LOCK) {
            return cur != null && cur.alive ? cur.slot.sync : null;
        }
    }

    JSONObject recoveryBody() {
        String p;
        synchronized (PROFILE_LOCK) { p = recoveryProblem != null ? recoveryProblem : "档案索引异常"; }
        JSONObject o = new JSONObject();
        try {
            o.put("error", p + "。为了不把别人的记录拿出来，这次没有打开任何档案，不同步、不写入，原来的文件都没动。先把数据备份后再排查");
            o.put("kind", "recovery");
            JSONObject rec = new JSONObject();
            rec.put("problem", p);
            o.put("recovery", rec);
            o.put("profile", JSONObject.NULL);
            o.put("profiles", new JSONArray());
        } catch (JSONException e) { }
        return o;
    }

    /* ---------- 索引严格校验与原子写入 ---------- */

    static boolean profileNameOk(Object v) {
        if (!(v instanceof String)) return false;
        String s = (String) v;
        if (s.isEmpty() || Sync.cpLen(s) > PROFILE_NAME_MAX) return false;
        if (Character.isWhitespace(s.codePointAt(0)) || Character.isWhitespace(s.codePointBefore(s.length()))) return false;
        if (Sync.lone(s)) return false;
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c < 0x20 || c == 0x7f) return false;
        }
        return true;
    }

    @SuppressWarnings("unchecked")
    static Map<String, Object> parseIndex(byte[] raw) throws BadIndex {
        String text;
        try {
            int off = (raw.length >= 3 && (raw[0] & 0xff) == 0xef && (raw[1] & 0xff) == 0xbb && (raw[2] & 0xff) == 0xbf) ? 3 : 0;
            text = Sync.strictUtf8(raw, off, raw.length - off);
        } catch (Exception e) {
            throw new BadIndex("不是合法的 UTF-8");
        }
        Object parsed;
        try {
            parsed = Json.parse(text, 64);
        } catch (Json.Bad e) {
            throw new BadIndex("不是能读的 JSON（" + e.getMessage() + "）");
        }
        if (!(parsed instanceof Map)) throw new BadIndex("最外层不是对象");
        Map<String, Object> idx = (Map<String, Object>) parsed;
        Object v = idx.get("v");
        if (!(v instanceof Long)) throw new BadIndex("没有版本号 v");
        if (((Long) v).longValue() != 1L) throw new BadIndex("版本 " + v + " 不认得（多半是新版写的）");
        Object profObj = idx.get("profiles");
        if (!(profObj instanceof Map) || ((Map<?, ?>) profObj).isEmpty()) throw new BadIndex("profiles 不是一组档案");
        Map<String, Object> profs = (Map<String, Object>) profObj;
        if (profs.size() > PROFILE_PARSE_MAX) throw new BadIndex("档案多得不正常");
        int legacyCount = 0;
        for (Map.Entry<String, Object> e : profs.entrySet()) {
            String pid = e.getKey();
            if (pid == null || !PROFILE_ID.matcher(pid).matches()) {
                String head = pid == null ? "null" : pid.substring(0, Math.min(24, pid.length()));
                throw new BadIndex("档案编号 " + head + " 不对");
            }
            if (!(e.getValue() instanceof Map)) throw new BadIndex("档案 " + pid + " 不是对象");
            Map<String, Object> p = (Map<String, Object>) e.getValue();
            if (!profileNameOk(p.get("name"))) throw new BadIndex("档案 " + pid + " 的名字不对");
            Object leg = p.get("legacy");
            if (leg != null && leg != Json.NULL && !(leg instanceof Boolean)) throw new BadIndex("档案 " + pid + " 的 legacy 不对");
            boolean isLegacy = Boolean.TRUE.equals(leg);
            String wantDir = isLegacy ? "." : "p-" + pid;
            if (!wantDir.equals(p.get("dir"))) throw new BadIndex("档案 " + pid + " 的文件夹不对");
            if (isLegacy) legacyCount++;
            for (String tk : new String[]{"created", "closedAt"}) {
                if (p.containsKey(tk)) {
                    Object tv = p.get(tk);
                    if (!(tv instanceof Long) || ((Long) tv) < 0L || ((Long) tv) > T_SHAPE_MAX) {
                        throw new BadIndex("档案 " + pid + " 的 " + tk + " 不对");
                    }
                }
            }
        }
        if (legacyCount > 1) throw new BadIndex("有两份旧档案");
        Object act = idx.get("active");
        if (act != null && act != Json.NULL && (!(act instanceof String) || !profs.containsKey(act))) {
            throw new BadIndex("active 指的档案不在");
        }
        return idx;
    }

    private void saveIndex(Map<String, Object> idx) throws IOException {
        JSONObject jo;
        try {
            jo = (JSONObject) toOrgJson(idx);
        } catch (JSONException e) {
            throw new IOException("索引序列化失败", e);
        }
        byte[] data;
        try {
            data = jo.toString(1).getBytes(StandardCharsets.UTF_8);
        } catch (JSONException e) {
            throw new IOException("索引序列化失败", e);
        }
        try {
            FileOutputStream out = new FileOutputStream(indexTmp);
            try {
                out.write(data);
                out.flush();
                out.getFD().sync();
            } finally {
                out.close();
            }
            Sync.replaceFile(indexTmp, indexFile);
        } catch (IOException e) {
            if (indexTmp.isFile()) indexTmp.delete();
            throw e;
        }
    }

    @SuppressWarnings("unchecked")
    private static Object toOrgJson(Object v) throws JSONException {
        if (v == null || v == Json.NULL) return JSONObject.NULL;
        if (v instanceof Map) {
            JSONObject o = new JSONObject();
            for (Map.Entry<String, Object> e : ((Map<String, Object>) v).entrySet()) {
                o.put(e.getKey(), toOrgJson(e.getValue()));
            }
            return o;
        }
        if (v instanceof List) {
            JSONArray a = new JSONArray();
            for (Object x : (List<Object>) v) a.put(toOrgJson(x));
            return a;
        }
        if (v instanceof java.math.BigInteger) return ((java.math.BigInteger) v).doubleValue();
        return v;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> deepCopyMap(Map<String, Object> m) {
        Map<String, Object> out = new LinkedHashMap<>();
        for (Map.Entry<String, Object> e : m.entrySet()) {
            out.put(e.getKey(), deepCopyVal(e.getValue()));
        }
        return out;
    }

    @SuppressWarnings("unchecked")
    private static Object deepCopyVal(Object v) {
        if (v instanceof Map) return deepCopyMap((Map<String, Object>) v);
        if (v instanceof List) {
            List<Object> l = new ArrayList<>();
            for (Object x : (List<Object>) v) l.add(deepCopyVal(x));
            return l;
        }
        return v;
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> profilesMap(Map<String, Object> idx) {
        return (Map<String, Object>) idx.get("profiles");
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> profileEntry(Map<String, Object> idx, String pid) {
        return (Map<String, Object>) profilesMap(idx).get(pid);
    }

    private String newId(java.util.Set<String> taken) {
        byte[] b = new byte[8];
        while (true) {
            RNG.nextBytes(b);
            String pid = hex(b);
            if (taken.contains(pid)) continue;
            File d = new File(root, "p-" + pid);
            if (d.exists() || Files.isSymbolicLink(d.toPath())) continue;
            return pid;
        }
    }

    private static String newToken() {
        byte[] b = new byte[16];
        RNG.nextBytes(b);
        return hex(b);
    }

    private static String hex(byte[] b) {
        StringBuilder sb = new StringBuilder(b.length * 2);
        for (byte x : b) sb.append(String.format(Locale.ROOT, "%02x", x & 0xff));
        return sb.toString();
    }

    /* ---------- 访客离线记录保守判定（reviews.jsonl + flags.jsonl） ---------- */

    /**
     * 当前档案目录是否包含离线作答或标记（或坏行、无法读取）。
     * 保守原则：reviews.jsonl 与 flags.jsonl 任一存在且含非空白字节、或不是普通文件、或不可读/抛 IOException，均返回 true；
     * 仅当两文件均不存在或只含空白字节时返回 false。
     */
    static boolean hasGuestData(File dir) {
        if (dir == null) return true;
        synchronized (MainActivity.Bridge.LOCK) {
            if (!dir.isDirectory() || dir.list() == null) return true;
            for (String[] t : Sync.TABLES) {
                File f = new File(dir, t[2]);
                if (!f.exists()) {
                    if (Files.isSymbolicLink(f.toPath())) return true;
                    continue;
                }
                if (!f.isFile() || !f.canRead()) return true;
                try {
                    FileInputStream in = new FileInputStream(f);
                    try {
                        byte[] buf = new byte[4096];
                        int n;
                        while ((n = in.read(buf)) > 0) {
                            for (int i = 0; i < n; i++) {
                                if (!Sync.isSpace(buf[i])) return true;
                            }
                        }
                    } finally {
                        in.close();
                    }
                } catch (Exception e) {
                    return true;
                }
            }
            return false;
        }
    }

    /* ---------- 目录校验、槽位缓存与跨档案 elsewhere ---------- */

    private File folderOfLocked(String pid) {
        Map<String, Object> p = profileEntry(index, pid);
        return Boolean.TRUE.equals(p.get("legacy")) ? root : new File(root, "p-" + pid);
    }

    private boolean isDirValidLocked(String pid, File d) {
        if (d.equals(root)) return d.isDirectory();
        try {
            if (!d.isDirectory() || Files.isSymbolicLink(d.toPath())) return false;
            java.nio.file.Path realDir = d.toPath().toRealPath();
            java.nio.file.Path realRoot = root.toPath().toRealPath();
            java.nio.file.Path parent = realDir.getParent();
            if (parent == null || !parent.equals(realRoot)) return false;
            String want = "p-" + pid;
            return realDir.getFileName() != null && realDir.getFileName().toString().equalsIgnoreCase(want);
        } catch (IOException e) {
            return false;
        }
    }

    private File dirOfLocked(String pid) throws ProfileErr {
        if (pid == null || !PROFILE_ID.matcher(pid).matches() || !profilesMap(index).containsKey(pid)) {
            throw new ProfileErr(404, "profile", "没有这份档案");
        }
        File d = folderOfLocked(pid);
        if (!isDirValidLocked(pid, d)) {
            throw new ProfileErr(409, "profile", null, pid, "这份档案的文件夹不见了（或者不是普通文件夹），没有打开", null);
        }
        return d;
    }

    private ProfileSlot slotLocked(final String pid) throws ProfileErr {
        File d = dirOfLocked(pid);
        ProfileSlot s = slots.get(pid);
        if (s == null) {
            boolean legacy = d.equals(root);
            Sync.Elsewhere cb = new Sync.Elsewhere() {
                @Override public String find(String url, String user) throws Sync.SyncErr {
                    return elsewhere(pid, url, user);
                }
            };
            Sync sy = new Sync(appContext, d, pid, cb);
            sy.close();   // 激活（activateLocked）时才 reopen
            s = new ProfileSlot(pid, d, legacy, sy);
            slots.put(pid, s);
        }
        return s;
    }

    /**
     * 本机除 mePid 以外，哪份档案已绑定 (url, user)：
     * - 明确命中某份已绑定档案 Q：返回 Q；
     * - 某份其他档案的目录异常或 sync.json 明确存在但无法读取/解析（暂时出错或损坏）：
     *   不得当成无绑定，在排除明确命中后保守抛 SyncErr("identity") 拒绝本次首次绑定或旧会话认领并提示重试；
     * - 真正无 sync.json 的访客档案安全跳过。
     */
    String elsewhere(String mePid, String url, String user) throws Sync.SyncErr {
        if (user == null || user.isEmpty()) return null;
        String want = stripSlashes(url);
        synchronized (PROFILE_LOCK) {
            if (recoveryProblem != null || index == null) return null;
            String unreadablePid = null;
            String unreadableWhy = null;
            for (String pid : profilesMap(index).keySet()) {
                if (pid.equals(mePid)) continue;
                File d = folderOfLocked(pid);
                if (d.exists() && (!d.isDirectory() || d.list() == null)) {
                    if (unreadablePid == null) { unreadablePid = pid; unreadableWhy = "档案文件夹读不了"; }
                    continue;
                }
                Sync.SyncFileCheck chk = readSyncJsonCheckedLocked(pid, d);
                if (chk.missing) continue;
                if (chk.json == null) {
                    if (unreadablePid == null) { unreadablePid = pid; unreadableWhy = chk.err; }
                    continue;
                }
                Identity.Bound b = Identity.of(want, Sync.idView(chk.json));
                if (Identity.KNOWN.equals(b.state) && user.equals(b.user) && stripSlashes(b.url).equals(want)) {
                    return pid;
                }
            }
            if (unreadablePid != null) {
                throw new Sync.SyncErr("identity",
                    "本机另一份档案（" + unreadablePid + "）的同步记录暂时读不了或已损坏（"
                    + (unreadableWhy != null ? unreadableWhy : "无法核对")
                    + "），确认不了这个帐号是不是已经绑在那边；这次没有绑定，两份档案都没有改动，请恢复后再重试");
            }
            return null;
        }
    }

    private Sync.SyncFileCheck readSyncJsonCheckedLocked(String pid, File dir) {
        ProfileSlot s = slots.get(pid);
        if (s != null) return s.sync.readLocalChecked();
        return Sync.readSyncFileChecked(new File(dir, Sync.NAME));
    }

    private String kindOfLocked(String pid, File dir) {
        Sync.SyncFileCheck chk = readSyncJsonCheckedLocked(pid, dir);
        if (chk.missing) return Identity.NONE;
        if (chk.json == null) return Identity.UNKNOWN;
        return Identity.of(syncCfg.url != null ? syncCfg.url : "", Sync.idView(chk.json)).state;
    }

    private static String stripSlashes(String u) {
        return u == null ? "" : u.replaceAll("/+$", "");
    }

    /* ---------- 凭证核对 ---------- */

    private void requireNotRecoveryLocked(int code) throws ProfileErr {
        if (recoveryProblem != null) {
            throw new ProfileErr(code, "recovery", null, null, recoveryBody().optString("error"), recoveryBody());
        }
    }

    private static boolean sameToken(String given, ProfileSession sess) {
        if (given == null || sess == null) return false;
        return MessageDigest.isEqual(given.getBytes(StandardCharsets.UTF_8), sess.openValue().getBytes(StandardCharsets.UTF_8));
    }

    /**
     * 写入/登录/退出/同步前核对打开凭证。
     * 单档案且已打开时兼容省略凭证；两份及以上省略凭证回 409 need="header"；未打开回 409 need="open"；
     * 凭证不匹配回 409 kind="profile"；恢复态回 409 kind="recovery"。
     */
    ProfileSession checkWrite(String openToken) throws ProfileErr {
        synchronized (PROFILE_LOCK) {
            requireNotRecoveryLocked(409);
            ProfileSession c = cur;
            if (openToken == null || openToken.isEmpty()) {
                if (c != null && c.alive && profilesMap(index).size() == 1) return c;
                if (c == null) throw new ProfileErr(409, "profile", "open", null, "还没有打开档案，这次什么都没写", null);
                throw new ProfileErr(409, "profile", "header", null, "本机有好几份档案，这个请求没说是写给哪一份，什么都没写", null);
            }
            if (c == null || !c.alive || !sameToken(openToken, c)) {
                throw new ProfileErr(409, "profile", "档案已经切换或关掉了，这一页的内容没有写进去，请重新打开页面");
            }
            return c;
        }
    }

    /** 打开、关掉、新建前核对：当前无打开档案（选择页）时可不带凭证；有打开档案时须匹配当前凭证。 */
    ProfileSession checkSwitch(String openToken) throws ProfileErr {
        synchronized (PROFILE_LOCK) {
            requireNotRecoveryLocked(409);
            if (cur == null) return null;
            return checkWrite(openToken);
        }
    }

    /** 读个人数据文件（reviews.jsonl / flags.jsonl）或轮询同步票据前核对：
     *  恢复态 503；单档案且已打开时兼容省略凭证；多档案省略凭证 409 need="header"；未打开 409 need="open"；凭证不匹配 409。 */
    ProfileSession checkReadData(String openToken) throws ProfileErr {
        synchronized (PROFILE_LOCK) {
            requireNotRecoveryLocked(503);
            ProfileSession c = cur;
            if (openToken == null || openToken.isEmpty()) {
                if (c != null && c.alive && profilesMap(index).size() == 1) return c;
                if (c == null) throw new ProfileErr(409, "profile", "open", null, "还没有打开档案，读不了个人记录", null);
                throw new ProfileErr(409, "profile", "header", null, "本机有好几份档案，读记录要带上打开凭证", null);
            }
            if (c == null || !c.alive || !sameToken(openToken, c)) {
                throw new ProfileErr(409, "profile", "档案已经切换或关掉了，这一页的内容不再更新，请重新打开页面");
            }
            return c;
        }
    }

    /** 读状态（/api/state、/api/sync）核对：恢复态 503；显式传了 openToken 但对不上回 409；未传（null）回当前会话（可能为 null）。 */
    ProfileSession checkState(String openToken) throws ProfileErr {
        synchronized (PROFILE_LOCK) {
            requireNotRecoveryLocked(503);
            ProfileSession c = cur;
            if (openToken != null && (c == null || !c.alive || !sameToken(openToken, c))) {
                throw new ProfileErr(409, "profile", "档案已经切换或关掉了，这一页的内容不再更新，请重新打开页面");
            }
            return c;
        }
    }

    /* ---------- 打开、关掉、新建 ---------- */

    private ProfileSession activateLocked(String pid, boolean startup) throws ProfileErr {
        ProfileSlot slot = slotLocked(pid);
        long now = System.currentTimeMillis();
        Map<String, Object> idx = deepCopyMap(index);
        ProfileSession old = cur;
        if (old != null && profilesMap(idx).containsKey(old.pid)) {
            profileEntry(idx, old.pid).put("closedAt", now);
        }
        idx.put("active", pid);
        if (!idx.equals(index) && !volatileMode) {
            try {
                saveIndex(idx);
            } catch (IOException e) {
                if (!startup) {
                    throw new ProfileErr(500, "profile", "档案索引写不进（" + Sync.why(e) + "），没有切换");
                }
                note = "档案索引写不进（" + Sync.why(e) + "），这次照旧打开了这份档案";
            }
        }
        index = idx;
        if (old != null) {
            old.alive = false;
            old.slot.sync.close();
        }
        ProfileSession sess = new ProfileSession(slot, newToken());
        cur = sess;
        slot.sync.reopen();
        if (!startup) slot.sync.kick(true);
        return sess;
    }

    ProfileSession open(String pid, String openToken) throws ProfileErr {
        synchronized (PROFILE_LOCK) {
            checkSwitch(openToken);
            if (pid == null || !profilesMap(index).containsKey(pid)) {
                throw new ProfileErr(404, "profile", "没有这份档案");
            }
            return activateLocked(pid, false);
        }
    }

    void close(String openToken) throws ProfileErr {
        synchronized (PROFILE_LOCK) {
            ProfileSession old = checkSwitch(openToken);
            if (old == null) return;
            Map<String, Object> idx = deepCopyMap(index);
            profileEntry(idx, old.pid).put("closedAt", System.currentTimeMillis());
            idx.put("active", Json.NULL);
            if (!volatileMode) {
                try {
                    saveIndex(idx);
                } catch (IOException e) {
                    throw new ProfileErr(500, "profile", "档案索引写不进（" + Sync.why(e) + "），没有关掉");
                }
            }
            index = idx;
            old.alive = false;
            old.slot.sync.close();
            cur = null;
        }
    }

    String newProfile(String name, String openToken) throws ProfileErr {
        synchronized (PROFILE_LOCK) {
            checkSwitch(openToken);
            return createLocked(name);
        }
    }

    private String createLocked(String name) throws ProfileErr {
        if (volatileMode) {
            throw new ProfileErr(503, "profile", "档案索引现在写不进，先不新建档案");
        }
        if (!profileNameOk(name)) {
            throw new ProfileErr(400, "profile", "档案名字要 1 到 " + PROFILE_NAME_MAX + " 个字，前后不带空格、不带控制字符");
        }
        Map<String, Object> profs = profilesMap(index);
        if (profs.size() >= PROFILE_MAX) {
            throw new ProfileErr(409, "profile", "最多 " + PROFILE_MAX + " 份档案");
        }
        String pid = newId(profs.keySet());
        File d = new File(root, "p-" + pid);
        if (!d.mkdir()) {
            throw new ProfileErr(500, "profile", "建不了档案的文件夹");
        }
        Map<String, Object> idx = deepCopyMap(index);
        Map<String, Object> entry = new LinkedHashMap<>();
        entry.put("name", name);
        entry.put("dir", "p-" + pid);
        entry.put("legacy", Boolean.FALSE);
        entry.put("created", System.currentTimeMillis());
        entry.put("closedAt", 0L);
        profilesMap(idx).put(pid, entry);
        try {
            saveIndex(idx);
        } catch (IOException e) {
            d.delete();   // 索引写不进时收回刚建的空目录
            throw new ProfileErr(500, "profile", "档案索引写不进（" + Sync.why(e) + "），没有新建");
        }
        index = idx;
        return pid;
    }

    /* ---------- 档案列表与信息（不含邮箱、令牌、用户编号） ---------- */

    JSONArray listingJson() {
        JSONArray out = new JSONArray();
        synchronized (PROFILE_LOCK) {
            if (recoveryProblem != null || index == null) return out;
            String curPid = cur != null && cur.alive ? cur.pid : null;
            for (Map.Entry<String, Object> e : profilesMap(index).entrySet()) {
                String pid = e.getKey();
                @SuppressWarnings("unchecked")
                Map<String, Object> p = (Map<String, Object>) e.getValue();
                File d = folderOfLocked(pid);
                JSONObject item = new JSONObject();
                try {
                    item.put("id", pid);
                    item.put("name", p.get("name"));
                    item.put("legacy", Boolean.TRUE.equals(p.get("legacy")));
                    item.put("kind", kindOfLocked(pid, d));
                    item.put("sync", syncCfg.on());
                    item.put("current", pid.equals(curPid));
                    Object cr = p.get("created"), cl = p.get("closedAt");
                    item.put("created", cr instanceof Long ? (Long) cr : 0L);
                    item.put("closedAt", cl instanceof Long ? (Long) cl : 0L);
                    item.put("missing", !isDirValidLocked(pid, d));
                    out.put(item);
                } catch (JSONException x) { }
            }
        }
        return out;
    }

    JSONObject profileInfoJson(String pid) {
        if (pid == null) return null;
        JSONArray arr = listingJson();
        for (int i = 0; i < arr.length(); i++) {
            try {
                JSONObject o = arr.getJSONObject(i);
                if (pid.equals(o.optString("id"))) return o;
            } catch (JSONException e) { }
        }
        return null;
    }

    /** 对应 GET /api/profiles：恢复态回 status=503，正常回 status=200。 */
    JSONObject profilesResponse() {
        JSONObject wrap = new JSONObject();
        synchronized (PROFILE_LOCK) {
            try {
                if (recoveryProblem != null) {
                    wrap.put("status", 503);
                    wrap.put("body", recoveryBody());
                    return wrap;
                }
                JSONObject body = new JSONObject();
                body.put("profiles", listingJson());
                body.put("current", cur != null && cur.alive ? cur.pid : JSONObject.NULL);
                body.put("note", note == null ? JSONObject.NULL : note);
                wrap.put("status", 200);
                wrap.put("body", body);
            } catch (JSONException e) { }
        }
        return wrap;
    }

    /** 对应 GET /api/state[?open=] 的原生状态部分：在 PROFILE_LOCK 内原子采集，避免跨档案混读。 */
    JSONObject stateResponse(String openToken) {
        JSONObject wrap = new JSONObject();
        synchronized (PROFILE_LOCK) {
            try {
                ProfileSession sess = checkState(openToken);
                JSONObject body = new JSONObject();
                if (sess == null) {
                    body.put("profile", JSONObject.NULL);
                    body.put("open", JSONObject.NULL);
                    body.put("profiles", listingJson());
                    body.put("profileNote", note == null ? JSONObject.NULL : note);
                    body.put("sync", new JSONObject().put("on", false));
                    body.put("canSeed", false);
                } else {
                    body.put("profile", profileInfoJson(sess.pid));
                    body.put("open", sess.openValue());
                    body.put("profiles", listingJson());
                    body.put("profileNote", note == null ? JSONObject.NULL : note);
                    body.put("sync", new JSONObject(sess.slot.sync.status()));
                    body.put("canSeed", canAcceptSeed(sess));
                }
                wrap.put("status", 200);
                wrap.put("body", body);
            } catch (ProfileErr e) {
                try { wrap.put("status", e.httpStatus); wrap.put("body", e.body); } catch (JSONException x) { }
            } catch (JSONException e) {
                try { wrap.put("status", 500); wrap.put("body", new JSONObject().put("ok", false).put("error", "档案状态读不了")); } catch (JSONException x) { }
            }
        }
        return wrap;
    }

    /** 对应 POST /api/profile/open：返回 {status, body}。 */
    JSONObject openResponse(String pid, String openToken) {
        JSONObject wrap = new JSONObject();
        synchronized (PROFILE_LOCK) {
            try {
                ProfileSession sess = open(pid, openToken);
                JSONObject body = new JSONObject();
                body.put("ok", true);
                body.put("profile", profileInfoJson(sess.pid));
                body.put("open", sess.openValue());
                body.put("profiles", listingJson());
                wrap.put("status", 200);
                wrap.put("body", body);
            } catch (ProfileErr e) {
                try { wrap.put("status", e.httpStatus); wrap.put("body", e.body); } catch (JSONException x) { }
            } catch (JSONException e) {
                try { wrap.put("status", 500); wrap.put("body", new JSONObject().put("ok", false).put("error", "切换档案结果写不出来")); } catch (JSONException x) { }
            }
        }
        return wrap;
    }

    /** 对应 POST /api/profile/close：返回 {status, body}。 */
    JSONObject closeResponse(String openToken) {
        JSONObject wrap = new JSONObject();
        synchronized (PROFILE_LOCK) {
            try {
                close(openToken);
                JSONObject body = new JSONObject();
                body.put("ok", true);
                body.put("profile", JSONObject.NULL);
                body.put("open", JSONObject.NULL);
                body.put("profiles", listingJson());
                wrap.put("status", 200);
                wrap.put("body", body);
            } catch (ProfileErr e) {
                try { wrap.put("status", e.httpStatus); wrap.put("body", e.body); } catch (JSONException x) { }
            } catch (JSONException e) {
                try { wrap.put("status", 500); wrap.put("body", new JSONObject().put("ok", false).put("error", "关闭档案结果写不出来")); } catch (JSONException x) { }
            }
        }
        return wrap;
    }

    /** 对应 POST /api/profile/new：返回 {status, body}。 */
    JSONObject newProfileResponse(String name, String openToken) {
        JSONObject wrap = new JSONObject();
        synchronized (PROFILE_LOCK) {
            try {
                String pid = newProfile(name, openToken);
                JSONObject body = new JSONObject();
                body.put("ok", true);
                body.put("id", pid);
                body.put("profiles", listingJson());
                wrap.put("status", 200);
                wrap.put("body", body);
            } catch (ProfileErr e) {
                try { wrap.put("status", e.httpStatus); wrap.put("body", e.body); } catch (JSONException x) { }
            } catch (JSONException e) {
                try { wrap.put("status", 500); wrap.put("body", new JSONObject().put("ok", false).put("error", "新建档案结果写不出来")); } catch (JSONException x) { }
            }
        }
        return wrap;
    }

    /* ---------- 数据文件读写、种子门禁与生命周期 ---------- */

    static boolean isDataFileName(String name) {
        return "reviews.jsonl".equals(name) || "flags.jsonl".equals(name);
    }

    /** 仅允许 legacy=true 档案接收安装包 seed-log.json；新开档案永远返回 false。 */
    static boolean canAcceptSeed(ProfileSession sess) {
        return sess != null && sess.alive && sess.slot.legacy;
    }

    /** 按凭证读取当前档案的 reviews.jsonl / flags.jsonl；读的过程中被切走同样回 409。 */
    String readDataFile(String openToken, String name) throws ProfileErr, IOException {
        if (!isDataFileName(name)) throw new IOException("不认识的文件名 " + name);
        ProfileSession sess = checkReadData(openToken);
        File f = new File(sess.slot.dir, name);
        String text;
        synchronized (MainActivity.Bridge.LOCK) {
            if (!sess.alive) throw new ProfileErr(409, "profile", "档案已经切换或关掉了，这一页的内容不再更新，请重新打开页面");
            if (!f.exists()) text = "";
            else text = new String(Sync.readAll(new FileInputStream(f), Integer.MAX_VALUE - 16), StandardCharsets.UTF_8);
        }
        if (!sess.alive) throw new ProfileErr(409, "profile", "档案已经切换或关掉了，这一页的内容不再更新，请重新打开页面");
        return text;
    }

    /** 按凭证读取数据文件的结构化封装：返回 {status, body}。 */
    JSONObject readDataFileResponse(String openToken, String name) {
        JSONObject wrap = new JSONObject();
        try {
            if (!isDataFileName(name)) {
                wrap.put("status", 400);
                wrap.put("body", new JSONObject().put("ok", false).put("error", "不认识的文件名 " + name));
                return wrap;
            }
            ProfileSession sess = checkReadData(openToken);
            File f = new File(sess.slot.dir, name);
            String text;
            synchronized (MainActivity.Bridge.LOCK) {
                if (!sess.alive) throw new ProfileErr(409, "profile", "档案已经切换或关掉了，这一页的内容不再更新，请重新打开页面");
                if (!f.exists()) text = "";
                else text = new String(Sync.readAll(new FileInputStream(f), Integer.MAX_VALUE - 16), StandardCharsets.UTF_8);
            }
            if (!sess.alive) throw new ProfileErr(409, "profile", "档案已经切换或关掉了，这一页的内容不再更新，请重新打开页面");
            JSONObject body = new JSONObject();
            body.put("ok", true);
            body.put("open", sess.openValue());
            body.put("text", text);
            wrap.put("status", 200);
            wrap.put("body", body);
        } catch (ProfileErr e) {
            try { wrap.put("status", e.httpStatus); wrap.put("body", e.body); } catch (JSONException x) { }
        } catch (Exception e) {
            try { wrap.put("status", 503); wrap.put("body", new JSONObject().put("ok", false).put("error", Sync.why(e))); } catch (JSONException x) { }
        }
        return wrap;
    }

    /** 按凭证追加当前档案的 reviews.jsonl / flags.jsonl，并触发该档案的后台推送。 */
    void appendDataFile(String openToken, String name, String text) throws ProfileErr, IOException {
        if (!isDataFileName(name)) throw new IOException("不认识的文件名 " + name);
        ProfileSession sess = checkWrite(openToken);
        File f = new File(sess.slot.dir, name);
        synchronized (MainActivity.Bridge.LOCK) {
            MainActivity.Bridge.appendTo(f, text);
        }
        sess.slot.sync.kick(false);
    }

    /** 按凭证追加数据文件的结构化封装：返回 {status, body}。 */
    JSONObject appendDataFileResponse(String openToken, String name, String text) {
        JSONObject wrap = new JSONObject();
        try {
            if (!isDataFileName(name)) {
                wrap.put("status", 400);
                wrap.put("body", new JSONObject().put("ok", false).put("error", "不认识的文件名 " + name));
                return wrap;
            }
            appendDataFile(openToken, name, text);
            wrap.put("status", 200);
            wrap.put("body", new JSONObject().put("ok", true));
        } catch (ProfileErr e) {
            try { wrap.put("status", e.httpStatus); wrap.put("body", e.body); } catch (JSONException x) { }
        } catch (Exception e) {
            try { wrap.put("status", 503); wrap.put("body", new JSONObject().put("ok", false).put("error", Sync.why(e))); } catch (JSONException x) { }
        }
        return wrap;
    }

    /** 仅对 legacy=true 档案补入旧种子；新开档案返回 {0, 0, 0} 且不碰磁盘。 */
    long[] appendSeedIfAllowed(String openToken, String name, String text) throws ProfileErr, IOException {
        if (!isDataFileName(name)) throw new IOException("不认识的文件名 " + name);
        ProfileSession sess = checkWrite(openToken);
        if (!sess.slot.legacy) return new long[]{0L, 0L, 0L};
        File f = new File(sess.slot.dir, name);
        return MainActivity.Bridge.appendMissingLines(f, text == null ? "" : text, false);
    }

    /** 按凭证补入旧种子的结构化封装：返回 {status, body}，非旧档案返回 allowed=false、added=0。 */
    JSONObject appendSeedResponse(String openToken, String name, String text) {
        JSONObject wrap = new JSONObject();
        try {
            if (!isDataFileName(name)) {
                wrap.put("status", 400);
                wrap.put("body", new JSONObject().put("ok", false).put("error", "不认识的文件名 " + name));
                return wrap;
            }
            ProfileSession sess = checkWrite(openToken);
            if (!sess.slot.legacy) {
                wrap.put("status", 200);
                wrap.put("body", new JSONObject().put("ok", true).put("added", 0L).put("allowed", false));
                return wrap;
            }
            File f = new File(sess.slot.dir, name);
            long[] r = MainActivity.Bridge.appendMissingLines(f, text == null ? "" : text, false);
            wrap.put("status", 200);
            wrap.put("body", new JSONObject().put("ok", true).put("added", r[0]).put("allowed", true));
        } catch (ProfileErr e) {
            try { wrap.put("status", e.httpStatus); wrap.put("body", e.body); } catch (JSONException x) { }
        } catch (Exception e) {
            try { wrap.put("status", 503); wrap.put("body", new JSONObject().put("ok", false).put("error", Sync.why(e))); } catch (JSONException x) { }
        }
        return wrap;
    }

    /** Activity.onResume 时仅唤醒当前已打开档案的 Sync；恢复态或选择页什么都不做。 */
    void resumed() {
        Sync sy = currentSync();
        if (sy != null) sy.resumed();
    }

    /** 调试核对用：累计所有已创建档案 Sync 的 HTTP 请求次数；正式版返回 -1。 */
    long httpCallsTotal() {
        if (!syncCfg.debuggable) return -1L;
        long total = 0L;
        synchronized (PROFILE_LOCK) {
            for (ProfileSlot s : slots.values()) total += s.sync.httpCalls.get();
        }
        return total;
    }

    /** 对应 GET /api/sync[?open=]：在 PROFILE_LOCK 内原子采集，返回 {status, body}。 */
    JSONObject syncStatusResponse(String openToken) {
        JSONObject wrap = new JSONObject();
        synchronized (PROFILE_LOCK) {
            try {
                ProfileSession sess = checkState(openToken);
                JSONObject body = sess == null ? new JSONObject().put("on", false) : new JSONObject(sess.slot.sync.status());
                wrap.put("status", 200);
                wrap.put("body", body);
            } catch (ProfileErr e) {
                try { wrap.put("status", e.httpStatus); wrap.put("body", e.body); } catch (JSONException x) { }
            } catch (JSONException e) {
                try { wrap.put("status", 500); wrap.put("body", new JSONObject().put("ok", false).put("error", "同步状态读不了")); } catch (JSONException x) { }
            }
        }
        return wrap;
    }

    /** 旧版 Bridge.syncStatus() 兼容入口：仅单档案且已打开时返回同步状态；多档案/选择页/恢复态不暴露个人状态。 */
    String legacySyncStatus() {
        synchronized (PROFILE_LOCK) {
            try {
                if (recoveryProblem != null) {
                    return new JSONObject().put("on", false).put("kind", "recovery")
                        .put("error", recoveryBody().optString("error")).toString();
                }
                ProfileSession c = cur;
                if (c == null || !c.alive) return "{\"on\":false}";
                if (profilesMap(index).size() != 1) {
                    return new JSONObject().put("on", false).put("kind", "profile").put("need", "header")
                        .put("error", "本机有好几份档案，旧网页不能在没带凭证时读取同步状态").toString();
                }
                return c.slot.sync.status();
            } catch (JSONException e) {
                return "{\"on\":false}";
            }
        }
    }

    private String issueSyncTicket(ProfileSession sess, long rawTicket) {
        if (sess == null || rawTicket <= 0L) return "0";
        String id = "s_" + syncTicketSeq.incrementAndGet();
        synchronized (syncTickets) {
            syncTickets.put(id, new SyncTicket(sess, rawTicket));
        }
        return id;
    }

    /** 按凭证发起同步（before / full / push），返回等待号；不合法回 ProfileErr。 */
    long syncStart(String openToken, String kind) throws ProfileErr {
        ProfileSession sess = checkWrite(openToken);
        Sync s = sess.slot.sync;
        return "before".equals(kind) ? s.before() : s.kick("full".equals(kind));
    }

    /** 按凭证发起同步并返回会话绑定的同步票据（防止跨档案/旧会话票据串用）。 */
    JSONObject syncStartResponse(String openToken, String kind) {
        JSONObject wrap = new JSONObject();
        try {
            if (!"before".equals(kind) && !"full".equals(kind) && !"push".equals(kind)) {
                wrap.put("status", 400);
                wrap.put("body", new JSONObject().put("ok", false).put("error", "不认识的同步方式：" + kind));
                return wrap;
            }
            ProfileSession sess = checkWrite(openToken);
            Sync s = sess.slot.sync;
            long raw = "before".equals(kind) ? s.before() : s.kick("full".equals(kind));
            String ticket = issueSyncTicket(sess, raw);
            JSONObject body = new JSONObject();
            body.put("ok", true);
            body.put("open", sess.openValue());
            body.put("ticket", ticket);
            body.put("on", s.on());
            wrap.put("status", 200);
            wrap.put("body", body);
        } catch (ProfileErr e) {
            try { wrap.put("status", e.httpStatus); wrap.put("body", e.body); } catch (JSONException x) { }
        } catch (JSONException e) {
            try { wrap.put("status", 500); wrap.put("body", new JSONObject().put("ok", false).put("error", "同步启动失败")); } catch (JSONException x) { }
        }
        return wrap;
    }

    /** 按凭证查询会话绑定的同步票据是否完成；跨档案或旧会话票据一律回 409 kind="profile"。 */
    JSONObject syncDoneResponse(String openToken, String ticket) {
        JSONObject wrap = new JSONObject();
        try {
            ProfileSession sess = checkReadData(openToken);
            if (ticket == null || ticket.isEmpty() || "0".equals(ticket)) {
                wrap.put("status", 200);
                wrap.put("body", new JSONObject().put("ok", true).put("done", true).put("open", sess.openValue()));
                return wrap;
            }
            SyncTicket st;
            synchronized (syncTickets) {
                st = syncTickets.get(ticket);
            }
            if (st == null) {
                wrap.put("status", 409);
                wrap.put("body", new JSONObject().put("ok", false).put("kind", "profile").put("done", true)
                    .put("error", "同步票据无效或已过期"));
                return wrap;
            }
            if (st.sess != sess || !st.sess.alive) {
                wrap.put("status", 409);
                wrap.put("body", new JSONObject().put("ok", false).put("kind", "profile").put("done", true)
                    .put("error", "同步票据不属于当前打开的档案"));
                return wrap;
            }
            boolean done = st.sess.slot.sync.isDone(st.rawTicket);
            wrap.put("status", 200);
            wrap.put("body", new JSONObject().put("ok", true).put("done", done).put("open", sess.openValue()));
        } catch (ProfileErr e) {
            try {
                JSONObject b = new JSONObject(e.body.toString());
                b.put("done", true);
                wrap.put("status", e.httpStatus);
                wrap.put("body", b);
            } catch (JSONException x) { }
        } catch (JSONException e) {
            try { wrap.put("status", 500); wrap.put("body", new JSONObject().put("ok", false).put("done", true).put("error", "同步状态查询失败")); } catch (JSONException x) { }
        }
        return wrap;
    }

    /** 旧版 Bridge.syncStart(kind) 兼容入口：仅单档案且已打开时允许，返回会话绑定票据；多档案/选择页/恢复态回 "0"。 */
    String legacySyncStart(String kind) {
        try {
            if (!"before".equals(kind) && !"full".equals(kind) && !"push".equals(kind)) return "0";
            ProfileSession sess = checkWrite(null);
            Sync s = sess.slot.sync;
            long raw = "before".equals(kind) ? s.before() : s.kick("full".equals(kind));
            return issueSyncTicket(sess, raw);
        } catch (ProfileErr e) {
            return "0";
        }
    }

    /** 旧版 Bridge.syncDone(ticket) 兼容入口：跨档案、多档案、选择页、恢复态或旧票据立即返回 true，不阻塞等待。 */
    boolean legacySyncDone(String ticket) {
        if (ticket == null || ticket.isEmpty() || "0".equals(ticket)) return true;
        ProfileSession active;
        synchronized (PROFILE_LOCK) {
            if (recoveryProblem != null || cur == null || !cur.alive || profilesMap(index).size() != 1) return true;
            active = cur;
        }
        SyncTicket st;
        synchronized (syncTickets) {
            st = syncTickets.get(ticket);
        }
        if (st == null || st.sess != active || !st.sess.alive) return true;
        return st.sess.slot.sync.isDone(st.rawTicket);
    }

    boolean syncDone(String openToken, long ticket) {
        try {
            ProfileSession sess = checkState(openToken);
            return sess == null || sess.slot.sync.isDone(ticket);
        } catch (ProfileErr e) {
            return true;
        }
    }

    /* ---------- 登录（含访客三选一、choice="new"、0 请求拦截与无全局锁联网）与退出 ---------- */

    private static final class LoginOutcome {
        final Sync.LoginResult result;
        final ProfileSession syncTarget;
        LoginOutcome(Sync.LoginResult result, ProfileSession syncTarget) {
            this.result = result;
            this.syncTarget = syncTarget;
        }
    }

    /**
     * 档案层登录入口（同步阻塞版本，绝不在持有 PROFILE_LOCK 时联网）。
     * choice:
     *   null / "" : 仅空访客或已绑定同账号允许；有离线记录的访客先本地 0 请求拒绝（409 need="choice"），
     *               空访客等待鉴权期间若新增记录也在首次绑定落盘前再次原子拦截（409 need="choice"）。
     *   "adopt"   : 明确并入当前访客档案（已绑定换人或归属不明仍按 CYR-94 拒绝）。
     *   "new"     : 新建独立空档案并登录，原档案原样保留；成功且未中途切档则自动切换（switched=true），
     *               中途切档不强切（switched=false），失败则保留新建空档案（created=<id>）。
     */
    Sync.LoginResult login(String openToken, String email, String password, String choice, String name) {
        return loginInternal(openToken, email, password, choice, name, true).result;
    }

    private LoginOutcome loginInternal(String openToken, String email, String password, String choice, String name, boolean waitFullRound) {
        String cleanEmail = email == null ? "" : email.trim();
        String ch = (choice == null || choice.isEmpty()) ? null : choice;
        if (ch != null && !"adopt".equals(ch) && !"new".equals(ch)) {
            return new LoginOutcome(Sync.LoginResult.fail(400, "choice", null, "不认识的登录选项：" + ch), null);
        }
        if ("new".equals(ch)) {
            return loginNewInternal(openToken, cleanEmail, password, name);
        }
        ProfileSession sess;
        synchronized (PROFILE_LOCK) {
            try {
                sess = checkWrite(openToken);
            } catch (ProfileErr e) {
                return new LoginOutcome(Sync.LoginResult.fromProfileErr(e), null);
            }
            if (!sess.slot.sync.on()) {
                return new LoginOutcome(Sync.LoginResult.fail(200, "config", null, "安装包没有开启同步"), null);
            }
            // 未带 choice 且当前为未绑定访客、且已有作答或标记（含坏行/不可读）：0 请求直接本地拒绝
            if (ch == null && Identity.NONE.equals(kindOfLocked(sess.pid, sess.slot.dir)) && hasGuestData(sess.slot.dir)) {
                return new LoginOutcome(Sync.LoginResult.needChoice(sess.slot.sync.status()), null);
            }
        }
        // 离开 PROFILE_LOCK 后执行鉴权与首次绑定（内部仅在落盘临界区短暂拿 PROFILE_LOCK）
        Sync.LoginResult lr = sess.slot.sync.loginBlocking(cleanEmail, password, ch, false, waitFullRound);
        return new LoginOutcome(lr.withSyncStatus(sess.slot.sync.status()), sess);
    }

    private LoginOutcome loginNewInternal(String openToken, String email, String password, String name) {
        ProfileSession sess;
        String pid;
        ProfileSlot newSlot;
        synchronized (PROFILE_LOCK) {
            try {
                sess = checkWrite(openToken);
            } catch (ProfileErr e) {
                return new LoginOutcome(Sync.LoginResult.fromProfileErr(e), null);
            }
            if (!syncCfg.on()) {
                return new LoginOutcome(Sync.LoginResult.fail(200, "config", null, "安装包没有开启同步"), null);
            }
            String useName = (name == null || name.isEmpty()) ? DEFAULT_NEW_NAME : name;
            try {
                pid = createLocked(useName);
                newSlot = slotLocked(pid);
            } catch (ProfileErr e) {
                return new LoginOutcome(Sync.LoginResult.fromProfileErr(e), null);
            }
        }
        // 离开 PROFILE_LOCK 后在新档案上登录（原访客档案一字节不动）
        Sync.LoginResult lr = newSlot.sync.loginBlocking(email, password, null, true, false);
        if (!lr.ok) {
            return new LoginOutcome(lr.withNewProfile(pid, false, null, null, newSlot.sync.status(), listingJson()), null);
        }
        ProfileSession activated = null;
        String switchErr = null;
        synchronized (PROFILE_LOCK) {
            if (cur == sess && sess.alive) {
                try {
                    activated = activateLocked(pid, false);
                } catch (ProfileErr e) {
                    switchErr = e.getMessage();
                }
            }
        }
        boolean switched = activated != null;
        long syncTicket = switched ? newSlot.sync.currentFullTicket() : 0L;
        Sync.LoginResult out = Sync.LoginResult.okNew(
            pid,
            switched,
            profileInfoJson(pid),
            switched ? activated.openValue() : null,
            newSlot.sync.status(),
            listingJson(),
            syncTicket
        );
        if (switchErr != null) out = out.withNote(switchErr);
        return new LoginOutcome(out, activated);
    }

    /**
     * 阶段 1 非阻塞登录入口（保留供阶段 1 测试兼容）：立即返回 ticket；
     * 轮询 pollLogin(ticket) 返回 ""（进行中）或 {"status": 码, "fromOpen": 原凭证, "body": {...}}。
     */
    String startLogin(final String openToken, final String email, final String password, final String choice, final String name) {
        final String ticket = "p_" + asyncSeq.incrementAndGet();
        Thread t = new Thread(new Runnable() {
            @Override public void run() {
                Sync.LoginResult r = login(openToken, email, password, choice, name);
                JSONObject wrap = new JSONObject();
                try {
                    wrap.put("status", r.httpStatus);
                    wrap.put("fromOpen", openToken == null ? JSONObject.NULL : openToken);
                    wrap.put("body", r.toBodyJson());
                } catch (JSONException e) { }
                synchronized (asyncResults) {
                    asyncResults.put(ticket, wrap.toString());
                }
            }
        }, "profile-login-" + ticket);
        t.setDaemon(true);
        t.start();
        return ticket;
    }

    String pollLogin(String ticket) {
        synchronized (asyncResults) {
            String r = asyncResults.get(ticket);
            return r == null ? "" : r;
        }
    }

    /**
     * 阶段 2 Bridge 非阻塞登录入口：
     * - 本地可立即判定拒绝的情况（凭证不对/多档缺凭证/恢复态/选择页/非法 choice/访客有离线记录缺 choice/未开同步/新建档案参数或索引前置失败）
     *   直接返回 {"status": 码, "body": {...}}，不启线程、0 次后端请求；
     * - 需要联网的情况，立即返回 {"status": 200, "body": {"ok": true, "ticket": "p_...", "fromOpen": "<pid>.<tok>"}}，
     *   调用方随后轮询 pollLoginEnvelope(fromOpen, ticket)。
     */
    JSONObject startLoginEnvelope(final String openToken, final String email, final String password, final String choice, final String name) {
        final String cleanEmail = email == null ? "" : email.trim();
        final String ch = (choice == null || choice.isEmpty()) ? null : choice;
        if (ch != null && !"adopt".equals(ch) && !"new".equals(ch)) {
            return Sync.LoginResult.fail(400, "choice", null, "不认识的登录选项：" + ch).toEnvelopeJson();
        }
        final ProfileSession sess;
        final String fromOpen;
        synchronized (PROFILE_LOCK) {
            try {
                sess = checkWrite(openToken);
            } catch (ProfileErr e) {
                return Sync.LoginResult.fromProfileErr(e).toEnvelopeJson();
            }
            fromOpen = sess.openValue();
            if (!syncCfg.on() || !sess.slot.sync.on()) {
                return Sync.LoginResult.fail(200, "config", null, "安装包没有开启同步")
                    .withSyncStatus(sess.slot.sync.status()).toEnvelopeJson();
            }
            if (ch == null && Identity.NONE.equals(kindOfLocked(sess.pid, sess.slot.dir)) && hasGuestData(sess.slot.dir)) {
                return Sync.LoginResult.needChoice(sess.slot.sync.status()).toEnvelopeJson();
            }
            if ("new".equals(ch)) {
                if (volatileMode) {
                    return Sync.LoginResult.fail(503, "profile", null, "档案索引现在写不进，先不新建档案").toEnvelopeJson();
                }
                String useName = (name == null || name.isEmpty()) ? DEFAULT_NEW_NAME : name;
                if (!profileNameOk(useName)) {
                    return Sync.LoginResult.fail(400, "profile", null,
                        "档案名字要 1 到 " + PROFILE_NAME_MAX + " 个字，前后不带空格、不带控制字符").toEnvelopeJson();
                }
                if (profilesMap(index).size() >= PROFILE_MAX) {
                    return Sync.LoginResult.fail(409, "profile", null, "最多 " + PROFILE_MAX + " 份档案").toEnvelopeJson();
                }
            }
        }
        final String ticket = "p_" + asyncSeq.incrementAndGet();
        final LoginTask task = new LoginTask(sess, fromOpen, "new".equals(ch));
        synchronized (loginTasks) {
            loginTasks.put(ticket, task);
        }
        Thread t = new Thread(new Runnable() {
            @Override public void run() {
                LoginOutcome out = loginInternal(fromOpen, cleanEmail, password, ch, name, false);
                Sync.LoginResult r = out.result;
                String scopedSync = (r.ok && r.syncTicket > 0L && out.syncTarget != null && out.syncTarget.alive)
                    ? issueSyncTicket(out.syncTarget, r.syncTicket) : "0";
                JSONObject env = new JSONObject();
                try {
                    env.put("done", true);
                    env.put("status", r.httpStatus);
                    env.put("fromOpen", fromOpen);
                    env.put("syncTicket", scopedSync);
                    env.put("body", r.toBodyJson());
                } catch (JSONException e) { }
                task.resultEnvelope = env.toString();
                task.done = true;
            }
        }, "profile-bridge-login-" + ticket);
        t.setDaemon(true);
        t.start();
        JSONObject startWrap = new JSONObject();
        try {
            JSONObject body = new JSONObject();
            body.put("ok", true);
            body.put("ticket", ticket);
            body.put("fromOpen", fromOpen);
            startWrap.put("status", 200);
            startWrap.put("body", body);
        } catch (JSONException e) { }
        return startWrap;
    }

    /**
     * 阶段 2 Bridge 登录轮询：严格核对 openToken 与票据归属，杜绝跨档案读取他人登录结果与旧会话迟到结果回灌。
     * - 进行中：{"done": false, "fromOpen": "<pid>.<tok>"}
     * - 完成：{"done": true, "status": 码, "fromOpen": "<pid>.<tok>", "syncTicket": "s_..."|"0", "body": {...}}
     * - 拒绝：{"done": true, "status": 409|503, "fromOpen": ..., "syncTicket": "0", "body": {"ok": false, "kind": ..., "error": ...}}
     */
    String pollLoginEnvelope(String openToken, String ticket) {
        LoginTask task;
        synchronized (PROFILE_LOCK) {
            if (recoveryProblem != null) {
                return pollFailEnvelope(503, null, recoveryBody());
            }
            synchronized (loginTasks) {
                task = ticket == null ? null : loginTasks.get(ticket);
            }
            if (task == null) {
                return pollFailEnvelope(409, null, errorBodyObj("profile", null, "登录票据无效或已过期"));
            }
            if (openToken == null || openToken.isEmpty()) {
                if (!(profilesMap(index).size() == 1 && cur != null && cur == task.fromSession && cur.alive)) {
                    String need = cur == null ? "open" : "header";
                    return pollFailEnvelope(409, null, errorBodyObj("profile", need, "本机有好几份档案，查询登录结果要带上打开凭证"));
                }
            } else if (!MessageDigest.isEqual(openToken.getBytes(StandardCharsets.UTF_8), task.fromOpen.getBytes(StandardCharsets.UTF_8))) {
                return pollFailEnvelope(409, null, errorBodyObj("profile", null, "登录票据不属于当前打开的档案"));
            }
            // 非 choice="new" 登录在切换/关闭档案后，旧会话立即作废，不向死页面回灌登录结果
            if (!task.isNewChoice && !task.fromSession.alive) {
                return pollFailEnvelope(409, task.fromOpen, errorBodyObj("profile", null, "档案已经切换或关掉了，这一页不再接收登录结果"));
            }
        }
        if (!task.done) {
            JSONObject pend = new JSONObject();
            try {
                pend.put("done", false);
                pend.put("fromOpen", task.fromOpen);
            } catch (JSONException e) { }
            return pend.toString();
        }
        if (!task.isNewChoice && !task.fromSession.alive) {
            return pollFailEnvelope(409, task.fromOpen, errorBodyObj("profile", null, "档案已经切换或关掉了，这一页不再接收登录结果"));
        }
        return task.resultEnvelope;
    }

    private static JSONObject errorBodyObj(String kind, String need, String error) {
        JSONObject b = new JSONObject();
        try {
            b.put("ok", false);
            b.put("error", error);
            if (kind != null) b.put("kind", kind);
            if (need != null) b.put("need", need);
        } catch (JSONException e) { }
        return b;
    }

    private static String pollFailEnvelope(int status, String fromOpen, JSONObject body) {
        JSONObject env = new JSONObject();
        try {
            env.put("done", true);
            env.put("status", status);
            env.put("fromOpen", fromOpen == null ? JSONObject.NULL : fromOpen);
            env.put("syncTicket", "0");
            env.put("body", body);
        } catch (JSONException e) { }
        return env.toString();
    }

    /** 旧版 Bridge.syncLogin(email, password) 兼容入口：仅单档案可用，绝不自动 adopt；返回 "<lid>|<roundTicket>"。 */
    String legacySyncLoginStart(String email, String password) {
        String cleanEmail = email == null ? "" : email.trim();
        ProfileSession sess;
        synchronized (PROFILE_LOCK) {
            try {
                sess = checkWrite(null);
            } catch (ProfileErr e) {
                return registerLegacyImmediate(e.body.toString()) + "|0";
            }
            if (!syncCfg.on() || !sess.slot.sync.on()) {
                return registerLegacyImmediate(errorBodyObj("config", null, "安装包没有开启同步").toString()) + "|0";
            }
            if (Identity.NONE.equals(kindOfLocked(sess.pid, sess.slot.dir)) && hasGuestData(sess.slot.dir)) {
                return registerLegacyImmediate(Sync.LoginResult.needChoice(null).toBodyJson().toString()) + "|0";
            }
            long[] r = sess.slot.sync.enqueueLogin(cleanEmail, password, null, false);
            String lid = "l_" + legacyLoginSeq.incrementAndGet();
            synchronized (legacyLoginTickets) {
                legacyLoginTickets.put(lid, new LegacyLoginTicket(sess, r[0], null));
            }
            String round = issueSyncTicket(sess, r[1]);
            return lid + "|" + round;
        }
    }

    private String registerLegacyImmediate(String bodyJson) {
        String lid = "l_" + legacyLoginSeq.incrementAndGet();
        synchronized (legacyLoginTickets) {
            legacyLoginTickets.put(lid, new LegacyLoginTicket(null, 0L, bodyJson));
        }
        return lid;
    }

    /** 旧版 Bridge.syncLoginResult(ticket) 兼容入口：进行中回 ""，完成/拒绝回 {ok, error, kind?, need?, elsewhere?}。 */
    String legacySyncLoginResult(String ticket) {
        if (ticket == null || ticket.isEmpty()) return errorBodyObj("login", null, "登录的号不对").toString();
        LegacyLoginTicket lt;
        synchronized (legacyLoginTickets) {
            lt = legacyLoginTickets.get(ticket);
        }
        if (lt == null) return errorBodyObj("profile", null, "登录票据无效或已过期").toString();
        if (lt.immediateBody != null) return lt.immediateBody;
        synchronized (PROFILE_LOCK) {
            if (recoveryProblem != null) return recoveryBody().toString();
            if (cur == null || !cur.alive || cur != lt.sess || profilesMap(index).size() != 1) {
                return errorBodyObj("profile", null, "档案已经切换或关掉了，这一页不再接收登录结果").toString();
            }
        }
        Sync.LoginResult detail = lt.sess.slot.sync.loginResultDetail(lt.rawLoginId);
        if (detail == null) return "";
        return detail.toBodyJson().toString();
    }

    /** 退出同步：只清除 refresh 与内存会话，保留 user/authUrl/email/游标与本机记录；从没登录过的访客不写 sync.json。 */
    JSONObject logout(String openToken) {
        JSONObject wrap = new JSONObject();
        ProfileSession sess;
        try {
            sess = checkWrite(openToken);
        } catch (ProfileErr e) {
            try { wrap.put("status", e.httpStatus); wrap.put("body", e.body); } catch (JSONException x) { }
            return wrap;
        }
        String err = sess.slot.sync.logout();
        try {
            JSONObject body = new JSONObject();
            body.put("ok", err == null);
            body.put("error", err == null ? JSONObject.NULL : err);
            body.put("sync", new JSONObject(sess.slot.sync.status()));
            wrap.put("status", 200);
            wrap.put("body", body);
        } catch (JSONException e) { }
        return wrap;
    }

    /** 仅测试收尾用：关闭本实例缓存的所有 Sync（不改 profiles.json）。 */
    void closeAllForTest() {
        synchronized (PROFILE_LOCK) {
            for (ProfileSlot s : slots.values()) s.sync.close();
            if (cur != null) cur.alive = false;
        }
    }
}
