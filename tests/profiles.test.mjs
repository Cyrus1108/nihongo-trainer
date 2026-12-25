// 学习者档案前端（CYR-96）：提取 app/app.js 里的 PROFILE-CORE 与 POMO-CORE 纯逻辑做单元测试，
// 并静态核对 index.html、style.css、app.js 的契约与旧服务/手机接线兼容性。
// 真实浏览器走查见 tools/profiles_walk.mjs。
// 用法：node --test tests/profiles.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const APP = readFileSync(new URL('../app/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const HTML = readFileSync(new URL('../app/index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const CSS = readFileSync(new URL('../app/style.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const p0 = APP.indexOf('/* PROFILE-CORE BEGIN'), p1 = APP.indexOf('/* PROFILE-CORE END */');
const ProfileCore = new Function(`${APP.slice(p0, p1)}\nreturn ProfileCore;`)();

const m0 = APP.indexOf('/* POMO-CORE BEGIN'), m1 = APP.indexOf('/* POMO-CORE END */');
const PomoCore = new Function(`${APP.slice(m0, m1)}\nreturn PomoCore;`)();

const makeStore = (init = {}) => {
  const map = new Map(Object.entries(init));
  return {
    map,
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: k => { map.delete(k); },
  };
};

test('PROFILE-CORE 是自足纯逻辑：不碰 document、window、localStorage、Date.now', () => {
  assert.ok(p0 > 0 && p1 > p0, '找不到 PROFILE-CORE 标记');
  assert.equal(APP.split('/* PROFILE-CORE BEGIN').length, 2);
  const src = APP.slice(p0, p1);
  for (const w of ['document', 'window', 'localStorage', 'sessionStorage', 'Date.now', '$(']) {
    assert.ok(!src.includes(w), `纯逻辑里出现了 ${w}`);
  }
});

test('键名隔离：有档案编号时加 p.<id>. 前缀，无档案编号（旧服务/手机）保持原键名', () => {
  assert.equal(ProfileCore.keyFor('0123456789abcdef', 'dayMin'), 'p.0123456789abcdef.dayMin');
  assert.equal(ProfileCore.keyFor('0123456789abcdef', 'pomoTimer'), 'p.0123456789abcdef.pomoTimer');
  assert.equal(ProfileCore.keyFor('', 'dayMin'), 'dayMin');
  assert.equal(ProfileCore.keyFor(null, 'customSel'), 'customSel');
  assert.equal(ProfileCore.stashKey('abcd'), 'p.abcd.stash');
  assert.equal(ProfileCore.stashKey(''), '');
});

test('档案名校验与服务端 profile_name_ok 一致（1~40 码位、无首尾空格、无控制字符）', () => {
  assert.equal(ProfileCore.validateName('学习者 A').ok, true);
  assert.equal(ProfileCore.validateName('あ'.repeat(40)).ok, true);
  assert.equal(ProfileCore.validateName('😀'.repeat(40)).ok, true, '按码位而非 UTF-16 长度计数');
  for (const bad of ['', ' 前空格', '后空格 ', 'a'.repeat(41), '带\t制表', '带\n换行', '带\x7f删除', null, 123]) {
    assert.equal(ProfileCore.validateName(bad).ok, false, JSON.stringify(bad));
  }
});

test('旧单人设置迁移：仅 legacy 档案首次打开复制旧键，不删原键，不覆写新键，新档案不继承旧键', () => {
  const ls = makeStore({
    customSel: '{"scope":"all","skill":"grammar","len":"20"}',
    dayMin: '{"d":"2026-12-13","m":30}',
    pomoSettings: '{"work":45,"short":10,"long":20,"immersive":true}',
    theme: 'kaifu',
  });
  const ss = makeStore({extra: '{"d":"2026-12-13","n":60}', drill: '{"d":"2026-12-13","n":2}'});

  // 非 legacy 新档案：不复制旧单人设置
  const rNew = ProfileCore.migrateLegacy('bbbbbbbbbbbbbbbb', false, ls, ss);
  assert.equal(rNew.skipped, true);
  assert.equal(ls.getItem('p.bbbbbbbbbbbbbbbb.dayMin'), null);
  assert.equal(ls.getItem('p.bbbbbbbbbbbbbbbb.pomoSettings'), null);

  // legacy 档案首次打开：复制旧键，原键保留不动
  const rLeg = ProfileCore.migrateLegacy('aaaaaaaaaaaaaaaa', true, ls, ss);
  assert.equal(rLeg.skipped, false);
  assert.equal(ls.getItem('p.aaaaaaaaaaaaaaaa.customSel'), ls.getItem('customSel'));
  assert.equal(ls.getItem('p.aaaaaaaaaaaaaaaa.dayMin'), ls.getItem('dayMin'));
  assert.equal(ls.getItem('p.aaaaaaaaaaaaaaaa.pomoSettings'), ls.getItem('pomoSettings'));
  assert.equal(ss.getItem('p.aaaaaaaaaaaaaaaa.extra'), ss.getItem('extra'));
  assert.equal(ss.getItem('p.aaaaaaaaaaaaaaaa.drill'), ss.getItem('drill'));
  assert.equal(ls.getItem('dayMin'), '{"d":"2026-12-13","m":30}', '原旧键必须保留以兼容回滚');
  assert.equal(ls.getItem('p.aaaaaaaaaaaaaaaa.theme'), null, 'theme 保留设备级，不迁入档案');

  // 第二次打开：已迁移标记存在，不再覆盖
  ls.setItem('p.aaaaaaaaaaaaaaaa.dayMin', '{"d":"2026-12-13","m":15}');
  const rAgain = ProfileCore.migrateLegacy('aaaaaaaaaaaaaaaa', true, ls, ss);
  assert.equal(rAgain.skipped, true);
  assert.equal(ls.getItem('p.aaaaaaaaaaaaaaaa.dayMin'), '{"d":"2026-12-13","m":15}');
});

test('暂存作答 stash：校验、按 t|item 去重并按已存键清理', () => {
  const r1 = {t: 1765600001000, d: '2026-12-13', item: 'v-01', ok: true, ans: 'a', ms: 1000};
  const r2 = {t: 1765600002000, d: '2026-12-13', item: 'v-02', ok: false, ans: 'b', ms: 2000};
  const merged = ProfileCore.mergeStash([r1, {bad: 1}, null], [r1, r2]);
  assert.deepEqual(merged, [r1, r2]);
  const left = ProfileCore.dropStashed(merged, [ProfileCore.recKey(r1)]);
  assert.deepEqual(left, [r2]);
});

test('番茄钟 closedAt 结算：切走期间未暂停的专注按 closedAt 暂停，不算入他人使用时间', () => {
  const MIN = 60000;
  const S = {work: 25, short: 5, long: 15, immersive: false};
  const T0 = Date.UTC(2026, 11, 13, 2, 0, 0);
  const running = PomoCore.start(PomoCore.idle(), S, T0, 'r1').t;

  // 10 分钟后关闭档案（closedAt < endAt），一小时后重新打开：停在 closedAt，剩 15 分钟，记 10 分钟专注
  const closedAt = T0 + 10 * MIN;
  const settled = ProfileCore.settleClosedPomo(running, T0, closedAt, S, PomoCore);
  assert.ok(settled);
  assert.equal(settled.t.phase, 'work');
  assert.equal(settled.t.paused, true);
  assert.equal(settled.t.left, 15 * MIN);
  assert.deepEqual(settled.credit, [[T0, closedAt, `s:r1:${T0}`]]);

  // 若重启后恢复专注（savedAt > closedAt），刷新页面不再被旧 closedAt 暂停
  const resumed = PomoCore.resume(settled.t, T0 + 60 * MIN).t;
  assert.equal(ProfileCore.settleClosedPomo(resumed, T0 + 60 * MIN, closedAt, S, PomoCore), null);

  // 若在 closedAt 前就已经满 25 分钟：停在 pending（完成 1 轮，计 25 分钟，不在后台自动开始休息）
  const closedLate = T0 + 30 * MIN;
  const doneBeforeClose = ProfileCore.settleClosedPomo(running, T0, closedLate, S, PomoCore);
  assert.ok(doneBeforeClose);
  assert.equal(doneBeforeClose.t.phase, 'pending');
  assert.equal(doneBeforeClose.round.id, 'r1');
  assert.deepEqual(doneBeforeClose.credit, [[T0, T0 + 25 * MIN, `s:r1:${T0}`]]);

  // 已经手动暂停的计时器无需再次结算
  const paused = PomoCore.pause(running, T0 + 5 * MIN).t;
  assert.equal(ProfileCore.settleClosedPomo(paused, T0 + 5 * MIN, closedAt, S, PomoCore), null);
});

test('访客登录选择、失效判断与跨标签页 activeOpen 校验', () => {
  assert.equal(ProfileCore.needsGuestChoice({kind: 'none'}, 0, 0), false);
  assert.equal(ProfileCore.needsGuestChoice({kind: 'none'}, 1, 0), true);
  assert.equal(ProfileCore.needsGuestChoice({kind: 'none'}, 0, 1), true);
  assert.equal(ProfileCore.needsGuestChoice({kind: 'known'}, 5, 2), false);
  assert.equal(ProfileCore.needsGuestChoice({kind: 'unknown'}, 5, 2), false);

  assert.equal(ProfileCore.isInvalidation(409, {kind: 'profile'}), true);
  assert.equal(ProfileCore.isInvalidation(409, {kind: 'recovery'}), true);
  assert.equal(ProfileCore.isInvalidation(503, {kind: 'recovery'}), true);
  assert.equal(ProfileCore.isInvalidation(409, {kind: 'choice', need: 'choice'}), false);
  assert.equal(ProfileCore.isInvalidation(200, {kind: 'identity'}), false);

  assert.equal(ProfileCore.activeOpenMatches('a.111', 'a.111'), true);
  assert.equal(ProfileCore.activeOpenMatches('a.111', 'b.222'), false);
  assert.equal(ProfileCore.activeOpenMatches('a.111', 'closed:123'), false);
  assert.equal(ProfileCore.activeOpenMatches('a.111', null), true);
  assert.equal(ProfileCore.activeOpenMatches('', 'b.222'), true);
});

test('HTML/CSS/JS 静态契约：不破坏手机打包脚本、不写死颜色、默认保留访客新建、不声称锁定保密', () => {
  // index.html 内联脚本仍只有 1 段（打包后共 4 段）
  const inlineScripts = HTML.match(/<script(?![^>]*\bsrc=)[^>]*>/g) || [];
  assert.equal(inlineScripts.length, 1, 'index.html 内联脚本数不可增加');
  assert.ok(!/<\/script/i.test(APP), 'app.js 中不能出现 </script');

  // 访客选择默认勾选 new，不默认 adopt
  const newRadio = HTML.match(/<input[^>]*id="syncChoiceNew"[^>]*>/)?.[0] || '';
  const adoptRadio = HTML.match(/<input[^>]*id="syncChoiceAdopt"[^>]*>/)?.[0] || '';
  assert.ok(newRadio.includes('checked'), '访客登录默认应选中 new（保留访客并新建）');
  assert.ok(!adoptRadio.includes('checked'), '访客登录不得默认选中 adopt');

  // 不声称提供锁定或保密，明确说明边界
  assert.ok(HTML.includes('不提供锁定或保密'));
  assert.ok(APP.includes('退出同步只断开云端同步'));

  // 新增档案样式不写死十六进制或 rgb/hsl 颜色
  const profCssStart = CSS.indexOf('/* ---------- 学习者档案（CYR-96');
  assert.ok(profCssStart > 0);
  const profCss = CSS.slice(profCssStart);
  assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(profCss), 'CYR-96 新增 CSS 不得写死十六进制颜色');
  assert.ok(!/\b(?:rgb|rgba|hsl|hsla)\s*\(/.test(profCss), 'CYR-96 新增 CSS 不得写死 rgb/hsl 颜色');

  // 核对 android/make_web.mjs 和 tools/build_phone.mjs 依赖的 7 处精确文案仍各只出现 1 次
  const exactStrings = [
    "halt('连不上本地服务', '请双击「启动.bat」重新打开。')",
    "halt('读不到进度', `服务说：${stateErr}。关掉黑色窗口，再双击「启动.bat」。`)",
    "cause = `服务回了 ${r.status}${why ? `：${why}` : ''}。`;",
    '条作答还没存进文件。本地服务可能已经关了，请重新双击「启动.bat」，再点重试。',
    "showAlert('这题的标记没记上。本地服务可能已经关了，请重新双击「启动.bat」再标一次。', false)",
    "parts.push(`有 ${rejected.length} 条作答被服务拒收，没有存进文件${whys.length ? `（服务说：${whys.join('；')}）` : ''}。`);",
    "notes.push('这个浏览器没有日语语音，没录配音的听力题今天不出。换 Chrome 或 Edge 打开通常会有。')",
  ];
  for (const s of exactStrings) {
    assert.equal(APP.split(s).length, 2, `精确文案必须存在且只出现一次：${s}`);
  }
});

test('mergeStash 不静默截断超过 2000 条，recKey 对时间戳取整去重', () => {
  const recs = Array.from({length: 2005}, (_, i) => ({
    t: 1765600000000 + i * 1000, d: '2026-12-13', item: `v-${i}`, ok: true, ans: 'a', ms: 500,
  }));
  const merged = ProfileCore.mergeStash([], recs);
  assert.equal(merged.length, 2005, '不得无提示截断为 2000 条');
  assert.equal(merged[0].item, 'v-0');
  assert.equal(merged[2004].item, 'v-2004');

  const rInt = {t: 1765600001000, d: '2026-12-13', item: 'v-01', ok: true, ans: 'a', ms: 500};
  const rDec = {t: 1765600001000.8, d: '2026-12-13', item: 'v-01', ok: true, ans: 'a', ms: 500};
  assert.equal(ProfileCore.recKey(rInt), ProfileCore.recKey(rDec));
  assert.equal(ProfileCore.mergeStash([rInt], [rDec]).length, 1);
});

test('saveStash / inspectStash / pruneStash：配额满、不可用、读异常、写坏、部分异常、满上限、校验失败均不丢旧暂存且不误报成功', () => {
  const pid = 'aaaaaaaaaaaaaaaa';
  const sk = ProfileCore.stashKey(pid);
  const r1 = {t: 1765600001000, d: '2026-12-13', item: 'v-01', ok: true, ans: 'a', ms: 1000};
  const r2 = {t: 1765600002000, d: '2026-12-13', item: 'v-02', ok: false, ans: 'b', ms: 1200};
  const r3 = {t: 1765600003000, d: '2026-12-13', item: 'v-03', ok: true, ans: 'c', ms: 900};

  // 1. 配额满（只拦 p.<A>.stash 写入）：返回失败，不抹掉已有暂存，恢复后重试成功且合并去重
  let failWrite = true;
  const lsQuota = makeStore({[sk]: JSON.stringify([r1])});
  const origSet = lsQuota.setItem;
  lsQuota.setItem = (k, v) => {
    if (k === sk && failWrite) throw new Error('QuotaExceededError');
    return origSet(k, v);
  };
  const qFail = ProfileCore.saveStash(pid, [r2], lsQuota);
  assert.equal(qFail.ok, false);
  assert.equal(qFail.reason, 'write_error');
  assert.deepEqual(JSON.parse(lsQuota.getItem(sk)), [r1], '写入失败不得抹掉旧暂存');

  failWrite = false;
  const qOk = ProfileCore.saveStash(pid, [r1, r2], lsQuota);
  assert.equal(qOk.ok, true);
  assert.equal(qOk.total, 2);
  assert.deepEqual(JSON.parse(lsQuota.getItem(sk)), [r1, r2]);

  // 重复重试同一批已在暂存中的记录：确认已落盘、不重复追加
  failWrite = true;
  const qAgain = ProfileCore.saveStash(pid, [r2], lsQuota);
  assert.equal(qAgain.ok, true);
  assert.equal(qAgain.already, true);
  assert.equal(JSON.parse(lsQuota.getItem(sk)).length, 2);

  // 2. 存储不可用
  assert.equal(ProfileCore.saveStash(pid, [r1], null).reason, 'unavailable');
  assert.equal(ProfileCore.inspectStash(pid, null).reason, 'unavailable');

  // 3. 静默丢写（setItem 不抛错但读不回来）：校验失败
  const lsDrop = {getItem: () => null, setItem: () => {}, removeItem: () => {}};
  const dropRes = ProfileCore.saveStash(pid, [r1], lsDrop);
  assert.equal(dropRes.ok, false);
  assert.equal(dropRes.reason, 'verify_error');

  // 4. getItem 抛异常（read_error）：不覆盖原有暂存
  const lsReadErr = {
    getItem: () => { throw new Error('SecurityError'); },
    setItem: () => { throw new Error('should not write on read_error'); },
    removeItem: () => { throw new Error('should not remove on read_error'); },
  };
  assert.equal(ProfileCore.inspectStash(pid, lsReadErr).reason, 'read_error');
  assert.equal(ProfileCore.saveStash(pid, [r1], lsReadErr).reason, 'read_error');
  assert.equal(ProfileCore.pruneStash(pid, [ProfileCore.recKey(r1)], lsReadErr).reason, 'read_error');

  // 5. 原暂存损坏（非法 JSON / 非数组）：拒绝静默覆盖，原内容保留
  for (const badRaw of ['{bad', '{"a":1}', '123', '""']) {
    const lsBad = makeStore({[sk]: badRaw});
    const insp = ProfileCore.inspectStash(pid, lsBad);
    assert.equal(insp.ok, false);
    assert.equal(insp.reason, 'corrupt');
    const sv = ProfileCore.saveStash(pid, [r1], lsBad);
    assert.equal(sv.ok, false);
    assert.equal(sv.reason, 'corrupt');
    assert.equal(lsBad.getItem(sk), badRaw, `损坏内容 ${badRaw} 不得被覆盖`);
    const pr = ProfileCore.pruneStash(pid, [ProfileCore.recKey(r1)], lsBad);
    assert.equal(pr.ok, false);
    assert.equal(lsBad.getItem(sk), badRaw, `pruneStash 不得覆盖损坏内容 ${badRaw}`);
  }

  // 6. 原暂存数组含异常元素：可读出有效条以供重放，但拒绝静默覆写或截断
  const partialRaw = JSON.stringify([r1, {bad: 1}]);
  const lsPartial = makeStore({[sk]: partialRaw});
  const pInsp = ProfileCore.inspectStash(pid, lsPartial);
  assert.equal(pInsp.ok, false);
  assert.equal(pInsp.reason, 'corrupt');
  assert.equal(pInsp.invalid, 1);
  assert.deepEqual(pInsp.items, [r1]);
  assert.equal(ProfileCore.saveStash(pid, [r2], lsPartial).reason, 'corrupt');
  assert.equal(lsPartial.getItem(sk), partialRaw, '含异常项的数组不得被静默覆盖');
  assert.equal(ProfileCore.pruneStash(pid, [ProfileCore.recKey(r1)], lsPartial).reason, 'corrupt');
  assert.equal(lsPartial.getItem(sk), partialRaw);

  // 7. 达到 STASH_MAX 上限：拒绝静默截断，保留旧暂存
  const lsLim = makeStore({[sk]: JSON.stringify([r1, r2])});
  const limRes = ProfileCore.saveStash(pid, [r3], lsLim, 2);
  assert.equal(limRes.ok, false);
  assert.equal(limRes.reason, 'limit');
  assert.equal(limRes.limit, 2);
  assert.deepEqual(JSON.parse(lsLim.getItem(sk)), [r1, r2], '超上限不得截断或覆写原暂存');

  // 8. 正常 pruneStash：逐条清理，清完后删键
  const lsClean = makeStore({[sk]: JSON.stringify([r1, r2])});
  const p1 = ProfileCore.pruneStash(pid, [ProfileCore.recKey(r1)], lsClean);
  assert.equal(p1.ok, true);
  assert.equal(p1.left, 1);
  assert.deepEqual(JSON.parse(lsClean.getItem(sk)), [r2]);
  const p2 = ProfileCore.pruneStash(pid, [ProfileCore.recKey(r2)], lsClean);
  assert.equal(p2.ok, true);
  assert.equal(p2.left, 0);
  assert.equal(lsClean.getItem(sk), null);
});

test('主动切换/关闭/登录文案区分暂存成功与失败，且失效页仅在暂存确认后清空 pending 与解锁刷新', () => {
  const okSwitch = ProfileCore.unsavedBlockMessage('切换', 2, {ok: true});
  assert.ok(okSwitch.includes('已暂存本机') && okSwitch.includes('切换'));
  const okClose = ProfileCore.unsavedBlockMessage('关闭', 1, {ok: true});
  assert.ok(okClose.includes('已暂存本机') && okClose.includes('关闭'));

  for (const reason of ['write_error', 'verify_error', 'unavailable', 'read_error', 'corrupt', 'limit']) {
    const mSwitch = ProfileCore.unsavedBlockMessage('切换', 3, {ok: false, reason, limit: 2000});
    assert.ok(!mSwitch.includes('已暂存'), `${reason} 失败文案不得误报已暂存：${mSwitch}`);
    assert.ok(mSwitch.includes('未能暂存') && mSwitch.includes('保留本页') && mSwitch.includes('切换'), mSwitch);
    const mClose = ProfileCore.unsavedBlockMessage('关闭', 1, {ok: false, reason, limit: 2000});
    assert.ok(!mClose.includes('已暂存') && mClose.includes('未能暂存') && mClose.includes('关闭'), mClose);
  }
  const writeFail = ProfileCore.stashFailReason('write_error');
  const readFail = ProfileCore.stashFailReason('read_error');
  assert.ok(writeFail.includes('存储空间已满') && !/清除|清理|删除.*数据/.test(writeFail), writeFail);
  assert.ok(readFail.includes('读取') && !/清除|清理|删除.*数据/.test(readFail), readFail);
  const blocked = ProfileCore.unsavedBlockMessage('切换', 3, {ok: false, reason: 'write_error'});
  assert.ok(blocked.includes('3 条') && blocked.includes('保留本页') && blocked.includes('重试保存'));
  assert.ok(!/清除|清理.*数据/.test(blocked), blocked);
  assert.ok(!APP.includes('清理本机存储空间'), '存储异常提示不得让用户误以为应清除网站数据');
  assert.ok(!APP.includes('第 ${staleRetryCount} 次重试仍未成功'), '重复重试不应叠加冗长提示');
  assert.ok(APP.includes('原档案${pname}还有 ${stillPending} 条未写入作答未能暂存到本机'));
  assert.ok(APP.includes('重试暂存到原档案${pname}'));

  // 静态核对 app.js 与 index.html 契约
  assert.ok(HTML.includes('id="profRetryStash"'), '失效页需提供重试暂存到原档案按钮');
  assert.ok(APP.includes('if (stubVoice) window.__pendingCount = () => pending.length'), '合成浏览器走查可验证未存队列是否清空，但不暴露作答内容');
  assert.ok(APP.includes('if (stashRes.ok) { pending.length = 0;'), 'invalidateProfile 仅在确认暂存成功后清空 pending');
  assert.ok(APP.includes('if (profileInvalidated && pending.length) return; location.reload();'), '未暂存成功前不允许通过刷新按钮直接离开');
  assert.equal((APP.match(/ProfileCore\.unsavedBlockMessage\(/g) || []).length, 4, '四处主动阻止路径（重试已建档、choice=new、切换、关闭）均须区分暂存成功与失败');
  assert.ok(!APP.includes("localStorage.setItem('stash'"), '个人暂存数据不得写入设备级键');
});
