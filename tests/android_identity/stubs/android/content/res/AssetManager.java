package android.content.res;

import java.io.ByteArrayInputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

/** JVM 测试用的替身：安装包里的文件放在内存里，没有的和安卓一样抛 FileNotFoundException。 */
public final class AssetManager {
    public static final int ACCESS_STREAMING = 2;
    private final Map<String, byte[]> files;
    public AssetManager(Map<String, byte[]> files) { this.files = files == null ? new HashMap<String, byte[]>() : files; }
    public InputStream open(String name) throws IOException {
        byte[] b = files.get(name);
        if (b == null) throw new FileNotFoundException(name);
        return new ByteArrayInputStream(b);
    }
    public InputStream open(String name, int mode) throws IOException { return open(name); }
}
