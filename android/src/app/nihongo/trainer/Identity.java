package app.nihongo.trainer;

import java.util.Collection;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * 这台手机上的这份记录绑着谁（CYR-94，照电脑上 server.py 的 user_id_ok、bound_of、identity_refusal 再做一遍，规则一样，话照手机改）。
 * 同一份记录上不许悄悄换成另一个帐号同步：换了会把两个人的作答和标记混在一起。只认「项目地址 + 后端给的用户编号」，不认邮箱。
 * 纯 Java，不碰安卓和 org.json：Sync 把 files/sync.json 读出来的几样交进来（JSON 的 null 当作没有），测试可以直接调。
 */
final class Identity {
    static final String NONE = "none", KNOWN = "known", UNKNOWN = "unknown", CONFLICT = "conflict";

    private static final Pattern USER_ID = Pattern.compile("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}");

    /** 登录接口回的 user.id 是不是认得的样子（Supabase 给的是 uuid）：不是字符串、空白、带别的字的都不认。 */
    static boolean userIdOk(Object v) { return v instanceof String && USER_ID.matcher((String) v).matches(); }

    static final class Bound {
        final String state, url, user;
        Bound(String state, String url, String user) { this.state = state; this.url = url; this.user = user; }
        @Override public String toString() { return state + "|" + url + "|" + user; }
    }

    private static Bound bound(String state) { return new Bound(state, null, null); }

    private static boolean blank(Object v) { return v == null || "".equals(v); }

    /** Python 里的「真」：refresh 只会是字符串（Sync.readLocal 把别的拿掉了），这里照样宽一点。 */
    private static boolean truthy(Object v) {
        if (v == null || Boolean.FALSE.equals(v) || "".equals(v)) return false;
        if (v instanceof Number) return ((Number) v).doubleValue() != 0;
        if (v instanceof Map) return !((Map<?, ?>) v).isEmpty();
        if (v instanceof Collection) return !((Collection<?>) v).isEmpty();
        return true;
    }

    /**
     * 这份记录以前跟哪个帐号同步过。cfg 里认这几样：user、authUrl、refresh、relogin、email、cursor（对象交 Map，别的原样；JSON 的 null 不放进来）。
     *   none      没有任何绑定线索（全新安装、或者一直只在本机用）；
     *   known     认得出是谁：项目地址加 user.id；
     *   unknown   有登录过的痕迹（续期令牌、游标里有东西、relogin、authUrl、email），却没记下是哪个帐号；
     *   conflict  几处记的对不上，或者记的 user.id 格式不对。
     * 要在 cursor() 把游标归零之前看（归零会盖掉旧的线索）。
     */
    static Bound of(String url, Map<String, Object> cfg) {
        Object user = cfg.get("user"), authUrl = cfg.get("authUrl");
        if (authUrl != null && !(authUrl instanceof String)) return bound(CONFLICT);
        if (!blank(user) && !userIdOk(user)) return bound(CONFLICT);
        String u = blank(user) ? null : (String) user;
        Object cur = cfg.get("cursor");
        boolean hasCur = cur != null && !(cur instanceof Map && ((Map<?, ?>) cur).isEmpty());
        Object b = cur instanceof Map ? ((Map<?, ?>) cur).get("bound") : null;
        String bUrl = null, bUser = null;
        if (b instanceof String && ((String) b).indexOf('|') >= 0) {
            String s = (String) b;
            int i = s.indexOf('|');
            bUrl = s.substring(0, i);
            bUser = s.substring(i + 1);
            if (!bUser.isEmpty() && !userIdOk(bUser)) return bound(CONFLICT);
            if (bUser.isEmpty()) bUser = null;
        }
        String kUrl = null, kUser = null;
        if (u != null) {
            kUser = u;
            kUrl = !blank(authUrl) ? (String) authUrl : (bUser != null && bUser.equals(u) && !bUrl.isEmpty()) ? bUrl : url;
        }
        if (bUser != null) {
            if (kUser != null && !(kUser.equals(bUser) && eq(kUrl, bUrl))) return bound(CONFLICT);
            kUser = bUser;
            kUrl = bUrl;
        }
        if (kUser != null) return new Bound(KNOWN, kUrl, kUser);
        // 登录过的痕迹在、却没记下 user：归属不明，不当成全新的（比如续期令牌作废被清掉以后只剩 relogin 和 authUrl）。邮箱只当痕迹，不拿它认人
        if (truthy(cfg.get("refresh")) || hasCur || !blank(cfg.get("relogin")) || !blank(authUrl) || !blank(cfg.get("email"))) return bound(UNKNOWN);
        return bound(NONE);
    }

    static final String OTHER = "这台手机上的记录都还在，照常做题；这份记录只能和原来的帐号同步";

    /**
     * 登录、续期成功以后、改动任何东西（邮箱、令牌、user、游标、内存里的访问令牌）之前核对：回来的帐号能不能接着用这份记录。
     * 能用返回 null，不能用返回给人看的一句话。password：输邮箱口令登录（不是拿存着的续期令牌续）。
     * 回应里没有 user.id、是空白或格式不对：哪种情况都不收（全新的也不收）。
     */
    static String refusal(String url, Map<String, Object> cfg, Object newUser, boolean password) {
        if (!userIdOk(newUser)) return "后端没给出能认的帐号编号，确认不了登录的是谁，这次没有收下（App 里的同步记录没有改动）";
        Bound b = of(url, cfg);
        if (NONE.equals(b.state)) return null;   // 全新的、或者一直只在本机用：第一次登录的帐号就是它绑着的
        if (CONFLICT.equals(b.state)) return "App 里存的同步记录记的帐号前后对不上，确认不了它属于谁，这里先不同步、也不换帐号。" + OTHER;
        if (UNKNOWN.equals(b.state)) {
            if (!password) return null;   // 续的就是存着的那个令牌：同一个会话，补记是谁（run 在推之前先续这一次）
            return "这份记录以前同步过，但没记下是哪个帐号，确认不了是不是同一个人，这次登录没有收下。" + OTHER;
        }
        if (!eq(url, b.url)) return "这份记录绑着另一个同步项目上的帐号，安装包现在指着别的项目，不能换过去同步。" + OTHER;
        if (!newUser.equals(b.user)) {
            if (!password) return "续期回来的帐号和这份记录绑着的不是同一个，没有收下；请重新登录原来的帐号";
            return "这份记录已经和另一个帐号绑在一起，不能换成这个帐号同步：换了会把两个人的作答和标记混在一起（原来的登录设置没有改动）。" + OTHER;
        }
        return null;
    }

    static final String CONFLICT_STOP = "App 里存的同步记录记的帐号前后对不上，确认不了它属于谁，这里先不同步。" + OTHER;
    static final String UNKNOWN_STOP = "确认不了这份记录属于哪个帐号，这一轮没有推、也没有拉";

    private static boolean eq(String a, String b) { return a == null ? b == null : a.equals(b); }
}
