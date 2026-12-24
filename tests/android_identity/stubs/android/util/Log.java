package android.util;

/** JVM 测试用的替身：写到标准错误，测试拿来查有没有漏出口令和令牌。 */
public final class Log {
    private Log() { }
    public static int i(String tag, String msg) { System.err.println("I/" + tag + ": " + msg); return 0; }
    public static int w(String tag, String msg) { System.err.println("W/" + tag + ": " + msg); return 0; }
    public static int e(String tag, String msg) { System.err.println("E/" + tag + ": " + msg); return 0; }
}
