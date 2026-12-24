package org.json;

import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * JVM 测试用的替身，只做 Sync.java、Content.java 用到的那几样，取值的规矩照安卓的 org.json：
 * optString 没有这一项回空字符串（给了 fallback 回 fallback），有就 String.valueOf（JSON 的 null 是 "null"）；put 值为 null 是删掉这一项；
 * 读数字：放得进 int 的是 Integer，再大是 Long，带小数点或指数的是 Double。不进安装包。
 */
public class JSONObject {
    public static final Object NULL = new Object() {
        @Override public boolean equals(Object o) { return o == this || o == null; }
        @Override public int hashCode() { return 0; }
        @Override public String toString() { return "null"; }
    };

    final LinkedHashMap<String, Object> map = new LinkedHashMap<>();

    public JSONObject() { }

    public JSONObject(String text) throws JSONException {
        P p = new P(text);
        Object v = p.value();
        p.ws();
        if (p.i != text.length() || !(v instanceof JSONObject)) throw new JSONException("不是一个 JSON 对象");
        map.putAll(((JSONObject) v).map);
    }

    public Object opt(String k) { return k == null ? null : map.get(k); }
    public boolean has(String k) { return map.containsKey(k); }
    public boolean isNull(String k) { Object v = opt(k); return v == null || v == NULL; }
    public int length() { return map.size(); }
    public Iterator<String> keys() { return new ArrayList<>(map.keySet()).iterator(); }
    public Object remove(String k) { return map.remove(k); }

    public String optString(String k) { return optString(k, ""); }
    public String optString(String k, String fallback) {
        Object v = opt(k);
        if (v instanceof String) return (String) v;
        return v != null ? String.valueOf(v) : fallback;
    }

    public JSONObject optJSONObject(String k) { Object v = opt(k); return v instanceof JSONObject ? (JSONObject) v : null; }

    public long optLong(String k) { return optLong(k, 0L); }
    public long optLong(String k, long fallback) {
        Object v = opt(k);
        if (v instanceof Number) return ((Number) v).longValue();
        if (v instanceof String) { try { return (long) Double.parseDouble((String) v); } catch (NumberFormatException e) { } }
        return fallback;
    }

    public int optInt(String k) { return optInt(k, 0); }
    public int optInt(String k, int fallback) {
        Object v = opt(k);
        if (v instanceof Number) return ((Number) v).intValue();
        if (v instanceof String) { try { return (int) Double.parseDouble((String) v); } catch (NumberFormatException e) { } }
        return fallback;
    }

    public Object get(String k) throws JSONException {
        Object v = opt(k);
        if (v == null) throw new JSONException("没有 " + k);
        return v;
    }
    public long getLong(String k) throws JSONException {
        Object v = get(k);
        if (v instanceof Number) return ((Number) v).longValue();
        if (v instanceof String) { try { return (long) Double.parseDouble((String) v); } catch (NumberFormatException e) { } }
        throw new JSONException(k + " 不是数");
    }
    public String getString(String k) throws JSONException {
        Object v = get(k);
        return v instanceof String ? (String) v : String.valueOf(v);
    }
    public JSONObject getJSONObject(String k) throws JSONException {
        Object v = get(k);
        if (v instanceof JSONObject) return (JSONObject) v;
        throw new JSONException(k + " 不是对象");
    }

    public JSONObject put(String k, Object v) throws JSONException {
        if (k == null) throw new JSONException("名字是 null");
        if (v == null) { map.remove(k); return this; }
        if (v instanceof Double && (((Double) v).isNaN() || ((Double) v).isInfinite())) throw new JSONException("不是有限的数");
        map.put(k, v);
        return this;
    }
    public JSONObject put(String k, long v) throws JSONException { return put(k, (Object) v); }
    public JSONObject put(String k, int v) throws JSONException { return put(k, (Object) v); }
    public JSONObject put(String k, boolean v) throws JSONException { return put(k, (Object) v); }
    public JSONObject put(String k, double v) throws JSONException { return put(k, (Object) v); }

    @Override public String toString() { StringBuilder b = new StringBuilder(); write(b, this, -1, 0); return b.toString(); }
    public String toString(int indent) throws JSONException { StringBuilder b = new StringBuilder(); write(b, this, indent, 0); return b.toString(); }

    static void write(StringBuilder b, Object v, int indent, int level) {
        if (v == null || v == NULL) b.append("null");
        else if (v instanceof String) quote(b, (String) v);
        else if (v instanceof Boolean || v instanceof Integer || v instanceof Long) b.append(v);
        else if (v instanceof Number) {
            double d = ((Number) v).doubleValue();
            if (d == (long) d) b.append((long) d); else b.append(d);
        } else if (v instanceof JSONObject) {
            Map<String, Object> m = ((JSONObject) v).map;
            b.append('{');
            boolean first = true;
            for (Map.Entry<String, Object> e : m.entrySet()) {
                if (!first) b.append(',');
                first = false;
                nl(b, indent, level + 1);
                quote(b, e.getKey());
                b.append(indent >= 0 ? ": " : ":");
                write(b, e.getValue(), indent, level + 1);
            }
            if (!m.isEmpty()) nl(b, indent, level);
            b.append('}');
        } else if (v instanceof JSONArray) {
            List<Object> a = ((JSONArray) v).list;
            b.append('[');
            for (int i = 0; i < a.size(); i++) {
                if (i > 0) b.append(',');
                nl(b, indent, level + 1);
                write(b, a.get(i), indent, level + 1);
            }
            if (!a.isEmpty()) nl(b, indent, level);
            b.append(']');
        } else quote(b, String.valueOf(v));
    }

    private static void nl(StringBuilder b, int indent, int level) {
        if (indent < 0) return;
        b.append('\n');
        for (int i = 0; i < indent * level; i++) b.append(' ');
    }

    static void quote(StringBuilder b, String s) {
        b.append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"': b.append("\\\""); break;
                case '\\': b.append("\\\\"); break;
                case '\n': b.append("\\n"); break;
                case '\r': b.append("\\r"); break;
                case '\t': b.append("\\t"); break;
                case '\b': b.append("\\b"); break;
                case '\f': b.append("\\f"); break;
                default: if (c < 0x20) b.append(String.format("\\u%04x", (int) c)); else b.append(c);
            }
        }
        b.append('"');
    }

    /** 严格的小解析器：测试里的 sync.json 都是这里或 Python 的 json.dumps 写的。 */
    static final class P {
        final String s;
        int i;
        P(String s) { this.s = s; }

        void ws() { while (i < s.length() && Character.isWhitespace(s.charAt(i))) i++; }

        Object value() throws JSONException {
            ws();
            if (i >= s.length()) throw new JSONException("没写完");
            char c = s.charAt(i);
            if (c == '{') {
                i++;
                JSONObject o = new JSONObject();
                ws();
                if (i < s.length() && s.charAt(i) == '}') { i++; return o; }
                while (true) {
                    ws();
                    Object k = value();
                    if (!(k instanceof String)) throw new JSONException("名字不是字符串");
                    ws();
                    if (i >= s.length() || s.charAt(i) != ':') throw new JSONException("缺冒号");
                    i++;
                    o.map.put((String) k, value());
                    ws();
                    if (i < s.length() && s.charAt(i) == ',') { i++; continue; }
                    if (i < s.length() && s.charAt(i) == '}') { i++; return o; }
                    throw new JSONException("对象没写完");
                }
            }
            if (c == '[') {
                i++;
                JSONArray a = new JSONArray();
                ws();
                if (i < s.length() && s.charAt(i) == ']') { i++; return a; }
                while (true) {
                    a.list.add(value());
                    ws();
                    if (i < s.length() && s.charAt(i) == ',') { i++; continue; }
                    if (i < s.length() && s.charAt(i) == ']') { i++; return a; }
                    throw new JSONException("数组没写完");
                }
            }
            if (c == '"') {
                i++;
                StringBuilder b = new StringBuilder();
                while (true) {
                    if (i >= s.length()) throw new JSONException("字符串没写完");
                    char d = s.charAt(i++);
                    if (d == '"') return b.toString();
                    if (d != '\\') { b.append(d); continue; }
                    char e = s.charAt(i++);
                    switch (e) {
                        case 'n': b.append('\n'); break;
                        case 'r': b.append('\r'); break;
                        case 't': b.append('\t'); break;
                        case 'b': b.append('\b'); break;
                        case 'f': b.append('\f'); break;
                        case 'u': b.append((char) Integer.parseInt(s.substring(i, i + 4), 16)); i += 4; break;
                        default: b.append(e);
                    }
                }
            }
            if (s.startsWith("true", i)) { i += 4; return Boolean.TRUE; }
            if (s.startsWith("false", i)) { i += 5; return Boolean.FALSE; }
            if (s.startsWith("null", i)) { i += 4; return NULL; }
            int st = i;
            while (i < s.length() && "+-0123456789.eE".indexOf(s.charAt(i)) >= 0) i++;
            String n = s.substring(st, i);
            if (n.isEmpty()) throw new JSONException("看不懂的字");
            try {
                if (n.indexOf('.') < 0 && n.indexOf('e') < 0 && n.indexOf('E') < 0) {
                    long l = Long.parseLong(n);
                    if (l >= Integer.MIN_VALUE && l <= Integer.MAX_VALUE) return (int) l;
                    return l;
                }
                return Double.parseDouble(n);
            } catch (NumberFormatException e) {
                try { return Double.parseDouble(n); } catch (NumberFormatException x) { throw new JSONException("数写错了"); }
            }
        }
    }
}
