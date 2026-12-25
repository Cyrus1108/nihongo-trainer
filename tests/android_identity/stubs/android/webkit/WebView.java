package android.webkit;

import android.content.Context;
import android.view.View;

public class WebView extends View {
    private final WebSettings settings = new WebSettings();
    public WebView(Context c) { }
    public static void setWebContentsDebuggingEnabled(boolean enabled) { }
    public WebSettings getSettings() { return settings; }
    public void addJavascriptInterface(Object obj, String name) { }
    public void setWebViewClient(WebViewClient c) { }
    public void setWebChromeClient(WebChromeClient c) { }
    public void loadUrl(String url) { }
    public void evaluateJavascript(String script, ValueCallback<String> cb) { }
    public void onPause() { }
    public void onResume() { }
    public void destroy() { }
}
