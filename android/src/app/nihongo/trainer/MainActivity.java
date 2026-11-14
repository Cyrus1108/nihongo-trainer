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
import java.io.ByteArrayOutputStream;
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
 * 这样相对地址和 fetch 照常用，localStorage 的来源也固定。别的网址一律回 404（本来也没有联网权限）。
 * 页面向本机服务要的三样（状态、存作答、存标记）由 assets/www 里的接线（android/web/android.js）接到这里的 Bridge：
 * 作答记录和标记存在 App 自己的文件夹里（reviews.jsonl、flags.jsonl），只追加。
 * 返回键先交给页面（页面里 Esc 就是返回），页面已经在主界面（或还没准备好）时才退出。
 */
public class MainActivity extends Activity {
    static final String TAG = "nihongo";
    static final String HOST = "app.local";
    static final String START = "https://" + HOST + "/index.html";
    static final int BG = 0xFFFBF7FF;   // 页面的底色（app/style.css 的 --bg），状态栏、手势条后面露出来的也是它
    WebView web;
    TextToSpeech tts;
    volatile String ttsStatus = "init", ttsWhy = "", ttsEngine = "", ttsVoice = "";

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        // 只有调试版（build.mjs 默认）才让电脑连进来量；--release 打出来的不带 debuggable，就关着
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        getWindow().getDecorView().setBackgroundColor(BG);
        web = new WebView(this);
        web.setBackgroundColor(BG);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        web.addJavascriptInterface(new Bridge(this), "Native");
        web.setWebViewClient(new Local(getAssets()));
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
        if (saved != null) web.restoreState(saved); else web.loadUrl(START);
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        if (web != null) web.saveState(out);
    }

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
                        else if ((ttsVoice = localJa()) == null) {
                            // 模拟器上量到：设得了日语，可引擎手上只有要联网的日语语音（ja-jp-x-jab-server），会把要念的字交给外面。不用它
                            ttsVoice = "";
                            ttsStatus = "nodata";
                            ttsWhy = "手机里没有装离线的日语语音，只有要联网的那种，App 不用它。可以在手机的文字转语音设置里下载日语语音数据";
                        }
                        else {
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

    /** 挑一个装在手机上、不用联网的日语语音并设上，返回它的名字；没有就返回 null */
    String localJa() {
        try {
            Voice best = null;
            for (Voice v : tts.getVoices()) {
                if (v == null || v.getLocale() == null || !"ja".equals(v.getLocale().getLanguage())) continue;
                if (v.isNetworkConnectionRequired()) continue;
                if (v.getFeatures() != null && v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) continue;
                if (best == null || v.getQuality() > best.getQuality()) best = v;
            }
            if (best == null || tts.setVoice(best) != TextToSpeech.SUCCESS) return null;
            return best.getName();
        } catch (Exception e) { Log.w(TAG, "voices " + e); return null; }
    }

    void toPage(String id, String kind) {
        if (id == null || !id.matches("\\d{1,9}")) return;
        runJs("window.__androidTts&&window.__androidTts.ev('" + id + "','" + kind + "')");
    }

    void runJs(final String js) {
        runOnUiThread(new Runnable() { @Override public void run() { if (web != null) web.evaluateJavascript(js, null); } });
    }

    /** 页面能调的几样（window.Native）。只能读写 App 自己文件夹里的两个文件，只追加，不删不改。 */
    static class Bridge {
        final MainActivity a;
        final File dir;
        static final Object LOCK = new Object();
        Bridge(MainActivity a) { this.a = a; this.dir = a.getFilesDir(); }

        static File file(File dir, String name) {
            if (!"reviews.jsonl".equals(name) && !"flags.jsonl".equals(name)) return null;
            return new File(dir, name);
        }

        static String why(Exception e) { return e.getMessage() != null ? e.getMessage() : e.toString(); }

        @JavascriptInterface
        public String read(String name) {
            JSONObject o = new JSONObject();
            try {
                File f = file(dir, name);
                if (f == null) throw new IOException("不认识的文件名 " + name);
                String text = "";
                synchronized (LOCK) {
                    if (f.exists()) {
                        ByteArrayOutputStream b = new ByteArrayOutputStream();
                        FileInputStream in = new FileInputStream(f);
                        try { byte[] buf = new byte[65536]; int n; while ((n = in.read(buf)) > 0) b.write(buf, 0, n); } finally { in.close(); }
                        text = new String(b.toByteArray(), StandardCharsets.UTF_8);
                    }
                }
                o.put("ok", true);
                o.put("text", text);
            } catch (Exception e) {
                try { o.put("ok", false); o.put("error", why(e)); } catch (Exception x) { }
            }
            return o.toString();
        }

        /** 追加一段（一行或几行，每行带换行）。写完 fsync 才回空字符串；写不进回原因。
         *  文件原来不是以换行结尾（上次写到一半），先补一个换行，免得两条并成一行（和 server.py 一样）。 */
        @JavascriptInterface
        public String append(String name, String text) {
            try {
                File f = file(dir, name);
                if (f == null) return "不认识的文件名 " + name;
                if (text == null || text.isEmpty()) return "";
                synchronized (LOCK) {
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
                return "";
            } catch (Exception e) {
                Log.w(TAG, "append " + name + " " + e);
                return why(e);
            }
        }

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
        Local(AssetManager a) { assets = a; }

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
