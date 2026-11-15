package app.nihongo.trainer;

import android.content.Context;
import android.util.Log;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;

/**
 * 内容更新（docs/同步的约定.md 第 15 节）：页面、题库、录音不用重装就能换新。
 * 电脑上的服务把 android/make_web.mjs 做出的那份网页发布到后端（桶里按 sha256 存文件，表里一行一个清单）。
 * 这里：Sync 一轮推和拉做完以后在后台查最新的发布记录，有更新就只下载本机没有的文件、逐个核对 sha256，全部到齐才写 pending.json；
 * 下一次打开 App（新的进程）才把 pending 换成 current，整份换。坏了、不全、壳的版本太低，一律用安装包自带的那一份。
 * 文件夹：files/content/blobs/<sha256>、files/content/current.json（正在用的那一版的清单）、files/content/pending.json（下好了、等下次打开换上的）。
 */
final class Content {
    static final String TAG = "nihongo";

    /** 正在用的那一版：路径 -> 文件。null 是用安装包自带的。进程开始时定下，之后不变（不在他做题时换）。 */
    static volatile Map<String, File> active;
    static volatile long activeSeq = 0, pendingSeq = 0, needSeq = 0;
    static volatile int shell = 1, needMin = 0;
    static volatile String activePublished, pendingPublished, error, note;
    private static boolean started;
    static File dir, blobs;

    /** 进程开始时（第一个 Activity 的 onCreate、加载页面之前）调一次：把下好的换上、核对正在用的那一份。 */
    static synchronized void init(Context c) {
        if (started) return;
        started = true;
        dir = new File(c.getFilesDir(), "content");
        blobs = new File(dir, "blobs");
        blobs.mkdirs();
        try {
            InputStream in = c.getAssets().open("shell.json");
            shell = new JSONObject(Sync.utf8(Sync.readAll(in, 4096))).optInt("shell", 1);
        } catch (Exception e) { shell = 1; }
        File cur = new File(dir, "current.json"), pend = new File(dir, "pending.json");
        new File(dir, "pending.json.tmp").delete();
        if (pend.exists()) {
            try {
                JSONObject p = new JSONObject(Sync.utf8(Sync.readAll(new FileInputStream(pend), 1 << 20)));
                if (p.optInt("minShell", 1) > shell) throw new IOException("要求壳至少是第 " + p.optInt("minShell") + " 版");
                verify(p, true);
                if (!pend.renameTo(cur)) throw new IOException("换不上（改名没成）");
                Log.i(TAG, "content switched to " + p.optLong("seq"));
            } catch (Exception e) {
                note = "下好的新版本没换上（" + Sync.why(e) + "），继续用原来那一份";
                pend.delete();
            }
        }
        if (cur.exists()) {
            try {
                JSONObject j = new JSONObject(Sync.utf8(Sync.readAll(new FileInputStream(cur), 1 << 20)));
                if (j.optInt("minShell", 1) > shell) throw new IOException("要求壳至少是第 " + j.optInt("minShell") + " 版");
                active = verify(j, true);
                activeSeq = j.optLong("seq");
                activePublished = j.optString("published", null);
            } catch (Exception e) {
                note = "下载的那一版内容坏了（" + Sync.why(e) + "），改用安装包自带的";
                active = null;
                activeSeq = 0;
                cur.delete();
            }
        }
    }

    /** 清单里的每个文件都在、大小对、sha256 对（full 时）。回 路径 -> 文件。 */
    static Map<String, File> verify(JSONObject j, boolean full) throws Exception {
        JSONObject files = j.getJSONObject("files");
        Map<String, File> m = new HashMap<>();
        if (files.length() == 0 || !files.has("index.html")) throw new IOException("清单里没有 index.html");
        for (Iterator<String> it = files.keys(); it.hasNext(); ) {
            String path = it.next();
            JSONObject f = files.getJSONObject(path);
            String sha = f.getString("sha256");
            if (!sha.matches("[0-9a-f]{64}") || path.contains("..") || path.startsWith("/")) throw new IOException("清单不对：" + path);
            File b = new File(blobs, sha);
            if (!b.isFile() || b.length() != f.getLong("size")) throw new IOException(path + " 不在或大小不对");
            if (full && !sha.equals(sha256(b))) {
                b.delete();   // 坏的那个删掉，下次照清单重新下（不删的话「大小对」会让它一直被当成已经有了）
                throw new IOException(path + " 的 sha256 对不上");
            }
            m.put(path, b);
        }
        return m;
    }

    static String sha256(File f) throws Exception {
        MessageDigest d = MessageDigest.getInstance("SHA-256");
        InputStream in = new FileInputStream(f);
        try { byte[] buf = new byte[65536]; int n; while ((n = in.read(buf)) > 0) d.update(buf, 0, n); } finally { in.close(); }
        return hex(d.digest());
    }

    static String sha256(byte[] b) throws Exception { return hex(MessageDigest.getInstance("SHA-256").digest(b)); }

    static String hex(byte[] b) { StringBuilder h = new StringBuilder(); for (byte x : b) h.append(String.format("%02x", x & 0xff)); return h.toString(); }

    /** 下好一个文件：核对 sha256 和大小，先写临时文件再改名。对不上抛出。 */
    static void putBlob(String sha, long size, byte[] data) throws Exception {
        if (data.length != size) throw new IOException("大小对不上（要 " + size + "，拿到 " + data.length + "）");
        if (!sha.equals(sha256(data))) throw new IOException("sha256 对不上");
        File tmp = new File(blobs, sha + ".tmp"), to = new File(blobs, sha);
        FileOutputStream out = new FileOutputStream(tmp);
        try { out.write(data); out.flush(); out.getFD().sync(); } finally { out.close(); }
        if (!tmp.renameTo(to)) { tmp.delete(); throw new IOException("存不下来（改名没成）"); }
    }

    static boolean haveBlob(String sha, long size) { File b = new File(blobs, sha); return b.isFile() && b.length() == size; }

    /** 全部下好、核对过以后：写 pending.json，下次打开换上。 */
    static void markPending(JSONObject rel) throws Exception {
        File tmp = new File(dir, "pending.json.tmp"), to = new File(dir, "pending.json");
        FileOutputStream out = new FileOutputStream(tmp);
        try { out.write(rel.toString().getBytes(StandardCharsets.UTF_8)); out.flush(); out.getFD().sync(); } finally { out.close(); }
        if (!tmp.renameTo(to)) { tmp.delete(); throw new IOException("pending.json 写不进"); }
        pendingSeq = rel.optLong("seq");
        pendingPublished = rel.optString("published", null);
    }

    /** 给页面的（android.js 写在同步那一行底下）。 */
    static String status() {
        JSONObject o = new JSONObject();
        try {
            o.put("shell", shell);
            o.put("seq", activeSeq);
            o.put("published", activePublished == null ? JSONObject.NULL : activePublished);
            o.put("pendingSeq", pendingSeq);
            o.put("pendingPublished", pendingPublished == null ? JSONObject.NULL : pendingPublished);
            o.put("needSeq", needSeq);
            o.put("needMin", needMin);
            o.put("error", error == null ? JSONObject.NULL : error);
            o.put("note", note == null ? JSONObject.NULL : note);
        } catch (Exception e) { }
        return o.toString();
    }
}
