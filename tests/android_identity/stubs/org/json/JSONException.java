package org.json;

/** JVM 测试用的替身（安卓的 org.json 在 android.jar 里只是空壳）。 */
public class JSONException extends Exception {
    public JSONException(String s) { super(s); }
}
