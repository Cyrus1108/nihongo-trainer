package android.app;

import android.content.Context;
import android.os.Bundle;
import android.view.View;
import android.view.Window;

/** JVM 测试用的替身：支持直接实例化和调用真实 MainActivity / MainActivity.Bridge / onResume。 */
public class Activity extends Context {
    private final Window window = new Window();

    protected void onCreate(Bundle saved) { }
    protected void onPause() { }
    protected void onResume() { }
    protected void onDestroy() { }
    public void onBackPressed() { }
    public void finish() { }
    public Window getWindow() { return window; }
    public void setContentView(View v) { }
    public void runOnUiThread(Runnable r) { if (r != null) r.run(); }
}
