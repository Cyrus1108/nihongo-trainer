package android.net;

import java.net.URI;

public class Uri {
    private final String scheme, host, path;
    private Uri(String scheme, String host, String path) {
        this.scheme = scheme;
        this.host = host;
        this.path = path;
    }
    public static Uri parse(String s) {
        URI u = URI.create(s);
        return new Uri(u.getScheme(), u.getHost(), u.getPath());
    }
    public String getScheme() { return scheme; }
    public String getHost() { return host; }
    public String getPath() { return path; }
    @Override public String toString() { return scheme + "://" + host + (path == null ? "" : path); }
}
