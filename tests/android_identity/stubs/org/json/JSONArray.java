package org.json;

import java.util.ArrayList;
import java.util.List;

/** JVM 测试用的替身，只做 Sync.checkContent 用到的几样。不进安装包。 */
public class JSONArray {
    final List<Object> list = new ArrayList<>();

    public JSONArray() { }

    public JSONArray(String text) throws JSONException {
        JSONObject.P p = new JSONObject.P(text);
        Object v = p.value();
        p.ws();
        if (p.i != text.length() || !(v instanceof JSONArray)) throw new JSONException("不是一个 JSON 数组");
        list.addAll(((JSONArray) v).list);
    }

    public int length() { return list.size(); }
    public Object opt(int i) { return i >= 0 && i < list.size() ? list.get(i) : null; }
    public JSONObject getJSONObject(int i) throws JSONException {
        Object v = opt(i);
        if (v instanceof JSONObject) return (JSONObject) v;
        throw new JSONException("第 " + i + " 个不是对象");
    }
    public JSONArray put(Object v) { list.add(v); return this; }

    @Override public String toString() { StringBuilder b = new StringBuilder(); JSONObject.write(b, this, -1, 0); return b.toString(); }
}
