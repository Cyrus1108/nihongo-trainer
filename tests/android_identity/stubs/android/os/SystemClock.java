package android.os;

/** JVM 测试用的替身：开机以来的毫秒用单调时钟代替。 */
public final class SystemClock {
    private SystemClock() { }
    public static long elapsedRealtime() { return System.nanoTime() / 1000000L; }
}
