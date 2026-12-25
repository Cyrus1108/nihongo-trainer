// 番茄钟（CYR-89）：按 app/app.js 里 POMO-CORE BEGIN / END 两行注释把纯逻辑那一段抠出来，用假的时钟测边界和整条流程；
// 再静态核对 app.js 接线的几处和 index.html 的元素约定。页面上真的点、真的等的那一套在 tools/pomodoro_walk.mjs。
// 用法：node --test tests/pomodoro.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const APP = readFileSync(new URL('../app/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const HTML = readFileSync(new URL('../app/index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const b0 = APP.indexOf('/* POMO-CORE BEGIN'), b1 = APP.indexOf('/* POMO-CORE END */');
const P = new Function(`${APP.slice(b0, b1)}\nreturn PomoCore;`)();

const MIN = 60000, S = {work: 25, short: 5, long: 15, immersive: false};
// 固定的「本机时区」：UTC+8，不看跑测试那台机器的时区
const TZ = 8 * 3600000, DAY = 86400000;
const o = {dayOf: ms => new Date(ms + TZ).toISOString().slice(0, 10), nextMidnight: ms => Math.floor((ms + TZ) / DAY) * DAY + DAY - TZ};
const at = (d, hm) => Date.parse(`${d}T${hm}:00.000Z`) - TZ;   // 本机的某天某时刻
const T0 = at('2026-12-13', '10:00');
const run = (r, d) => { assert.ok(r, '这一下应该做得了'); return {t: r.t, d: P.apply(d, r, r.t.endAt || T0, o)}; };

test('抠出来的是一段自足的纯逻辑：不碰 document、window、localStorage、Date.now', () => {
  assert.ok(b0 > 0 && b1 > b0, '找不到 POMO-CORE 的两行注释');
  assert.equal(APP.split('/* POMO-CORE BEGIN').length, 2);
  const src = APP.slice(b0, b1);
  for (const w of ['document', 'window', 'localStorage', 'Date.now', '$(']) assert.ok(!src.includes(w), `纯逻辑里出现了 ${w}`);
});

test('分钟数：只认 1 到 120 的整数', () => {
  for (const [v, want] of [['25', 25], [' 7 ', 7], ['1', 1], ['120', 120], [30, 30], ['0', null], ['121', null], ['25.5', null], ['1e1', null], ['-3', null], ['', null], ['abc', null], [2.5, null], [NaN, null], [null, null], ['0025', null]])
    assert.equal(P.validMin(v), want, JSON.stringify(v));
});

test('设置：没存过是默认、不算坏；坏的那一项用默认并标坏', () => {
  assert.deepEqual(P.cleanSettings(null), {settings: {work: 25, short: 5, long: 15, immersive: false}, bad: false});
  assert.deepEqual(P.cleanSettings({work: 50, short: 10, long: 20, immersive: true}), {settings: {work: 50, short: 10, long: 20, immersive: true}, bad: false});
  const r = P.cleanSettings({work: 0, short: '8', long: 999, immersive: 'yes'});
  assert.equal(r.bad, true); assert.deepEqual(r.settings, {work: 25, short: 8, long: 15, immersive: false});
  assert.equal(P.cleanSettings(42).bad, true); assert.equal(P.cleanSettings([1]).bad, true);
});

test('一整轮：开始、到点前不动、到点在不忙时直接进短休，专注记 25 分钟、完成数只记一次', () => {
  let t = P.idle(), d = P.emptyDaily();
  ({t, d} = run(P.start(t, S, T0, 'r1'), d));
  assert.equal(t.phase, 'work'); assert.equal(t.endAt, T0 + 25 * MIN);
  assert.equal(P.advance(t, S, T0 + 25 * MIN - 1, false), null, '差一毫秒不该到点');
  assert.equal(P.view(t, T0 + 25 * MIN - 1).clock, '00:01');
  const a = P.advance(t, S, T0 + 25 * MIN, false);
  assert.equal(a.t.phase, 'short'); assert.equal(a.t.endAt, T0 + 30 * MIN); assert.equal(a.t.cycle, 1);
  assert.deepEqual(a.round, {id: 'r1', at: T0 + 25 * MIN});
  d = P.apply(d, a, T0 + 25 * MIN, o);
  d = P.apply(d, a, T0 + 25 * MIN, o);   // 同一个结果再记一次（另一个标签页也到点了）：不翻倍
  assert.deepEqual(d.days['2026-12-13'], {n: 1, ms: 25 * MIN});
  const r = P.advance(a.t, S, T0 + 30 * MIN, false);
  assert.equal(r.t.phase, 'ready'); assert.equal(r.credit.length, 0, '休息不算专注');
  assert.equal(P.advance(r.t, S, T0 + 90 * MIN, false), null, '休完停在 ready，不自己开下一轮');
});

test('到点时正在答题：停在 pending（答完休息），答完才从那一刻开始休息；忙着时一直等', () => {
  let t = P.start(P.idle(), S, T0, 'r1').t;
  const a = P.advance(t, S, T0 + 25 * MIN + 5000, true);
  assert.equal(a.t.phase, 'pending'); assert.equal(a.t.doneAt, T0 + 25 * MIN); assert.ok(a.round);
  assert.equal(P.texts(a.t, true).label, '答完休息');
  assert.equal(P.advance(a.t, S, T0 + 60 * MIN, true), null, '一直忙就一直等，不自己开始休息');
  assert.equal(P.due(a.t, T0 + 60 * MIN, true), false); assert.equal(P.due(a.t, T0 + 60 * MIN, false), true);
  const b = P.advance(a.t, S, T0 + 61 * MIN, false);
  assert.equal(b.t.phase, 'short'); assert.equal(b.t.endAt, T0 + 66 * MIN, '休息从不忙的那一刻算'); assert.equal(b.round, null, '完成数不再记第二次');
  // pending 时也能自己点「开始休息」或「跳过休息」
  assert.equal(P.beginRest(a.t, S, T0 + 30 * MIN).t.endAt, T0 + 35 * MIN);
  assert.equal(P.skipRest(a.t).t.phase, 'ready');
});

test('暂停、继续：专注按实际走的小段记，暂停的那段不算；到点照样算完成', () => {
  let t = P.idle(), d = P.emptyDaily();
  ({t, d} = run(P.start(t, S, T0, 'r1'), d));
  let r = P.pause(t, T0 + 10 * MIN); t = r.t; d = P.apply(d, r, T0 + 10 * MIN, o);
  assert.equal(t.paused, true); assert.equal(t.left, 15 * MIN);
  assert.equal(P.view(t, T0 + 50 * MIN).clock, '15:00', '停着时剩余不变');
  assert.equal(P.advance(t, S, T0 + 999 * MIN, false), null, '停着永远不到点');
  assert.equal(P.pause(t, T0 + 11 * MIN), null);
  r = P.resume(t, T0 + 40 * MIN); t = r.t;
  assert.equal(t.endAt, T0 + 55 * MIN); assert.equal(t.segAt, T0 + 40 * MIN);
  const a = P.advance(t, S, T0 + 55 * MIN, false); d = P.apply(d, a, T0 + 55 * MIN, o);
  assert.deepEqual(d.days['2026-12-13'], {n: 1, ms: 25 * MIN});
});

test('手动提前结束：只记实际专注，不加完成数，轮数归零回 idle', () => {
  let t = P.start(P.idle(), S, T0, 'r1').t, d = P.emptyDaily();
  const r = P.stop(t, T0 + 7 * MIN); d = P.apply(d, r, T0 + 7 * MIN, o);
  assert.equal(r.t.phase, 'idle'); assert.deepEqual(d.days['2026-12-13'], {n: 0, ms: 7 * MIN});
  // 已经过了截止才点结束：只记到截止（实际在 app 里会先推到 pending 再结束）
  const r2 = P.stop(P.start(P.idle(), S, T0, 'r2').t, T0 + 40 * MIN);
  assert.deepEqual(r2.credit, [[T0, T0 + 25 * MIN, `s:r2:${T0}`]]);
  // 休息中、暂停中结束：什么都不记
  assert.equal(P.stop({...P.start(P.idle(), S, T0, 'r3').t, phase: 'short', segAt: 0}, T0).credit.length, 0);
  assert.equal(P.stop(P.pause(P.start(P.idle(), S, T0, 'r4').t, T0 + MIN).t, T0 + 5 * MIN).credit.length, 0);
  assert.equal(P.stop(P.idle(), T0), null);
});

test('每 4 轮长休一次；下一轮接着数，结束以后从第 1 轮重来', () => {
  let t = P.idle(), now = T0, kinds = [];
  for (let i = 1; i <= 8; i++) {
    t = P.start(t, S, now, 'r' + i).t; now += 25 * MIN;
    const a = P.advance(t, S, now, false); t = a.t; kinds.push(t.phase);
    assert.equal(P.texts(t, false).round, t.phase === 'long' ? '4 轮完成' : `第 ${((i - 1) % 4) + 1} 轮完成`);
    now = t.endAt; t = P.advance(t, S, now, false).t;
    assert.equal(t.phase, 'ready'); assert.equal(P.texts(t, false).round, `接下来第 ${(i % 4) + 1} 轮`);
  }
  assert.deepEqual(kinds, ['short', 'short', 'short', 'long', 'short', 'short', 'short', 'long']);
  t = P.stop(t, now).t; t = P.start(t, S, now, 'x').t;
  assert.equal(t.cycle, 0); assert.equal(P.texts(t, false).round, '第 1 轮 · 每 4 轮长休');
});

test('关了页面或切到后台很久：回来一次推好几步，专注照截止记、休息从到点那一刻算', () => {
  let t = P.start(P.idle(), S, T0, 'r1').t, d = P.emptyDaily();
  const a = P.advance(t, S, T0 + 41 * MIN, false); d = P.apply(d, a, T0 + 41 * MIN, o);
  assert.equal(a.t.phase, 'ready'); assert.deepEqual(d.days['2026-12-13'], {n: 1, ms: 25 * MIN});
  const b = P.advance(t, S, T0 + 27 * MIN, false);
  assert.equal(b.t.phase, 'short'); assert.equal(P.view(b.t, T0 + 27 * MIN).clock, '03:00');
});

test('跨过半夜：专注分摊到两天，完成数记在到点的那一天；今天的数只算今天那一段', () => {
  const s0 = at('2026-12-13', '23:50');
  let t = P.start(P.idle(), S, s0, 'mid').t, d = P.emptyDaily();
  const live = at('2026-12-14', '00:05');
  assert.deepEqual(P.today(d, t, live, o), {n: 0, ms: 5 * MIN}, '半夜以后的今天只算 00:00 起的那 5 分钟');
  assert.deepEqual(P.today(d, t, at('2026-12-13', '23:58'), o), {n: 0, ms: 8 * MIN});
  const a = P.advance(t, S, s0 + 25 * MIN, false); d = P.apply(d, a, s0 + 25 * MIN, o);
  assert.deepEqual(d.days['2026-12-13'], {n: 0, ms: 10 * MIN});
  assert.deepEqual(d.days['2026-12-14'], {n: 1, ms: 15 * MIN});
  assert.deepEqual(P.splitDays(at('2026-12-13', '22:00'), at('2026-12-15', '01:00'), o), [['2026-12-13', 2 * 60 * MIN], ['2026-12-14', 24 * 60 * MIN], ['2026-12-15', 60 * MIN]]);
});

test('默认的本机日子：跨半夜的切法和 Date 的本地时间一致', () => {
  const m = new Date(2026, 11, 13, 23, 50).getTime(), e = new Date(2026, 11, 14, 0, 20).getTime();
  assert.deepEqual(P.splitDays(m, e), [['2026-12-13', 10 * MIN], ['2026-12-14', 20 * MIN]]);
  assert.equal(P.nextMidnight(m), new Date(2026, 11, 14).getTime());
});

test('读坏的计时：重置成 idle 并标坏；不一致的组合也算坏；没存过不算坏', () => {
  assert.deepEqual(P.cleanTimer(null), {timer: P.idle(), bad: false});
  for (const raw of [42, 'x', [], {phase: 'nope'}, {...P.idle(), phase: 'work'}, {...P.start(P.idle(), S, T0, 'a').t, endAt: -1},
    {...P.start(P.idle(), S, T0, 'a').t, paused: true}, {...P.idle(), phase: 'pending', cycle: 1}, {...P.start(P.idle(), S, T0, 'a').t, dur: 121 * MIN},
    {...P.start(P.idle(), S, T0, 'a').t, endAt: NaN}, {...P.start(P.idle(), S, T0, 'a').t, id: 'x'.repeat(41)}])
    assert.equal(P.cleanTimer(raw).bad, true, JSON.stringify(raw));
  const ok = [P.start(P.idle(), S, T0, 'a').t, P.pause(P.start(P.idle(), S, T0, 'a').t, T0 + MIN).t,
    P.advance(P.start(P.idle(), S, T0, 'a').t, S, T0 + 25 * MIN, true).t, P.advance(P.start(P.idle(), S, T0, 'a').t, S, T0 + 25 * MIN, false).t,
    P.skipRest(P.advance(P.start(P.idle(), S, T0, 'a').t, S, T0 + 25 * MIN, true).t).t];
  for (const t of ok) assert.deepEqual(P.cleanTimer(JSON.parse(JSON.stringify(t))), {timer: t, bad: false}, t.phase);
});

test('读坏的每日统计：坏的几天丢掉并标坏，好的留着', () => {
  assert.deepEqual(P.cleanDaily(null), {daily: P.emptyDaily(), bad: false});
  assert.equal(P.cleanDaily('x').bad, true); assert.equal(P.cleanDaily({days: []}).bad, true);
  const r = P.cleanDaily({days: {'2026-12-13': {n: 2, ms: 3000}, 'bad': {n: 1, ms: 1}, '2026-12-12': {n: -1, ms: 5}}, keys: ['a', 5]});
  assert.equal(r.bad, true); assert.deepEqual(r.daily.days, {'2026-12-13': {n: 2, ms: 3000}}); assert.deepEqual(r.daily.keys, ['a']);
});

test('每日统计只留近 40 天、防重的键只留最近 80 个；什么都没记就原样返回', () => {
  let d = P.emptyDaily();
  for (let i = 0; i < 100; i++) d = P.apply(d, {credit: [[T0 + i * DAY, T0 + i * DAY + MIN, 'k' + i]], round: null}, T0 + i * DAY, o);
  assert.ok(Object.keys(d.days).length <= 41); assert.equal(d.keys.length, 80);
  assert.equal(P.apply(d, {credit: [], round: null}, T0, o), d);
  assert.equal(P.apply(d, null, T0, o), d);
});

test('mm:ss、时长的写法和进度从 0 涨到 1', () => {
  assert.equal(P.clock(25 * MIN), '25:00'); assert.equal(P.clock(1), '00:01'); assert.equal(P.clock(0), '00:00'); assert.equal(P.clock(120 * MIN), '120:00'); assert.equal(P.clock(59999), '01:00');
  assert.equal(P.durText(0), '0 分钟'); assert.equal(P.durText(25 * MIN + 59000), '25 分钟'); assert.equal(P.durText(65 * MIN), '1小时05分'); assert.equal(P.durText(120 * MIN), '2小时00分');
  const t = P.start(P.idle(), S, T0, 'r').t;
  let last = -1;
  for (let x = 0; x <= 25 * MIN; x += 30000) { const p = P.view(t, T0 + x).progress; assert.ok(p >= last && p >= 0 && p <= 1); last = p; }
  assert.equal(P.view(t, T0).progress, 0); assert.equal(P.view(t, T0 + 25 * MIN).progress, 1);
  assert.equal(P.view(P.idle(), T0).progress, 0); assert.equal(P.view(P.idle(), T0).clock, '');
});

test('下一次刷新对准整秒；停着、空闲不刷', () => {
  const t = P.start(P.idle(), S, T0, 'r').t;
  assert.equal(P.nextTick(t, T0), 1000); assert.equal(P.nextTick(t, T0 + 250), 750); assert.equal(P.nextTick(t, T0 + 25 * MIN), 0);
  assert.equal(P.nextTick(P.idle(), T0), null); assert.equal(P.nextTick(P.pause(t, T0 + 10).t, T0 + 20), null);
});

test('各状态的按钮：空闲只有开始；专注有暂停和结束；休息能跳过；休完明确下一轮和结束', () => {
  const vis = tx => ['start', 'pause', 'skip', 'stop'].filter(k => tx[k]).join(',');
  const w = P.start(P.idle(), S, T0, 'r').t, pend = P.advance(w, S, T0 + 25 * MIN, true).t, rest = P.beginRest(pend, S, T0 + 26 * MIN).t, rdy = P.skipRest(rest).t;
  assert.equal(vis(P.texts(P.idle(), false)), 'start'); assert.equal(P.texts(P.idle(), false).label, '番茄钟'); assert.equal(P.texts(P.idle(), false).settings, true);
  assert.equal(vis(P.texts(w, false)), 'pause,stop'); assert.equal(P.texts(w, false).pause, '暂停'); assert.equal(P.texts(w, false).label, '专注');
  const wp = P.pause(w, T0 + MIN).t; assert.equal(P.texts(wp, false).pause, '继续'); assert.equal(P.texts(wp, false).label, '已暂停');
  assert.equal(vis(P.texts(pend, true)), 'start,skip,stop'); assert.equal(P.texts(pend, true).start, '开始休息');
  assert.equal(vis(P.texts(rest, false)), 'pause,skip,stop'); assert.equal(P.texts(rest, false).label, '短休'); assert.equal(P.texts(rest, false).clock, true);
  assert.equal(vis(P.texts(rdy, false)), 'start,stop'); assert.equal(P.texts(rdy, false).start, '开始下一轮'); assert.equal(P.texts(rdy, false).label, '下一轮');
  for (const t of [w, pend, rest]) assert.equal(P.texts(t, false).settings, false, '进行中不改设置');
});

test('操作做不了时返回 null（不乱改状态）', () => {
  const w = P.start(P.idle(), S, T0, 'r').t;
  assert.equal(P.start(w, S, T0), null); assert.equal(P.resume(w, T0), null); assert.equal(P.skipRest(w), null); assert.equal(P.beginRest(w, S, T0), null);
  assert.equal(P.pause(w, T0 + 25 * MIN), null, '到点了不让暂停，交给 advance');
  assert.equal(P.pause(P.idle(), T0), null);
  assert.equal(P.start(P.idle(), S, T0).t.id.length > 4, true, '没给 id 也有一个');
});

test('设置改了只影响下一段：进行中的这一段长度不变', () => {
  const w = P.start(P.idle(), S, T0, 'r').t;
  const S2 = {...S, work: 50, short: 10};
  const a = P.advance(w, S2, T0 + 25 * MIN, false);
  assert.equal(a.t.phase, 'short'); assert.equal(a.t.dur, 10 * MIN);
  assert.equal(P.start(P.skipRest(a.t).t, S2, T0 + 40 * MIN, 'r2').t.dur, 50 * MIN);
});

/* ---------- app.js 的接线 ---------- */
test('接线：三个钩子都接上了，按键的钩子在主按键处理的最前面；没有给测试开的后门', () => {
  assert.ok(APP.includes('let pomoKeys = null, pomoAfterAnswer = null, pomoOnView = null;'));
  const kd = APP.indexOf("if (LONE_KEYS.has(e.key)) return;   // 单按这几个键");
  // 按住 Esc 的那一行 2026-12-14 加了「看原页弹窗里按住 Esc」的条件（pdEscHeld）；按新的整行找，番茄钟的钩子仍要排在它前面
  const heldEsc = APP.indexOf("if (e.key === 'Escape' && e.repeat && (view === 'play' || pdEscHeld))");
  assert.ok(kd > 0 && heldEsc > kd && APP.indexOf('if (pomoKeys && pomoKeys(e)) return;') > kd && APP.indexOf('if (pomoKeys && pomoKeys(e)) return;') < heldEsc);
  assert.ok(/const from = shown; view = v; chrome\(\);\n  if \(pomoOnView\) pomoOnView\(\);/.test(APP));
  assert.ok(/autoAdv = true;\n  \}\n  if \(pomoAfterAnswer\) pomoAfterAnswer\(\);/.test(APP), '答完的钩子要在 answer() 最后、自动下一题定好以后');
  for (const bad of ['window.PomoCore', 'window.__pomo', 'self.PomoCore', 'globalThis.Pomo']) assert.ok(!APP.includes(bad), bad);
  assert.ok(!/<\/script/i.test(APP), 'app.js 里不能有 </script（安卓和手机版内联时会断）');
});

test('接线：只用约定的元素 id，四个本机键名各不相同', () => {
  const used = new Set([...APP.slice(b1).matchAll(/'(pomo[A-Z]\w*)'/g)].map(m => m[1]));
  const want = ['pomoOpen', 'pomoLabel', 'pomoClock', 'pomoDialog', 'pomoClose', 'pomoTitle', 'pomoHint', 'pomoTime', 'pomoRound', 'pomoStats', 'pomoCount', 'pomoDuration',
    'pomoEstimate', 'pomoStorage', 'pomoSettings', 'pomoWork', 'pomoShort', 'pomoLong', 'pomoImmersive', 'pomoStart', 'pomoPause', 'pomoSkip', 'pomoStop'];
  for (const id of want) assert.ok(used.has(id), `app.js 没用到 ${id}`);
  const keys = ['pomoSettings', 'pomoTimer', 'pomoDaily'];
  for (const k of keys) assert.ok(APP.includes(`'${k}'`));
  for (const k of keys) assert.ok(!/localStorage\.(get|set)Item\('pomo/.test(APP), '番茄钟的读写只走自己那一层（带 try）');
  assert.ok(APP.includes("document.body.classList.toggle('pomo-immersive'"));
});

test('index.html 的元素约定（Neon 那一半；还没放上来时跳过）', t => {
  if (!HTML.includes('id="pomoDialog"')) return t.skip('index.html 里还没有 #pomoDialog');
  const tag = id => { const m = HTML.match(new RegExp(`<[a-z]+[^>]*\\bid="${id}"[^>]*>`)); return m ? m[0] : ''; };
  const open = tag('pomoOpen');
  assert.ok(/^<button/.test(open) && /type="button"/.test(open) && /\bhidden\b/.test(open) && !/data-v=/.test(open), '#pomoOpen：button、type=button、初始 hidden、不带 data-v');
  const hdr = HTML.slice(HTML.indexOf('<header'), HTML.indexOf('</header>'));
  assert.ok(hdr.includes('id="pomoOpen"'), '#pomoOpen 要在 .hdr 里');
  const q = HTML.slice(HTML.indexOf('id="q"'));
  assert.ok(!HTML.slice(HTML.indexOf('id="q"'), HTML.indexOf('id="q"') + q.indexOf('</section>')).includes('pomo'), '不要在 #q 里');
  assert.ok(open && HTML.indexOf('class="pomo-ring"') > HTML.indexOf('id="pomoOpen"'));
  assert.ok(/^<span/.test(tag('pomoClock')) && /\bhidden\b/.test(tag('pomoClock')), '#pomoClock 初始 hidden');
  const dlg = tag('pomoDialog');
  assert.ok(/^<dialog/.test(dlg) && /aria-labelledby="pomoTitle"/.test(dlg));
  const di = HTML.indexOf('<dialog'), ci = HTML.indexOf('<script src="core.js">'), si = HTML.indexOf('id="screen"');
  assert.ok(di > si && di < ci, '<dialog> 在 #screen 后面、core.js 前面');
  assert.ok(!HTML.slice(di, ci).includes('<script'), 'dialog 和 core.js 之间不能有脚本（App 打包按 core.js 那一行切 body）');
  assert.ok(/\bhidden\b/.test(tag('pomoTime')) && /\bhidden\b/.test(tag('pomoStorage')));
  for (const id of ['pomoWork', 'pomoShort', 'pomoLong']) {
    const x = tag(id);
    for (const a of ['type="number"', 'required', 'min="1"', 'max="120"', 'step="1"']) assert.ok(x.includes(a), `${id} 缺 ${a}`);
  }
  const set = HTML.slice(HTML.indexOf('id="pomoSettings"'));
  assert.ok(HTML.indexOf('id="pomoImmersive"') > 0 && /type="checkbox"/.test(tag('pomoImmersive')));
  const setEnd = HTML.indexOf('id="pomoSettings"') + set.indexOf('</div>\n    </div>') ;
  assert.ok(HTML.indexOf('id="pomoImmersive"') > setEnd || !HTML.slice(HTML.indexOf('id="pomoSettings"'), setEnd).includes('pomoImmersive'), '#pomoImmersive 在 #pomoSettings 外');
  for (const id of ['pomoCount', 'pomoDuration', 'pomoEstimate']) assert.ok(HTML.indexOf(`id="${id}"`) > HTML.indexOf('id="pomoStats"'), `${id} 在 #pomoStats 里`);
  for (const id of ['pomoClose', 'pomoStart', 'pomoPause', 'pomoSkip', 'pomoStop']) assert.ok(/^<button/.test(tag(id)) && /type="button"/.test(tag(id)), `${id} 是 type=button`);
  const btns = HTML.slice(di, HTML.indexOf('</dialog>')).match(/<button[^>]*>/g) || [];
  assert.ok(btns.every(b => /type="button"/.test(b)), '弹窗里的按钮都是 type=button');
});
