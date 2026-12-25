package app.nihongo.trainer;

import android.app.Activity;
import android.content.pm.ApplicationInfo;
import android.content.res.AssetManager;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.util.Log;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.widget.FrameLayout;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * 安卓 App 的壳：一屏 WebView，只用安卓自带的类。
 * 页面文件在安装包的 assets/www/ 里，用一个固定的假网址 https://app.local/ 接过去，
 * 这样相对地址和 fetch 照常用，localStorage 的来源也固定。页面要别的网址一律回 404：页面本身不联网
 * （构建时没给 --sync 就连联网权限都没有；给了的话只有 Sync.java 往打进包的那一个后端发请求，不经过 WebView）。
 * 页面向本机服务要的几样（状态、存作答、存标记、同步）由 assets/www 里的接线（android/web/android.js）接到这里的 Bridge：
 * 作答记录和标记存在 App 自己的文件夹里（reviews.jsonl、flags.jsonl），只追加。
 * 返回键先交给页面（页面里 Esc 就是返回），页面已经在主界面（或还没准备好）时才退出。
 */
public class MainActivity extends Activity {
    static final String TAG = "nihongo";
    static final String HOST = "app.local";
    static final String START = "https://" + HOST + "/index.html";
    static final int BRIDGE_VERSION = 3;
    static final int BG = 0xFFFBF7FF;   // 页面的底色（app/style.css 的 --bg），状态栏、手势条后面露出来的也是它
    WebView web;
    TextToSpeech tts;
    ProfileStore store;                 // 默认 null（运行时走 ProfileStore.get(this) 单例；JVM 测试可按模拟设备注入）
    volatile String ttsStatus = "init", ttsWhy = "", ttsEngine = "", ttsVoice = "";

    ProfileStore profileStore() {
        return store != null ? store : ProfileStore.get(this);
    }

    void stopTtsSafe() {
        TextToSpeech t = tts;
        if (t != null) { try { t.stop(); } catch (Exception e) { } }
    }

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        // 只有调试版（build.mjs 默认）才让电脑连进来量；--release 打出来的不带 debuggable，就关着
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        getWindow().getDecorView().setBackgroundColor(BG);
        web = new WebView(this);
        web.setBackgroundColor(BG);
        // 同步的登录表单里有口令：不让系统的自动填充记下它、弹「保存密码」
        web.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        // 内容更新与档案索引：在加载页面前先准备好（清理 .tmp、判定单档/选择页/恢复态）
        Content.init(this);
        profileStore();
        web.addJavascriptInterface(new Bridge(this), "Native");
        web.setWebViewClient(new Local(this));
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage m) {
                Log.i(TAG, "console " + m.messageLevel() + " " + m.sourceId() + ":" + m.lineNumber() + " " + m.message());
                return true;
            }
        });
        // WebView 外面包一层：留安全区的空白加在这一层上（WebView 自己的 padding 对网页内容不起作用）
        FrameLayout box = new FrameLayout(this);
        box.setBackgroundColor(BG);
        box.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(box);
        if (Build.VERSION.SDK_INT >= 35) {
            // 安卓 15 起目标版本 35 的应用强制铺满全屏（edge-to-edge），状态栏是透明的、图标默认是白的，
            // 页面是浅色底，白图标看不见（试装第一版量出来的）。只在 35 以上把状态栏、手势条的图标改成深色；更早的版本状态栏有自己的底色，不动。
            WindowInsetsController c = getWindow().getInsetsController();
            if (c != null) c.setSystemBarsAppearance(
                WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS,
                WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS);
            // 铺满全屏时页面会画到状态栏、手势条和键盘底下（试装量到：做题页最下面的选项压在手势条底下）。
            // 外面那一层四边留出这几样占的地方，页面本身不用管安全区。键盘弹出时底下留出键盘的高度（铺满全屏时 adjustResize 不起作用）。
            box.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
                @Override
                public WindowInsets onApplyWindowInsets(View v, WindowInsets in) {
                    Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                    v.setPadding(i.left, i.top, i.right, i.bottom);
                    return WindowInsets.CONSUMED;
                }
            });
        }
        startTts();
        // 只有一页。Activity 重建（后台被杀、没列进清单的配置变化）时一律重新加载：restoreState 恢复不了会返回 null、一直白屏
        web.loadUrl(START);
    }

    // 切到别的 App、锁屏时停下语音和页面（录音也停：页面在 visibilitychange 里没有自己停，这里让 WebView 暂停）
    @Override
    protected void onPause() {
        super.onPause();
        if (tts != null) { try { tts.stop(); } catch (Exception e) { } }
        if (web != null) { web.evaluateJavascript(PAUSE_JS, null); web.onPause(); }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
        profileStore().resumed();   // 打开 App、切回来：只唤醒当前已打开档案的同步（恢复态与选择页不发请求）
    }

    // 页面里 new Audio() 出来的声音不在 DOM 里，壳拿不到；android.js 在 window.__androidPause 里把放过的都记着、这里一起停
    static final String PAUSE_JS = "try{window.__androidPause&&window.__androidPause()}catch(e){}";

    // app.js 整个包在一个函数里，view 这些变量从外面读不到，只能看页面上的东西：
    // 左上角的「返回」（#back）只在不是主界面时露出来；启动画面（#launch）露着时 Esc 是跳过它。两样都没露出来就退出应用。
    static final String BACK_JS =
        "(function(){try{" +
        "var b=document.getElementById('back'),l=document.getElementById('launch');" +
        "if(!((b&&!b.hidden)||(l&&!l.hidden)))return 'exit';" +
        "var t=document.activeElement||document.body;" +
        "t.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',keyCode:27,bubbles:true,cancelable:true}));" +
        "return 'page';}catch(e){return 'exit';}})()";

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        if (web == null) { super.onBackPressed(); return; }
        web.evaluateJavascript(BACK_JS, new ValueCallback<String>() {   // 不用 lambda：android.jar 里没有 LambdaMetafactory
            @Override
            public void onReceiveValue(String r) {
                Log.i(TAG, "back -> " + r);
                if (!"\"page\"".equals(r)) finish();
            }
        });
    }

    // 安卓自带的语音。准备好（或失败）以后告诉页面，页面里的 speechSynthesis 由 web/android.js 接到这里
    void startTts() {
        try {
            tts = new TextToSpeech(this, new TextToSpeech.OnInitListener() {
                @Override
                public void onInit(int st) {
                    if (st != TextToSpeech.SUCCESS) { ttsStatus = "fail"; ttsWhy = "安卓的语音引擎启动失败（" + st + "）"; }
                    else {
                        String eng = tts.getDefaultEngine();
                        ttsEngine = eng == null ? "" : eng;
                        int r = tts.setLanguage(Locale.JAPAN);
                        if (r == TextToSpeech.LANG_MISSING_DATA) { ttsStatus = "nodata"; ttsWhy = "手机的语音引擎没有日语的语音数据"; }
                        else if (r == TextToSpeech.LANG_NOT_SUPPORTED) { ttsStatus = "nolang"; ttsWhy = "手机的语音引擎不支持日语"; }
                        else if (r < 0) { ttsStatus = "fail"; ttsWhy = "手机的语音引擎设不了日语（" + r + "）"; }
                        else if (!(ttsVoice = localJa()).startsWith("ok:")) {
                            // 模拟器上量到：设得了日语，可引擎手上只有要联网的日语语音（ja-jp-x-jab-server），会把要念的字交给外面。不用它
                            ttsStatus = "nodata";
                            ttsWhy = ttsVoice;
                            ttsVoice = "";
                        }
                        else {
                            ttsVoice = ttsVoice.substring(3);
                            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                                @Override public void onStart(String id) { toPage(id, "start"); }
                                @Override public void onDone(String id) { toPage(id, "end"); }
                                @SuppressWarnings("deprecation") @Override public void onError(String id) { toPage(id, "error"); }
                                @Override public void onError(String id, int code) { toPage(id, "error"); }
                                @Override public void onStop(String id, boolean interrupted) { toPage(id, "error"); }
                            });
                            ttsStatus = "ok";
                        }
                    }
                    Log.i(TAG, "tts " + ttsStatus + " " + ttsWhy + " engine=" + ttsEngine + " voice=" + ttsVoice);
                    runJs("window.__androidTts&&window.__androidTts.ready()");
                }
            });
        } catch (Exception e) { ttsStatus = "fail"; ttsWhy = "安卓的语音引擎起不来（" + e + "）"; tts = null; }
    }

    static final String AFTER = "。下载完要把 App 关掉再开（它只在打开时查一次）";
    /** 挑一个装在手机上、不用联网的日语语音并设上。成了回「ok:名字」，不成回真正的原因（四种各一句） */
    String localJa() {
        java.util.Set<Voice> all;
        try { all = tts.getVoices(); }
        catch (Exception e) { Log.w(TAG, "voices " + e); return "手机的语音引擎列不出有哪些语音（" + e + "）"; }
        if (all == null) return "手机的语音引擎列不出有哪些语音";
        Voice best = null;
        int ja = 0, online = 0, missing = 0;
        for (Voice v : all) {
            if (v == null || v.getLocale() == null || !"ja".equals(v.getLocale().getLanguage())) continue;
            ja++;
            if (v.isNetworkConnectionRequired()) { online++; continue; }
            if (v.getFeatures() != null && v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) { missing++; continue; }
            if (best == null || v.getQuality() > best.getQuality()) best = v;
        }
        if (ja == 0) return "手机的语音引擎里没有日语语音。可以在手机的文字转语音设置里下载日语语音数据" + AFTER;
        if (best == null) {
            if (missing > 0) return "手机里的日语语音还没下载好" + (online > 0 ? "，现成的只有要联网的那种，App 不用它" : "") + "。可以在手机的文字转语音设置里下载日语语音数据" + AFTER;
            return "手机里没有装离线的日语语音，只有要联网的那种，App 不用它。可以在手机的文字转语音设置里下载日语语音数据" + AFTER;
        }
        int r;
        try { r = tts.setVoice(best); } catch (Exception e) { return "离线的日语语音 " + best.getName() + " 设不上（" + e + "）"; }
        if (r != TextToSpeech.SUCCESS) return "离线的日语语音 " + best.getName() + " 设不上（" + r + "）";
        return "ok:" + best.getName();
    }

    void toPage(String id, String kind) {
        if (id == null || !id.matches("[a-z0-9_]{1,40}")) return;
        runJs("window.__androidTts&&window.__androidTts.ev('" + id + "','" + kind + "')");
    }

    void runJs(final String js) {
        runOnUiThread(new Runnable() { @Override public void run() { if (web != null) web.evaluateJavascript(js, null); } });
    }

    /**
     * 页面能调的原生桥（window.Native，shell_version = 3）。
     * 全部数据读写、同步、登录、退出与档案切换一律经 ProfileStore 按打开凭证（open）路由：
     * - 只能读写当前档案目录下的 reviews.jsonl 与 flags.jsonl，绝不把 sync.json、refresh/access 令牌或口令交给页面；
     * - 多档案、选择页或恢复态下，旧版无凭证读写/同步/登录入口一律拒绝，防止跨档案误写或泄露个人记录；
     * - 单档案且已打开时旧版入口仍安全可用，但登录绝不自动 adopt 访客离线记录。
     */
    static class Bridge {
        final MainActivity a;
        final ProfileStore store;
        static final Object LOCK = new Object();

        Bridge(MainActivity a) { this(a, a.profileStore()); }
        Bridge(MainActivity a, ProfileStore store) { this.a = a; this.store = store; }

        static File file(File dir, String name) {
            if (!"reviews.jsonl".equals(name) && !"flags.jsonl".equals(name)) return null;
            return new File(dir, name);
        }

        static String why(Exception e) { return e.getMessage() != null ? e.getMessage() : e.toString(); }

        private static String wrapUnexpected(Exception e) {
            JSONObject wrap = new JSONObject();
            try {
                wrap.put("status", 500);
                wrap.put("body", new JSONObject().put("ok", false).put("error", why(e)));
            } catch (Exception x) { }
            return wrap.toString();
        }

        /* ---- 壳版本与档案化原生接口（CYR-97 第 2 阶段，shell_version = 3） ---- */

        /** 原生桥接接口版本号（与 android/shell_version.txt 一致，供 android.js 判定能力边界）。 */
        @JavascriptInterface
        public int bridgeVersion() { return BRIDGE_VERSION; }

        /** 对应 GET /api/profiles：返回 {"status": 200|503, "body": {...}}（不含邮箱、令牌、用户编号）。 */
        @JavascriptInterface
        public String profileList() {
            try { return store.profilesResponse().toString(); }
            catch (Exception e) { return wrapUnexpected(e); }
        }

        /** 对应 GET /api/state[?open=] 的原生状态部分：未传 ?open= 传 null，显式传了 ?open= 传非 null 字符串。 */
        @JavascriptInterface
        public String profileState(String openToken) {
            try { return store.stateResponse(openToken).toString(); }
            catch (Exception e) { return wrapUnexpected(e); }
        }

        /** 按凭证读取当前档案的 reviews.jsonl 或 flags.jsonl：返回 {"status": 200|400|409|503, "body": {...}}。 */
        @JavascriptInterface
        public String profileRead(String openToken, String name) {
            try { return store.readDataFileResponse(openToken, name).toString(); }
            catch (Exception e) { return wrapUnexpected(e); }
        }

        /** 按凭证追加当前档案的 reviews.jsonl 或 flags.jsonl 并触发该档案推送：返回 {"status": 200|400|409|503, "body": {...}}。 */
        @JavascriptInterface
        public String profileAppend(String openToken, String name, String text) {
            try { return store.appendDataFileResponse(openToken, name, text).toString(); }
            catch (Exception e) { return wrapUnexpected(e); }
        }

        /** 按凭证补入旧种子：仅 legacy=true 档案允许写入，新档案回 200 {ok:true, added:0, allowed:false} 且不碰磁盘。 */
        @JavascriptInterface
        public String profileAppendSeed(String openToken, String name, String text) {
            try { return store.appendSeedResponse(openToken, name, text).toString(); }
            catch (Exception e) { return wrapUnexpected(e); }
        }

        /** 对应 POST /api/profile/open：切换/打开目标档案，返回新 open 凭证与档案列表。 */
        @JavascriptInterface
        public String profileOpen(String openToken, String pid) {
            try {
                JSONObject r = store.openResponse(pid, openToken);
                if (r.optInt("status") == 200 && a != null) a.stopTtsSafe();
                return r.toString();
            } catch (Exception e) { return wrapUnexpected(e); }
        }

        /** 对应 POST /api/profile/close：关闭当前档案回到选择页，记录 closedAt，不退出同步。 */
        @JavascriptInterface
        public String profileClose(String openToken) {
            try {
                JSONObject r = store.closeResponse(openToken);
                if (r.optInt("status") == 200 && a != null) a.stopTtsSafe();
                return r.toString();
            } catch (Exception e) { return wrapUnexpected(e); }
        }

        /** 对应 POST /api/profile/new：新建空访客档案（不自动打开）。 */
        @JavascriptInterface
        public String profileNew(String openToken, String name) {
            try { return store.newProfileResponse(name, openToken).toString(); }
            catch (Exception e) { return wrapUnexpected(e); }
        }

        /** 对应 GET /api/sync[?open=]：未传 ?open= 传 null，显式传了 ?open= 传非 null 字符串。 */
        @JavascriptInterface
        public String profileSyncStatus(String openToken) {
            try { return store.syncStatusResponse(openToken).toString(); }
            catch (Exception e) { return wrapUnexpected(e); }
        }

        /** 按凭证发起同步（kind: before / full / push），返回会话绑定的同步票据。 */
        @JavascriptInterface
        public String profileSyncStart(String openToken, String kind) {
            try { return store.syncStartResponse(openToken, kind).toString(); }
            catch (Exception e) { return wrapUnexpected(e); }
        }

        /** 按凭证查询会话绑定的同步票据是否完成；跨档案或旧会话票据一律回 409 kind="profile"。 */
        @JavascriptInterface
        public String profileSyncDone(String openToken, String ticket) {
            try { return store.syncDoneResponse(openToken, ticket).toString(); }
            catch (Exception e) { return wrapUnexpected(e); }
        }

        /**
         * 对应 POST /api/sync/login（非阻塞发起）：
         * choice 可为 null/""（仅空访客或同帐号重登）、"adopt"（明确并入）、"new"（新建独立档案）；
         * 本地可拒绝的（缺 choice 有访客记录 409、凭证错/多档缺凭证 409、恢复态 409、参数错 400）立即返回错误信封且 0 请求；
         * 需联网的返回 200 {"ok":true, "ticket":"p_...", "fromOpen":"..."}，由 profileLoginPoll 轮询。
         */
        @JavascriptInterface
        public String profileLoginStart(String openToken, String email, String password, String choice, String name) {
            try { return store.startLoginEnvelope(openToken, email, password, choice, name).toString(); }
            catch (Exception e) { return wrapUnexpected(e); }
        }

        /** 轮询 profileLoginStart 返回的票据，严格核对 openToken 与票据归属，避免跨档案晚到结果串用。 */
        @JavascriptInterface
        public String profileLoginPoll(String openToken, String ticket) {
            try { return store.pollLoginEnvelope(openToken, ticket); }
            catch (Exception e) {
                JSONObject env = new JSONObject();
                try {
                    env.put("done", true);
                    env.put("status", 500);
                    env.put("fromOpen", JSONObject.NULL);
                    env.put("syncTicket", "0");
                    env.put("body", new JSONObject().put("ok", false).put("error", why(e)));
                } catch (Exception x) { }
                return env.toString();
            }
        }

        /** 对应 POST /api/sync/logout：仅清除 refresh 与内存会话，保留 user/authUrl/游标与本机记录。 */
        @JavascriptInterface
        public String profileLogout(String openToken) {
            try { return store.logout(openToken).toString(); }
            catch (Exception e) { return wrapUnexpected(e); }
        }

        /* ---- 旧版无凭证兼容入口（仅单档案且已打开时允许；多档案/选择页/恢复态一律拒绝，登录绝不自动 adopt） ---- */

        @JavascriptInterface
        public String read(String name) {
            try {
                JSONObject wrap = store.readDataFileResponse(null, name);
                int status = wrap.optInt("status", 500);
                JSONObject body = wrap.optJSONObject("body");
                if (status == 200 && body != null && body.opt("ok") == Boolean.TRUE) {
                    JSONObject out = new JSONObject();
                    out.put("ok", true);
                    out.put("text", body.optString("text", ""));
                    return out.toString();
                }
                JSONObject err = body != null ? new JSONObject(body.toString()) : new JSONObject();
                err.put("ok", false);
                err.put("status", status);
                if (!err.has("error")) err.put("error", "读不了 " + name);
                return err.toString();
            } catch (Exception e) {
                JSONObject o = new JSONObject();
                try { o.put("ok", false); o.put("error", why(e)); } catch (Exception x) { }
                return o.toString();
            }
        }

        /** 追加一段（一行或几行，每行带换行）。写完 fsync 才回空字符串；写不进或被档案门禁拒绝回原因。
         *  文件原来不是以换行结尾（上次写到一半），先补一个换行，免得两条并成一行（和 server.py 一样）。 */
        @JavascriptInterface
        public String append(String name, String text) {
            try {
                store.appendDataFile(null, name, text);
                return "";
            } catch (Exception e) {
                Log.w(TAG, "append " + name + " " + e.getClass().getSimpleName());
                return why(e);
            }
        }

        /** 调用时拿着 LOCK。 */
        static void appendTo(File f, String text) throws IOException {
            if (text == null || text.isEmpty()) return;
            boolean needNl = false;
            if (f.exists() && f.length() > 0) {
                RandomAccessFile r = new RandomAccessFile(f, "r");
                try { r.seek(f.length() - 1); needNl = r.read() != '\n'; } finally { r.close(); }
            }
            FileOutputStream out = new FileOutputStream(f, true);
            try {
                if (needNl) out.write('\n');
                out.write(text.getBytes(StandardCharsets.UTF_8));
                out.flush();
                out.getFD().sync();
            } finally { out.close(); }
        }

        /** 把几行里文件中还没有的（按「时间|题目」，和 server.py 的 existing_keys 同一个算法）追加到末尾。读、比、写在同一把锁里，
         *  两个页面同时补种子、同步同时拉下来，也不会补出两份。传进来的每行必须是一条记录（解不出 t 和 item 就整批不加）。
         *  回 {加了几条, 追加前文件多长, 追加后多长}。同步拉下来的也走这里（Sync.pull）。
         *  sort：去重以后、追加之前，这一批按（日期，时间）稳定排好，和 server.py 的 merge_records 一样（同步拉下来的要；补种子不要，种子照电脑文件里原来的先后）。
         *  不排的话，一批里今天的排在昨天前面时，昨天那些在手机上就成了今天晚到的，电脑上却不是。文件里原有的一个字节不动。 */
        static long[] appendMissingLines(File f, String text) throws IOException { return appendMissingLines(f, text, false); }

        static long[] appendMissingLines(File f, String text, boolean sort) throws IOException {
            synchronized (LOCK) {
                java.util.HashSet<String> have = new java.util.HashSet<>();
                byte[] cur = new byte[0];
                if (f.exists()) {
                    FileInputStream in = new FileInputStream(f);
                    cur = Sync.readAll(in, Integer.MAX_VALUE - 16);
                }
                for (int s = 0, i = 0; i <= cur.length; i++) {
                    if (i == cur.length || cur[i] == '\n') { String k = Sync.lineKey(cur, s, i - s); if (k != null) have.add(k); s = i + 1; }
                }
                final java.util.List<String> keep = new java.util.ArrayList<>();
                final java.util.List<Object[]> order = new java.util.ArrayList<>();   // {日期, 时间, 第几行}
                for (String line : text.split("\n")) {
                    if (line.trim().isEmpty()) continue;
                    byte[] b = line.getBytes(StandardCharsets.UTF_8);
                    String k = Sync.lineKey(b, 0, b.length);
                    if (k == null) throw new IOException("要追加的行不是一条记录");
                    if (!have.add(k)) continue;
                    if (sort) {
                        Object d = null, t = null;
                        try { Object o = Json.parse(line, 32); d = ((java.util.Map<?, ?>) o).get("d"); t = ((java.util.Map<?, ?>) o).get("t"); } catch (Exception e) { }
                        if (!(d instanceof String) || !(t instanceof Long)) throw new IOException("要排序的行没有日期和整数的时间");
                        order.add(new Object[]{d, t, keep.size()});
                    }
                    keep.add(line);
                }
                if (sort) java.util.Collections.sort(order, new java.util.Comparator<Object[]>() {   // 稳定排序：同一刻的保持这一批里原来的先后
                    @Override public int compare(Object[] x, Object[] y) {
                        int c = ((String) x[0]).compareTo((String) y[0]);
                        return c != 0 ? c : Long.compare((Long) x[1], (Long) y[1]);
                    }
                });
                StringBuilder add = new StringBuilder();
                for (int i = 0; i < keep.size(); i++) add.append(keep.get(sort ? (Integer) order.get(i)[2] : i)).append('\n');
                long added = keep.size();
                long before = f.exists() ? f.length() : 0;
                if (added > 0) appendTo(f, add.toString());
                return new long[]{added, before, f.exists() ? f.length() : 0};
            }
        }

        /** 旧版页面补种子用：仅单档案且 legacy=true 才补；多档案/选择页/恢复态拒绝。 */
        @JavascriptInterface
        public String appendMissing(String name, String text) {
            try {
                JSONObject wrap = store.appendSeedResponse(null, name, text);
                int status = wrap.optInt("status", 500);
                JSONObject body = wrap.optJSONObject("body");
                if (status == 200 && body != null && body.opt("ok") == Boolean.TRUE) {
                    JSONObject out = new JSONObject();
                    out.put("ok", true);
                    out.put("added", body.optLong("added", 0L));
                    return out.toString();
                }
                JSONObject err = body != null ? new JSONObject(body.toString()) : new JSONObject();
                err.put("ok", false);
                err.put("status", status);
                if (!err.has("error")) err.put("error", "补种子失败");
                return err.toString();
            } catch (Exception e) {
                JSONObject o = new JSONObject();
                try { o.put("ok", false); o.put("error", why(e)); } catch (Exception x) { }
                return o.toString();
            }
        }

        /* ---- 旧版同步兼容入口（路由至 ProfileStore，绝不再直接调 Sync.get(a)） ---- */

        /** 给旧页面的同步状态（docs/同步的约定.md 第 10 节），不联网；多档案/选择页/恢复态不暴露个人状态。 */
        @JavascriptInterface
        public String syncStatus() { return store.legacySyncStatus(); }

        /** 内容是哪一版、有没有下好等下次打开换上的、要不要重装（Content.java），不联网。 */
        @JavascriptInterface
        public String contentStatus() { return Content.status(); }

        /** kind 是 before（页面要状态）、full（推和拉）、push（只推）。回会话绑定票据，"0" 是不用等。 */
        @JavascriptInterface
        public String syncStart(String kind) { return store.legacySyncStart(kind); }

        @JavascriptInterface
        public boolean syncDone(String ticket) { return store.legacySyncDone(ticket); }

        /** 旧版登录入口：单档案可用但绝不自动 adopt；多档案/选择页/恢复态本地 0 请求拒绝。回「登录号|同步票据」。 */
        @JavascriptInterface
        public String syncLogin(String email, String password) { return store.legacySyncLoginStart(email, password); }

        /** 旧版登录轮询：还没结果回空字符串，不然回 {ok, error, kind?, need?, elsewhere?}。 */
        @JavascriptInterface
        public String syncLoginResult(String ticket) { return store.legacySyncLoginResult(ticket); }

        /** 给核对用：发过几个请求。只有可调试的安装包才回，正式版回 -1。 */
        @JavascriptInterface
        public long syncHttpCalls() { return store.httpCallsTotal(); }

        @JavascriptInterface
        public String ttsInfo() {
            JSONObject o = new JSONObject();
            try { o.put("status", a.ttsStatus); o.put("why", a.ttsWhy); o.put("engine", a.ttsEngine); o.put("voice", a.ttsVoice); } catch (Exception e) { }
            return o.toString();
        }

        @JavascriptInterface
        public boolean ttsSpeak(String id, String text, float rate, float volume) {
            TextToSpeech t = a.tts;
            if (t == null || !"ok".equals(a.ttsStatus) || text == null) return false;
            Bundle p = new Bundle();
            p.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, Math.max(0f, Math.min(1f, volume)));
            p.putString(TextToSpeech.Engine.KEY_FEATURE_NETWORK_SYNTHESIS, "false");   // 再说一遍不要联网合成（语音已经设成离线的那个）
            p.putString(TextToSpeech.Engine.KEY_FEATURE_EMBEDDED_SYNTHESIS, "true");
            t.setSpeechRate(rate > 0 ? rate : 1f);
            return t.speak(text, TextToSpeech.QUEUE_ADD, p, id) == TextToSpeech.SUCCESS;
        }

        @JavascriptInterface
        public void ttsStop() { TextToSpeech t = a.tts; if (t != null) t.stop(); }
    }

    @Override
    protected void onDestroy() {
        if (tts != null) { try { tts.shutdown(); } catch (Exception e) { } tts = null; }
        if (web != null) { web.destroy(); web = null; }
        super.onDestroy();
    }

    static class Local extends WebViewClient {
        final MainActivity a;
        final AssetManager assets;
        static final Map<String, String> MIME = new HashMap<>();
        static {
            MIME.put("html", "text/html");
            MIME.put("js", "text/javascript");
            MIME.put("mjs", "text/javascript");
            MIME.put("json", "application/json");
            MIME.put("css", "text/css");
            MIME.put("mp3", "audio/mpeg");
            MIME.put("png", "image/png");
            MIME.put("svg", "image/svg+xml");
            MIME.put("jpg", "image/jpeg");
            MIME.put("webp", "image/webp");
            MIME.put("woff2", "font/woff2");
            MIME.put("txt", "text/plain");
        }
        Local(MainActivity a) { this.a = a; this.assets = a.getAssets(); }

        static Map<String, String> headers() {
            Map<String, String> h = new HashMap<>();
            h.put("Cache-Control", "no-cache");
            return h;
        }

        static WebResourceResponse fail(int code, String why) {
            return new WebResourceResponse("text/plain", "utf-8", code, why, headers(),
                new ByteArrayInputStream(why.getBytes(StandardCharsets.UTF_8)));
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest req) {
            Uri u = req.getUrl();
            if (!"https".equals(u.getScheme()) || !HOST.equals(u.getHost())) {
                Log.w(TAG, "blocked " + u);
                return fail(404, "Not Found");
            }
            String p = u.getPath();
            if (p == null || p.isEmpty() || p.equals("/")) p = "/index.html";
            if (p.contains("..")) return fail(404, "Not Found");
            int dot = p.lastIndexOf('.');
            String ext = dot < 0 ? "" : p.substring(dot + 1).toLowerCase(Locale.ROOT);
            String mime = MIME.containsKey(ext) ? MIME.get(ext) : "application/octet-stream";
            String enc = mime.startsWith("text/") || mime.equals("application/json") || mime.equals("image/svg+xml") ? "utf-8" : null;
            try {
                // 种子记录（seed-log.json）仅在非恢复态且当前已打开档案为 legacy=true 时才从安装包读；
                // 恢复态、多档案选择页或新建档案一律回 []，绝不把旧包种子暴露给无关档案
                if ("/seed-log.json".equals(p)) {
                    ProfileStore ps = a.profileStore();
                    ProfileStore.ProfileSession cur = ps.isRecovery() ? null : ps.current();
                    if (!ProfileStore.canAcceptSeed(cur)) {
                        return new WebResourceResponse("application/json", "utf-8", 200, "OK", headers(),
                            new ByteArrayInputStream("[]".getBytes(StandardCharsets.UTF_8)));
                    }
                    InputStream in = assets.open("www" + p, AssetManager.ACCESS_STREAMING);
                    return new WebResourceResponse(mime, enc, 200, "OK", headers(), in);
                }
                // 下载换上的那一版（Content.active）整份用它，不和安装包里的混着用；清单里没有的就是没有
                java.util.Map<String, java.io.File> act = Content.active;
                if (act != null) {
                    java.io.File f = act.get(p.substring(1));
                    if (f == null) { Log.w(TAG, "missing " + p); return fail(404, "Not Found"); }
                    return new WebResourceResponse(mime, enc, 200, "OK", headers(), new FileInputStream(f));
                }
                InputStream in = assets.open("www" + p, AssetManager.ACCESS_STREAMING);
                return new WebResourceResponse(mime, enc, 200, "OK", headers(), in);
            } catch (IOException e) {
                Log.w(TAG, "missing " + p);
                return fail(404, "Not Found");
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
            Uri u = req.getUrl();
            return !(HOST.equals(u.getHost()));   // 外面的链接一律不跟
        }
    }
}
