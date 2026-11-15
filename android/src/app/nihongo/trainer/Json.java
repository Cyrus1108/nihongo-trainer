package app.nihongo.trainer;

import java.math.BigInteger;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 同步用的 JSON：照 Python 的 json.loads（严格模式）读，照 json.dumps(…, ensure_ascii=False) 写。
 * 不用安卓自带的 org.json 读记录：它很宽松（没加引号的字也当字符串、认 NaN），整数和小数也分不清，
 * 而电脑上的 server.py 靠 Python 的类型来校验（3.0 是小数、不算次数）。记录在两头必须一模一样地收、一模一样地写。
 * 读出来：对象是 LinkedHashMap、数组是 ArrayList、字符串 String、整数 Long（放不下的 BigInteger）、小数 Double、true/false 是 Boolean、null 是 NULL。
 */
final class Json {
    static final Object NULL = new Object() { @Override public String toString() { return "null"; } };

    static final class Bad extends Exception {
        Bad(String m) { super(m); }
    }

    private final String s;
    private final int maxDepth;
    private int i;

    private Json(String s, int maxDepth) { this.s = s; this.maxDepth = maxDepth; }

    /** 整段必须正好是一个 JSON 值，前后只许有空格、制表符、换行、回车（和 json.loads 一样）。 */
    static Object parse(String text, int maxDepth) throws Bad {
        Json p = new Json(text, maxDepth);
        p.ws();
        Object v = p.value(0);
        p.ws();
        if (p.i != text.length()) throw new Bad("后面多了东西");
        return v;
    }

    private void ws() {
        while (i < s.length()) {
            char c = s.charAt(i);
            if (c == ' ' || c == '\t' || c == '\n' || c == '\r') i++; else break;
        }
    }

    private Object value(int depth) throws Bad {
        if (i >= s.length()) throw new Bad("没写完");
        char c = s.charAt(i);
        if (c == '{') return object(depth + 1);
        if (c == '[') return array(depth + 1);
        if (c == '"') return string();
        if (c == '-' || (c >= '0' && c <= '9')) return number();
        if (s.startsWith("true", i)) { i += 4; return Boolean.TRUE; }
        if (s.startsWith("false", i)) { i += 5; return Boolean.FALSE; }
        if (s.startsWith("null", i)) { i += 4; return NULL; }
        throw new Bad("看不懂的字（第 " + i + " 个字）");   // NaN、Infinity 也到这里：server.py 不收
    }

    private Map<String, Object> object(int depth) throws Bad {
        if (depth > maxDepth) throw new Bad("嵌套太深");
        i++;
        Map<String, Object> m = new LinkedHashMap<>();
        ws();
        if (i < s.length() && s.charAt(i) == '}') { i++; return m; }
        while (true) {
            ws();
            if (i >= s.length() || s.charAt(i) != '"') throw new Bad("对象的键要带引号");
            String k = string();
            ws();
            if (i >= s.length() || s.charAt(i) != ':') throw new Bad("少了冒号");
            i++;
            ws();
            m.put(k, value(depth));   // 同一个键出现两次，和 Python 一样留后一个
            ws();
            if (i >= s.length()) throw new Bad("没写完");
            char c = s.charAt(i++);
            if (c == '}') return m;
            if (c != ',') throw new Bad("少了逗号");
        }
    }

    private List<Object> array(int depth) throws Bad {
        if (depth > maxDepth) throw new Bad("嵌套太深");
        i++;
        List<Object> a = new ArrayList<>();
        ws();
        if (i < s.length() && s.charAt(i) == ']') { i++; return a; }
        while (true) {
            ws();
            a.add(value(depth));
            ws();
            if (i >= s.length()) throw new Bad("没写完");
            char c = s.charAt(i++);
            if (c == ']') return a;
            if (c != ',') throw new Bad("少了逗号");
        }
    }

    private String string() throws Bad {
        i++;
        StringBuilder b = new StringBuilder();
        while (true) {
            if (i >= s.length()) throw new Bad("字符串没收尾");
            char c = s.charAt(i++);
            if (c == '"') return b.toString();
            if (c < 0x20) throw new Bad("字符串里有控制字符");   // json.loads 默认 strict
            if (c != '\\') { b.append(c); continue; }
            if (i >= s.length()) throw new Bad("字符串没收尾");
            char e = s.charAt(i++);
            switch (e) {
                case '"': b.append('"'); break;
                case '\\': b.append('\\'); break;
                case '/': b.append('/'); break;
                case 'b': b.append('\b'); break;
                case 'f': b.append('\f'); break;
                case 'n': b.append('\n'); break;
                case 'r': b.append('\r'); break;
                case 't': b.append('\t'); break;
                case 'u':
                    if (i + 4 > s.length()) throw new Bad("\\u 后面不够四位");
                    int v = 0;
                    for (int k = 0; k < 4; k++) {
                        char h = s.charAt(i + k);   // 只认 ASCII 的十六进制（Character.digit 会收全角数字）
                        int d = h >= '0' && h <= '9' ? h - '0' : h >= 'a' && h <= 'f' ? h - 'a' + 10 : h >= 'A' && h <= 'F' ? h - 'A' + 10 : -1;
                        if (d < 0) throw new Bad("\\u 后面不是十六进制");
                        v = v * 16 + d;
                    }
                    i += 4;
                    b.append((char) v);   // 成对的代理字符两个各自放进去，结果和 Python 合成一个字一样；落单的留着，校验时拒收
                    break;
                default: throw new Bad("看不懂的转义");
            }
        }
    }

    private Object number() throws Bad {
        int st = i;
        if (s.charAt(i) == '-') i++;
        if (i >= s.length()) throw new Bad("数没写完");
        if (s.charAt(i) == '0') i++;
        else if (s.charAt(i) >= '1' && s.charAt(i) <= '9') { while (i < s.length() && isDigit(s.charAt(i))) i++; }
        else throw new Bad("数没写完");
        boolean frac = false;
        if (i < s.length() && s.charAt(i) == '.') {
            int j = i + 1;
            if (j < s.length() && isDigit(s.charAt(j))) { frac = true; i = j; while (i < s.length() && isDigit(s.charAt(i))) i++; }
        }
        if (i < s.length() && (s.charAt(i) == 'e' || s.charAt(i) == 'E')) {
            int j = i + 1;
            if (j < s.length() && (s.charAt(j) == '+' || s.charAt(j) == '-')) j++;
            if (j < s.length() && isDigit(s.charAt(j))) { frac = true; i = j; while (i < s.length() && isDigit(s.charAt(i))) i++; }
        }
        String t = s.substring(st, i);
        if (frac) return Double.valueOf(t);   // 1e400 是 Infinity，-1e-400 是 -0.0，和 Python 的 float 一样
        // Python 3.11 起整数超过 4300 位 json.loads 就报错（int 的 max_str_digits），整段都不收；这里一样
        if (t.length() - (t.charAt(0) == '-' ? 1 : 0) > 4300) throw new Bad("整数超过 4300 位");
        BigInteger b = new BigInteger(t);
        return b.bitLength() < 64 ? (Object) b.longValue() : b;
    }

    private static boolean isDigit(char c) { return c >= '0' && c <= '9'; }

    /* ---------- 写：和 Python 的 json.dumps(o, ensure_ascii=False) 一字不差 ---------- */
    static String dumps(Object o) {
        StringBuilder b = new StringBuilder();
        dump(b, o);
        return b.toString();
    }

    @SuppressWarnings("unchecked")
    private static void dump(StringBuilder b, Object o) {
        if (o == null || o == NULL) b.append("null");
        else if (o instanceof Boolean) b.append(((Boolean) o) ? "true" : "false");
        else if (o instanceof Long || o instanceof Integer || o instanceof BigInteger) b.append(o.toString());
        else if (o instanceof String) str(b, (String) o);
        else if (o instanceof Map) {
            b.append('{');
            Iterator<Map.Entry<String, Object>> it = ((Map<String, Object>) o).entrySet().iterator();
            boolean first = true;
            while (it.hasNext()) {
                Map.Entry<String, Object> e = it.next();
                if (!first) b.append(", ");
                first = false;
                str(b, e.getKey());
                b.append(": ");
                dump(b, e.getValue());
            }
            b.append('}');
        } else if (o instanceof List) {
            b.append('[');
            boolean first = true;
            for (Object x : (List<Object>) o) { if (!first) b.append(", "); first = false; dump(b, x); }
            b.append(']');
        } else throw new IllegalArgumentException("写不了 " + o.getClass().getSimpleName());   // 小数不写：记录里收下的都是整数
    }

    // Python 的 ESCAPE：\ " 和 0x00 到 0x1f。\b \f \n \r \t 用短写法，别的写成反斜杠 u 加四位小写十六进制；别的字原样
    private static void str(StringBuilder b, String v) {
        b.append('"');
        for (int k = 0; k < v.length(); k++) {
            char c = v.charAt(k);
            switch (c) {
                case '"': b.append("\\\""); break;
                case '\\': b.append("\\\\"); break;
                case '\n': b.append("\\n"); break;
                case '\r': b.append("\\r"); break;
                case '\t': b.append("\\t"); break;
                case '\b': b.append("\\b"); break;
                case '\f': b.append("\\f"); break;
                default:
                    if (c < 0x20) b.append(String.format("\\u%04x", (int) c));
                    else b.append(c);
            }
        }
        b.append('"');
    }
}
