package android.content;

import android.content.pm.ApplicationInfo;
import android.content.res.AssetManager;

import java.io.File;
import java.util.Map;

/** 只给 JVM 上的合成测试用（tests/android_identity_test.py），不进安装包：App 私有文件夹、安装包里的几个文件、可不可调试。 */
public class Context {
    private File files;
    private AssetManager assets;
    private ApplicationInfo info = new ApplicationInfo();

    protected Context() { }

    public Context(File files, Map<String, byte[]> assets, boolean debuggable) {
        this.files = files;
        this.assets = new AssetManager(assets);
        if (debuggable) info.flags |= ApplicationInfo.FLAG_DEBUGGABLE;
    }

    public void attachBaseContext(Context base) {
        this.files = base.files;
        this.assets = base.assets;
        this.info = base.info;
    }

    public Context getApplicationContext() { return this; }
    public File getFilesDir() { return files; }
    public AssetManager getAssets() { return assets; }
    public ApplicationInfo getApplicationInfo() { return info; }
}
