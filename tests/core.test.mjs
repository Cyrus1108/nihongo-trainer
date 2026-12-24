// 核心逻辑测试：node --test tests/core.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const Core = createRequire(import.meta.url)('../app/core.js');

const cfg = {newPerDay: 6, reviewCap: 40};
const mk = (id, point, skill = 'grammar', mode = 'recog') =>
  ({id, points: [point], skill, mode, type: 'choice', q: 'q', options: ['a', 'b'], answer: 'a', why: 'w', src: 's'});
const items = [
  mk('g1', 'pA'), mk('g2', 'pA'), mk('g3', 'pA'), mk('g4', 'pB'), mk('g5', 'pB'), mk('g6', 'pC'),
  mk('v1', 'pV', 'vocab'), mk('v2', 'pV', 'vocab'), mk('v3', 'pV', 'vocab'), mk('g7', 'pC', 'grammar', 'prod'),
];
const rec = (d, item, ok) => ({t: 0, d, item, ok});
const D1 = '2026-11-12', D2 = '2026-11-13', D3 = '2026-11-14';
const ids = arr => arr.map(i => i.id);

test('日期用本地日历日，跨月也对', () => {
  assert.equal(Core.localDay(new Date(2026, 10, 12, 23, 59)), '2026-11-12');
  assert.equal(Core.localDay(new Date(2026, 10, 13, 0, 1)), '2026-11-13');
  assert.equal(Core.addDays('2026-11-30', 1), '2026-12-01');
  assert.equal(Core.addDays('2027-01-01', -1), '2026-12-31');
  assert.equal(Core.dayDiff('2026-11-12', '2027-12-05'), 388);
});

test('答对按 1、3、7、16 天往上排，答错回到明天', () => {
  let log = [rec(D1, 'g1', true)];
  let s = Core.replay(log).get('g1');
  assert.equal(s.interval, 1); assert.equal(s.due, D2);
  log.push(rec(D2, 'g1', true));
  s = Core.replay(log).get('g1');
  assert.equal(s.interval, 3); assert.equal(s.due, '2026-11-16');
  log.push(rec('2026-11-16', 'g1', false));
  s = Core.replay(log).get('g1');
  assert.equal(s.interval, 0); assert.equal(s.due, '2026-11-17'); assert.equal(s.lapses, 1);
});

test('同一天只有第一次作答改排程，重做只记次数', () => {
  const log = [rec(D1, 'g1', false), rec(D1, 'g1', true), rec(D1, 'g1', true)];
  const s = Core.replay(log).get('g1');
  assert.equal(s.interval, 0); assert.equal(s.due, D2); assert.equal(s.tries, 3); assert.equal(s.reps, 0);
});

test('第一天：没有复习，新题按上限出，单词约占三分之一，同一知识点不扎堆', () => {
  const plan = Core.buildPlan(items, [], D1, cfg, 0);
  assert.deepEqual(plan.phases.map(p => p.key), ['vocab', 'grammar']);
  assert.equal(plan.total, 6);
  assert.deepEqual(ids(plan.phases[0].items), ['v1', 'v2']);
  assert.deepEqual(ids(plan.phases[1].items), ['g1', 'g4', 'g6', 'g2']);
  assert.equal(plan.moreNew, 4);
});

test('新题集中出：同时只开几个知识点，一个出完才开下一个', () => {
  const list = [mk('a1', 'A'), mk('a2', 'A'), mk('b1', 'B'), mk('c1', 'C'), mk('c2', 'C')];
  assert.deepEqual(ids(Core.focusOrder(list, 2)), ['a1', 'b1', 'a2', 'c1', 'c2']);
  assert.deepEqual(ids(Core.focusOrder(list, 1)), ['a1', 'a2', 'b1', 'c1', 'c2']);
  assert.deepEqual(ids(Core.focusOrder(list, 9)), ['a1', 'b1', 'c1', 'a2', 'c2']);
  assert.deepEqual(Core.focusOrder([], 3), []);
});

test('听力新题约占四分之一，单词约三成；哪一类没有题，名额让给别的类', () => {
  const lis = n => Object.assign(mk('l' + n, 'pL', 'listening'), {audio: 'a', script: 's'});
  const pool = [];
  for (let i = 1; i <= 20; i++) pool.push(mk('gg' + i, 'pG'));
  for (let i = 1; i <= 20; i++) pool.push(mk('vv' + i, 'pV', 'vocab'));
  for (let i = 1; i <= 20; i++) pool.push(lis(i));
  const plan = Core.buildPlan(pool, [], D1, {newPerDay: 20, reviewCap: 40}, 0);
  assert.deepEqual(plan.phases.map(p => [p.key, p.items.length]), [['vocab', 6], ['grammar', 9], ['listening', 5]]);
  const noVoice = Core.buildPlan(pool.filter(i => i.skill !== 'listening'), [], D1, {newPerDay: 20, reviewCap: 40}, 0);
  assert.deepEqual(noVoice.phases.map(p => [p.key, p.items.length]), [['vocab', 6], ['grammar', 14]]);
  assert.ok(Core.validateContent([{pack: 'p', points: [{id: 'pL', name: 'L', group: 'G'}], items: [mk('x', 'pL', 'listening')]}]).join().includes('audio'));
});

const PLAN = {start: '2026-11-12', baselineWords: 800, milestones: [
  {name: 'N4', date: '2027-02-28', words: 1500}, {name: 'N3', date: '2027-07-04', words: 3750}, {name: 'N2', date: '2027-12-05', words: 6000}]};

test('计划线：里程碑之间按直线走，也能反查哪一天到这个数', () => {
  assert.equal(Core.planValue(PLAN, '2026-11-12'), 800);
  assert.equal(Core.planValue(PLAN, '2026-01-01'), 800);
  assert.equal(Core.planValue(PLAN, '2027-02-28'), 1500);
  assert.equal(Core.planValue(PLAN, '2027-12-05'), 6000);
  assert.equal(Core.planValue(PLAN, '2028-06-01'), 6000);
  assert.ok(Math.abs(Core.planValue(PLAN, '2027-01-05') - 1150) < 1);       // N4 这一段的正中间
  assert.equal(Core.planDayFor(PLAN, 800), '2026-11-12');
  assert.equal(Core.planDayFor(PLAN, 1150), '2027-01-05');
  assert.equal(Core.planDayFor(PLAN, 1500), '2027-02-28');
  assert.equal(Core.planDayFor(PLAN, 9999), '2027-12-05');
});

test('词汇按词数算：同一个词的题都隔七天以上还答对，才算学会', () => {
  const w1a = Object.assign(mk('w1a', 'pV', 'vocab'), {q: '財布'}), w1b = Object.assign(mk('w1b', 'pV', 'vocab'), {q: '財布'});
  const w2 = Object.assign(mk('w2', 'pV', 'vocab'), {q: '地震'}), g = mk('gx', 'pG');
  const week = it => [rec(D1, it, true), rec(D2, it, true), rec('2026-11-16', it, true)];   // 间隔到 7 天
  let st = Core.wordStats([w1a, w1b, w2, g], Core.replay(week('w1a')));
  assert.deepEqual(st, {collected: 2, started: 1, learned: 0});
  st = Core.wordStats([w1a, w1b, w2, g], Core.replay([...week('w1a'), ...week('w1b'), rec(D1, 'w2', true)]));
  assert.deepEqual(st, {collected: 2, started: 2, learned: 1});
});

test('计划对照：头七天不判；之后拿七天前的计划比；题库不够用会标出来', () => {
  const none = {collected: 38, started: 0, learned: 0};
  let r = Core.planReport(PLAN, none, '2026-11-14');
  assert.equal(r.warmup, true); assert.equal(r.days, 0); assert.equal(r.poolShort, false);
  assert.equal(r.enoughUntil, '2026-11-18'); assert.equal(r.collected, 838); assert.equal(r.next.name, 'N4');
  r = Core.planReport(PLAN, none, '2026-11-29');                              // 第 17 天，一个词都没学会
  assert.equal(r.warmup, false); assert.equal(r.days, -10); assert.equal(r.poolShort, true);
  r = Core.planReport(PLAN, {collected: 400, started: 400, learned: 350}, '2027-01-05');   // 计划今天 1150，七天前约 1105
  assert.equal(r.learned, 1150); assert.equal(r.days, 7); assert.equal(r.poolShort, false);
  assert.ok(Math.abs(r.perDay - 350 / 54) < 1e-9);
  r = Core.planReport(PLAN, {collected: 5200, started: 5200, learned: 5200}, '2027-12-01');
  assert.equal(r.next.name, 'N2'); assert.equal(r.gap, 0);
});

test('做到一半刷新：课表不变，进度从记录里接上', () => {
  const log = [rec(D1, 'v1', true), rec(D1, 'v2', false)];
  const plan = Core.buildPlan(items, log, D1, cfg, 0);
  assert.deepEqual(ids(plan.phases[0].items), ['v1', 'v2']);
  assert.equal(plan.total, 6);
  const st = Core.sessionState(plan, log, D1);
  assert.equal(st.cleared, 1); assert.equal(st.cur, 0);
  assert.deepEqual(ids(st.phases[0].queue), ['v2']);
  assert.equal(st.combo, 0); assert.equal(st.done, false);
});

test('答错的题排到本阶段最后，答对一次才算过', () => {
  let log = [rec(D1, 'v1', true), rec(D1, 'v2', true), rec(D1, 'g1', false)];
  let plan = Core.buildPlan(items, log, D1, cfg, 0);
  let st = Core.sessionState(plan, log, D1);
  assert.deepEqual(ids(st.phases[1].queue), ['g4', 'g6', 'g2', 'g1']);
  log = log.concat([rec(D1, 'g4', true), rec(D1, 'g6', true), rec(D1, 'g2', true), rec(D1, 'g1', true)]);
  plan = Core.buildPlan(items, log, D1, cfg, 0);
  st = Core.sessionState(plan, log, D1);
  assert.equal(st.done, true); assert.equal(st.cleared, 6); assert.equal(st.combo, 4);
  assert.equal(st.distinct, 6); assert.equal(st.firstOk, 5); assert.deepEqual(st.wrongItems, ['g1']);
});

test('题库的先后：写了 order 的按 order，没写的在最前并保持原来的先后', () => {
  const pk = (pack, order) => Object.assign({pack, points: [{id: `p-${pack}`, name: pack, group: pack}], items: [{id: `i-${pack}`, points: [`p-${pack}`]}]}, order === undefined ? {} : {order});
  const m = Core.mergePacks([pk('class-b'), pk('open-n4', 20), pk('open-n5', 10), pk('class-a')]);
  assert.deepEqual(m.items.map(i => i.id), ['i-class-b', 'i-class-a', 'i-open-n5', 'i-open-n4']);
  assert.deepEqual(m.points.map(p => p.id), ['p-class-b', 'p-class-a', 'p-open-n5', 'p-open-n4']);
  assert.deepEqual(m.groups, ['class-b', 'class-a', 'open-n5', 'open-n4']);
});

test('「再来一组」加的新题接在后面，已经做过的不会掉出课表', () => {
  const log = ['v1', 'v2', 'g1', 'g4', 'g6', 'g2'].map(i => rec(D1, i, true));
  const more = Core.buildPlan(items, log, D1, cfg, 3);
  assert.equal(more.total, 9);
  const back = Core.buildPlan(items, log.concat(rec(D1, 'v3', true)), D1, cfg, 0);
  assert.ok(ids(back.phases[0].items).includes('v3'));
});

test('第二天：昨天答对的到期进热身，答错的也到期；新题接着往下出', () => {
  const log = [rec(D1, 'v1', true), rec(D1, 'v2', true), rec(D1, 'g1', false), rec(D1, 'g1', true),
               rec(D1, 'g4', true), rec(D1, 'g6', true), rec(D1, 'g2', true)];
  const plan = Core.buildPlan(items, log, D2, cfg, 0);
  assert.equal(plan.phases[0].key, 'review');
  assert.deepEqual(new Set(ids(plan.phases[0].items)), new Set(['v1', 'v2', 'g1', 'g4', 'g6', 'g2']));
  assert.deepEqual(ids(plan.phases[1].items), ['v3']);
  assert.deepEqual(ids(plan.phases[2].items), ['g3', 'g5', 'g7']);
  const log2 = log.concat(rec(D2, 'v1', true));
  assert.equal(Core.replay(log2).get('v1').due, '2026-11-16');
  const plan3 = Core.buildPlan(items, log2, D3, cfg, 0);
  assert.ok(!ids(plan3.phases[0].items).includes('v1'));
});

test('复习超过上限时只出最早到期的那些', () => {
  const log = ['g1', 'g2', 'g3'].map(i => rec(D1, i, true));
  const plan = Core.buildPlan(items, log, D2, {newPerDay: 0, reviewCap: 2}, 0);
  assert.equal(plan.phases[0].items.length, 2);
});

test('连续天数：今天还没做就算到昨天，断一天就清零', () => {
  assert.equal(Core.streak([], D1), 0);
  assert.equal(Core.streak([rec(D1, 'g1', true)], D1), 1);
  assert.equal(Core.streak([rec(D1, 'g1', true)], D2), 1);
  assert.equal(Core.streak([rec(D1, 'g1', true)], D3), 0);
  assert.equal(Core.streak([rec(D1, 'g1', true), rec(D2, 'g1', true), rec(D3, 'g2', true)], D3), 3);
});

test('熟练度：看得懂和写得出分开算，等级按门槛升', () => {
  const points = [{id: 'pC', name: 'C', group: 'G'}];
  const log = [rec(D1, 'g6', true), rec(D2, 'g6', true), rec('2026-11-16', 'g6', true)];   // g6 间隔到 7 天
  const stats = Core.pointStats(points, items, Core.replay(log), '2026-11-16').get('pC');
  assert.equal(stats.n, 2); assert.equal(stats.seen, 1);
  assert.ok(Math.abs(stats.recog.m - 7 / 21) < 1e-9);
  assert.equal(stats.prod.m, 0);
  assert.ok(Math.abs(stats.m - 7 / 42) < 1e-9);
  assert.equal(Core.levelOf(0), 1); assert.equal(Core.levelOf(0.1), 2); assert.equal(Core.levelOf(0.3), 3); assert.equal(Core.levelOf(0.75), 4);
  assert.equal(Core.levelProgress(0.05), 0.5);
});

test('判分：选择题比对文字，输入题接受多种写法并忽略空格句号', () => {
  assert.equal(Core.checkAnswer(items[0], 'a'), true);
  assert.equal(Core.checkAnswer(items[0], 'b'), false);
  const inp = {type: 'input', answer: '書いて', accept: ['書いて', 'かいて']};
  assert.equal(Core.checkAnswer(inp, ' かいて。'), true);
  assert.equal(Core.checkAnswer(inp, '書いて'), true);
  assert.equal(Core.checkAnswer(inp, '書いた'), false);
  assert.equal(Core.checkAnswer(inp, ''), false);
  assert.equal(Core.checkAnswer({type: 'input', answer: 'きっさてん', accept: ['きっさてん', '喫茶店']}, 'キッサテン'), true);   // 片假名也算对
});

test('选项洗牌：同一个种子顺序固定，内容不丢', () => {
  const a = Core.seededShuffle(['a', 'b', 'c', 'd'], 'x|2026-11-12|0');
  assert.deepEqual(a, Core.seededShuffle(['a', 'b', 'c', 'd'], 'x|2026-11-12|0'));
  assert.deepEqual(a.slice().sort(), ['a', 'b', 'c', 'd']);
});

test('内容检查能抓出重复 id、缺知识点、答案不在选项里', () => {
  const good = [{pack: 'p', points: [{id: 'pA', name: 'A', group: 'G'}], items: [mk('x1', 'pA')]}];
  assert.deepEqual(Core.validateContent(good), []);
  const bad = [{pack: 'p', points: [{id: 'pA', name: 'A', group: 'G'}], items: [
    mk('x1', 'pA'), mk('x1', 'pA'), mk('x2', 'nope'), Object.assign(mk('x3', 'pA'), {answer: 'z'}),
    {id: 'x4', points: ['pA'], skill: 'grammar', mode: 'prod', type: 'input', q: 'q', answer: 'あ', accept: ['い'], why: 'w', src: 's'},
  ]}];
  const errs = Core.validateContent(bad).join('\n');
  for (const s of ['id 重复', 'nope 不存在', '正确答案必须刚好是选项里的一个', 'answer 不在 accept 里']) assert.ok(errs.includes(s), s);
});

/* ==================== 学习引擎 ==================== */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 加引擎之前的 replay、focusOrder、buildPlan，照提交 e203b6f 原样抄来当参照：不给配置时新版必须和它一模一样。
function oldReplay(log, beforeDay) {
  const st = new Map();
  for (const r of log) {
    if (beforeDay && r.d >= beforeDay) continue;
    let s = st.get(r.item);
    if (!s) st.set(r.item, s = {interval: 0, due: null, reps: 0, lapses: 0, lastDay: null, tries: 0});
    s.tries++;
    if (s.lastDay === r.d) continue;
    s.lastDay = r.d;
    if (r.ok) { s.interval = Core.nextInterval(s.interval); s.reps++; }
    else { s.interval = 0; s.lapses++; }
    s.due = Core.addDays(r.d, Math.max(1, s.interval));
  }
  return st;
}
function oldFocus(list, width) {
  const map = new Map();
  for (const it of list) { const k = it.points[0]; if (!map.has(k)) map.set(k, []); map.get(k).push(it); }
  const waiting = [...map.values()], active = waiting.splice(0, Math.max(1, width)), out = [];
  while (active.length) {
    for (let i = 0; i < active.length;) {
      const g = active[i];
      out.push(g.shift());
      if (g.length) i++;
      else if (waiting.length) { active[i] = waiting.shift(); i++; }
      else active.splice(i, 1);
    }
  }
  return out;
}
const SK = ['vocab', 'grammar', 'listening'];
function oldBuildPlan(items, log, today, cfg, extra) {
  const before = oldReplay(log, today);
  const tried = new Set(); for (const r of log) if (r.d === today) tried.add(r.item);
  const due = items.filter(i => { const s = before.get(i.id); return s && s.due <= today; });
  due.sort((a, b) => (before.get(a.id).due < before.get(b.id).due ? -1 : before.get(a.id).due > before.get(b.id).due ? 1 : 0));
  const review = due.slice(0, cfg.reviewCap);
  for (const i of due.slice(cfg.reviewCap)) if (tried.has(i.id)) review.push(i);
  const unseen = items.filter(i => !before.has(i.id));
  const target = Math.max(0, cfg.newPerDay + (extra || 0));
  const width = cfg.focus || 3;
  const pools = {}; for (const k of SK) pools[k] = oldFocus(unseen.filter(i => i.skill === k), width);
  const share = Object.assign({vocab: 0.3, listening: 0.25}, cfg.share || {});
  const want = {vocab: Math.round(target * share.vocab), listening: Math.round(target * share.listening)};
  want.grammar = Math.max(0, target - want.vocab - want.listening);
  const take = {}; let left = 0;
  for (const k of SK) { take[k] = Math.min(pools[k].length, want[k]); left += want[k] - take[k]; }
  for (const k of ['grammar', 'vocab', 'listening']) { const add = Math.max(0, Math.min(left, pools[k].length - take[k])); take[k] += add; left -= add; }
  const fresh = {}, have = new Set();
  for (const k of SK) { fresh[k] = pools[k].slice(0, take[k]); for (const i of fresh[k]) have.add(i.id); }
  for (const i of unseen) if (tried.has(i.id) && !have.has(i.id) && fresh[i.skill]) fresh[i.skill].push(i);
  const phases = [
    {key: 'review', name: '热身', items: review}, {key: 'vocab', name: '单词', items: fresh.vocab},
    {key: 'grammar', name: '文法', items: fresh.grammar}, {key: 'listening', name: '听力', items: fresh.listening},
  ].filter(p => p.items.length);
  const picked = fresh.vocab.length + fresh.grammar.length + fresh.listening.length;
  return {phases, total: phases.reduce((n, p) => n + p.items.length, 0), moreNew: unseen.length - picked};
}

// 固定种子的随机数，编出来的记录每次都一样
function rng(seed) {
  let a = seed >>> 0;
  return () => { a += 0x6D2B79F5; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const lis = (id, point, mode = 'recog') => Object.assign(mk(id, point, 'listening', mode), {audio: 'a', script: 's'});
const rx = (d, item, ok, more) => Object.assign({t: 0, d, item, ok}, more || {});
const many = (prefix, point, n, skill = 'grammar', mode = 'recog') => Array.from({length: n}, (_, i) => mk(`${prefix}${i + 1}`, point, skill, mode));

// 编一个学生：每天照课表做题。pOk(题) 给答对的概率；skip(第几天, 随机数) 为真就那天没来；
// half 时有时只做一半；答错后多半会重做；ms 在 2 到 20 秒之间，偶尔走开几分钟；听力题多半带 plays、slow。
function simulate(o) {
  const R = rng(o.seed), log = [];
  const plan = o.plan || ((items, lg, d) => oldBuildPlan(items, lg, d, o.cfg, 0));
  for (let i = 0; i < o.days; i++) {
    const d = Core.addDays(o.start, i);
    if (o.skip && o.skip(i, R)) continue;
    const list = plan(o.items, log, d).phases.flatMap(p => p.items);
    const stop = o.half && R() < 0.2 ? Math.floor(list.length * R()) : list.length;
    for (const it of list.slice(0, stop)) {
      const ok = R() < o.pOk(it), ms = R() < 0.03 ? 300000 : Math.round(2000 + R() * 18000);
      const r = rx(d, it.id, ok, {ans: ok ? 'a' : 'b', ms});
      if (it.skill === 'listening' && R() < 0.7) { r.plays = 1 + Math.floor(R() * 3); r.slow = R() < 0.2 ? 1 : 0; }
      log.push(r);
      if (!ok && R() < 0.8) log.push(rx(d, it.id, true, {ans: 'a', ms: 3000}));
    }
  }
  return log;
}
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
function realItems() {
  const dir = path.join(ROOT, 'content');
  const packs = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
  return Core.mergePacks(packs).items;
}
const sorted = m => [...m].sort((a, b) => (a[0] < b[0] ? -1 : 1));

test('不给配置时课表和加引擎之前一模一样：编出来的记录、真实题库、做到一半、各种配置都比', () => {
  const pool = [...many('a', 'pA', 9), ...many('b', 'pB', 7), ...many('c', 'pC', 5, 'grammar', 'prod'),
    ...many('v', 'pV', 12, 'vocab'), ...many('w', 'pW', 6, 'vocab', 'prod'), lis('l1', 'pL'), lis('l2', 'pL'), lis('l3', 'pL'), lis('l4', 'pM', 'prod')];
  const cases = [
    {items: pool, cfg: {newPerDay: 6, reviewCap: 10}, seed: 1, days: 45},
    {items: pool, cfg: {newPerDay: 4, reviewCap: 5, focus: 1, share: {vocab: 0.5, listening: 0}}, seed: 2, days: 60},
    {items: realItems(), cfg: {newPerDay: 20, reviewCap: 80, focus: 3, share: {vocab: 0.3, listening: 0.25}}, seed: 3, days: 30},
    {items: realItems(), cfg: {newPerDay: 20, reviewCap: 15}, seed: 4, days: 25},
  ];
  let compared = 0;
  for (const c of cases) {
    const R = rng(c.seed + 100);
    const log = simulate({items: c.items, cfg: c.cfg, seed: c.seed, days: c.days, start: D1, half: true,
      pOk: it => (it.points[0] === 'pB' || it.points[0] === 'v-te' ? 0.4 : 0.8), skip: i => i % 9 === 5 || (i > 20 && i < 26)});
    assert.ok(log.length > 100);
    assert.deepEqual(sorted(Core.replay(log)), sorted(oldReplay(log)));
    const cuts = new Set([log.length]); for (let k = 0; k < 25; k++) cuts.add(1 + Math.floor(R() * log.length));
    const lessonsPast = [{points: ['pA', 'v-te'], from: '2020-01-01', until: '2020-01-07'}];
    const variants = [c.cfg, Object.assign({engine: {}}, c.cfg), Object.assign({engine: {weak: false, lessons: [], drill: 'stats'}}, c.cfg),
      Object.assign({engine: {lessons: lessonsPast}}, c.cfg), Object.assign({engine: {drill: 'schedule'}}, c.cfg)];
    for (const k of cuts) {
      const part = log.slice(0, k), last = part[part.length - 1].d;
      for (const today of [last, Core.addDays(last, 1), Core.addDays(last, 40)]) {
        for (const extra of [0, 5]) {
          const want = oldBuildPlan(c.items, part, today, c.cfg, extra);
          for (const v of variants) { assert.deepEqual(Core.buildPlan(c.items, part, today, v, extra), want); compared++; }
        }
      }
    }
  }
  assert.ok(compared > 500, `只比了 ${compared} 次`);
});

test('全新用户：样样都是空的，不出错', () => {
  const w = Core.weakness(items, [], D1);
  assert.equal(w.length, 4);
  for (const p of w) { assert.equal(p.status, 'unknown'); assert.equal(p.reason, '还没练过'); assert.equal(p.n, 0); }
  assert.deepEqual(Core.leeches(items, [], D1), []);
  const ret = Core.retention(items, [], D1);
  assert.deepEqual(ret.all.d7, {n: 0, ok: 0, rate: null});
  assert.deepEqual(ret.grammar.d30, {n: 0, ok: 0, rate: null});
  const fc = Core.forecast(items, [], D1);
  assert.equal(fc.today, 0); assert.equal(fc.days.length, 14); assert.equal(fc.days[0].d, D2); assert.ok(fc.days.every(x => x.n === 0));
  assert.deepEqual(Core.dailyStats([]), []);
  const dr = Core.buildDrill(items, [], D1, cfg);
  assert.equal(dr.total, 0); assert.deepEqual(dr.phases, []); assert.ok(dr.note);
  assert.deepEqual(Core.buildPlan(items, [], D1, Object.assign({engine: {weak: true}}, cfg), 0), oldBuildPlan(items, [], D1, cfg, 0));
});

test('只有两天记录：复习过的知识点能判，只做过一天或作答太少的归为「还看不出来」', () => {
  const pool = [...many('a', 'pA', 6), ...many('b', 'pB', 5), ...many('c', 'pC', 2)];
  const log = [];
  for (const it of pool) log.push(rx(D1, it.id, !['a1', 'a2', 'a3'].includes(it.id)));
  for (const it of pool.filter(i => i.points[0] === 'pA')) log.push(rx(D2, it.id, !['a1', 'a2', 'a4'].includes(it.id)));
  const list = Core.weakness(pool, log, D2), w = new Map(list.map(p => [p.id, p]));
  const a = w.get('pA');
  assert.equal(a.n, 12); assert.equal(a.repeat, 6); assert.equal(a.wrong, 6); assert.equal(a.lapses, 1);
  assert.equal(a.status, 'weak');
  assert.equal(a.reason, '近 7 天 12 次里错 6 次');
  assert.equal(w.get('pB').status, 'unknown'); assert.equal(w.get('pB').reason, '复习只答过 0 次，还看不出来');
  assert.equal(w.get('pC').status, 'unknown'); assert.equal(w.get('pC').reason, '才答了 2 次，还看不出来');
  assert.deepEqual(list.map(p => p.id), ['pA', 'pB', 'pC']);   // 看不出来的排最后
});

test('连续一个月、某个知识点一直错：它排第一，原因说得出错了几次', () => {
  const pool = [...many('a', 'pA', 8), ...many('b', 'pB', 8), ...many('c', 'pC', 8, 'grammar', 'prod'), ...many('v', 'pV', 10, 'vocab')];
  const log = simulate({items: pool, cfg: {newPerDay: 8, reviewCap: 40}, seed: 7, days: 30, start: D1, pOk: it => (it.points[0] === 'pA' ? 0.25 : 0.92)});
  const today = Core.addDays(D1, 29);
  const w = Core.weakness(pool, log, today);
  assert.equal(w[0].id, 'pA'); assert.equal(w[0].status, 'weak');
  assert.match(w[0].reason, /^近 7 天 \d+ 次里错 \d+ 次/);
  assert.ok(w[0].lapses >= 2 && w[0].reason.includes('答对过又错'), w[0].reason);
  for (const p of w.slice(1)) assert.notEqual(p.status, 'weak', p.id + ' ' + p.reason);
  const lee = Core.leeches(pool, log, today);
  const fromA = lee.filter(x => x.item.points[0] === 'pA').length;
  assert.ok(lee.length >= 3 && lee[0].item.points[0] === 'pA' && fromA * 5 >= lee.length * 4, lee.map(x => x.id).join(' '));
});

test('偏慢：和他自己同类题答对时的常态比；超过两分钟的当作走开了，不算慢', () => {
  const pool = [...many('a', 'pA', 10), ...many('b', 'pB', 10)];
  const slowIds = ['b1', 'b2', 'b3', 'b4', 'b5', 'b6'];
  const log = [];
  for (const day of [D1, D2, D3]) for (const it of pool) log.push(rx(day, it.id, true, {ms: slowIds.includes(it.id) ? 30000 : 5000}));
  const w = new Map(Core.weakness(pool, log, D3).map(p => [p.id, p]));
  assert.equal(w.get('pA').slow, 0); assert.equal(w.get('pA').slowOf, 30);
  assert.equal(w.get('pB').slow, 18); assert.equal(w.get('pB').slowOf, 30);
  assert.ok(w.get('pB').reason.includes('答对的 30 次里 18 次明显偏慢'), w.get('pB').reason);
  assert.ok(w.get('pB').score > w.get('pA').score);
  const away = log.map(r => (r.ms === 30000 ? Object.assign({}, r, {ms: 600000}) : r));   // 改成走开了十分钟
  const w2 = new Map(Core.weakness(pool, away, D3).map(p => [p.id, p]));
  assert.equal(w2.get('pB').slow, 0); assert.equal(w2.get('pB').slowOf, 12);
  const few = pool.slice(0, 3).map(it => rx(D1, it.id, true, {ms: 90000}));   // 同类题答对不到 8 次：不判快慢
  assert.equal(Core.weakness(pool, few, D1).find(p => p.id === 'pA').slowOf, 0);
});

test('旧记录没有 plays 和 slow：当作不知道，不当作 0，也不拿来判听力要不要帮忙', () => {
  const pool = [lis('l1', 'pL'), lis('l2', 'pL'), lis('l3', 'pL')];
  const days = [D1, D2, D3, '2026-11-15'];
  const make = more => days.flatMap(d => pool.map(it => rx(d, it.id, true, more ? more(it) : {})));
  const old = Core.weakness(pool, make(), '2026-11-15')[0];
  assert.equal(old.helpOf, 0); assert.equal(old.help, 0);
  assert.ok(!old.reason.includes('听力'));
  const plain = Core.weakness(pool, make(() => ({plays: 1, slow: 0})), '2026-11-15')[0];
  assert.equal(plain.helpOf, 12); assert.equal(plain.help, 0);
  assert.equal(plain.score, old.score);
  const hard = Core.weakness(pool, make(() => ({plays: 4, slow: 1})), '2026-11-15')[0];
  assert.equal(hard.help, 12); assert.ok(hard.score > plain.score);
  assert.ok(hard.reason.includes('听力 12 次里 12 次要重播或放慢'), hard.reason);
  const mixed = make(it => (it.id === 'l1' ? {plays: 3, slow: 0} : {}));   // 新旧记录混在一起：只数有字段的
  const m = Core.weakness(pool, mixed, '2026-11-15')[0];
  assert.equal(m.helpOf, 4); assert.equal(m.help, 4);
});

test('同一天同一题答好几次：只有第一次算作答，重做只进作答次数和用时', () => {
  const log = [rx(D1, 'g1', false, {ans: 'x', ms: 5000}), rx(D1, 'g1', true, {ans: 'a', ms: 2000}), rx(D1, 'g1', true, {ans: 'a', ms: 1000}),
               rx(D2, 'g1', false, {ans: 'x', ms: 4000}), rx(D2, 'g1', true, {ans: 'a', ms: 4000})];
  const p = Core.weakness(items, log, D2).find(x => x.id === 'pA');
  assert.equal(p.n, 2); assert.equal(p.wrong, 2); assert.equal(p.lapses, 0);   // 第一天是重做才答对，不算「答对过」
  const day = Core.dailyStats(log);
  assert.deepEqual(day[0], {d: D1, answers: 3, drill: 0, ms: 8000, untimed: 0, fresh: 1, review: 0, distinct: 1, firstOk: 0});
  assert.deepEqual(day[1], {d: D2, answers: 2, drill: 0, ms: 8000, untimed: 0, fresh: 0, review: 1, distinct: 1, firstOk: 0});
  assert.deepEqual(Core.retention(items, log, D2).grammar.d7, {n: 1, ok: 0, rate: 0});
  const lee = Core.leeches(items, log.concat(rx(D3, 'g1', false, {ans: 'x'})), D3);
  assert.equal(lee[0].misses, 3); assert.equal(lee[0].recent.length, 3); assert.deepEqual(lee[0].common, {ans: 'x', n: 3});
});

test('长期没来：分数不清零，原因改说「一共」并写明多少天没练；拖下来的题都算今天到期', () => {
  const pool = many('a', 'pA', 5);
  const log = [];
  for (const d of [D1, D2, '2026-11-16']) for (const it of pool) log.push(rx(d, it.id, it.id !== 'a1'));
  const later = '2027-01-20';
  // 弱的和稳的放在一起：停练两个月后，两者的分数和停练前一样，不会都被拉向平均
  const two = pool.concat(many('s', 'pS', 5)), log2 = [];
  for (const d of [D1, D2, '2026-11-16']) for (const it of two) log2.push(rx(d, it.id, !['a1', 'a2', 'a3'].includes(it.id)));
  const at = d => new Map(Core.weakness(two, log2, d).map(p => [p.id, p]));
  const then = at('2026-11-16'), now = at(later);
  assert.equal(now.get('pA').status, 'weak'); assert.equal(now.get('pS').status, 'solid');
  assert.equal(now.get('pA').score, then.get('pA').score); assert.equal(now.get('pS').score, then.get('pS').score);
  const p = Core.weakness(pool, log, later)[0];
  assert.notEqual(p.status, 'unknown');
  assert.equal(p.idle, 65);
  assert.match(p.reason, /^一共 15 次里错 3 次/);
  assert.ok(p.reason.includes('已经 65 天没练'));
  assert.ok(!p.reason.includes('近 7 天') && !p.reason.includes('近 30 天'));
  assert.equal(Core.forecast(pool, log, later).today, 5);
  assert.equal(Core.retention(pool, log, later).all.d30.n, 0);
  assert.equal(Core.buildPlan(pool, log, later, Object.assign({engine: {weak: true}}, cfg), 0).phases[0].items.length, 5);
});

test('反复答错的题：答对又忘三次以上，或者总是答错；连续三天答对算记住了', () => {
  const pool = ['x1', 'x2', 'x3', 'x4', 'x5', 'x6'].map(id => mk(id, 'pA'));
  const days = Array.from({length: 12}, (_, i) => Core.addDays(D1, i));
  const seq = {
    x1: [1, 0, 1, 0, 1, 0],                // 答对又忘 3 次
    x2: [0, 0, 0],                         // 从来没答对过
    x3: [1, 0, 1, 0, 1, 0, 1, 1, 1],       // 忘过 3 次，但最近连续三天答对：记住了
    x4: [1, 1, 0, 1, 1],                   // 忘过 1 次：正常
    x5: [1, 0, 1, 0, 1, 1],                // 忘过 2 次、错三成：一个月里碰巧忘两次不算
    x6: [1, 1, 1, 1, 1, 1, 0, 0, 0, 1, 1, 0],   // 12 次错 4 次、忘过 2 次：不到四成，不算
  };
  const log = [];
  for (const [id, s] of Object.entries(seq)) s.forEach((ok, i) => log.push(rx(days[i], id, !!ok, {ans: ok ? 'a' : (id === 'x2' ? 'ふいんき' : 'b' + i)})));
  log.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
  const before = JSON.stringify(log);
  const lee = Core.leeches(pool, log, days[11]);
  assert.deepEqual(lee.map(x => x.id), ['x1', 'x2']);
  assert.equal(lee[0].lapses, 3); assert.equal(lee[0].misses, 3);
  assert.equal(lee[1].misses, 3); assert.equal(lee[1].lapses, 0);
  assert.deepEqual(lee[1].common, {ans: 'ふいんき', n: 3});
  assert.equal(lee[0].common, null);
  assert.deepEqual(lee[0].recent.map(r => [r.ok, r.ans]), [[false, 'b1'], [true, 'a'], [false, 'b3'], [true, 'a'], [false, 'b5']]);
  const all = Core.leeches(pool, log, days[11], {all: true});
  assert.deepEqual(all.map(x => [x.id, x.recovered]), [['x1', false], ['x2', false], ['x3', true]]);
  assert.equal(JSON.stringify(log), before);   // 只读
});

test('留存：只算到期复习时当天第一次作答，分技能、分近 7 天和近 30 天', () => {
  const log = [
    rx('2026-10-20', 'g1', true), rx('2026-10-21', 'g1', true),          // 第二次是到期复习（30 天内，7 天外）
    rx(D1, 'v1', true), rx(D2, 'v1', false), rx(D2, 'v1', true),        // 到期复习答错，重做不算
    rx(D1, 'v2', true), rx(D2, 'v2', true),
    rx(D1, 'g4', true), rx(D2, 'g4', true), rx(D3, 'g4', true),          // 第三次没到期（间隔 3 天）：提前做的不算
  ];
  const r = Core.retention(items, log, D3);
  assert.deepEqual(r.vocab.d7, {n: 2, ok: 1, rate: 0.5});
  assert.deepEqual(r.grammar.d7, {n: 1, ok: 1, rate: 1});
  assert.deepEqual(r.grammar.d30, {n: 2, ok: 2, rate: 1});
  assert.deepEqual(r.all.d30, {n: 4, ok: 3, rate: 0.75});
  assert.equal(r.listening.d7.rate, null);
});

test('未来 14 天到期量、每天用时（单题封顶一分钟）、新学和复习', () => {
  const log = [rx(D1, 'g1', true, {ms: 4000}), rx(D1, 'g2', false, {ms: 600000}), rx(D1, 'g2', true), rx(D1, 'g3', true, {ms: 9000}),
               rx(D2, 'g1', true, {ms: 3000}), rx(D2, 'g4', true, {ms: 2000})];
  const fc = Core.forecast(items, log, D2);
  assert.equal(fc.today, 2);                                           // g2、g3 今天到期还没做
  assert.deepEqual(fc.days.filter(x => x.n).map(x => [x.d, x.n]), [[D3, 1], ['2026-11-16', 1]]);   // g4 明天，g1 隔 3 天
  assert.deepEqual(Core.forecast(items, log, D2, 2).days.map(x => x.n), [1, 0]);
  const ds = Core.dailyStats(log);
  assert.equal(ds[0].ms, 4000 + 60000 + 9000); assert.equal(ds[0].untimed, 1);
  assert.equal(ds[0].fresh, 3); assert.equal(ds[0].firstOk, 2);
  assert.equal(ds[1].fresh, 1); assert.equal(ds[1].review, 1);
});

test('加练的记录：默认只计入统计不动排程；设成正式复习时，答错归零、到期答对升级、提前答对不升级', () => {
  const base = [rx(D1, 'g1', true), rx(D2, 'g1', true)];                // g1 间隔 3 天，2026-11-16 到期
  const drillWrong = base.concat(rx(D3, 'g1', false, {drill: 1}));
  const plain = Core.replay(base).get('g1');
  const s = Core.replay(drillWrong).get('g1');
  assert.equal(s.interval, 3); assert.equal(s.due, '2026-11-16'); assert.equal(s.tries, 3);
  assert.deepEqual(Object.assign({}, s, {tries: 2}), plain);
  const sch = {drill: 'schedule'};
  assert.equal(Core.replay(drillWrong, undefined, sch).get('g1').interval, 0);
  assert.equal(Core.replay(drillWrong, undefined, sch).get('g1').due, '2026-11-15');
  const early = base.concat(rx(D3, 'g1', true, {drill: 1}));
  assert.equal(Core.replay(early, undefined, sch).get('g1').interval, 3);
  const onTime = base.concat(rx('2026-11-16', 'g1', true, {drill: 1}));
  assert.equal(Core.replay(onTime, undefined, sch).get('g1').interval, 7);
  assert.equal(Core.replay(onTime).get('g1').interval, 3);
  assert.equal(Core.replay([rx(D1, 'g9', true, {drill: 1})]).size, 0);  // 没学过的题出现在加练里：不算
  assert.equal(Core.drillMode(undefined), 'stats'); assert.equal(Core.drillMode({drill: 'schedule'}), 'schedule');
  // 加练不进弱项评分（练习不是测验）：同一份记录加上加练，分数不变
  const w0 = Core.weakness(items, base, D3).find(p => p.id === 'pA');
  const w1 = Core.weakness(items, base.concat(rx(D3, 'g1', true, {drill: 1}), rx(D3, 'g2', false, {drill: 1})), D3).find(p => p.id === 'pA');
  assert.deepEqual(w1, w0);
});

test('加练记录不影响正式课表和它的进度；加练有自己的进度', () => {
  const log = [rx(D1, 'v1', true), rx(D1, 'v2', false), rx(D1, 'g1', true), rx(D2, 'g4', true, {drill: 1}), rx(D2, 'g1', true, {drill: 1})];
  const clean = log.filter(r => !r.drill);
  for (const d of [D2, D3]) assert.deepEqual(Core.buildPlan(items, log, d, cfg, 0), oldBuildPlan(items, clean, d, cfg, 0));
  const plan = Core.buildPlan(items, log, D2, cfg, 0);
  assert.equal(Core.sessionState(plan, log, D2).cleared, 0);
  const drill = {phases: [{key: 'drill', name: '加练', items: [items[0], items[3]]}], total: 2};
  const ds = Core.drillState(drill, log, D2);
  assert.equal(ds.cleared, 2); assert.equal(ds.done, true);
  const dl = Core.dailyStats(log);
  assert.equal(dl[1].drill, 2); assert.equal(dl[1].review, 0); assert.equal(dl[1].fresh, 0);
});

// 一个月的记录：pA 一直错，其余基本都对。给加练和排课的测试用。
const POOL = [...many('a', 'pA', 8), ...many('b', 'pB', 8), ...many('c', 'pC', 8), ...many('d', 'pD', 8), ...many('v', 'pV', 10, 'vocab'),
  lis('l1', 'pL'), lis('l2', 'pL'), lis('l3', 'pL'), lis('l4', 'pL'), lis('l5', 'pM'), lis('l6', 'pM')];
const MONTH = simulate({items: POOL, cfg: {newPerDay: 6, reviewCap: 60}, seed: 11, days: 30, start: D1, pOk: it => (it.points[0] === 'pA' ? 0.3 : 0.93)});
const M_END = Core.addDays(D1, 30);

test('加练：挑弱项里做过的题，不挑今天到期还没做的；做到一半刷新还是同一组；下一组接着往下挑', () => {
  const cfgD = {newPerDay: 6, reviewCap: 60, engine: {drillSize: 4}};
  const st = Core.replay(MONTH);
  const d1 = Core.buildDrill(POOL, MONTH, M_END, cfgD);
  assert.equal(d1.total, 4); assert.equal(d1.phases[0].key, 'drill');
  assert.ok(d1.points.includes('pA'));
  for (const it of d1.phases[0].items) {
    assert.ok(st.has(it.id), '没学过的题不进加练');
    assert.ok(st.get(it.id).due > M_END, '今天到期的题留给正式课表');
  }
  assert.ok(d1.phases[0].items.some(it => it.points[0] === 'pA'));
  const after = MONTH.concat(d1.phases[0].items.slice(0, 2).map(it => rx(M_END, it.id, true, {drill: 1})));
  assert.deepEqual(Core.buildDrill(POOL, after, M_END, cfgD), d1);
  assert.equal(Core.drillState(d1, after, M_END).cleared, 2);
  const d2 = Core.buildDrill(POOL, after, M_END, cfgD, {round: 1});
  assert.notDeepEqual(d2.phases[0].items.map(i => i.id), d1.phases[0].items.map(i => i.id));
  const wrongToday = MONTH.concat(rx(M_END, 'b1', false));
  const d3 = Core.buildDrill(POOL, wrongToday, M_END, cfgD, {size: 40});
  assert.ok(d3.phases[0].items.some(i => i.id === 'b1'), '今天第一次就答错的题也挑');
  // 昨天加练全对：今天换一组；今天加练到一半刷新，还是今天这一组
  const next = Core.addDays(M_END, 1), y = d1.phases[0].items.map(i => i.id);
  const log2 = MONTH.concat(y.map(id => rx(M_END, id, true, {drill: 1})));
  const t1 = Core.buildDrill(POOL, log2, next, cfgD).phases[0].items.map(i => i.id);
  assert.equal(t1.length, 4);
  assert.deepEqual(t1.filter(id => y.includes(id)), [], `昨天 ${y}，今天 ${t1}`);
  const log3 = log2.concat(rx(next, t1[0], true, {drill: 1}));
  assert.deepEqual(Core.buildDrill(POOL, log3, next, cfgD).phases[0].items.map(i => i.id), t1);
  // 默认设置下加练记录不动排程：昨天的加练没有改变今天的正式课表
  assert.deepEqual(Core.buildPlan(POOL, log2, next, cfgD, 0), Core.buildPlan(POOL, MONTH, next, cfgD, 0));
});

test('记录里有题库已经删掉的题：各个函数都不出错，也不把它算进去', () => {
  const log = [rx(D1, 'gone', false), rx(D1, 'g1', true), rx(D2, 'gone', false), rx(D2, 'g1', true), rx(D3, 'gone', false, {drill: 1}), rx(D3, 'gone', false)];
  const clean = log.filter(r => r.item !== 'gone');
  const strip = w => w.map(({id, status, score, n, wrong}) => [id, status, score, n, wrong]);
  assert.deepEqual(strip(Core.weakness(items, log, D3)), strip(Core.weakness(items, clean, D3)));
  assert.deepEqual(Core.leeches(items, log, D3), []);
  assert.deepEqual(Core.retention(items, log, D3), Core.retention(items, clean, D3));
  assert.deepEqual(Core.forecast(items, log, D3), Core.forecast(items, clean, D3));
  const on = Object.assign({engine: {weak: true, lessons: [{points: ['pA'], from: D1, until: D3}]}}, cfg);
  assert.deepEqual(Core.buildPlan(items, log, D3, on, 0), Core.buildPlan(items, clean, D3, on, 0));
  assert.deepEqual(Core.buildDrill(items, log, D3, on), Core.buildDrill(items, clean, D3, on));
  assert.equal(Core.dailyStats(log)[2].answers, 2);   // 次数和用时照算
});

test('按弱项排课：复习超过上限时先保弱项；文法新题先开弱的知识点；同一天里课表不变', () => {
  const on = {newPerDay: 6, reviewCap: 4, engine: {weak: true}}, off = {newPerDay: 6, reviewCap: 4};
  // pA 一直错，但最近一次 pA 的题碰巧全对，到期日比别的题晚；之后拖了几天没来，到期的题远超上限
  const X = Core.addDays(M_END, 2), today = Core.addDays(X, 3);
  const log = MONTH.concat(POOL.filter(i => i.points[0] === 'pA').map(it => rx(X, it.id, true)));
  assert.equal(Core.weakness(POOL, log.filter(r => r.d < today), today)[0].id, 'pA');
  const pa = p => p.phases[0].items.filter(i => i.points[0] === 'pA').length;
  const pOn = Core.buildPlan(POOL, log, today, on, 0), pOff = Core.buildPlan(POOL, log, today, off, 0);
  assert.equal(pOn.phases[0].key, 'review');
  assert.ok(pa(pOn) > pa(pOff), `开 ${pa(pOn)}，关 ${pa(pOff)}`);
  assert.equal(pOn.phases[0].items.length, 4);
  const part = log.concat(pOn.phases[0].items.slice(0, 2).map(it => rx(today, it.id, false)));   // 同一天里答了题，还答错
  assert.deepEqual(Core.buildPlan(POOL, part, today, on, 0), pOn);
  // 弱项分在同一天里记住了上一次的结果：换一份记录要重算，不能拿错
  const flipped = log.map(r => (r.d < today ? Object.assign({}, r, {ok: r.item.startsWith('a') ? true : r.item.startsWith('b') ? false : r.ok}) : r));
  const pB = Core.buildPlan(POOL, flipped, today, on, 0);
  assert.ok(pB.phases[0].items.filter(i => i.points[0] === 'pB').length > pOn.phases[0].items.filter(i => i.points[0] === 'pB').length);
  assert.deepEqual(Core.buildPlan(POOL, log, today, on, 0), pOn);
  assert.deepEqual(Core.buildPlan(POOL.slice(), log, today, on, 0), pOn);
  // 新题：pA 还有没出的题，排在新知识点 pE 后面；pA 最弱，开着开关时先开它
  const pool2 = POOL.concat(many('e', 'pE', 4), many('a', 'pA', 12).slice(8));
  const n1 = Core.buildPlan(pool2, MONTH, M_END, Object.assign({}, on, {focus: 1, reviewCap: 99}), 0);
  const n0 = Core.buildPlan(pool2, MONTH, M_END, Object.assign({}, off, {focus: 1, reviewCap: 99}), 0);
  const g = p => p.phases.find(x => x.key === 'grammar').items.map(i => i.id);
  assert.deepEqual(g(n1).slice(0, 4), ['a9', 'a10', 'a11', 'a12']);
  assert.notDeepEqual(g(n0).slice(0, 4), g(n1).slice(0, 4));
});

test('本周课堂：期内这些知识点的新题先出、复习先保；过期或没写日期就不算', () => {
  const pool = [...many('a', 'pA', 4), ...many('b', 'pB', 4), ...many('c', 'pC', 4)];
  const lesson = from => ({newPerDay: 3, reviewCap: 2, focus: 1, engine: {lessons: [{points: ['pC'], from, until: '2026-11-20'}]}});
  assert.deepEqual(ids(Core.buildPlan(pool, [], D2, lesson('2026-11-14'), 0).phases[0].items), ['a1', 'a2', 'a3']);          // 还没开始
  assert.deepEqual(ids(Core.buildPlan(pool, [], '2026-11-16', lesson('2026-11-14'), 0).phases[0].items), ['c1', 'c2', 'c3']);
  assert.deepEqual(ids(Core.buildPlan(pool, [], '2026-11-21', lesson('2026-11-14'), 0).phases[0].items), ['a1', 'a2', 'a3']); // 过期了
  const log = [rx(D1, 'a1', true), rx(D1, 'b1', true), rx(D1, 'c1', true)];   // 三道同一天到期，上限 2，课堂的那道先保
  const rv = Core.buildPlan(pool, log, '2026-11-16', Object.assign(lesson('2026-11-14'), {newPerDay: 0}), 0);
  assert.deepEqual(ids(rv.phases[0].items), ['c1', 'a1']);
  assert.deepEqual([...Core.activeLessons({lessons: [{points: ['pC'], from: D1}]}, '2026-11-18')], ['pC']);   // until 没写：从 from 起一周
  assert.deepEqual([...Core.activeLessons({lessons: [{points: ['pC'], from: D1}]}, '2026-11-19')], []);
  assert.deepEqual([...Core.activeLessons({lessons: [{points: ['pC']}]}, D1)], []);                            // 两个都没写：不算
});

test('用一年：开着按弱项排课，同一天的到期题里弱项排得更前，没有题被一直压着出不来', () => {
  const pool = [];
  for (let p = 0; p < 8; p++) pool.push(...many(`g${p}-`, `pg${p}`, 12));
  pool.push(...many('vv', 'pV1', 15, 'vocab'), ...many('vw', 'pV2', 15, 'vocab', 'prod'));
  for (let i = 1; i <= 10; i++) pool.push(lis(`ll${i}`, i <= 5 ? 'pL1' : 'pL2'));
  // 对错只由「哪道题、哪一天」决定，开关两边遇到同样的情况会答得一样；pg0 只有一半答得对。
  const coin = s => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15; return (h >>> 0) / 4294967296; };
  const absent = i => coin('skip' + i) < 0.15 || (i >= 150 && i < 162);   // 平时一周缺一天左右，中间还断了 12 天
  const base = {newPerDay: 6, reviewCap: 15}, on = Object.assign({engine: {weak: true}}, base);
  const run = c => {
    const log = []; let maxLate = 0, earlier = 0, overflow = 0;
    for (let i = 0; i < 365; i++) {
      if (absent(i)) continue;
      const d = Core.addDays(D1, i), plan = Core.buildPlan(pool, log, d, c, 0), before = Core.replay(log, d);
      if (c.engine) {
        // 同一份记录、同一天，开和关各排一次：开着时复习里 pg0 的题不会更少；题数一样
        const offPlan = Core.buildPlan(pool, log, d, base, 0);
        const rv = p => (p.phases[0] && p.phases[0].key === 'review' ? p.phases[0].items : []);
        const hard = p => rv(p).filter(it => it.points[0] === 'pg0').length;
        assert.equal(rv(plan).length, rv(offPlan).length);
        assert.ok(hard(plan) >= hard(offPlan), `${d}：开 ${hard(plan)}，关 ${hard(offPlan)}`);
        if (hard(plan) > hard(offPlan)) earlier++;
        let due = 0; for (const s of before.values()) if (s.due <= d) due++;
        if (due > base.reviewCap) overflow++;
      }
      for (const it of plan.phases.flatMap(p => p.items)) {
        const s = before.get(it.id); if (s && s.due <= d) maxLate = Math.max(maxLate, Core.dayDiff(s.due, d));
        log.push(rx(d, it.id, coin(it.id + d) < (it.points[0] === 'pg0' ? 0.5 : 0.9)));
      }
    }
    let still = 0; for (const s of Core.replay(log).values()) still = Math.max(still, Core.dayDiff(s.due, Core.addDays(D1, 365)));
    return {maxLate, still, earlier, overflow};
  };
  const a = run(on), b = run(base);
  assert.ok(a.earlier > 0, '超过上限的日子里，至少有几天弱项的题因为开关多排进去');
  assert.ok(a.maxLate <= b.maxLate + 9, `到期后最多拖：开 ${a.maxLate} 天，关 ${b.maxLate} 天`);
  assert.ok(a.still <= b.still + 9, `年底还拖着：开 ${a.still} 天，关 ${b.still} 天`);
  console.log(`一年模拟：超过上限 ${a.overflow} 天，其中 ${a.earlier} 天弱项多排进去；到期后最多拖 开 ${a.maxLate} 天 / 关 ${b.maxLate} 天`);
});

/* ==================== 摸底 ==================== */
import { execFileSync } from 'node:child_process';

// 加摸底之前的 core.js（学习引擎已经在里面），从 git 里原样读出来当参照：开关关着时新版必须和它一模一样。
const BEFORE_PLACEMENT = '08cc46459b6ffb8bd0a1eb45b49f248644790978';   // main 上的提交，app/core.js 和开工时一样
function coreAt(rev) {
  const src = execFileSync('git', ['show', `${rev}:app/core.js`], {cwd: ROOT, encoding: 'utf8'});
  const m = {exports: {}};
  new Function('module', 'exports', src)(m, m.exports);
  return m.exports;
}
const Old = coreAt(BEFORE_PLACEMENT);

// 单词题：同一个词的题有同样的 word；probe 是摸底题，covered 是被摸底题盖住的题
const wq = (id, word, point, more) => Object.assign({id, points: [point], skill: 'vocab', mode: 'recog', type: 'choice', q: word, word,
  options: ['a', 'b'], answer: 'a', why: 'w', src: 's'}, more || {});
// 一个词三道题：摸底题、被盖住的读音选择题、意思题
const word3 = (w, point) => [wq(`${w}-p`, w, point, {probe: 1, type: 'input', accept: ['a'], mode: 'prod'}), wq(`${w}-c`, w, point, {covered: 1}), wq(`${w}-m`, w, point)];
const ON = {placement: true, placeSize: 3};
const cfgOn = more => ({newPerDay: 30, reviewCap: 400, engine: Object.assign({}, ON, more || {})});
const place = (d, item, ok) => rx(d, item, ok, {place: 1});
const fresh = plan => plan.phases.filter(p => p.key !== 'review').flatMap(p => ids(p.items));
const review = plan => (plan.phases[0] && plan.phases[0].key === 'review' ? ids(plan.phases[0].items) : []);

test('摸底的天数：同一个 id 永远同一个数，都在 16 到 30 天，十五个数都用得上', () => {
  const seen = new Set();
  for (let i = 0; i < 3000; i++) {
    const id = `n5-${1000000 + i * 37}-${i % 2 ? 'r' : 'm'}`, g = Core.placeGap(id);
    assert.ok(g >= 16 && g <= 30, `${id} ${g}`); assert.equal(Core.placeGap(id), g); seen.add(g);
  }
  assert.equal(seen.size, 15);
});

test('规则 1：摸底第一次就答对，下一次复习放到 16 到 30 天后；到期再答对接着往 35 天走', () => {
  const pool = word3('猫', 'pW');
  const g = Core.placeGap('猫-p'), log = [place(D1, '猫-p', true)];
  const s = Core.replay(log, undefined, ON, pool).get('猫-p');
  assert.equal(s.interval, g); assert.equal(s.due, Core.addDays(D1, g)); assert.equal(s.reps, 1);
  const later = log.concat(rx(s.due, '猫-p', true));
  assert.equal(Core.replay(later, undefined, ON, pool).get('猫-p').interval, 35);
  // 不是第一条记录的 place 不算；开关关着、或者没给题库，都照普通记录算
  assert.equal(Core.replay([rx(D1, '猫-p', false), place(D2, '猫-p', true)], undefined, ON, pool).get('猫-p').interval, 1);
  assert.equal(Core.replay(log).get('猫-p').interval, 1);
  assert.equal(Core.replay(log, undefined, ON).get('猫-p').interval, 1);
  assert.equal(Core.replay(log, undefined, {placement: false}, pool).get('猫-p').interval, 1);
});

test('规则 2：认得的词，盖住的题一直不出；其余的题从摸底那天加上摸底题的天数起才出，第一次就答对也放到 16 到 30 天后', () => {
  const pool = [...word3('猫', 'pW'), wq('v-x', 'x', 'pX')];
  const g = Core.placeGap('猫-p'), open = Core.addDays(D1, g), log = [place(D1, '猫-p', true)];
  for (const d of [D2, Core.addDays(open, -1)]) assert.deepEqual(fresh(Core.buildPlan(pool, log, d, cfgOn(), 0)), ['v-x']);
  const atOpen = Core.buildPlan(pool, log, open, cfgOn(), 0);
  assert.deepEqual(review(atOpen), ['猫-p']); assert.deepEqual(fresh(atOpen).sort(), ['v-x', '猫-m']);
  // 摸底题到期那天先复习、往后挪，放出的日子不跟着挪
  const after = log.concat(rx(open, '猫-p', true));
  assert.deepEqual(fresh(Core.buildPlan(pool, after, Core.addDays(open, 1), cfgOn(), 0)).sort(), ['v-x', '猫-m']);
  const okM = after.concat(rx(Core.addDays(open, 1), '猫-m', true));
  const sm = Core.replay(okM, undefined, ON, pool).get('猫-m');
  assert.equal(sm.interval, Core.placeGap('猫-m')); assert.equal(sm.due, Core.addDays(open, 1 + Core.placeGap('猫-m')));
  const noM = after.concat(rx(Core.addDays(open, 1), '猫-m', false));
  assert.equal(Core.replay(noM, undefined, ON, pool).get('猫-m').interval, 0);
  // 盖住的题过多久都不出
  for (let k = 0; k < 400; k += 37) assert.ok(!fresh(Core.buildPlan(pool, okM, Core.addDays(D1, k), cfgOn(), 0)).includes('猫-c'));
  // 知识点的熟练度不算那道一直不出的题
  const pt = [{id: 'pW', name: 'W', group: 'G'}];
  assert.equal(Core.pointStats(pt, pool, Core.replay(log, undefined, ON, pool), D2).get('pW').n, 2);
  assert.equal(Core.pointStats(pt, pool, Core.replay(log), D2).get('pW').n, 3);
});

test('规则 2：认得的词后来答错了，就不再算认得，其余的题（含盖住的）照普通新题出，答对也照常从 1 天起', () => {
  const pool = word3('猫', 'pW');
  const open = Core.addDays(D1, Core.placeGap('猫-p')), log = [place(D1, '猫-p', true), rx(open, '猫-p', false)];
  const next = Core.addDays(open, 1), plan = Core.buildPlan(pool, log, next, cfgOn(), 0);
  assert.deepEqual(review(plan), ['猫-p']); assert.deepEqual(fresh(plan).sort(), ['猫-c', '猫-m']);
  const s = Core.replay(log.concat(rx(next, '猫-m', true)), undefined, ON, pool).get('猫-m');
  assert.equal(s.interval, 1);
  // 加练里答错也算答错
  const drillWrong = [place(D1, '猫-p', true), rx(D3, '猫-p', false, {drill: 1})];
  assert.deepEqual(fresh(Core.buildPlan(pool, drillWrong, Core.addDays(D3, 1), cfgOn(), 0)).sort(), ['猫-c', '猫-m']);
});

test('规则 3：摸底答错，明天照常复习；这个词其余的题排到新单词最前面，按摸底的先后', () => {
  const pool = [...many('v', 'pV', 4, 'vocab'), ...word3('猫', 'pW1'), ...word3('犬', 'pW2'), ...word3('鳥', 'pW3')];
  const log = [place(D1, '犬-p', false), place(D1, '鳥-p', true), place(D1, '猫-p', false)];
  const plan = Core.buildPlan(pool, log, D2, cfgOn(), 0);
  assert.deepEqual(review(plan).sort(), ['犬-p', '猫-p'].sort());
  const vocab = ids(plan.phases.find(p => p.key === 'vocab').items);
  assert.deepEqual(vocab.slice(0, 4), ['犬-c', '犬-m', '猫-c', '猫-m']);
  assert.ok(!vocab.some(id => id.startsWith('鳥')));
  assert.deepEqual(vocab.slice(4).sort(), ['v1', 'v2', 'v3', 'v4']);
  // 新题名额照样算：只给 3 个单词名额时，排前面的先占
  const small = Core.buildPlan(pool, log, D2, {newPerDay: 3, reviewCap: 10, share: {vocab: 1, listening: 0}, engine: ON}, 0);
  assert.deepEqual(ids(small.phases.find(p => p.key === 'vocab').items), ['犬-c', '犬-m', '猫-c']);
});

test('规则 4：还没摸过底的词，它的题都不进课表；摸底题从不当新题出', () => {
  const pool = [...many('v', 'pV', 3, 'vocab'), ...many('g', 'pG', 3), ...word3('猫', 'pW'), ...word3('犬', 'pW')];
  const plan = Core.buildPlan(pool, [], D1, cfgOn(), 0);
  assert.deepEqual(fresh(plan).sort(), ['g1', 'g2', 'g3', 'v1', 'v2', 'v3']);
  assert.equal(plan.moreNew, 0);   // 「再来一组」也加不出摸底那些词的题
  const later = Core.buildPlan(pool, [place(D1, '猫-p', false)], D2, cfgOn(), 0);
  assert.ok(!fresh(later).includes('猫-p') && !fresh(later).some(id => id.startsWith('犬')));
  // 摸底题是当普通题做过的（开关关着时做的）：这个词照旧
  const before = [rx(D1, '犬-p', true)];
  assert.deepEqual(fresh(Core.buildPlan(pool, before, D2, cfgOn(), 0)).filter(id => id.startsWith('犬')).sort(), ['犬-c', '犬-m']);
});

test('规则 5：摸底一组按题库的先后取还没摸过的摸底题；做到一半刷新还是同一组，不重问；一天可以连做几组', () => {
  const pool = [];
  for (const w of ['一', '二', '三', '四', '五', '六', '七']) pool.push(...word3(w, 'pW'));
  const c = cfgOn();
  let g = Core.buildPlacement(pool, [], D1, c);
  assert.deepEqual(ids(g.phases[0].items), ['一-p', '二-p', '三-p']); assert.equal(g.left, 7); assert.equal(g.moreNew, 4); assert.equal(g.phases[0].key, 'place');
  const log = [place(D1, '一-p', true), place(D1, '二-p', false)];
  g = Core.buildPlacement(pool, log, D1, c);
  assert.deepEqual(ids(g.phases[0].items), ['一-p', '二-p', '三-p']); assert.equal(g.left, 5);
  let st = Core.placeState(g, log, D1);
  assert.deepEqual(ids(st.phases[0].queue), ['三-p']);   // 答错的不重问
  assert.equal(st.cleared, 2); assert.equal(st.known, 1); assert.equal(st.unknown, 1); assert.equal(st.done, false);
  assert.deepEqual(st.wrongItems, ['二-p']);
  log.push(place(D1, '三-p', true));
  st = Core.placeState(g, log, D1);
  assert.equal(st.done, true); assert.equal(st.cur, -1); assert.equal(st.combo, 1);
  g = Core.buildPlacement(pool, log, D1, c);
  assert.deepEqual(ids(g.phases[0].items), ['四-p', '五-p', '六-p']); assert.equal(g.left, 4);
  log.push(place(D1, '四-p', true));
  g = Core.buildPlacement(pool, log, D2, c);   // 第二天从还没摸的接着切
  assert.deepEqual(ids(g.phases[0].items), ['五-p', '六-p', '七-p']);
  assert.equal(Core.buildPlacement(pool, log, D2, {newPerDay: 3, reviewCap: 3, engine: {placement: true}}).total, 3);   // placeSize 没写就是 40，只剩 3 个
  // 关着时没有摸底
  assert.deepEqual(Core.buildPlacement(pool, [], D1, {newPerDay: 3, reviewCap: 3}), {phases: [], total: 0, moreNew: 0, left: 0});
  // 摸底不占每天的新题名额：做了摸底，今天的课表一样
  const more = pool.concat(many('v', 'pV', 5, 'vocab'));
  assert.deepEqual(Core.buildPlan(more, log, D1, cfgOn(), 0), Core.buildPlan(more, [], D1, cfgOn(), 0));
});

test('规则 6：摸底的记录不算今天课表的进度、不算弱项和难题、不算新学；连续天数照算；之后的复习照常算', () => {
  const pool = [...many('v', 'pV', 3, 'vocab'), ...word3('猫', 'pW'), ...word3('犬', 'pW')];
  const c = cfgOn(), log = [place(D1, '猫-p', false), place(D1, '犬-p', true), rx(D1, 'v1', true)];
  const plan = Core.buildPlan(pool, log, D1, c, 0);
  const s = Core.sessionState(plan, log, D1, c.engine);
  assert.equal(s.answered, 1); assert.equal(s.cleared, 1); assert.equal(s.combo, 1); assert.deepEqual(s.wrongItems, []);
  assert.equal(Core.sessionState(plan, log, D1).answered, 3);   // 不给 eng 时照旧（当作开关关着）
  assert.equal(Core.streak([place(D1, '猫-p', true)], D1), 1);
  // 弱项：只有摸底的作答时一次都不算；之后的复习不当第一次见
  assert.equal(Core.weakness(pool, log, D1, c.engine).find(p => p.id === 'pW').n, 0);
  const more = log.concat(rx(D2, '猫-p', false), rx(D3, '猫-p', false), rx('2026-11-15', '猫-p', false));
  const w1 = Core.weakness(pool, more, '2026-11-15', c.engine).find(p => p.id === 'pW');
  assert.equal(w1.n, 3); assert.equal(w1.repeat, 3);
  assert.equal(Core.weakness(pool, more, '2026-11-15').find(p => p.id === 'pW').n, 5);
  // 难题：摸底那一次不算进错的次数
  const lee = Core.leeches(pool, more.concat(rx('2026-11-16', '猫-p', true)), '2026-11-16', {all: true}, c.engine);
  assert.deepEqual(lee.map(x => [x.id, x.n, x.misses]), [['猫-p', 4, 3]]);
  // 每天统计：摸底只进作答次数和 place，不算新学；那道题第二天的作答算复习
  const ds = Core.dailyStats(more, c.engine);
  assert.deepEqual([ds[0].answers, ds[0].place, ds[0].fresh, ds[0].distinct], [3, 2, 1, 1]);
  assert.deepEqual([ds[1].fresh, ds[1].review], [0, 1]);
  assert.equal(Core.dailyStats(more)[0].fresh, 3); assert.equal(Core.dailyStats(more)[0].place, undefined);
  // 加练不挑今天摸底答错的题
  assert.equal(Core.buildDrill(pool, log, D1, c).total, 0);
  // 留存：摸底认得的词到期复习时照常算
  const due = Core.addDays(D1, Core.placeGap('猫-p'));
  const ret = Core.retention(pool, [place(D1, '猫-p', true), rx(due, '猫-p', true)], due, c.engine);
  assert.deepEqual(ret.vocab.d7, {n: 1, ok: 1, rate: 1});
});

test('规则 7：摸底认得的词不加进「学会」，后来复习也答对也不算；另外报摸了多少、认得多少、还剩多少', () => {
  const pool = [...word3('猫', 'pW'), ...word3('犬', 'pW'), ...word3('鳥', 'pW'), wq('v1', '本', 'pV')];
  const c = cfgOn(), log = [place(D1, '猫-p', true), place(D1, '犬-p', false), place(D1, '鳥-p', true)];
  for (const id of ['犬-p', '犬-c', '犬-m', 'v1']) log.push(rx(D2, id, true));
  let d = D2;
  for (let k = 0; k < 4; k++) { d = Core.addDays(d, 20); for (const id of ['犬-p', '犬-c', '犬-m', 'v1', '猫-p', '猫-m', '鳥-p', '鳥-m']) log.push(rx(d, id, true)); }
  const st = Core.replay(log, undefined, c.engine, pool), ws = Core.wordStats(pool, st);
  assert.equal(ws.collected, 4); assert.equal(ws.placed, 2);
  assert.equal(ws.learned, 2);   // 犬（摸底答错后学会）和 本；猫、鳥 是摸底认得的，不再加
  const rep = Core.planReport(PLAN, ws, '2027-01-01');
  assert.equal(rep.learned, PLAN.baselineWords + 2);
  assert.deepEqual(Core.placementStats(pool, log, c.engine), {words: 3, probed: 3, known: 2, unknown: 1, lost: 0, other: 0, left: 0});
  assert.deepEqual(Core.placementStats(pool, [place(D1, '猫-p', true), rx(D3, '猫-p', false)], c.engine), {words: 3, probed: 1, known: 1, unknown: 0, lost: 1, other: 0, left: 2});
  assert.equal(Core.placementStats(pool, log, null), null);
  // 认得后来又答错：这个词就照普通的词算，可以学会
  assert.equal(Core.wordStats(pool, Core.replay([place(D1, '猫-p', true), rx(D3, '猫-p', false)], undefined, c.engine, pool)).placed, 0);
});

test('四百道摸底题同一天答对：之后每天到期的只占一小部分，头 15 天一道都不到期', () => {
  const pool = [];
  for (let i = 0; i < 400; i++) pool.push(...word3(`w${1000 + i * 7}`, `pW${i % 10}`));
  const log = pool.filter(i => i.probe).map(i => place(D1, i.id, true));
  const fc = Core.forecast(pool, log, D1, 40, ON);
  const counts = fc.days.map(x => x.n), max = Math.max(...counts);
  assert.equal(counts.reduce((a, b) => a + b, 0), 400);
  assert.ok(counts.slice(0, 15).every(n => n === 0));
  assert.ok(max <= 40, `最多的一天 ${max} 道（${counts.join(' ')}）`);
  // 之后照课表做一个半月，全答对：每天的复习也没有哪天堆起来
  const c = Object.assign(cfgOn(), {newPerDay: 30, reviewCap: 1000});
  let peak = 0;
  for (let k = 1; k <= 45; k++) {
    const day = Core.addDays(D1, k), plan = Core.buildPlan(pool, log, day, c, 0);
    peak = Math.max(peak, review(plan).length);
    for (const it of plan.phases.flatMap(p => p.items)) log.push(rx(day, it.id, true));
  }
  assert.ok(peak <= 70, `复习最多的一天 ${peak} 道`);
  console.log(`四百道摸底题：到期最多的一天 ${max} 道；之后一个半月复习最多的一天 ${peak} 道`);
});

test('开关关着：带 place 的记录当普通记录算，带 probe 的题照常进课表', () => {
  const pool = [...many('v', 'pV', 2, 'vocab'), ...word3('猫', 'pW')];
  const log = [place(D1, '猫-p', true), place(D1, '猫-c', false)];
  for (const eng of [undefined, {}, {placement: false, placeSize: 40}, {weak: true, drill: 'schedule'}]) {
    const c = Object.assign({newPerDay: 10, reviewCap: 10}, eng ? {engine: eng} : {});
    assert.deepEqual(Core.buildPlan(pool, log, D2, c, 0), Old.buildPlan(pool, log, D2, c, 0));
    assert.deepEqual(sorted(Core.replay(log, undefined, eng, pool)), sorted(Old.replay(log, undefined, eng)));
    assert.ok(Core.buildPlan(pool, [], D1, c, 0).phases[0].items.some(i => i.id === '猫-p'));
    assert.equal(Core.replay(log, undefined, eng, pool).place, undefined);
  }
});

test('开关关着时和加摸底之前一模一样：编出来的记录（混着加练和摸底的记录）、真实题库、引擎开着的各种配置都比', () => {
  const syn = [...many('a', 'pA', 9), ...many('b', 'pB', 7), ...many('v', 'pV', 12, 'vocab'), lis('l1', 'pL'), lis('l2', 'pL'), lis('l3', 'pM', 'prod')];
  for (let i = 0; i < 12; i++) syn.push(...word3(`w${i}`, `pW${i % 3}`));
  const lessons = [{points: ['pA', 'pW1', 'n5w-02'], from: D1}];
  const engs = [undefined, {}, {placement: false}, {weak: true, drill: 'schedule', drillSize: 10, placement: false, placeSize: 40},
                {weak: true, drill: 'stats'}, {lessons, drill: 'schedule'}];
  const cases = [
    {items: syn, base: {newPerDay: 8, reviewCap: 12}, seed: 21, days: 40, cuts: 10},
    {items: realItems(), base: {newPerDay: 60, reviewCap: 250, focus: 3, share: {vocab: 0.5, listening: 0.2}}, seed: 22, days: 14, cuts: 4},
  ];
  assert.ok(cases[1].items.some(i => i.probe), '真实题库里要有带 probe 的题');
  let compared = 0;
  for (const c of cases) {
    const R = rng(c.seed), runCfg = Object.assign({engine: {weak: true, drill: 'schedule'}}, c.base);
    const raw = simulate({items: c.items, cfg: runCfg, seed: c.seed, days: c.days, start: D1, half: true,
      plan: (its, lg, d) => Old.buildPlan(its, lg, d, runCfg, 0), pOk: it => (it.points[0] === 'pB' ? 0.4 : 0.85), skip: i => i % 7 === 4});
    // 混进加练和摸底的记录：有的作答带上 place，有的题当天再加练一次
    const log = [];
    for (const r of raw) {
      log.push(R() < 0.15 ? Object.assign({}, r, {place: 1}) : r);
      if (R() < 0.08) log.push(rx(r.d, r.item, R() < 0.6, {drill: 1, ms: 4000}));
    }
    assert.ok(log.some(r => r.place) && log.some(r => r.drill));
    const cuts = new Set([log.length]); for (let k = 0; k < c.cuts; k++) cuts.add(1 + Math.floor(R() * log.length));
    const pts = [...new Set(c.items.flatMap(i => i.points))].map(id => ({id, name: id, group: 'G'}));
    for (const k of cuts) {
      const part = log.slice(0, k), last = part[part.length - 1].d;
      for (const today of [last, Core.addDays(last, 1), Core.addDays(last, 30)]) {
        for (const eng of engs) {
          const cf = Object.assign({}, c.base, eng ? {engine: eng} : {});
          const p = Core.buildPlan(c.items, part, today, cf, 3);
          assert.deepEqual(p, Old.buildPlan(c.items, part, today, cf, 3));
          assert.deepEqual(Core.sessionState(p, part, today, eng), Old.sessionState(p, part, today));
          const st = Core.replay(part, undefined, eng, c.items), ost = Old.replay(part, undefined, eng);
          assert.deepEqual(sorted(st), sorted(ost));
          assert.deepEqual(sorted(Core.replay(part, today, eng, c.items)), sorted(Old.replay(part, today, eng)));
          assert.deepEqual(Core.wordStats(c.items, st), Old.wordStats(c.items, ost));
          assert.deepEqual(Core.pointStats(pts, c.items, st, today), Old.pointStats(pts, c.items, ost, today));
          assert.deepEqual(Core.forecast(c.items, part, today, 20, eng), Old.forecast(c.items, part, today, 20, eng));
          assert.deepEqual(Core.retention(c.items, part, today, eng), Old.retention(c.items, part, today, eng));
          assert.deepEqual(Core.dailyStats(part, eng), Old.dailyStats(part));
          assert.deepEqual(Core.buildDrill(c.items, part, today, cf, {round: 1}), Old.buildDrill(c.items, part, today, cf, {round: 1}));
          compared++;
        }
        assert.deepEqual(Core.weakness(c.items, part, today, {placement: false}), Old.weakness(c.items, part, today));
        assert.deepEqual(Core.leeches(c.items, part, today, {all: true}, {}), Old.leeches(c.items, part, today, {all: true}));
      }
    }
  }
  assert.ok(compared > 200, `只比了 ${compared} 次`);
});

/* ==================== 自选练习（buildDrill 的范围和技能）、估时间 ==================== */
// 加自选练习之前的 core.js：不给范围和技能时，buildDrill 要和它一模一样
const BEFORE_CUSTOM = 'b11a267d302dce1eae9e4720c953a1486b45a345';   // main 上合并 N4 单词题库的那次提交，app/core.js 和开工时一样
const OldD = coreAt(BEFORE_CUSTOM);

test('自选练习：不给范围和技能时，加练和之前一模一样（编出来的记录、真实题库、几种配置）', () => {
  const syn = [...POOL]; for (let i = 0; i < 12; i++) syn.push(...word3(`w${i}`, `pW${i % 3}`));
  const engs = [undefined, {}, {drillSize: 4}, {weak: true, drill: 'schedule', drillSize: 10, placement: true, placeSize: 40},
                {weak: true, drill: 'stats'}, {lessons: [{points: ['pA', 'n5w-02'], from: D1}], drill: 'schedule'}];
  const cases = [{items: syn, seed: 31, days: 35, base: {newPerDay: 8, reviewCap: 40}}, {items: realItems(), seed: 32, days: 8, base: {newPerDay: 60, reviewCap: 250}}];
  let compared = 0;
  for (const c of cases) {
    const R = rng(c.seed), runCfg = Object.assign({engine: {weak: true, drill: 'schedule'}}, c.base);
    const raw = simulate({items: c.items, cfg: runCfg, seed: c.seed, days: c.days, start: D1, half: true,
      plan: (its, lg, d) => OldD.buildPlan(its, lg, d, runCfg, 0), pOk: it => (it.points[0] === 'pA' ? 0.3 : 0.85)});
    const log = [];
    for (const r of raw) { log.push(R() < 0.1 ? Object.assign({}, r, {place: 1}) : r); if (R() < 0.1) log.push(rx(r.d, r.item, R() < 0.6, {drill: 1, ms: 4000})); }
    const cuts = new Set([log.length]); for (let k = 0; k < 5; k++) cuts.add(1 + Math.floor(R() * log.length));
    for (const k of cuts) {
      const part = log.slice(0, k), last = part[part.length - 1].d;
      for (const today of [last, Core.addDays(last, 1)]) for (const eng of engs) {
        const cf = Object.assign({}, c.base, eng ? {engine: eng} : {});
        for (const o of [undefined, {}, {round: 1}, {round: 3, size: 5}, {size: 40}]) {
          assert.deepEqual(Core.buildDrill(c.items, part, today, cf, o), OldD.buildDrill(c.items, part, today, cf, o));
          compared++;
        }
      }
    }
  }
  assert.ok(compared > 200, `只比了 ${compared} 次`);
});

test('自选练习：弱项按技能挑、全部是学过的所有题；只出学过的、今天到期的不出、今天加练过的不再出', () => {
  const cfgD = {newPerDay: 6, reviewCap: 60, engine: {drillSize: 4}};
  const st = Core.replay(MONTH);
  const weakAll = Core.buildDrill(POOL, MONTH, M_END, cfgD, {size: Infinity});
  for (const skill of ['vocab', 'grammar', 'listening']) {
    const w = Core.buildDrill(POOL, MONTH, M_END, cfgD, {scope: 'weak', skill, size: Infinity});
    assert.deepEqual(w.phases.flatMap(p => p.items).map(i => i.id).sort(), weakAll.phases[0].items.filter(i => i.skill === skill).map(i => i.id).sort(), '弱项按技能分开，合起来就是原来的加练');
    if (w.total) { assert.equal(w.phases[0].key, skill); assert.equal(w.phases[0].name, {vocab: '单词', grammar: '文法', listening: '听力'}[skill]); }
    const a = Core.buildDrill(POOL, MONTH, M_END, cfgD, {scope: 'all', skill, size: Infinity});
    const want = POOL.filter(i => i.skill === skill && st.has(i.id) && st.get(i.id).due > M_END).map(i => i.id).sort();
    assert.deepEqual(a.phases.flatMap(p => p.items).map(i => i.id).sort(), want, '全部：学过的、今天没到期的都在');
    assert.ok(a.total >= w.total);
  }
  // 一组 10 题；做完几题以后再要一组，做过的不再出
  const g1 = Core.buildDrill(POOL, MONTH, M_END, cfgD, {scope: 'all', skill: 'grammar', size: 10});
  assert.equal(g1.total, 10);
  const done = g1.phases[0].items.slice(0, 3).map(it => rx(M_END, it.id, it.id !== g1.phases[0].items[0].id, {drill: 1}));
  const after = MONTH.concat(done);
  assert.equal(Core.drillState(g1, after, M_END).cleared, 2, '答错的那题还没过');
  const g2 = Core.buildDrill(POOL, after, M_END, cfgD, {scope: 'all', skill: 'grammar', size: 10});
  assert.deepEqual(g2.phases[0].items.filter(i => done.some(r => r.item === i.id)), [], '今天加练过的题不再出');
  assert.equal(Core.drillState(g2, after, M_END).cleared, 0, '新的一组从 0 起');
  // 本周课堂：只出正在生效的课里的知识点
  const wk = {newPerDay: 6, reviewCap: 60, engine: {lessons: [{points: ['pB'], from: Core.addDays(M_END, -2)}]}};
  const w = Core.buildDrill(POOL, MONTH, M_END, wk, {scope: 'week', skill: 'grammar', size: Infinity});
  assert.ok(w.total > 0 && w.phases[0].items.every(i => i.points.includes('pB')));
  assert.equal(Core.buildDrill(POOL, MONTH, M_END, cfgD, {scope: 'week', skill: 'grammar'}).total, 0, '没有本周课堂时没有题');
  // 没学过的题一道都不出
  assert.equal(Core.buildDrill(POOL, [], D1, cfgD, {scope: 'all', skill: 'vocab'}).total, 0);
});

test('估时间：单词 12 秒、文法 13 秒、听力 18 秒；题数和分钟互换对得上', () => {
  assert.deepEqual(Core.SEC, {vocab: 12, grammar: 13, listening: 18});
  for (const k of ['vocab', 'grammar', 'listening']) {
    assert.equal(Core.minutesOf(Core.itemsIn(5, k), k), 5);
    assert.ok(Core.minutesOf(10, k) < Core.minutesOf(20, k));
  }
  assert.equal(Core.itemsIn(5, 'vocab'), 25); assert.equal(Core.itemsIn(5, 'listening'), 17);
  assert.equal(Core.minutesOf(1, 'vocab'), 1, '最少一分钟');
  assert.equal(Core.minutesFor([...many('x', 'p', 30, 'vocab'), ...many('y', 'p', 10, 'listening')]), 9);   // 360 + 180 秒
});

/* ==================== 学习页的「练这 N 题」（buildDrill 的 ids）、按词分组 ==================== */
const OldI = coreAt('acb126f605d9e6df4273b445d87858f9174e7eec');   // 加 ids 之前的 core.js（main 上第三段开工时）
test('练这 N 题：只出给的这几道题里学过的、今天没到期的、今天没加练过的；给全集时和「全部」一样，给子集时是交集', () => {
  const cfgD = {newPerDay: 6, reviewCap: 60, engine: {drillSize: 4}};
  const st = Core.replay(MONTH);
  const ids = it => it.phases.flatMap(p => p.items).map(i => i.id);
  const all = Core.buildDrill(POOL, MONTH, M_END, cfgD, {scope: 'all', size: Infinity});
  assert.deepEqual(ids(Core.buildDrill(POOL, MONTH, M_END, cfgD, {ids: POOL.map(i => i.id), size: Infinity})), ids(all), '全集等于全部');
  // 一个知识点：交集，先后和「全部」里的先后一样；没做过的、今天到期的都不出
  const pB = POOL.filter(i => i.points.includes('pB')).map(i => i.id);
  const b = Core.buildDrill(POOL, MONTH, M_END, cfgD, {ids: pB, size: Infinity});
  const want = ids(all).filter(id => pB.includes(id));
  assert.ok(want.length > 0);
  assert.equal(want.length, pB.filter(id => st.has(id) && st.get(id).due > M_END).length, '学过的、今天没到期的都在');
  assert.deepEqual(ids(b), want);
  assert.ok(ids(b).every(id => st.has(id) && st.get(id).due > M_END), '只出学过的、今天没到期的');
  assert.equal(b.phases[0].key, 'grammar', '都是文法：阶段按技能命名');
  assert.equal(b.total, want.length);
  // Set 也行；混着技能时阶段叫加练
  const mixed = [...pB, ...POOL.filter(i => i.skill === 'vocab').map(i => i.id)];
  const m = Core.buildDrill(POOL, MONTH, M_END, cfgD, {ids: new Set(mixed), size: Infinity});
  assert.deepEqual(ids(m), ids(all).filter(id => mixed.includes(id)));
  if (m.phases[0].items.some(i => i.skill !== m.phases[0].items[0].skill)) assert.equal(m.phases[0].key, 'drill');
  // 做过几题以后：今天加练过的不再出，进度从 0 起
  const done = b.phases[0].items.slice(0, 2).map(it => rx(M_END, it.id, true, {drill: 1}));
  const after = MONTH.concat(done), b2 = Core.buildDrill(POOL, after, M_END, cfgD, {ids: pB, size: Infinity});
  assert.deepEqual(ids(b2), want.slice(2));
  assert.equal(Core.drillState(b2, after, M_END).cleared, 0);
  // 没做过的题一道都不出；空的、不存在的 id 也不出
  assert.equal(Core.buildDrill(POOL, [], D1, cfgD, {ids: pB, size: Infinity}).total, 0);
  assert.equal(Core.buildDrill(POOL, MONTH, M_END, cfgD, {ids: [], size: Infinity}).total, 0);
  assert.equal(Core.buildDrill(POOL, MONTH, M_END, cfgD, {ids: ['没有这题'], size: Infinity}).total, 0);
  // 不给 ids 时和加这个选项之前一模一样（自选练习的几种也比）
  for (const o of [undefined, {}, {round: 2}, {scope: 'all', skill: 'grammar', size: 7}, {scope: 'weak', size: Infinity}, {scope: 'all', size: Infinity}, {skill: 'vocab'}])
    for (const lg of [MONTH, after]) assert.deepEqual(Core.buildDrill(POOL, lg, M_END, cfgD, o), OldI.buildDrill(POOL, lg, M_END, cfgD, o));
});

test('按词分组：有 word 看 word，没有看题干；和对照计划数的词一样多；真实题库里一个词的题都在同一个知识点里', () => {
  const its = [mk('x1', 'pV', 'vocab'), Object.assign(mk('x2', 'pV', 'vocab'), {word: 'x1'}), mk('x3', 'pV', 'vocab'), mk('g1', 'pA')];
  its[0].q = 'x1'; its[2].q = 'x3';
  const g = Core.wordGroups(its);
  assert.deepEqual([...g.keys()], ['x1', 'x3']);
  assert.deepEqual(g.get('x1').map(i => i.id), ['x1', 'x2']);
  const real = realItems(), rg = Core.wordGroups(real);
  assert.equal(rg.size, Core.wordStats(real, Core.replay([])).collected);
  for (const [w, list] of rg) {
    assert.ok(list.every(i => Core.wordKey(i) === w));
    assert.equal(new Set(list.map(i => i.points[0])).size, 1, `${w} 的题分在了几个知识点里`);
  }
});

/* ==================== 学习页的讲解 ==================== */
test('讲解的内容检查：篇幅超了、一条写了两句、没有出处、表格栏数不齐都要拦下', () => {
  const pack = learn => [{pack: 'p', points: [{id: 'pA', name: 'A', group: 'G', learn}, {id: 'pB', name: 'B', group: 'G'}], items: [mk('x1', 'pA'), mk('x2', 'pB')]}];
  const ok = {what: ['一句话。'], rule: {head: ['甲', '乙'], rows: [['一', ['あ', 'い']]]}, warn: ['一条。'], tip: '背法。', see: ['pB'],
              prov: {what: ['笔记'], rule: '笔记', warn: ['笔记'], tip: '笔记'}};
  assert.deepEqual(Core.validateContent(pack(ok)), []);
  const errs = l => Core.validateContent(pack(Object.assign({}, ok, l))).join('\n');
  assert.match(errs({what: ['一。', '二。', '三。'], prov: {...ok.prov, what: ['a', 'b', 'c']}}), /最多 2 条/);
  assert.match(errs({what: ['第一句。第二句。']}), /要是一句话/);
  assert.match(errs({what: ['没有句号']}), /要是一句话/);
  assert.match(errs({what: ['长'.repeat(45) + '。']}), /超过 40 个字/);
  assert.match(errs({warn: ['一。', '二。', '三。', '四。'], prov: {...ok.prov, warn: ['a', 'b', 'c', 'd']}}), /最多 3 条/);
  assert.match(errs({warn: ['「行く」 → 「行って」。']}), /箭头/);
  assert.match(errs({warn: ['「没配对。']}), /没配对/);
  assert.match(errs({prov: undefined}), /缺少 prov/);
  assert.match(errs({prov: {...ok.prov, warn: []}}), /prov.warn/);
  assert.match(errs({rule: {head: ['甲', '乙'], rows: [['一']]}}), /栏数/);
  // 例子可以带中文意思（[日语, 中文]）；只写了一半的不行。big 要是某一栏的序号
  assert.equal(errs({rule: {head: ['甲', '乙'], big: 0, rows: [[['で'], [['図書館で勉強します', '在图书馆学习'], 'あい']]]}}), '');
  assert.match(errs({rule: {head: ['甲', '乙'], rows: [['一', [['あ', '']]]]}}), /空格子/);
  assert.match(errs({rule: {head: ['甲', '乙'], rows: [['一', [['あ', '中', '多']]]]}}), /空格子/);
  assert.match(errs({rule: {head: ['甲', '乙'], big: 2, rows: [['一', ['あ']]]}}), /big/);
  assert.match(errs({see: ['nope']}), /see/);
  // 没有 learn 的知识点照旧
  assert.deepEqual(Core.validateContent([{pack: 'p', points: [{id: 'pA', name: 'A', group: 'G'}], items: [mk('x1', 'pA')]}]), []);
});

test('题库里 28 个文法知识点都有讲解，而且都过内容检查', () => {
  const g = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'content', 'class-grammar.json'), 'utf8'));
  assert.equal(g.points.length, 28);
  assert.deepEqual(g.points.filter(p => !p.learn).map(p => p.id), []);
  const ids = new Set(g.points.map(p => p.id));
  for (const p of g.points.filter(x => x.learn)) assert.deepEqual(Core.checkLearn(p, ids), [], p.id);
});

test('讲解里的 words：要是一串词、不重复、每个词在题库的单词题里找得到（按 wordKey 的口径）', () => {
  const v = (id, word) => Object.assign(mk(id, 'pW', 'vocab'), word ? {word} : {});
  const pack = words => [{pack: 'p', points: [{id: 'pK', name: 'K', group: 'G', learn: {what: ['一句话。'], words, prov: {what: ['出处']}}}, {id: 'pW', name: 'W', group: 'G'}],
    items: [v('x1', '甲'), v('x2', '甲'), Object.assign(mk('x3', 'pW'), {word: '乙'})]}];
  assert.deepEqual(Core.validateContent(pack(['甲'])), []);
  assert.match(Core.validateContent(pack(['丙'])).join(), /「丙」在题库的单词题里找不到/);
  assert.match(Core.validateContent(pack(['乙'])).join(), /「乙」/);   // 乙 只出现在文法题上，不算
  assert.match(Core.validateContent(pack(['甲', '甲'])).join(), /重复/);
  assert.match(Core.validateContent(pack([])).join(), /words 要是/);
  assert.match(Core.validateContent(pack('甲')).join(), /words 要是/);
  // 没给词表时只查格式
  assert.deepEqual(Core.checkLearn({id: 'pK', learn: {what: ['一句话。'], words: ['丙'], prov: {what: ['出处']}}}, new Set()), []);
});

test('content/know.json：只讲知识、不出题，列的词都在题库里，排在课堂的题库之后、N5 单词之前', () => {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'content');
  const packs = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
  const know = packs.find(p => p.pack === 'know');
  assert.deepEqual(know.items, []);
  assert.deepEqual(Core.validateContent(packs), []);
  const m = Core.mergePacks(packs), words = Core.wordGroups(m.items);
  for (const p of know.points) for (const w of p.learn.words) assert.ok(words.has(w), w);
  assert.ok(m.groups.indexOf('数字和日期') > m.groups.indexOf('单词') && m.groups.indexOf('数字和日期') < m.groups.indexOf('N5 单词'), m.groups.join());
  // 没有题挂在它上面：统计是 0 道
  assert.equal(Core.pointStats(m.points, m.items, Core.replay([]), '2026-11-15').get('k-date').n, 0);
});

/* ---------- 整理作答记录 Core.tidyLog ---------- */
// 编一份按时间追加、没有坏行的记录：十天，每天照课表做，答错的当天再答一次；t 严格往上走
function tidyFixture() {
  const log = [], c = {newPerDay: 6, reviewCap: 40, engine: {weak: true, drill: 'schedule'}};
  let t = Date.UTC(2026, 10, 1, 1), seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let i = 0; i < 10; i++) {
    const d = Core.addDays('2026-11-01', i), plan = Core.buildPlan(items, log, d, c, 0);
    for (const ph of plan.phases) for (const it of ph.items) {
      const ok = rnd() < 0.7;
      log.push({t: t += 9000, d, item: it.id, ok, ans: 'x', ms: 4000});
      if (!ok) log.push({t: t += 9000, d, item: it.id, ok: true, ans: 'a', ms: 3000});
    }
    if (i % 3 === 2) for (const id of ['g1', 'v1']) log.push({t: t += 9000, d, item: id, ok: rnd() < 0.5, drill: 1, ms: 2000});
  }
  return {log, c};
}
const tidyLast = '2026-11-10';
const shuffleCopy = (arr, s) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { s = (s * 16807) % 2147483647; const j = s % (i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };

test('整理记录：有序没坏行的记录原样出来，逐条是原来的对象、先后不变，也不改传进来的数组', () => {
  const {log} = tidyFixture(), copy = log.slice(), snap = JSON.stringify(log);
  const out = Core.tidyLog(log, {today: tidyLast});
  assert.deepEqual(out.dropped, {bad: 0, dup: 0, future: 0});
  assert.equal(out.log.length, log.length);
  out.log.forEach((r, i) => assert.equal(r, log[i]));
  assert.notEqual(out.log, log);
  assert.equal(JSON.stringify(log), snap); log.forEach((r, i) => assert.equal(r, copy[i]));
});

test('整理记录：打乱以后再整理，重算、课表、进度、每天统计都和没打乱时一样', () => {
  const {log, c} = tidyFixture();
  const ref = Core.tidyLog(log).log;
  for (const s of [1, 2, 3]) {
    const mixed = Core.tidyLog(shuffleCopy(log, s)).log;
    assert.deepEqual(mixed, ref);
    assert.deepEqual(Core.replay(mixed, undefined, c.engine, items), Core.replay(ref, undefined, c.engine, items));
    for (const d of [tidyLast, Core.addDays(tidyLast, 1), Core.addDays(tidyLast, 5)]) {
      const p1 = Core.buildPlan(items, mixed, d, c, 0), p0 = Core.buildPlan(items, ref, d, c, 0);
      assert.deepEqual(p1, p0);
      assert.deepEqual(Core.sessionState(p1, mixed, d, c.engine), Core.sessionState(p0, ref, d, c.engine));
    }
    const p = Core.buildPlan(items, ref, tidyLast, c, 0);
    assert.deepEqual(Core.sessionState(p, mixed, tidyLast, c.engine), Core.sessionState(p, ref, tidyLast, c.engine));
    assert.deepEqual(Core.dailyStats(mixed, c.engine), Core.dailyStats(ref, c.engine));
  }
  // 不整理直接喂打乱的，结果会不一样（说明上面比的是真东西）
  const raw = shuffleCopy(log, 1);
  assert.notDeepEqual(Core.replay(raw, undefined, c.engine, items), Core.replay(ref, undefined, c.engine, items));
});

test('整理记录：重复的记录只算一次，作答次数不翻倍；留先出现的那条', () => {
  const {log, c} = tidyFixture();
  const twice = log.concat(log.map(r => ({...r, t: r.t + 0.4, ans: 'dup'})));   // t 取整相同就算重复
  const out = Core.tidyLog(twice);
  assert.equal(out.dropped.dup, log.length);
  assert.equal(out.log.length, log.length);
  out.log.forEach((r, i) => assert.equal(r, log[i]));
  assert.deepEqual(Core.dailyStats(out.log, c.engine), Core.dailyStats(log, c.engine));
  const tries = l => [...Core.replay(l).values()].reduce((n, s) => n + s.tries, 0);
  assert.equal(tries(out.log), tries(log));
  // 同一刻不同的题不算重复
  assert.equal(Core.tidyLog([rec(D1, 'g1', true), rec(D1, 'g2', true)]).log.length, 2);
});

test('整理记录：缺 d、d 带时间、d 不是真的日期、ok 是字符串、t 是 Infinity 之类的丢掉并计数，不抛错', () => {
  const good = {t: 5, d: D1, item: 'g1', ok: true};
  const bad = [null, 3, 'x', [], {t: 1, item: 'g1', ok: true}, {t: 1, d: '2026-11-12T08:00', item: 'g1', ok: true},
    {t: 1, d: '2026-11-12 ', item: 'g1', ok: true}, {t: 1, d: '2026-02-30', item: 'g1', ok: true}, {t: 1, d: '2026-13-01', item: 'g1', ok: true},
    {t: 1, d: '２０２６-11-12', item: 'g1', ok: true}, {t: 1, d: D1, item: 'g1', ok: 'true'}, {t: Infinity, d: D1, item: 'g1', ok: true},
    {t: NaN, d: D1, item: 'g1', ok: true}, {t: '1', d: D1, item: 'g1', ok: true}, {t: 1, d: D1, item: '', ok: true}, {t: 1, d: D1, item: 7, ok: true}];
  const out = Core.tidyLog([...bad, good]);
  assert.equal(out.dropped.bad, bad.length);
  assert.deepEqual(out.log, [good]);
  assert.equal(Core.tidyLog([{t: 1, d: '2028-02-29', item: 'a', ok: false}]).log.length, 1);   // 闰日是真的日期
  assert.deepEqual(Core.tidyLog(undefined), {log: [], pick: [], late: 0, today: null, dropped: {bad: 0, dup: 0, future: 0}});   // pick、late、today 是「当天课表固定住」时加的
  assert.doesNotThrow(() => Core.buildPlan(items, out.log, D2, cfg, 0));
});

test('整理记录：日期比今天还晚的先不算；按 (d, t, 原来的先后) 排', () => {
  const a = {t: 30, d: D1, item: 'g1', ok: true}, b = {t: 10, d: D2, item: 'g2', ok: true}, c2 = {t: 20, d: D1, item: 'g3', ok: false};
  const e = {t: 20, d: D1, item: 'g4', ok: true}, f = {t: 5, d: D3, item: 'g5', ok: true};
  const out = Core.tidyLog([b, a, f, c2, e], {today: D2});
  assert.deepEqual(out.dropped, {bad: 0, dup: 0, future: 1});
  assert.deepEqual(out.log, [c2, e, a, b]);
  assert.deepEqual(Core.tidyLog([b, a, f, c2, e]).log, [c2, e, a, b, f]);
});

test('整理记录：十万条有序的几十毫秒内整理完；乱序、两段交叠、整份重复也整理得对（时间打印出来，门槛放宽）', () => {
  const big = [];
  for (let i = 0; i < 100000; i++) big.push({t: 1e12 + i * 1000, d: Core.addDays('2026-01-01', Math.floor(i / 300)), item: 'i' + (i % 5000), ok: i % 3 > 0});
  // 两台设备各自追加、时间交叠的两段接在一起（同步以后最像的样子）
  const even = big.filter((r, i) => i % 2 === 0), odd = big.filter((r, i) => i % 2 === 1);
  const shapes = {有序: big, 两段交叠: even.concat(odd), 乱序: shuffleCopy(big, 9), 整份重复: big.concat(big)};
  const ms = {};
  for (const [k, arr] of Object.entries(shapes)) {
    let best = Infinity, out;
    for (let n = 0; n < 5; n++) { const t0 = performance.now(); out = Core.tidyLog(arr); best = Math.min(best, performance.now() - t0); }   // 取五次里最快的，别的会话在跑时不误报
    assert.equal(out.log.length, 100000);
    out.log.forEach((r, i) => assert.equal(r, big[i]));
    assert.equal(out.dropped.dup, k === '整份重复' ? 100000 : 0);
    ms[k] = +best.toFixed(1);
  }
  console.log('tidyLog 十万条（毫秒，五次里最快的）：', JSON.stringify(ms));
  assert.ok(ms.有序 < 100, `有序的太慢：${ms.有序}`);
  for (const k of ['两段交叠', '乱序', '整份重复']) assert.ok(ms[k] < 2000, `${k}太慢：${ms[k]}`);
});

/* ==================== 当天的课表固定住：今天晚到的记录今天不进挑题 ==================== */
// 晚到：按到达的先后（文件里的先后），排在第一条今天的记录后面、日期比今天早的记录。见 Core.tidyLog、Core.pickLog。
import { compareCores, coreFrom } from '../tools/compare_core.mjs';
const MAIN_CORE = '4f7b7ccebae931c834cf189b3a460b2a88c4a586';   // 开工时 main 上的 core.js（当天课表固定住之前）
const srcAt = rev => execFileSync('git', ['show', `${rev}:app/core.js`], {cwd: ROOT, encoding: 'utf8'});
const MAIN_SRC = srcAt(MAIN_CORE);
const NOW_SRC = fs.readFileSync(path.join(ROOT, 'app', 'core.js'), 'utf8');

// 编记录：每天照课表做（t 一条比一条晚，按时到达）。今天（最后一天）只做前 todayN 题；有时加几条加练、摸底
function genLog({items, cfg, seed, days, start, todayN = Infinity, pOk = 0.8, drills = 0.1, places = 0}) {
  const R = rng(seed), log = [];
  let t = Date.UTC(2026, 10, 1, 1);
  for (let i = 0; i < days; i++) {
    const d = Core.addDays(start, i), last = i === days - 1;
    const tidy = Core.tidyLog(log, {today: d});
    let list = Core.buildPlan(items, Core.pickLog(tidy, d), d, cfg, 0).phases.flatMap(p => p.items);
    if (last) list = list.slice(0, todayN);
    if (places && cfg.engine && cfg.engine.placement) {
      const g = Core.buildPlacement(items, tidy.log, d, cfg);
      for (const it of g.phases.length ? g.phases[0].items.slice(0, places) : []) log.push({t: t += 7000, d, item: it.id, ok: R() < 0.6, place: 1, ms: 3000});
    }
    for (const it of list) {
      const ok = R() < pOk;
      log.push({t: t += 9000, d, item: it.id, ok, ans: ok ? 'a' : 'b', ms: Math.round(2000 + R() * 15000)});
      if (!ok && R() < 0.8) log.push({t: t += 9000, d, item: it.id, ok: true, ans: 'a', ms: 3000});
      if (R() < drills) log.push({t: t += 5000, d, item: it.id, ok: R() < 0.6, drill: 1, ms: 4000});
    }
    t += 864e5;
  }
  return log;
}
// 改到达的先后。shape：
//   'inorder' 原样；'shuffleOld' 今天以前的记录之间打乱（今天的仍在最后，没有晚到）；'noise' 原样再夹进坏的和重复的（没有晚到）；
//   'late' 抽一些今天以前的记录挪到今天的记录中间和后面（晚到）；'lateNoise' 晚到再夹进坏的和重复的
function arrive(log, today, shape, seed) {
  const R = rng(seed), old = log.filter(r => r.d < today), now = log.filter(r => r.d >= today);
  const noise = arr => { const out = []; for (const r of arr) { out.push(r); const x = R(); if (x < 0.03) out.push({...r, t: r.t + 0.3, ans: 'dup'}); else if (x < 0.05) out.push({t: r.t, d: 'bad', item: r.item, ok: true}); } return out; };
  if (shape === 'inorder') return log.slice();
  if (shape === 'shuffleOld') return shuffleCopy(old, 1 + Math.floor(R() * 1e6)).concat(now);
  if (shape === 'noise') return noise(log);
  const moved = new Set(old.filter(() => R() < 0.15)), keep = old.filter(r => !moved.has(r)), out = keep.concat(now.length ? [now[0]] : []);
  const rest = now.slice(1), mv = [...moved];
  // 第一条今天的记录之后：今天的和晚到的交错
  while (rest.length || mv.length) { if (mv.length && (!rest.length || R() < 0.4)) out.push(mv.shift()); else out.push(rest.shift()); }
  return shape === 'lateNoise' ? noise(out) : out;
}
const SYN = (() => { const a = [...POOL]; for (let i = 0; i < 10; i++) a.push(...word3(`w${i}`, `pW${i % 3}`)); return a; })();
const SYN_PTS = [...new Set(SYN.flatMap(i => i.points))].map(id => ({id, name: id, group: 'G'}));
const SYN_CFGS = [
  {newPerDay: 6, reviewCap: 30},
  {newPerDay: 8, reviewCap: 12, engine: {weak: true, drill: 'schedule', drillSize: 5}},
  {newPerDay: 6, reviewCap: 40, engine: {weak: true, drill: 'stats', placement: true, placeSize: 6, lessons: [{points: ['pA', 'pW1'], from: D1}]}},
];
const realCfg = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8'));
// 和旧版核心比的测试用：仓库里的配置去掉旧版不认的开关（2026-11-17 起 config.json 打开了 firstGap、oneWord，旧版当没开，比出来就不一样了）
// 和 CYR-79 之前的旧版核心比的测试用：只去掉这次加的三个开关（主导打开它们那天，旧版当没开，比出来就不一样了），别的开关照仓库里的配置
const realCfgPre79 = () => { const c = realCfg(); if (c.engine) { c.engine = Object.assign({}, c.engine); for (const k of ['lateCredit', 'wordGap', 'knownLast', 'skipStep']) delete c.engine[k]; } return c; };
const realCfgOld = () => { const c = realCfg(); if (c.engine) { c.engine = Object.assign({}, c.engine); for (const k of ['firstGap', 'oneWord', 'cover', 'probeWait', 'newFirst', 'placePerDay', 'focusPick', 'rescueFirst', 'pointCap', 'clinic', 'lateCredit', 'wordGap', 'knownLast', 'skipStep', 'nearRetry', 'kanjiOk']) delete c.engine[k]; } return c; };

test('晚到：认出来的就是「今天第一条后面、日期更早的」；不分正式、加练、摸底；坏的、重复的、日期比今天晚的不算', () => {
  const T = D3, Y = D2;
  const r = (t, d, item, more) => Object.assign({t, d, item, ok: true}, more || {});
  const h1 = r(1, D1, 'g1'), h2 = r(2, Y, 'g2'), t1 = r(10, T, 'g3', {drill: 1}), l1 = r(3, Y, 'g4'), t2 = r(11, T, 'g5', {place: 1});
  const l2 = r(4, D1, 'g6', {place: 1}), l3 = r(5, Y, 'g7', {drill: 1}), dupOld = r(2.4, Y, 'g2'), bad = r(6, 'x', 'g1'), fut = r(7, '2026-11-15', 'g1');
  const out = Core.tidyLog([h1, h2, t1, l1, t2, l2, dupOld, bad, fut, l3], {today: T});
  assert.equal(out.late, 3);
  assert.deepEqual(out.dropped, {bad: 1, dup: 1, future: 1});
  assert.deepEqual(out.log, [h1, l2, h2, l1, l3, t1, t2]);   // 全部：排好序
  assert.deepEqual(out.pick, [h1, h2, t1, t2]);                // 挑题的：去掉晚到的
  assert.equal(Core.pickLog(out, T), out.pick);
  assert.equal(Core.pickLog(out, Core.addDays(T, 1)), out.log);   // 明天起算进去
  assert.equal(Core.pickLog(out, Y), out.log);
  // 没给 today：没有晚到的说法
  const nt = Core.tidyLog([h1, h2, t1, l1]); assert.equal(nt.late, 0); assert.equal(nt.pick, nt.log); assert.equal(Core.pickLog(nt, T), nt.log);
  // 今天还没有记录：更早的记录乱序并进来也不算晚到
  const none = Core.tidyLog([h2, h1, l1], {today: T}); assert.equal(none.late, 0); assert.equal(none.pick, none.log);
  // 有序的快路：pick 就是 log 本身
  const ord = Core.tidyLog([h1, h2, t1, t2], {today: T}); assert.equal(ord.pick, ord.log); assert.equal(ord.late, 0);
  // 记录是冻结的也行（不往记录上写东西）
  const fz = [h1, h2, t1, l1].map(x => Object.freeze({...x}));
  assert.doesNotThrow(() => Core.tidyLog(Object.freeze(fz), {today: T}));
  assert.equal(Core.tidyLog(fz, {today: T}).late, 1);
});

test('复现：今天按课表答了 20 题，后面追加 30 条更早日期的记录。旧规则下今天的课表会变；现在今天的课表和做到第几题都不变，明天的课表等于全部按时到达时的', () => {
  const items = realItems(), cfgR = realCfg();
  cfgR.engine = Object.assign({}, cfgR.engine, {placement: false});   // 摸底关着，这样新题每天都进课表，前几天就有复习
  const start = D1, today = Core.addDays(start, 4), yest = Core.addDays(today, -1);
  const log = genLog({items, cfg: cfgR, seed: 41, days: 5, start, todayN: 20});
  const before = Core.tidyLog(log, {today});
  assert.equal(before.late, 0);
  const plan0 = Core.buildPlan(items, Core.pickLog(before, today), today, cfgR, 0);
  const sess0 = Core.sessionState(plan0, before.log, today, cfgR.engine);
  assert.ok(sess0.answered >= 20, `今天答了 ${sess0.answered} 次、过了 ${sess0.cleared} 题`);
  // 30 条更早日期的记录（多半是另一台设备昨天做的）：今天已经答过的那些题（另一台昨天也答对了）、今天课表里还没做的题、几道别的新题
  const doneIds = [...new Set(before.log.filter(r => r.d === today).map(r => r.item))];
  const todo = sess0.phases.flatMap(p => p.queue).slice(0, 8).map(i => i.id), other = items.filter(i => !before.log.some(r => r.item === i.id)).slice(-30).map(i => i.id);
  let t = Date.UTC(2026, 10, 3, 2);
  const lateIds = [...new Set(doneIds.concat(todo, other))].slice(0, 30);
  const lateRecs = lateIds.map((id, i) => ({t: t += 6000, d: yest, item: id, ok: i < doneIds.length || i % 3 > 0, ans: 'x', ms: 5000}));
  assert.equal(lateRecs.length, 30);
  const after = Core.tidyLog(log.concat(lateRecs), {today});
  assert.equal(after.late, 30);
  // 旧规则（全部记录）下，今天的课表被换掉、还没做的题数也变
  const Main = coreFrom(MAIN_SRC), oldTidy = Main.tidyLog(log.concat(lateRecs), {today}).log;
  const oldPlan = Main.buildPlan(items, oldTidy, today, cfgR, 0), oldSess = Main.sessionState(oldPlan, oldTidy, today, cfgR.engine);
  assert.notDeepEqual(oldPlan, plan0, '旧规则下今天的课表应当会变（不然这个复现没复现到）');
  assert.ok(oldSess.cleared < sess0.cleared, `旧规则下做完的题应当变少：${sess0.cleared} → ${oldSess.cleared}`);
  console.log(`复现：旧规则下今天的课表从 ${sess0.total} 题变成 ${oldSess.total} 题，过了 ${sess0.cleared} 题变成 ${oldSess.cleared} 题`);
  // 现在：今天的课表一模一样，做到第几题不变
  const plan1 = Core.buildPlan(items, Core.pickLog(after, today), today, cfgR, 0);
  assert.deepEqual(plan1, plan0);
  assert.deepEqual(Core.sessionState(plan1, after.log, today, cfgR.engine), sess0);
  // 明天：等于把这 30 条当成昨天按时到达
  const tomorrow = Core.addDays(today, 1);
  const onTime = log.filter(r => r.d < today).concat(lateRecs, log.filter(r => r.d === today));
  const want = Core.buildPlan(items, Core.tidyLog(onTime, {today: tomorrow}).log, tomorrow, cfgR, 0);
  assert.deepEqual(Core.buildPlan(items, Core.pickLog(after, tomorrow), tomorrow, cfgR, 0), want);
  assert.deepEqual(Core.buildPlan(items, Core.pickLog(Core.tidyLog(log.concat(lateRecs), {today: tomorrow}), tomorrow), tomorrow, cfgR, 0), want);   // 明天重新打开页面
  // 现状照旧看全部：状态里有这 30 条
  const st = Core.replay(after.log, undefined, cfgR.engine, items);
  for (const r of lateRecs) assert.ok(st.has(r.item));
});

test('晚到：夹在今天的记录中间、是摸底或加练的记录、今天第一条是加练或摸底、夹着重复和坏的记录，今天的课表、加练、自选、摸底都和没有晚到时一样', () => {
  const cfgP = SYN_CFGS[2], today = Core.addDays(D1, 9);
  const base = genLog({items: SYN, cfg: cfgP, seed: 51, days: 10, start: D1, todayN: 8, places: 3});
  const hist = base.filter(r => r.d < today), now = base.filter(r => r.d === today);
  assert.ok(now.length >= 8 && hist.some(r => r.place) && hist.some(r => r.drill));
  const ref = Core.tidyLog(base, {today}), refPick = Core.pickLog(ref, today);
  const pickOut = (lg, td) => ({
    plan: Core.buildPlan(SYN, lg, td, cfgP, 0), place: Core.buildPlacement(SYN, lg, td, cfgP),
    drills: [0, 1, 2].map(round => Core.buildDrill(SYN, lg, td, cfgP, {round})),
    custom: ['weak', 'all', 'week'].map(scope => Core.buildDrill(SYN, lg, td, cfgP, {scope, size: Infinity})),
  });
  const want = pickOut(refPick, today);
  let t = 1e12;
  const mk2 = (d, item, more) => Object.assign({t: t += 1000, d, item, ok: true}, more || {});
  const lateSets = {
    普通: [mk2(D2, 'a1'), mk2(D2, 'b2', {ok: false}), mk2(Core.addDays(today, -1), 'c3')],
    摸底和加练: [mk2(Core.addDays(today, -1), 'w5-p', {place: 1}), mk2(D2, 'a1', {drill: 1, ok: false}), mk2(Core.addDays(today, -2), 'w6-p', {place: 1, ok: false})],
  };
  for (const [name, lates] of Object.entries(lateSets)) {
    const mid = hist.concat(now.slice(0, 3), lates.slice(0, 2), now.slice(3), lates.slice(2));
    const firstDrill = hist.concat([mk2(today, 'a2', {drill: 1})], lates, now);
    const firstPlace = hist.concat([mk2(today, 'w7-p', {place: 1})], lates, now);
    const noisy = hist.concat(now.slice(0, 2), [{...hist[3], ans: 'dup'}], lates.slice(0, 1), [{t: 5, d: 'nope', item: 'a1', ok: true}, mk2(Core.addDays(today, 2), 'a3')], lates.slice(1), now.slice(2));
    for (const [shape, arr, extra] of [['夹在中间', mid, []], ['第一条是加练', firstDrill, [firstDrill[hist.length]]], ['第一条是摸底', firstPlace, [firstPlace[hist.length]]], ['夹着重复和坏的', noisy, []]]) {
      const tidy = Core.tidyLog(arr, {today});
      assert.equal(tidy.late, lates.length, `${name} ${shape}`);
      if (shape === '夹着重复和坏的') assert.deepEqual(tidy.dropped, {bad: 1, dup: 1, future: 1});
      if (!extra.length) assert.deepEqual(pickOut(Core.pickLog(tidy, today), today), want, `${name} ${shape}`);
      else {   // 今天第一条是那条加练或摸底：挑题的那一份 = 没有晚到时的 + 这一条
        const refX = Core.tidyLog(hist.concat(extra, now), {today});
        assert.equal(refX.late, 0);
        assert.deepEqual(pickOut(Core.pickLog(tidy, today), today), pickOut(Core.pickLog(refX, today), today), `${name} ${shape}`);
      }
      for (const r of lates) assert.ok(tidy.log.includes(r));   // 进度和统计看全部：晚到的记录都在 log 里
      const tm = Core.addDays(today, 1);                           // 明天起算进去
      assert.deepEqual(Core.buildPlan(SYN, Core.pickLog(tidy, tm), tm, cfgP, 0), Core.buildPlan(SYN, tidy.log, tm, cfgP, 0));
    }
  }
});

test('没有晚到时和以前一模一样：编出来的记录（按时到达、今天以前乱序、夹着坏的和重复的），三种配置，逐项和开工时的 main 比（同一套比法：tools/compare_core.mjs）', () => {
  let n = 0, total = 0;
  for (let k = 0; k < 120; k++) {
    const cf = SYN_CFGS[k % 3], days = 3 + (k * 7) % 25, today = Core.addDays(D1, days - 1);
    const base = genLog({items: SYN, cfg: cf, seed: 100 + k, days, start: D1, todayN: k % 4 === 0 ? 0 : 3 + k % 9, places: k % 2 ? 3 : 0, drills: 0.15});
    for (const shape of ['inorder', 'shuffleOld', 'noise']) {
      const raw = arrive(base, today, shape, 7 * k + 1);
      assert.equal(Core.tidyLog(raw, {today}).late, 0);
      const r = compareCores({Old: coreFrom(MAIN_SRC), New: coreFrom(NOW_SRC), items: SYN, points: SYN_PTS, cfg: cf, raw, today});
      assert.deepEqual(r.diffs, [], `第 ${k} 份 ${shape}`);
      total += r.total; n++;
    }
  }
  // 真实题库也比两份
  const items = realItems(), cfgR = realCfgOld(), pts = [...new Set(items.flatMap(i => i.points))].map(id => ({id, name: id, group: 'G'}));
  for (const k of [0, 1]) {
    const days = 4 + k * 3, today = Core.addDays(D1, days - 1);
    const base = genLog({items, cfg: cfgR, seed: 900 + k, days, start: D1, todayN: 15, places: 20});
    const raw = arrive(base, today, k ? 'shuffleOld' : 'noise', 3);
    const r = compareCores({Old: coreFrom(MAIN_SRC), New: coreFrom(NOW_SRC), items, points: pts, cfg: cfgR, raw, today});
    assert.deepEqual(r.diffs, [], `真实题库第 ${k} 份`);
    total += r.total; n++;
  }
  console.log(`没有晚到：和开工时的 main 比了 ${n} 份记录、${total} 项`);
});

test('晚到的两种比法（tools/compare_core.mjs --late-check）：今天挑题 = 旧版在去掉晚到的那份上算的；明天起的课表 = 旧版在全部记录上算的', () => {
  let n = 0, lates = 0;
  for (let k = 0; k < 60; k++) {
    const cf = SYN_CFGS[k % 3], days = 5 + (k * 5) % 20, today = Core.addDays(D1, days - 1);
    const base = genLog({items: SYN, cfg: cf, seed: 300 + k, days, start: D1, todayN: 2 + k % 8, places: k % 2 ? 3 : 0, drills: 0.15});
    const raw = arrive(base, today, k % 2 ? 'late' : 'lateNoise', 11 * k + 5);
    lates += Core.tidyLog(raw, {today}).late;
    const r = compareCores({Old: coreFrom(MAIN_SRC), New: coreFrom(NOW_SRC), items: SYN, points: SYN_PTS, cfg: cf, raw, today, lateCheck: true});
    assert.deepEqual(r.diffs, [], `第 ${k} 份：${r.notes.join(' ')}`);
    n++;
  }
  assert.ok(lates > 100, `晚到的一共只有 ${lates} 条`);
  console.log(`晚到的两种比法：比了 ${n} 份记录，晚到的一共 ${lates} 条`);
});

/* ==================== 提速：记住「今天开始时」和加练的底子 ==================== */
// 记住的东西不能过期、不能被改写。拿一份每次都新建的核心（什么都没记住）当参照。
const blankCore = () => coreFrom(NOW_SRC);

test('记住的不过期：换题库（同样长度换一道、少一道听力）、换日期、追加记录、同样条数但中间换了一条、换开关，结果都和什么都没记住时一样', () => {
  const cf = SYN_CFGS[2], today = Core.addDays(D1, 11);
  const log = genLog({items: SYN, cfg: cf, seed: 61, days: 12, start: D1, todayN: 5, places: 3});
  const out = (C, its, lg, d, c) => ({
    plan: C.buildPlan(its, lg, d, c, 0),
    drill: [0, 1].map(round => C.buildDrill(its, lg, d, c, {round})),
    custom: C.buildDrill(its, lg, d, c, {scope: 'all', skill: 'grammar', size: Infinity}),
    place: C.buildPlacement(its, lg, d, c),
  });
  // 每一种改动之前先在起点上算一次，让记住的是起点那一份；改动以后要认得出来
  const check = (its, lg, d, c, msg) => {
    assert.deepEqual(out(Core, SYN, log, today, cf), out(blankCore(), SYN, log, today, cf), '起点');
    assert.deepEqual(out(Core, its, lg, d, c), out(blankCore(), its, lg, d, c), msg);
  };
  check(SYN.filter(() => true), log, today, cf, '同一份题库的新数组（页面的 pool()）');
  check(SYN.filter(i => i.id !== 'l1'), log, today, cf, '少一道听力题（日语语音后到）');
  check(SYN.map(x => (x.points[0] === 'pA' ? Object.assign({}, x, {points: ['pZ']}) : x)), log, today, cf, '同样长度，几道题换了知识点');
  check(SYN, log, Core.addDays(today, 1), cf, '换日期');
  check(SYN, log.concat([{t: 2e12, d: today, item: 'a1', ok: false}]), today, cf, '追加一条今天的');
  check(SYN, log.concat([{t: 2e12 + 1, d: Core.addDays(today, -1), item: 'b1', ok: false}]), today, cf, '追加一条更早的');
  const i = log.findLastIndex((r, k) => r.d < today && !r.drill && !r.place && r.ok && !log.slice(0, k).some(x => x.item === r.item && x.d === r.d));   // 当天第一次作答（只有它改排程）里最后一条
  const unseen = SYN.find(x => !x.probe && !log.some(r => r.item === x.id));
  const flipped = log.slice(); flipped[i] = Object.assign({}, log[i], {item: unseen.id});   // 换成一道没做过的题：它不再是新题
  check(SYN, flipped, today, cf, '同样条数，中间换了一条（今天以前的）');
  const j = log.findIndex(r => r.d === today && !r.drill && !r.place);
  const flipped2 = log.slice(); flipped2[j] = Object.assign({}, log[j], {ok: !log[j].ok});
  check(SYN, flipped2, today, cf, '同样条数，换了一条今天的');
  check(SYN, log, today, Object.assign({}, cf, {engine: Object.assign({}, cf.engine, {drill: 'schedule'})}), '加练改成算进排程');
  check(SYN, log, today, Object.assign({}, cf, {engine: Object.assign({}, cf.engine, {placement: false})}), '摸底关掉');
  check(SYN, log, today, Object.assign({}, cf, {engine: Object.assign({}, cf.engine, {weak: false})}), '弱项关掉');
  check(SYN, log, today, cf, '最后再回到起点');
});

test('记住的状态没被改写：今天的课表算两遍、中间一题一题答（每题都整份重放、重排课表、回主界面挑几组加练），今天开始时的状态和课表都不变', () => {
  const items = realItems(), cfgR = realCfg(), today = Core.addDays(D1, 4);
  const log = genLog({items, cfg: cfgR, seed: 71, days: 5, start: D1, todayN: 10, places: 20});
  const tidy = Core.tidyLog(log, {today}), all = tidy.log, pick = Core.pickLog(tidy, today);
  const plan0 = Core.buildPlan(items.filter(() => true), pick, today, cfgR, 0);
  const start0 = JSON.stringify([...blankCore().replay(all, today, cfgR.engine, items)]);
  const queue = Core.sessionState(plan0, all, today, cfgR.engine).phases.flatMap(p => p.queue).slice(0, 25);
  let t = 3e12;
  for (const [k, it] of queue.entries()) {
    const r = {t: t += 1000, d: today, item: it.id, ok: k % 4 > 0, ans: 'a', ms: 4000};
    all.push(r); if (pick !== all) pick.push(r);
    Core.replay(all, undefined, cfgR.engine, items);                  // 页面：现在的状态
    const p = Core.buildPlan(items.filter(() => true), pick, today, cfgR, 0);
    assert.deepEqual(p, plan0, `第 ${k + 1} 题以后今天的课表变了`);
    assert.deepEqual(p, blankCore().buildPlan(items, pick, today, cfgR, 0));
    for (const scope of ['weak', 'all']) Core.buildDrill(items.filter(() => true), pick, today, cfgR, {scope, size: Infinity});
    for (let round = 0; round < 3; round++) assert.deepEqual(Core.buildDrill(items.filter(() => true), pick, today, cfgR, {round}), blankCore().buildDrill(items, pick, today, cfgR, {round}));
  }
  assert.equal(JSON.stringify([...Core.replay(all, today, cfgR.engine, items)]), start0, '今天开始时的状态变了');
  // 返回的课表改了也不影响下一次（记住的东西不和返回的共用数组）
  const p1 = Core.buildPlan(items, pick, today, cfgR, 0); p1.phases[0].items.length = 0; p1.phases.length = 0;
  assert.deepEqual(Core.buildPlan(items, pick, today, cfgR, 0), plan0);
  const d1 = Core.buildDrill(items, pick, today, cfgR, {round: 0}); if (d1.phases.length) d1.phases[0].items.length = 0;
  assert.deepEqual(Core.buildDrill(items, pick, today, cfgR, {round: 0}), blankCore().buildDrill(items, pick, today, cfgR, {round: 0}));
});

test('随机对照：几百份编出来的记录（按时到达、乱序、晚到、夹着坏的和重复的），提速后和提速前（提交一）逐项完全一样（同一套比法）', () => {
  const C1_SRC = srcAt('1133da1874caee2c0f78f4e2645b6ce79b67991a');   // 提交一：当天的课表固定住，还没提速
  let n = 0, total = 0;
  // 新版一直用同一份（测试文件开头引进来的 Core），让它记住的东西在各份记录之间来回换；参照每份都新建
  for (let k = 0; k < 100; k++) {
    const cf = SYN_CFGS[k % 3], days = 3 + (k * 11) % 26, today = Core.addDays(D1, days - 1);
    const base = genLog({items: SYN, cfg: cf, seed: 500 + k, days, start: D1, todayN: k % 5 === 0 ? 0 : 2 + k % 9, places: k % 2 ? 3 : 0, drills: 0.15});
    for (const shape of ['inorder', 'shuffleOld', 'noise', 'late', 'lateNoise']) {
      const raw = arrive(base, today, shape, 13 * k + 3);
      const its = k % 4 === 3 ? SYN.filter(i => i.id !== 'l2') : SYN;
      const r = compareCores({Old: coreFrom(C1_SRC), New: Core, items: its, points: SYN_PTS, cfg: cf, raw, today});
      assert.deepEqual(r.diffs, [], `第 ${k} 份 ${shape}`);
      total += r.total; n++;
    }
  }
  const items = realItems(), cfgR = realCfgOld(), pts = [...new Set(items.flatMap(i => i.points))].map(id => ({id, name: id, group: 'G'}));
  for (const k of [0, 1, 2]) {
    const days = 3 + k * 2, today = Core.addDays(D1, days - 1);
    const base = genLog({items, cfg: cfgR, seed: 950 + k, days, start: D1, todayN: 12, places: 20});
    const raw = arrive(base, today, ['late', 'shuffleOld', 'lateNoise'][k], 9);
    const r = compareCores({Old: coreFrom(C1_SRC), New: Core, items, points: pts, cfg: cfgR, raw, today});
    assert.deepEqual(r.diffs, [], `真实题库第 ${k} 份`);
    total += r.total; n++;
  }
  console.log(`提速前后：比了 ${n} 份记录、${total} 项`);
});

/* ---------- 注音（2026-11-15）：解释里的「漢字（かな）」和听力原文的 furi ---------- */
test('注音：送假名和前面的 お、ご 对得上时读音只落在汉字上；对不上、或者读音比汉字还少的不拆', () => {
  assert.deepEqual(Core.rubyParts('遅れる', 'おくれる'), [['遅', 'おく'], ['れる', null]]);
  assert.deepEqual(Core.rubyParts('お金持ち', 'おかねもち'), [['お', null], ['金持', 'かねも'], ['ち', null]]);
  assert.deepEqual(Core.rubyParts('間に合う', 'まにあう'), [['間', 'ま'], ['に', null], ['合', 'あ'], ['う', null]]);
  assert.deepEqual(Core.rubyParts('香港', 'ホンコン'), [['香港', 'ホンコン']]);
  assert.deepEqual(Core.rubyParts('時々', 'ときどき'), [['時々', 'ときどき']]);
  assert.equal(Core.rubyParts('遅れる', 'おくれた'), null);
  assert.equal(Core.rubyParts('毕业是卒業', 'そつ'), null);          // 前面的中文被算进来：五个字只分到两个假名
  assert.deepEqual(Core.rubySplit('上课是 授業（じゅぎょう），两个词结尾很像。'), ['上课是 ', [['授業', 'じゅぎょう']], '，两个词结尾很像。']);
  assert.deepEqual(Core.rubySplit('のち 是之后。'), ['のち 是之后。']);
  assert.deepEqual(Core.rubySplit('毕业是卒業（そつ）'), ['毕业是卒業（そつ）']);
  assert.deepEqual(Core.rubySplit(''), []);
  assert.deepEqual(Core.rubySplit(undefined), []);
});

test('注音：真实题库里每条解释拆开再拼回去一个字不差，写着「漢字（かな）」的都拆得开', () => {
  let n = 0;
  for (const it of realItems()) {
    const parts = Core.rubySplit(it.why || '');
    const back = parts.map(x => (typeof x === 'string' ? x : x.map(([k]) => k).join('') + '（' + x.map(([k, r]) => r || k).join('') + '）')).join('');
    assert.equal(back, it.why || '', it.id);
    n += parts.filter(x => typeof x !== 'string').length;
  }
  assert.ok(n > 2000, `拆出来的词只有 ${n} 个`);
});

test('注音：听力句子的 furi 去掉读音就是原文；单个词的题没有 furi；内容检查拦得住写坏的', () => {
  const lis = realItems().filter(i => i.skill === 'listening' && !i.clip);
  const sent = lis.filter(i => !/（/.test(i.script));
  assert.ok(sent.length >= 41);
  for (const it of sent) { assert.equal(typeof it.furi, 'string', it.id); assert.equal(Core.furiPlain(it.furi), it.script, it.id); }
  for (const it of lis.filter(i => /（/.test(i.script))) assert.equal(it.furi, undefined, it.id);
  const pts = [{id: 'p', name: 'p', group: 'g'}];
  const base = {id: 'x1', points: ['p'], skill: 'listening', mode: 'recog', type: 'choice', q: '听', qz: true, audio: '象は鼻が長い。', script: '象は鼻が長い。',
    zh: '大象鼻子长。', options: ['a', 'b'], answer: 'a', why: '', src: 's', furi: '{象|ぞう}は{鼻|はな}が{長|なが}い。'};
  const errs = it => Core.validateContent([{pack: 't', points: pts, items: [it]}]);
  assert.deepEqual(errs(base), []);                                                    // 原文上标了读音的听力题，解释可以空着
  assert.ok(errs({...base, furi: undefined}).some(e => e.includes('缺少解释')));        // 没有 furi 就不行
  assert.ok(errs({...base, skill: 'grammar', audio: undefined}).length > 0);           // 不是听力题也不行
  assert.ok(errs({...base, furi: '{象|ぞう}は{鼻|はな}が長い'}).some(e => e.includes('一字不差')));
  assert.ok(errs({...base, furi: '{象|zou}は{鼻|はな}が{長|なが}い。'}).some(e => e.includes('全是假名')));
  assert.ok(errs({...base, furi: '{象|ぞう}{は|は}{鼻|はな}が{長|なが}い。'}).some(e => e.includes('不用注音')));
  assert.deepEqual(errs({...base, script: '林さんは。', audio: '林さんは。', furi: '{林|#}さんは。', why: '有话。'}), []);   // # 是故意不注
  assert.ok(errs({...base, why: '毕业是卒業（そつ）。'}).some(e => e.includes('对不上')));
});

/* ---------- 学习页上只管显示的 qShow、aShow、whyShow（2026-11-15）：读音和名词修饰的成分 ---------- */
test('显示字段：读音、成分、空拆得开，去掉标记就是原文', () => {
  assert.deepEqual(Core.showParts('⟦m:おいしいコーヒーが⟦v:（　）⟧⟧⟦n:{店|みせ}⟧'),
    [['open', 'm'], ['text', 'おいしいコーヒーが'], ['open', 'v'], ['blank'], ['close'], ['close'], ['open', 'n'], ['furi', '店', 'みせ'], ['close']]);
  assert.equal(Core.showPlain('⟦m:{夏休|なつやす}みに⟦v:（　）⟧⟧⟦n:{所|ところ}⟧'), '夏休みに（　）所');
  assert.equal(Core.showPlain('{林|#}さん'), '林さん');
  assert.deepEqual(Core.showParts(''), []);
});

test('显示字段：内容检查拦得住写坏的', () => {
  const pts = [{id: 'p', name: 'p', group: 'g'}];
  const base = {id: 'g1', points: ['p'], skill: 'grammar', mode: 'recog', type: 'choice', q: '母を車に（　）駅まで行く。', options: ['乗せて', '乗って'], answer: '乗せて',
    why: '修饰名词的那一串。', src: 's', qShow: '{母|はは}を{車|くるま}に（　）{駅|えき}まで{行|い}く。', aShow: '{乗|の}せて', whyShow: '⟦m:修饰名词的那一串⟧。'};
  const errs = it => Core.validateContent([{pack: 't', points: pts, items: [it]}]);
  assert.deepEqual(errs(base), []);
  assert.ok(errs({...base, qShow: '{母|はは}を{車|くるま}に{駅|えき}まで{行|い}く。'}).some(e => e.includes('一字不差')));   // 空被吃掉了
  assert.ok(errs({...base, aShow: '{乗|の}って'}).some(e => e.includes('一字不差')));
  assert.ok(errs({...base, qShow: '{母|ハハ}を{車|くるま}に（　）{駅|えき}まで{行|い}く。'}).some(e => e.includes('平假名')));
  assert.ok(errs({...base, qShow: '{母を|ははを}車に（　）駅まで行く。'}).length === 0);   // 底字里带假名的不拦（只要有汉字）
  assert.ok(errs({...base, qShow: '⟦m:{母|はは}を{車|くるま}に（　）{駅|えき}まで{行|い}く。'}).some(e => e.includes('⟦ 比 ⟧ 多')));
  assert.ok(errs({...base, qShow: '{母|はは}を{車|くるま}に（　）⟧{駅|えき}まで{行|い}く。'}).some(e => e.includes('⟧ 比 ⟦ 多')));
  assert.ok(errs({...base, qShow: '⟦x:{母|はは}を⟧{車|くるま}に（　）{駅|えき}まで{行|い}く。'}).some(e => e.includes('没配成对')));
  assert.ok(errs({...base, aShow: '⟦v:{乗|の}せて⟧'}).some(e => e.includes('aShow 里不写成分')));
  assert.ok(errs({...base, whyShow: '⟦m:修饰名词的那一串⟧'}).some(e => e.includes('一字不差')));
  assert.ok(errs({...base, whyShow: '{修|しゅう}饰名词的那一串。'}).some(e => e.includes('whyShow 里不写读音')));
  const zh = {...base, id: 'g2', qz: true, q: '「乗せる」是什么？', qShow: '「{乗|の}せる」是什么？', aShow: undefined, answer: '他动词', options: ['他动词', '自动词'], oz: true};
  assert.deepEqual(errs(zh), []);
  assert.ok(errs({...zh, qShow: '「{乗|の}せる」是{什|#}么？'}).some(e => e.includes('「」里')));   // 中文的题干只在「」里标
});

/* ---------- 讲解「文法重点」只管显示的 whatShow（2026-12-08，CYR-70）：⟦p:…⟧ 句型、⟦e:…⟧ 解释 ---------- */
test('whatShow：拆得开、去掉标记就是原句，内容检查拦得住写坏的', () => {
  assert.deepEqual(Core.whatParts('表示⟦e:“即使…也…”⟧的⟦p:「〜たら」⟧相对。'),
    [['text', '表示'], ['open', 'e'], ['text', '“即使…也…”'], ['close'], ['text', '的'], ['open', 'p'], ['text', '「〜たら」'], ['close'], ['text', '相对。']]);
  // 只认 p 和 e；题目的 ⟦m: 和 {漢字|かな} 在这里不是标记，题目那边也不认 ⟦p:
  assert.deepEqual(Core.whatParts('⟦m:甲⟧'), [['text', '⟦m:甲'], ['close']]);
  assert.deepEqual(Core.whatParts('{書|か}く'), [['text', '{書|か}く']]);
  assert.deepEqual(Core.showParts('⟦p:甲⟧'), [['text', '⟦p:甲'], ['close']]);
  const ok = {what: ['用て形，比如「書いて」（写）。'], whatShow: ['用⟦p:て形⟧，比如⟦p:「書いて」⟧⟦e:（写）⟧。'], prov: {what: ['出处']}};
  const errs = l => Core.checkLearn({id: 'pK', learn: {...ok, ...l}}, new Set()).join('|');
  assert.equal(errs({}), '');
  assert.equal(errs({whatShow: undefined}), '');   // 不写就是没有
  assert.match(errs({whatShow: []}), /一样长/);
  assert.match(errs({whatShow: '用⟦p:て形⟧，比如「書いて」（写）。'}), /一样长/);
  assert.match(errs({whatShow: [3]}), /空的/);
  assert.match(errs({whatShow: ['用⟦p:て形⟧，比如「書いた」（写）。']}), /一字不差/);
  assert.match(errs({whatShow: ['用⟦p:て形，比如「書いて」（写）。']}), /⟦ 比 ⟧ 多/);
  assert.match(errs({whatShow: ['用て形⟧，比如「書いて」（写）。']}), /⟧ 比 ⟦ 多/);
  assert.match(errs({whatShow: ['用⟦p:て⟦e:形⟧⟧，比如「書いて」（写）。']}), /套着写/);
  assert.match(errs({whatShow: ['用⟦m:て形⟧，比如「書いて」（写）。']}), /认不得/);
  assert.match(errs({whatShow: ['用⟦p:⟧て形，比如「書いて」（写）。']}), /空的标记/);
  assert.match(errs({what: ['用⟦て形，比如「書いて」（写）。'], whatShow: ['用⟦⟦p:て形⟧，比如「書いて」（写）。']}), /分不清/);
  // 内容检查（validate.mjs 走的那条）也拦
  const pack = l => [{pack: 'p', points: [{id: 'pK', name: 'K', group: 'G', learn: {...ok, ...l}}, {id: 'pW', name: 'W', group: 'G'}], items: [mk('x1', 'pW')]}];
  assert.deepEqual(Core.validateContent(pack({})), []);
  assert.match(Core.validateContent(pack({whatShow: ['用⟦p:て形⟧。']})).join(), /一字不差/);
});

test('whatShow：真实题库里每个写了「文法重点」的知识点都写了，每一句都过检查，标了的种类只有句型和解释', () => {
  const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'content');
  const pts = fs.readdirSync(dir).filter(f => f.endsWith('.json')).flatMap(f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).points || []);
  const withWhat = pts.filter(p => p.learn && Array.isArray(p.learn.what));
  assert.equal(withWhat.length, 127);   // 铺开时数的：class-grammar 28、gogogo-31 9、gogogo-32 7、gogogo-33 6、handout-04 2、handout-27 2、know 1、open-n4-grammar 15、try-n3-07 10、try-n3-09 8；2026-12-15 加 kaiwa-final 10、kanko-final 7；2026-12-22 加 gogogo-29 9、chukyu-final 13
  assert.deepEqual(withWhat.filter(p => !Array.isArray(p.learn.whatShow)).map(p => p.id), [], '有讲解的页都要写 whatShow');
  assert.deepEqual(pts.filter(p => p.learn && p.learn.whatShow !== undefined && !Array.isArray(p.learn.what)).map(p => p.id), []);
  let marked = 0;
  for (const p of withWhat) {
    assert.deepEqual(Core.whatShowErrs(p.learn), [], p.id);
    if (p.learn.whatShow.some(s => Core.whatParts(s).some(x => x[0] === 'open'))) marked++;
  }
  assert.ok(marked >= 75, `标了的页 ${marked}`);
  // 最早标的三页一个字不动
  const byId = new Map(pts.map(p => [p.id, p]));
  assert.ok(byId.get('v-te').learn.whatShow[0].startsWith('⟦e:动词后面还要接「ください」这类话时⟧，用⟦p:て形⟧'));
  assert.equal(byId.get('g33-taraii').learn.whatShow[0], '疑问词（谁、哪里、怎么等）配⟦p:「〜たらいいでしょうか」⟧，⟦e:用来请别人给建议⟧。');
  assert.equal(byId.get('g33-temo').learn.whatShow[0], '表示⟦e:“即使…也…”⟧，和表示⟦e:“如果…就…”⟧的⟦p:「〜たら」⟧相对。');
});

test('显示字段：真实题库里文法题印在学习页上的日语，有汉字的都写了读音（# 和中文的除外）', () => {
  const g = realItems().filter(i => i.skill === 'grammar');
  assert.equal(g.length, 856);   // class-grammar 168 道，加 try-n3-07 的 47 道、try-n3-09 的 49 道、handout-27 的 10 道、open-n4-grammar 的 90 道、gogogo-33 的 46 道、handout-04 的 31 道、gogogo-31 的 65 道、gogogo-32 的 58 道、kaiwa-final 的 43 道、kanko-final 的 35 道、gogogo-29 的 35 道、chukyu-final 的 179 道
  const kanji = /[㐀-鿿々〆ヶ]/;
  // 答案是中文、或者是「て形」这类讲文法用的说法的，不标读音（只是排在日语那一格里）
  const ZH_ANS = new Set(['pot-09', 'js-02', 'pk-04', 'md-04', 'no-02']);
  const bare = s => Core.showParts(s).filter(p => p[0] === 'text').map(p => p[1]).join('');   // 没包在 {漢字|かな} 里的字
  let n = 0;
  for (const it of g) {
    if (!it.qz && kanji.test(it.q)) { assert.ok(it.qShow, it.id); assert.ok(!kanji.test(bare(it.qShow)), `${it.id} 题干还有没标读音的汉字`); }
    if (it.qz) for (const m of (it.qShow || it.q).matchAll(/「([^」]+)」/g)) assert.ok(!kanji.test(bare(m[1])), `${it.id} 「」里还有没标读音的汉字`);
    if (!it.oz && kanji.test(it.answer) && !ZH_ANS.has(it.id)) { assert.ok(it.aShow, it.id); assert.ok(!kanji.test(bare(it.aShow)), it.id); }
    if (it.qShow || it.aShow) { n++; assert.ok(/学习页上的读音/.test(it.prov || ''), `${it.id} prov 里要写读音照什么`); }
  }
  assert.ok(n >= 140, `带读音的题只有 ${n} 道`);
  const wm = g.filter(i => i.points.includes('wg-mod'));
  assert.equal(wm.length, 3);
  for (const it of wm) { assert.ok(/⟦m:/.test(it.qShow) && /⟦n:/.test(it.qShow) && /⟦m:/.test(it.whyShow) && /成分/.test(it.prov), it.id); }
});

/* ==================== 复习减负（2026-11-17）：第一次见就答对的题隔几天再来（engine.firstGap） ==================== */
const START_SRC = srcAt('0104da3d18a964685cc613f75c2a57b5f4374743');   // 开工时 main 上的 core.js（还没有 firstGap、oneWord）
const FG = more => ({newPerDay: 6, reviewCap: 40, engine: Object.assign({firstGap: 3}, more || {})});

test('第一次答对隔几天：第一次答对到期是那天加 3；第一次答错是明天；第二次答对升到 7；不写开关是明天', () => {
  const D4 = Core.addDays(D1, 3), eng = {firstGap: 3};
  let s = Core.replay([rec(D1, 'g1', true)], undefined, eng).get('g1');
  assert.equal(s.interval, 3); assert.equal(s.due, D4);
  s = Core.replay([rec(D1, 'g1', true), rec(D4, 'g1', true)], undefined, eng).get('g1');
  assert.equal(s.interval, 7); assert.equal(s.due, Core.addDays(D4, 7));
  s = Core.replay([rec(D1, 'g1', false)], undefined, eng).get('g1');
  assert.equal(s.interval, 0); assert.equal(s.due, D2);
  s = Core.replay([rec(D1, 'g1', false), rec(D2, 'g1', true)], undefined, eng).get('g1');   // 第一条答错以后再答对：照旧从 0 升到 1
  assert.equal(s.interval, 1); assert.equal(s.due, D3);
  // 没到期就提前答对：照旧从现在的间隔升一级，不看到没到期
  s = Core.replay([rec(D1, 'g1', true), rec(D2, 'g1', true)], undefined, eng).get('g1');
  assert.equal(s.interval, 7);
  // 同一天第一条答对、之后重做答错：只有第一条改排程
  s = Core.replay([rec(D1, 'g1', true), rec(D1, 'g1', false)], undefined, eng).get('g1');
  assert.equal(s.interval, 3); assert.equal(s.tries, 2);
  // 不写开关，或者写的不是 1 以上的整数：明天
  for (const e of [undefined, null, {}, {firstGap: 0}, {firstGap: -3}, {firstGap: 2.5}, {firstGap: '3'}, {firstGap: true}, {firstGap: NaN}]) {
    s = Core.replay([rec(D1, 'g1', true)], undefined, e).get('g1');
    assert.equal(s.interval, 1, JSON.stringify(e)); assert.equal(s.due, D2, JSON.stringify(e));
  }
  s = Core.replay([rec(D1, 'g1', true)], undefined, {firstGap: 5}).get('g1');
  assert.equal(s.due, Core.addDays(D1, 5));
  assert.equal(Core.replay([rec(D1, 'g1', true), rec(Core.addDays(D1, 5), 'g1', true)], undefined, {firstGap: 5}).get('g1').interval, 7);
});

test('第一次答对隔几天：摸底给的天数不受影响（摸底题答对、认得的词其余的题答对）；摸底不认得的词其余的题照这个开关走', () => {
  const pool = [...word3('猫', 'pW'), ...word3('犬', 'pW'), wq('v-x', 'x', 'pX')];
  const on = Object.assign({}, ON, {firstGap: 3});
  const later = Core.addDays(D1, 40);
  const log = [place(D1, '猫-p', true), place(D1, '犬-p', false), rec(later, '猫-m', true), rec(D2, '犬-m', true), rec(D2, 'v-x', true)];
  const st = Core.replay(log, undefined, on, pool), off = Core.replay(log, undefined, ON, pool);
  assert.equal(st.get('猫-p').interval, Core.placeGap('猫-p'));        // 摸底题答对：16 到 30 天，和不开一样
  assert.deepEqual(st.get('猫-p'), off.get('猫-p'));
  assert.equal(st.get('猫-m').interval, Core.placeGap('猫-m'));        // 认得的词其余的题第一次答对：同上
  assert.deepEqual(st.get('猫-m'), off.get('猫-m'));
  assert.equal(st.get('犬-p').interval, 0); assert.equal(st.get('犬-p').due, D2);   // 摸底答错：明天
  assert.equal(st.get('犬-m').interval, 3); assert.equal(off.get('犬-m').interval, 1);   // 不认得的词其余的题：普通的第一次答对
  assert.equal(st.get('v-x').interval, 3);                              // 没有摸底题的词
  // 摸底关着时，带 place 的记录当普通记录算，第一次答对就是 3
  assert.equal(Core.replay([place(D1, '猫-p', true)], undefined, {firstGap: 3}, pool).get('猫-p').interval, 3);
});

test('第一次答对隔几天：加练不受影响（第一条是加练的不建状态；学过以后的加练照加练的规矩，和不开时一样）', () => {
  const dr = (d, item, ok) => rx(d, item, ok, {drill: 1});
  for (const drill of ['stats', 'schedule']) {
    const on = {firstGap: 3, drill}, off = {drill};
    // 第一条是加练：不算，之后第一条正式的答对才是「第一次」
    const a = Core.replay([dr(D1, 'g1', true), rec(D2, 'g1', true)], undefined, on).get('g1');
    assert.equal(a.interval, 3); assert.equal(a.due, Core.addDays(D2, 3));
    // 学过以后的加练：开不开 firstGap 都一样（第一条答错，所以两边的起点一样）
    const log = [rec(D1, 'g1', false), dr(D2, 'g1', true), dr(D3, 'g1', false), rec(Core.addDays(D1, 5), 'g1', true), dr(Core.addDays(D1, 6), 'g1', true)];
    assert.deepEqual(Core.replay(log, undefined, on).get('g1'), Core.replay(log, undefined, off).get('g1'), drill);
  }
});

test('第一次答对隔几天：所有从记录重算的地方同一个口径（课表、未来到期、留存；弱项和难题开不开一样）', () => {
  const pool = [mk('g1', 'pA'), mk('g2', 'pA'), mk('g3', 'pB')];
  const log = [rec(D1, 'g1', true), rec(D1, 'g2', false), rec(D1, 'g3', true), rec(D2, 'g2', true)];
  const D4 = Core.addDays(D1, 3), on = FG(), off = {newPerDay: 6, reviewCap: 40};
  // D2 的课表：不开时三道都到期；开着时只有答错的 g2
  assert.deepEqual(ids(Core.buildPlan(pool, log.slice(0, 3), D2, off, 0).phases[0].items).sort(), ['g1', 'g2', 'g3']);
  assert.deepEqual(ids(Core.buildPlan(pool, log.slice(0, 3), D2, on, 0).phases[0].items), ['g2']);
  // D4：开着时 g1、g3 到期，g2（D2 答对，1 天，D3 到期）也还在
  assert.deepEqual(ids(Core.buildPlan(pool, log, D4, on, 0).phases[0].items).sort(), ['g1', 'g2', 'g3']);
  const f = Core.forecast(pool, log, D2, 5, on.engine);
  assert.equal(f.today, 0); assert.deepEqual(f.days.map(x => x.n), [1, 2, 0, 0, 0]);   // D3 g2；D4 g1、g3
  // 留存：D2 答 g1 时，不开是到期复习（算），开着是没到期（不算）
  const l2 = [rec(D1, 'g1', true), rec(D2, 'g1', true)];
  assert.equal(Core.retention(pool, l2, D2, {}).all.d7.n, 1);
  assert.equal(Core.retention(pool, l2, D2, {firstGap: 3}).all.d7.n, 0);
  assert.deepEqual(Core.weakness(pool, log, D4, {firstGap: 3}), Core.weakness(pool, log, D4, {}));
  assert.deepEqual(Core.leeches(pool, log, D4, {all: true}, {firstGap: 3}), Core.leeches(pool, log, D4, {all: true}, {}));
});

test('第一次答对隔几天：不写开关、写错的值时和开工时（0104da3）逐项一样（编出来的记录、三种配置，同一套比法）', () => {
  let n = 0, total = 0;
  const bad = [undefined, 0, '3', 2.5];
  for (let k = 0; k < 24; k++) {
    const base = SYN_CFGS[k % 3], days = 4 + (k * 5) % 18, today = Core.addDays(D1, days - 1);
    const fgv = bad[k % 4], cf = fgv === undefined ? base : Object.assign({}, base, {engine: Object.assign({}, base.engine || {}, {firstGap: fgv})});
    const raw = genLog({items: SYN, cfg: base, seed: 1700 + k, days, start: D1, todayN: 2 + k % 7, places: k % 2 ? 3 : 0, drills: 0.15});
    const r = compareCores({Old: coreFrom(START_SRC), New: Core, items: SYN, points: SYN_PTS, cfg: cf, raw, today});
    assert.deepEqual(r.diffs, [], `第 ${k} 份（firstGap ${JSON.stringify(fgv)}）`);
    total += r.total; n++;
  }
  console.log(`firstGap 没开：和 0104da3 比了 ${n} 份记录、${total} 项`);
});

test('记住的跟着开关走：同一份记录同一天，打开 firstGap 课表和加练跟着变，关掉又变回来，每一次都和什么都没记住时一样', () => {
  const cf = SYN_CFGS[1], today = Core.addDays(D1, 9);
  const log = genLog({items: SYN, cfg: cf, seed: 77, days: 10, start: D1, todayN: 3, drills: 0.1});
  const withFg = v => Object.assign({}, cf, {engine: Object.assign({}, cf.engine, {firstGap: v})});
  const out = (C, c) => ({plan: C.buildPlan(SYN, log, today, c, 0), drill: [0, 1].map(round => C.buildDrill(SYN, log, today, c, {round})),
    custom: C.buildDrill(SYN, log, today, c, {scope: 'all', size: Infinity})});
  const a = out(Core, cf), b = out(Core, withFg(3)), c = out(Core, cf), d = out(Core, withFg(5)), e = out(Core, withFg(3));
  assert.notDeepEqual(b.plan, a.plan, '打开以后今天的课表要变');
  assert.notDeepEqual(b.custom, a.custom, '打开以后自选（加练的底子）要变');
  assert.deepEqual(c, a, '关掉以后变回来');
  assert.notDeepEqual(d.plan, b.plan, '换成 5 天又不一样');
  assert.deepEqual(e, b, '换回 3 天变回来');
  for (const [x, cc] of [[a, cf], [b, withFg(3)], [d, withFg(5)]]) assert.deepEqual(x, out(blankCore(), cc));
  assert.deepEqual(out(Core, withFg('3')), a, '写错的值和不写是同一份');
});

/* ==================== 复习减负（2026-11-17）：同一个词一天只出一道题（engine.oneWord） ==================== */
const RULE1_SRC = srcAt('69b316203555d461604dd9e85f033c2bcd56a8b6');   // 规则一那次提交（有 firstGap，还没有 oneWord）
// 一个词几道题（不带摸底标记）；再加一个没写 word、靠题干认词的
const wN = (w, point, n) => Array.from({length: n}, (_, i) => wq(`${w}-${i}`, w, point));
const OW_POOL = [...many('a', 'pA', 6), ...many('b', 'pB', 6), lis('l1', 'pL'), lis('l2', 'pL'), lis('l3', 'pL'),
  ...Array.from({length: 14}, (_, i) => wN(`語${i}`, `pV${i % 4}`, 2 + i % 3)).flat(),
  Object.assign(mk('qa', 'pQ', 'vocab'), {q: '猫'}), Object.assign(mk('qb', 'pQ', 'vocab'), {q: '猫'})];
const OW_PLACE = [...many('a', 'pA', 6), lis('l1', 'pL'), ...Array.from({length: 12}, (_, i) => word3(`字${i}`, `pW${i % 3}`)).flat(),
  ...Array.from({length: 6}, (_, i) => wN(`詞${i}`, 'pX', 3)).flat()];
const owCfg = (base, more) => Object.assign({}, base, {engine: Object.assign({}, base.engine || {}, {oneWord: true}, more || {})});
const vocabDups = (plan, tried) => {
  const n = new Map();
  for (const p of plan.phases) for (const it of p.items) if (it.skill === 'vocab' && !(tried && tried.has(it.id))) n.set(Core.wordKey(it), (n.get(Core.wordKey(it)) || 0) + 1);
  return [...n].filter(([, c]) => c > 1).map(([w]) => w);
};
const planIds = p => ({phases: p.phases.map(ph => [ph.key, ids(ph.items)]), total: p.total, moreNew: p.moreNew});
// 连着排 days 天：每天照页面的做法一题一题答（答错的排到本阶段最后），每答一题就重排一次，整份课表要和早上排的一样；
// 隔几天做完以后点「再来一组」，那一组也一题一题答、一题一题核对。返回每天的记录、早上课表的题数。
function owRun({items, cfg, days, seed, pOk = 0.75, places = 0}) {
  const R = rng(seed), log = [], out = [];
  let t = 1e12;
  for (let i = 0; i < days; i++) {
    const d = Core.addDays(D1, i);
    if (places) {
      const g = Core.buildPlacement(items, log, d, cfg);
      for (const it of g.phases.length ? g.phases[0].items.slice(0, places) : []) log.push(rx(d, it.id, R() < 0.5, {t: t += 1000, place: 1}));
    }
    const morning = Core.buildPlan(items, log, d, cfg, 0), chk = !!(cfg.engine && cfg.engine.oneWord === true);   // 关着时只核对课表不变
    if (chk) assert.deepEqual(vocabDups(morning), [], `${d} 早上的课表里同一个词有两道题`);
    const tried = new Set();
    for (const extra of i % 3 === 1 ? [0, cfg.newPerDay] : [0]) {
      const p0 = Core.buildPlan(items, log, d, cfg, extra);
      if (extra && !(morning.moreNew > 0)) break;
      for (let guard = 0; guard < 500; guard++) {
        const s = Core.sessionState(p0, log, d, cfg.engine);
        if (s.cur < 0) break;
        const it = s.phases[s.cur].queue[0];
        log.push(rx(d, it.id, R() < pOk, {t: t += 1000})); tried.add(it.id);
        const again = Core.buildPlan(items, log, d, cfg, extra);
        assert.deepEqual(planIds(again), planIds(p0), `${d} 再来一组 ${extra}：答了 ${it.id} 以后课表变了`);
        if (chk) assert.deepEqual(vocabDups(again, tried), [], `${d}：没答过的题里同一个词有两道`);
      }
      if (extra && chk) assert.deepEqual(vocabDups(p0), [], `${d} 再来一组以后同一个词有两道题`);
    }
    out.push({d, total: morning.total, vocab: (morning.phases.find(p => p.key === 'vocab') || {items: []}).items.length, moreNew: morning.moreNew});
  }
  return {log, out};
}

test('一个词一天一道：连着排 14 天，每天一题一题答完（有答错重来、有「再来一组」），没有一天的课表里同一个词出现两道题；每答一题重排，课表和早上一样', () => {
  for (const [name, items, cfg, places] of [
    ['普通', OW_POOL, owCfg({newPerDay: 10, reviewCap: 30, share: {vocab: 0.5, listening: 0.1}}), 0],
    ['开着弱项、加练算进排程', OW_POOL, owCfg({newPerDay: 8, reviewCap: 12, engine: {weak: true, drill: 'schedule'}}), 0],
    ['两个开关都开、复习上限很小', OW_POOL, owCfg({newPerDay: 12, reviewCap: 6, share: {vocab: 0.6}}, {firstGap: 3}), 0],
    ['开着摸底', OW_PLACE, owCfg({newPerDay: 10, reviewCap: 30, share: {vocab: 0.6}, engine: {placement: true, placeSize: 6}}, {firstGap: 3}), 4],
  ]) {
    const {out} = owRun({items, cfg, days: 14, seed: name.length * 31, places});
    assert.ok(out.some(x => x.vocab > 0) && out.filter(x => x.total > 0).length >= 10, `${name}：${JSON.stringify(out)}`);
  }
  // 对照：关着时同一份题库会出现同一个词两道题（说明上面的题库真的考到了）
  const off = Core.buildPlan(OW_POOL, [], D1, {newPerDay: 10, reviewCap: 30, share: {vocab: 0.5, listening: 0.1}}, 0);
  assert.ok(vocabDups(off).length > 0);
});

test('一个词一天一道：复习排好先后以后一个词只留最前的一道，跳过的仍然到期、明天再出；再按上限截；新题去掉复习里有的词和池里前面有的词', () => {
  const pool = [...wN('甲', 'pV', 3), ...wN('乙', 'pV', 2), ...wN('丙', 'pV', 3), mk('g1', 'pA'), mk('g2', 'pA')];
  // D1 学 甲-0、甲-1、乙-0、乙-1、g1（甲-0 答错，其余答对），D2 都到期
  const log = [rec(D1, '甲-0', false), rec(D1, '甲-1', true), rec(D1, '乙-0', true), rec(D1, '乙-1', true), rec(D1, 'g1', true)];
  const cfg = owCfg({newPerDay: 6, reviewCap: 40, share: {vocab: 0.5}});
  let p = Core.buildPlan(pool, log, D2, cfg, 0);
  assert.deepEqual(ids(p.phases.find(x => x.key === 'review').items), ['甲-0', '乙-0', 'g1']);
  assert.deepEqual(ids(p.phases.find(x => x.key === 'vocab').items), ['丙-0']);   // 甲-2 的词复习里有了；丙 只出一道
  assert.equal(p.moreNew, 0);   // 剩下的 甲-2、丙-1、丙-2 今天都加不进来；g2 已经挑了
  // 上限截在去掉以后：上限 2 时是 甲-0、乙-0
  p = Core.buildPlan(pool, log, D2, owCfg({newPerDay: 6, reviewCap: 2, share: {vocab: 0.5}}), 0);
  assert.deepEqual(ids(p.phases.find(x => x.key === 'review').items), ['甲-0', '乙-0']);
  // D2 照课表答完，D3：甲-1、乙-1 还是到期的，明天出
  const log2 = log.concat([rec(D2, '甲-0', true), rec(D2, '乙-0', true), rec(D2, 'g1', true), rec(D2, '丙-0', true), rec(D2, 'g2', true)]);
  assert.equal(Core.replay(log2).get('甲-1').due <= D3, true);
  p = Core.buildPlan(pool, log2, D3, cfg, 0);
  const rv = ids(p.phases.find(x => x.key === 'review').items), words = rv.filter(id => /^[甲乙丙]/.test(id)).map(id => id[0]);
  assert.equal(new Set(words).size, words.length);
  assert.ok(rv.includes('甲-1') && rv.includes('乙-1'), rv.join());   // 昨天跳过的，今天轮到它们（排得比昨天答对的更早到期）
});

test('一个词一天一道：今天已经答过的题一律留在课表里，它们的词先算占了（开关在做到一半时打开的那一天）', () => {
  const pool = [...wN('甲', 'pV', 3), ...wN('乙', 'pV', 3), mk('g1', 'pA')];
  const log = [rec(D1, '甲-0', true), rec(D1, '甲-1', true), rec(D1, '乙-0', true), rec(D1, '乙-1', true)];
  const base = {newPerDay: 6, reviewCap: 40, share: {vocab: 0.5}};
  const off = Core.buildPlan(pool, log, D2, base, 0);
  assert.deepEqual(ids(off.phases[0].items), ['甲-0', '甲-1', '乙-0', '乙-1']);
  assert.deepEqual(ids(off.phases.find(x => x.key === 'vocab').items), ['甲-2', '乙-2']);
  // 关着时答了 甲-1、乙-2、甲-2，然后打开
  const today = log.concat([rec(D2, '甲-1', true), rec(D2, '乙-2', false), rec(D2, '甲-2', true)]);
  const on = Core.buildPlan(pool, today, D2, owCfg(base), 0);
  const all = on.phases.flatMap(x => ids(x.items));
  for (const id of ['甲-1', '乙-2', '甲-2']) assert.ok(all.includes(id), `${id} 答过了，不能从课表里消失`);
  assert.ok(!all.includes('甲-0'), '甲 的词已经被答过的占了');
  assert.ok(!all.includes('乙-0') && !all.includes('乙-1'), '乙 的词被答过的新题 乙-2 占了');
  // 打开以后接着答，课表不再变
  const rest = Core.sessionState(on, today, D2).phases.flatMap(x => x.queue);
  let lg = today;
  for (const it of rest) { lg = lg.concat(rec(D2, it.id, true)); assert.deepEqual(planIds(Core.buildPlan(pool, lg, D2, owCfg(base), 0)), planIds(on)); }
});

test('一个词一天一道：词够的时候名额是满的；名额不够时照旧让给别的技能（按去掉以后的池子算）；今天加不进新题时 moreNew 是 0', () => {
  const many20 = Array.from({length: 20}, (_, i) => wN(`語${i}`, 'pV', 3)).flat();
  const pool = [...many20, ...many('a', 'pA', 30), lis('l1', 'pL'), lis('l2', 'pL'), lis('l3', 'pL'), lis('l4', 'pL')];
  const cfg = owCfg({newPerDay: 20, reviewCap: 40, share: {vocab: 0.5, listening: 0.2}});
  let p = Core.buildPlan(pool, [], D1, cfg, 0);
  const vv = p.phases.find(x => x.key === 'vocab').items;
  assert.equal(vv.length, 10); assert.equal(new Set(vv.map(Core.wordKey)).size, 10);   // 10 个名额都用上，10 个不同的词
  assert.equal(p.phases.find(x => x.key === 'listening').items.length, 4);
  assert.equal(p.phases.find(x => x.key === 'grammar').items.length, 6);
  assert.equal(p.moreNew, 10 + 24);   // 还能加的：10 个没出的词各一道，文法 24 道
  // 只有 3 个词：单词只能出 3 道，空出来的名额让给文法
  const few = [...wN('甲', 'pV', 5), ...wN('乙', 'pV', 5), ...wN('丙', 'pV', 5), ...many('a', 'pA', 30)];
  p = Core.buildPlan(few, [], D1, owCfg({newPerDay: 20, reviewCap: 40, share: {vocab: 0.5, listening: 0}}), 0);
  assert.equal(p.phases.find(x => x.key === 'vocab').items.length, 3);
  assert.equal(p.phases.find(x => x.key === 'grammar').items.length, 17);
  assert.equal(p.moreNew, 13);   // 单词今天一道都加不进来了，只剩文法 13 道
  // 今天再也加不进新题：没学过的题还有，但它们的词今天都有题了
  const only = [...wN('甲', 'pV', 4), ...wN('乙', 'pV', 4)];
  const lg = [rec(D1, '甲-0', true), rec(D1, '乙-0', true)];
  p = Core.buildPlan(only, lg, D2, owCfg({newPerDay: 10, reviewCap: 40}), 0);
  assert.deepEqual(ids(p.phases[0].items), ['甲-0', '乙-0']);
  assert.equal(p.phases.length, 1);
  assert.equal(p.moreNew, 0, '还有 6 道没学过的题，但今天一道都加不进来');
  assert.equal(Core.buildPlan(only, lg, D2, {newPerDay: 2, reviewCap: 40}, 0).moreNew, 4);   // 关着时照旧：6 道没学过，挑了 2 道
  assert.equal(Core.buildPlan(only, lg, D2, owCfg({newPerDay: 2, reviewCap: 40}), 0).moreNew, 0);
  assert.equal(Core.buildPlan(only, lg, D2, owCfg({newPerDay: 10, reviewCap: 40}), 10).moreNew, 0);   // 「再来一组」也加不进
  // 第一天就加不进：只有一个词
  p = Core.buildPlan(wN('甲', 'pV', 4), [], D1, owCfg({newPerDay: 10, reviewCap: 40}), 0);
  assert.equal(p.total, 1); assert.equal(p.moreNew, 0);
});

test('一个词一天一道：加练、自选练习、学习页的「练这 N 题」、摸底一律不变；别的技能的题不受影响', () => {
  const cf = Object.assign({}, SYN_CFGS[2], {reviewCap: 1000}), today = Core.addDays(D1, 5);
  const log = genLog({items: SYN, cfg: cf, seed: 91, days: 6, start: D1, todayN: 4, places: 3, drills: 0.1});
  const on = owCfg(cf);
  for (let round = 0; round < 3; round++) assert.deepEqual(Core.buildDrill(SYN, log, today, on, {round}), Core.buildDrill(SYN, log, today, cf, {round}));
  for (const scope of ['weak', 'all', 'week']) for (const skill of [undefined, 'vocab', 'grammar']) {
    assert.deepEqual(Core.buildDrill(SYN, log, today, on, {scope, skill, size: Infinity}), Core.buildDrill(SYN, log, today, cf, {scope, skill, size: Infinity}));
  }
  const wids = SYN.filter(i => i.skill === 'vocab').map(i => i.id);
  assert.deepEqual(Core.buildDrill(SYN, log, today, on, {ids: wids, size: Infinity}), Core.buildDrill(SYN, log, today, cf, {ids: wids, size: Infinity}));
  assert.deepEqual(Core.buildPlacement(SYN, log, today, on), Core.buildPlacement(SYN, log, today, cf));
  // 文法、听力那几段一样（单词那一段名额变了时，让出去的名额会变，所以这里拿单词不缺名额的配置比）
  const a = Core.buildPlan(SYN, log, today, Object.assign({}, cf, {share: {vocab: 0}}), 0), b = Core.buildPlan(SYN, log, today, owCfg(Object.assign({}, cf, {share: {vocab: 0}})), 0);
  for (const k of ['grammar', 'listening']) assert.deepEqual(ids((a.phases.find(x => x.key === k) || {items: []}).items), ids((b.phases.find(x => x.key === k) || {items: []}).items), k);
  assert.deepEqual(ids(a.phases[0].items).filter(id => !SYN.find(i => i.id === id && i.skill === 'vocab')), ids(b.phases[0].items).filter(id => !SYN.find(i => i.id === id && i.skill === 'vocab')));
});

test('只开规则一（或者 oneWord 不是 true）时，结果和代码里没有规则二时（69b3162）逐项一样（编出来的记录、真实题库，同一套比法）', () => {
  let n = 0, total = 0;
  const ows = [undefined, false, 'true', 1];
  for (let k = 0; k < 24; k++) {
    const base = SYN_CFGS[k % 3], days = 4 + (k * 7) % 18, today = Core.addDays(D1, days - 1);
    const ov = ows[k % 4], extra = Object.assign({firstGap: 3}, ov === undefined ? {} : {oneWord: ov});
    const cf = Object.assign({}, base, {engine: Object.assign({}, base.engine || {}, extra)});
    const raw = genLog({items: SYN, cfg: cf, seed: 2700 + k, days, start: D1, todayN: 2 + k % 7, places: k % 2 ? 3 : 0, drills: 0.15});
    const r = compareCores({Old: coreFrom(RULE1_SRC), New: Core, items: SYN, points: SYN_PTS, cfg: cf, raw, today});
    assert.deepEqual(r.diffs, [], `第 ${k} 份（oneWord ${JSON.stringify(ov)}）`);
    total += r.total; n++;
  }
  const items = realItems(), cfgR = realCfgOld(), pts = [...new Set(items.flatMap(i => i.points))].map(id => ({id, name: id, group: 'G'}));
  const cfR = Object.assign({}, cfgR, {engine: Object.assign({}, cfgR.engine, {firstGap: 3})});
  const raw = genLog({items, cfg: cfR, seed: 2799, days: 5, start: D1, todayN: 15, places: 20});
  const r = compareCores({Old: coreFrom(RULE1_SRC), New: Core, items, points: pts, cfg: cfR, raw, today: Core.addDays(D1, 4)});
  assert.deepEqual(r.diffs, [], '真实题库');
  total += r.total; n++;
  console.log(`只开规则一：和 69b3162 比了 ${n} 份记录、${total} 项`);
});

test('一个词一天一道：真实题库连着排 8 天（两个开关都开），每天早上的课表里同一个词只有一道，单词名额是满的', () => {
  const items = realItems(), cfgR = realCfgOld(), cf = owCfg(cfgR, {firstGap: 3});
  const R = rng(5), log = [];
  let t = 1e12, sawDupOff = false;
  for (let i = 0; i < 8; i++) {
    const d = Core.addDays(D1, i);
    const g = Core.buildPlacement(items, log, d, cf);
    for (const it of g.phases.length ? g.phases[0].items : []) log.push(rx(d, it.id, R() < 0.5, {t: t += 1000, place: 1}));
    const p = Core.buildPlan(items, log, d, cf, 0);
    assert.deepEqual(vocabDups(p), [], d);
    const v = (p.phases.find(x => x.key === 'vocab') || {items: []}).items.length;
    assert.equal(v, Math.round(cfgR.newPerDay * cfgR.share.vocab), `${d} 单词 ${v} 道`);
    if (vocabDups(Core.buildPlan(items, log, d, cfgR, 0)).length) sawDupOff = true;
    for (const ph of p.phases) for (const it of ph.items) { const ok = R() < 0.8; log.push(rx(d, it.id, ok, {t: t += 1000})); if (!ok) log.push(rx(d, it.id, true, {t: t += 1000})); }
  }
  assert.ok(sawDupOff, '关着时这份记录上应当出现过同一个词两道题');
});

test('记住的跟着 oneWord 走：同一份记录同一天，打开课表跟着变，关掉又变回来，每一次都和什么都没记住时一样', () => {
  const cf = {newPerDay: 10, reviewCap: 30, share: {vocab: 0.5, listening: 0.1}, engine: {weak: true}};
  const {log} = owRun({items: OW_POOL, cfg: cf, days: 6, seed: 3});
  const today = Core.addDays(D1, 6);
  const out = (C, c) => planIds(C.buildPlan(OW_POOL, log, today, c, 0));
  const a = out(Core, cf), b = out(Core, owCfg(cf)), c = out(Core, cf), d = out(Core, owCfg(cf, {firstGap: 3})), e = out(Core, owCfg(cf));
  assert.notDeepEqual(b, a); assert.deepEqual(c, a); assert.notDeepEqual(d, b); assert.deepEqual(e, b);
  for (const [x, cc] of [[a, cf], [b, owCfg(cf)], [d, owCfg(cf, {firstGap: 3})]]) assert.deepEqual(x, out(blankCore(), cc));
});

/* ==================== 摸底答错的摸底题，等他学过这个词再回来（engine.probeWait，2026-11-24） ==================== */
const PW_SRC = srcAt('9f81bee267aaf76b9eb4b4e2105015660b8ccade');   // 开工时 main 上的 core.js（还没有 probeWait）
const PW = more => cfgOn(Object.assign({probeWait: true}, more || {}));
// 猫、犬、鳥 各三道题；一 只有摸底题一道；v1 到 v3 是没有摸底题的单词
const PW_POOL = [...many('g', 'pG', 4), ...word3('猫', 'pW1'), ...word3('犬', 'pW2'), ...word3('鳥', 'pW3'),
  wq('一-p', '一', 'pW4', {probe: 1, type: 'input', accept: ['a'], mode: 'prod'}), ...many('v', 'pV', 3, 'vocab')];
// 照口径原文另算（不用核心里的任何东西）：day 开始时（只看 day 以前的记录），等着的摸底题 → null，回来了还没正式答过的 → 到期日
function pwOracle(items, log, day) {
  const wk = i => i.word || i.q, byId = new Map(items.map(i => [i.id, i])), out = new Map(), groups = new Map();
  for (const i of items) if (i.skill === 'vocab') { if (!groups.has(wk(i))) groups.set(wk(i), []); groups.get(wk(i)).push(i); }
  for (const [w, g] of groups) {
    const p = g.find(i => i.probe); if (!p || g.length < 2) continue;
    const own = log.filter(r => r.item === p.id && r.d < day && !r.drill);
    if (!own.length || !own.every(r => r.place && !r.ok)) continue;
    const sib = log.filter(r => r.d < day && r.item !== p.id && byId.get(r.item) && byId.get(r.item).skill === 'vocab' && wk(byId.get(r.item)) === w && !r.drill && !r.place);
    if (!sib.length) { out.set(p.id, null); continue; }
    const back = Core.addDays(sib.map(r => r.d).sort()[0], 1), mine = Core.addDays(own.map(r => r.d).sort().pop(), 1);
    out.set(p.id, back > mine ? back : mine);
  }
  return out;
}
const stOf = (log, eng, items = PW_POOL) => Core.replay(log, undefined, eng, items);

test('等着的摸底题：不进今天的复习、不进 forecast、知识点里不算到期；见过的题和熟练度照算；这个词其余的题照旧排到新单词最前面', () => {
  const log = [place(D1, '猫-p', false), place(D1, '犬-p', false), place(D1, '鳥-p', true)];
  const off = Core.buildPlan(PW_POOL, log, D2, cfgOn(), 0), on = Core.buildPlan(PW_POOL, log, D2, PW(), 0);
  assert.deepEqual(review(off).sort(), ['犬-p', '猫-p']);
  assert.deepEqual(review(on), []);
  const vocab = ids(on.phases.find(p => p.key === 'vocab').items);
  assert.deepEqual(vocab.slice(0, 4), ['猫-c', '猫-m', '犬-c', '犬-m']);
  assert.deepEqual(vocab, ids(off.phases.find(p => p.key === 'vocab').items));
  const s = stOf(log, PW().engine).get('猫-p');
  assert.equal(s.due, null); assert.equal(s.interval, 0); assert.equal(s.lapses, 1);
  // forecast：今天和往后 14 天都没有它们（鳥 摸底认得，16 天以后才到期）
  for (const d of [D1, D2, Core.addDays(D1, 10)]) {
    const f = Core.forecast(PW_POOL, log, d, 14, PW().engine);
    assert.equal(f.today, 0, d); assert.ok(f.days.every(x => x.n === 0), d);
  }
  assert.equal(Core.forecast(PW_POOL, log, D1, 14, cfgOn().engine).days[0].n, 2);
  // 知识点：见过、熟练度一样，只是不算到期
  const pts = ['pW1', 'pW2', 'pW3', 'pW4', 'pG', 'pV'].map(id => ({id, name: id, group: 'G'}));
  const a = Core.pointStats(pts, PW_POOL, stOf(log, cfgOn().engine), D2), b = Core.pointStats(pts, PW_POOL, stOf(log, PW().engine), D2);
  assert.equal(a.get('pW1').due, 1); assert.equal(b.get('pW1').due, 0);
  for (const id of ['pW1', 'pW2', 'pW3']) assert.deepEqual(Object.assign({}, b.get(id), {due: 0}), Object.assign({}, a.get(id), {due: 0}), id);
  // 照口径另算的结果一致
  assert.deepEqual([...pwOracle(PW_POOL, log, D2)].sort(), [['犬-p', null], ['猫-p', null]]);
});

test('等着的摸底题：这个词别的题有了正式记录（对错都算），第二天它到期；同一天先学别的题，当天不回来；加练、带 place 的记录不算学过', () => {
  const eng = PW().engine;
  const log = [place(D1, '猫-p', false), place(D1, '犬-p', false),
    rx(D2, '猫-m', false, {t: 1}), rx(D2, '猫-c', true, {t: 2}),           // 猫 的别的题 D2 学了（第一条答错也算）
    rx(D2, '犬-m', true, {t: 3, drill: 1}), rx(D2, '犬-c', false, {t: 4, place: 1})];   // 犬：加练、带 place 的都不算
  // D2 当天：已经学了 猫 的别的题，猫-p 今天还是不回来（页面每答一题都重排，重排以后也不能冒出来）
  assert.deepEqual(review(Core.buildPlan(PW_POOL, log, D2, PW(), 0)), []);
  assert.equal(Core.forecast(PW_POOL, log, D2, 14, eng).today, 0);
  const s = stOf(log, eng);
  assert.equal(s.get('猫-p').due, D3); assert.equal(s.get('犬-p').due, null);
  assert.ok(Core.forecast(PW_POOL, log, D2, 14, eng).days[0].n >= 1);
  // D3：猫-p 到期进复习；犬-p 还在等
  const p3 = Core.buildPlan(PW_POOL, log, D3, PW(), 0);
  assert.ok(review(p3).includes('猫-p')); assert.ok(!review(p3).includes('犬-p'));
  assert.deepEqual([...pwOracle(PW_POOL, log, D3)].sort(), [['犬-p', null], ['猫-p', D3]]);
  // 拖着没做：之后每天都到期（和普通的题一样拖下来）
  assert.ok(review(Core.buildPlan(PW_POOL, log, Core.addDays(D3, 5), PW(), 0)).includes('猫-p'));
  // 回来以后是普通的题：答对升级、答错归零，和开关关着时同一份状态
  const D4 = Core.addDays(D3, 1), D5 = Core.addDays(D3, 2);
  const more = log.concat([rx(D3, '猫-p', true, {t: 5}), rx(D4, '猫-p', true, {t: 6}), rx(D5, '猫-p', false, {t: 7})]);
  for (const n of [7, 8, 9]) {
    const part = more.slice(0, n);
    assert.deepEqual(stOf(part, eng).get('猫-p'), stOf(part, cfgOn().engine).get('猫-p'), `第 ${n} 条以后`);
  }
  assert.equal(stOf(more.slice(0, 8), eng).get('猫-p').interval, 3);
  // firstGap 照旧作用在别的题上（猫-c 第一次就答对：3 天后）
  assert.equal(stOf(log, Object.assign({}, eng, {firstGap: 3})).get('猫-c').due, Core.addDays(D2, 3));
});

test('和现在一样的几种：摸底答对的词、摸底题后来正式答过的、只有摸底题一道的词、摸底题当普通题做的', () => {
  const eng = PW().engine, offE = cfgOn().engine;
  const same = (log, id, msg) => assert.deepEqual(stOf(log, eng).get(id), stOf(log, offE).get(id), msg);
  // 摸底答对：16 到 30 天后到期，开不开一样
  same([place(D1, '鳥-p', true)], '鳥-p', '摸底答对');
  same([place(D1, '鳥-p', true), rx(D3, '鳥-m', false)], '鳥-p', '摸底答对、别的题后来答错');
  // 只有摸底题一道：照旧明天到期、进复习
  same([place(D1, '一-p', false)], '一-p', '只有摸底题一道');
  assert.ok(review(Core.buildPlan(PW_POOL, [place(D1, '一-p', false)], D2, PW(), 0)).includes('一-p'));
  // 摸底题后来正式答过（不管当时在不在等）：从那一条起和关着时一样
  for (const ok of [true, false]) {
    const log = [place(D1, '犬-p', false), rx(D2, '犬-p', ok)];
    same(log, '犬-p', `摸底答错、D2 正式答${ok ? '对' : '错'}`);
    same(log.concat([rx(D3, '犬-p', true)]), '犬-p', '再答一次');
  }
  // 同一天先摸底答错、又正式答了一次（同一天的重做不改排程）：从这一条起不等，到期日回到照常的那天
  same([place(D1, '犬-p', false), rx(D1, '犬-p', true, {t: 5})], '犬-p', '同一天正式答过');
  // 摸底题当普通题做的（摸底关着时做的）：不等
  same([rx(D1, '犬-p', false)], '犬-p', '当普通题做的');
  // 整份课表：这几种混在一起时，开着和关着一样
  const mix = [place(D1, '鳥-p', true), place(D1, '一-p', false), rx(D1, '犬-p', false), rx(D2, '犬-c', true), rx(D2, '犬-m', true)];
  for (const d of [D2, D3, Core.addDays(D1, 20)]) assert.deepEqual(planIds(Core.buildPlan(PW_POOL, mix, d, PW(), 0)), planIds(Core.buildPlan(PW_POOL, mix, d, cfgOn(), 0)), d);
  // 摸底开关关着：probeWait 写了也不起作用
  const offPlace = {newPerDay: 30, reviewCap: 400, engine: {probeWait: true}}, noEng = {newPerDay: 30, reviewCap: 400};
  const lg = [place(D1, '猫-p', false)];
  assert.deepEqual(planIds(Core.buildPlan(PW_POOL, lg, D2, offPlace, 0)), planIds(Core.buildPlan(PW_POOL, lg, D2, noEng, 0)));
});

test('别的题在摸底那天或之前就学过：到期日取摸底题自己照常的那天（两个里取晚的），不会比摸底那天还早', () => {
  const eng = PW().engine;
  const log = [rx(D1, '猫-m', true), place(D2, '猫-p', false)];
  assert.equal(stOf(log, eng).get('猫-p').due, D3);
  assert.deepEqual(stOf(log, eng).get('猫-p'), stOf(log, cfgOn().engine).get('猫-p'));
  assert.deepEqual([...pwOracle(PW_POOL, log, D3)], [['猫-p', D3]]);
  const same = [place(D1, '猫-p', false), rx(D1, '猫-m', true, {t: 5})];   // 同一天：摸底以后接着学了别的题
  assert.equal(stOf(same, eng).get('猫-p').due, D2);
});

test('等着的时候做加练：答对不升级、答错照加练的规矩记，都不结束等待；这个词学过以后照常回来；等着的题哪一种加练都不出', () => {
  for (const drill of ['schedule', 'stats']) {
    const eng = PW({drill}).engine;
    let log = [place(D1, '猫-p', false), rx(D2, '猫-p', true, {drill: 1})];
    let s = stOf(log, eng).get('猫-p');
    assert.equal(s.due, null, drill); assert.equal(s.interval, 0, drill); assert.equal(s.reps, 0, drill);
    log = log.concat([rx(D3, '猫-p', false, {drill: 1})]);
    s = stOf(log, eng).get('猫-p');
    assert.equal(s.due, null, drill); assert.equal(s.interval, 0, drill);
    const D4 = Core.addDays(D3, 1);
    log = log.concat([rx(D4, '猫-c', true)]);
    assert.equal(stOf(log, eng).get('猫-p').due, Core.addDays(D4, 1), drill);
  }
  // 等着的摸底题不进任何加练（普通加练、自选、练这 N 题）。魚 和 猫 在同一个知识点，魚 天天答错，这个知识点成了弱项；
  // D6 当天摸底答错 猫：关着时 猫-p 明天才到期，今天三种加练都挑得到它；开着时一种都不出。别的题照常挑
  const pool = PW_POOL.concat([wq('魚-0', '魚', 'pW1'), wq('魚-1', '魚', 'pW1')]), D6 = Core.addDays(D1, 5);
  const wl = [];
  for (let i = 0; i < 6; i++) for (const id of ['魚-0', '魚-1']) wl.push(rx(Core.addDays(D1, i), id, false, {t: i * 10 + wl.length}));
  wl.push(place(D6, '猫-p', false));
  const got = (c, o) => ids(Core.buildDrill(pool, wl, D6, c, Object.assign({size: 50}, o)).phases.flatMap(p => p.items));
  for (const o of [{}, {scope: 'all', size: Infinity}, {scope: 'weak', skill: 'vocab'}, {ids: ['猫-p', '魚-0']}]) {
    assert.ok(got(cfgOn(), o).includes('猫-p'), `关着：${JSON.stringify(o)} 挑得到`);
    assert.ok(!got(PW(), o).includes('猫-p'), `开着：${JSON.stringify(o)} 挑不到`);
    assert.ok(got(PW(), o).includes('魚-0'), `开着：${JSON.stringify(o)} 别的题照常`);
  }
  // 别的题学过、已经定了回来的日子（明天才到期）：还没正式答过，仍然算等着，不进加练；回来以后正式答过，就是普通的题
  const lg = [place(D1, '猫-p', false), rx(D2, '猫-c', true, {t: 1})];
  const all = (c, d, l) => ids(Core.buildDrill(PW_POOL, l, d, c, {scope: 'all', size: Infinity}).phases.flatMap(p => p.items));
  assert.ok(!all(PW(), D2, lg).includes('猫-p')); assert.ok(all(PW(), D2, lg).includes('猫-c'));
  assert.ok(!all(PW(), D3, lg).includes('猫-p'), 'D3 它到期了，留给课表');
  assert.ok(all(PW(), D3, lg.concat([rx(D3, '猫-p', true, {t: 2})])).includes('猫-p'), '正式答过以后照常');
  // 万一记录里有它的加练记录：照现在的处理（不建状态的不建、按加练的规矩记），也不因此进加练
  const wd = [place(D1, '猫-p', false), rx(D2, '猫-p', false, {t: 1, drill: 1})];
  assert.ok(!all(PW({drill: 'schedule'}), D2, wd).includes('猫-p') && !all(PW({drill: 'schedule'}), D3, wd).includes('猫-p'));
});

test('probeWait 不开（不写、写 false、写的不是 true、摸底关着）时，和开工时（9f81bee）逐项一样（编出来的记录、真实题库，同一套比法）', () => {
  let n = 0, total = 0;
  const vals = [undefined, false, 'true', 1];
  for (let k = 0; k < 24; k++) {
    const base = SYN_CFGS[k % 3], days = 4 + (k * 5) % 18, today = Core.addDays(D1, days - 1);
    const placeOnCfg = !!(base.engine && base.engine.placement), v = placeOnCfg ? vals[k % 4] : true;   // 摸底关着的那两种配置写 true
    const cf = v === undefined ? base : Object.assign({}, base, {engine: Object.assign({}, base.engine || {}, {probeWait: v})});
    const raw = genLog({items: SYN, cfg: base, seed: 2400 + k, days, start: D1, todayN: 2 + k % 7, places: k % 2 ? 3 : 0, drills: 0.15});
    const r = compareCores({Old: coreFrom(PW_SRC), New: Core, items: SYN, points: SYN_PTS, cfg: cf, raw, today});
    assert.deepEqual(r.diffs, [], `第 ${k} 份（probeWait ${JSON.stringify(v)}）`);
    total += r.total; n++;
  }
  const items = realItems(), cfgR = realCfgOld(), pts = [...new Set(items.flatMap(i => i.points))].map(id => ({id, name: id, group: 'G'}));
  const raw = genLog({items, cfg: cfgR, seed: 2499, days: 5, start: D1, todayN: 15, places: 20});
  const r = compareCores({Old: coreFrom(PW_SRC), New: Core, items, points: pts, cfg: Object.assign({}, cfgR, {engine: Object.assign({}, cfgR.engine, {probeWait: false})}), raw, today: Core.addDays(D1, 4)});
  assert.deepEqual(r.diffs, [], '真实题库');
  total += r.total; n++;
  console.log(`probeWait 没开：和 9f81bee 比了 ${n} 份记录、${total} 项`);
});

test('连着排 14 天（每天摸一组底、一半答错，课表一题一题答完）：每天早上的课表里没有等着的摸底题；回来了、到期了的都在复习里；状态和照口径另算的一致', () => {
  const pool = OW_PLACE.concat([wq('一-p', '一', 'pW9', {probe: 1, type: 'input', accept: ['a'], mode: 'prod'}), wq('二-p', '二', 'pW9', {probe: 1, type: 'input', accept: ['a'], mode: 'prod'})]);
  for (const [name, cf] of [
    ['只开 probeWait', {newPerDay: 6, reviewCap: 400, share: {vocab: 0.6}, engine: {placement: true, placeSize: 4, probeWait: true}}],
    ['现在的开关都开', {newPerDay: 6, reviewCap: 400, share: {vocab: 0.6}, engine: {placement: true, placeSize: 4, probeWait: true, firstGap: 3, oneWord: true, weak: true, drill: 'schedule'}}],
  ]) {
    const R = rng(name.length * 7 + 1), log = [];
    let t = 1e12, waited = 0, returned = 0, cameBack = 0;
    for (let i = 0; i < 14; i++) {
      const d = Core.addDays(D1, i), ex = pwOracle(pool, log, d), st = Core.replay(log.filter(r => r.d < d), undefined, cf.engine, pool);
      for (const [id, due] of ex) { assert.equal(st.get(id).due, due, `${name} ${d} ${id}`); if (due === null) waited++; else returned++; }
      const morning = Core.buildPlan(pool, log, d, cf, 0), rv = review(morning);
      for (const [id, due] of ex) {
        if (due === null) assert.ok(!rv.includes(id), `${name} ${d}：等着的 ${id} 进了复习`);
        else if (due <= d && !cf.engine.oneWord) assert.ok(rv.includes(id), `${name} ${d}：回来了的 ${id} 不在复习里`);
        if (due !== null && due <= d && rv.includes(id)) cameBack++;
      }
      const f = Core.forecast(pool, log.filter(r => r.d < d), d, 14, cf.engine);
      assert.equal(f.today, pool.filter(it => { const s = st.get(it.id); return s && s.due !== null && s.due <= d; }).length, `${name} ${d} forecast`);
      const g = Core.buildPlacement(pool, log, d, cf);
      for (const it of g.phases.length ? g.phases[0].items : []) log.push(rx(d, it.id, R() < 0.5, {t: t += 1000, place: 1}));
      const p0 = Core.buildPlan(pool, log, d, cf, 0);
      for (let guard = 0; guard < 300; guard++) {
        const s = Core.sessionState(p0, log, d, cf.engine);
        if (s.cur < 0) break;
        const it = s.phases[s.cur].queue[0];
        log.push(rx(d, it.id, R() < 0.75, {t: t += 1000}));
        assert.deepEqual(planIds(Core.buildPlan(pool, log, d, cf, 0)), planIds(p0), `${name} ${d}：答了 ${it.id} 以后课表变了`);
      }
    }
    assert.ok(waited > 0 && returned > 0 && cameBack > 0, `${name}：等着 ${waited}、回来 ${returned}、进了复习 ${cameBack}（要都碰到）`);
  }
});

test('记住的跟着 probeWait 走：同一份记录同一天，打开课表、到期、加练跟着变，关掉又变回来，每一次都和什么都没记住时一样', () => {
  const cf = SYN_CFGS[2], today = Core.addDays(D1, 7);
  // 前 7 天照课表做（不摸底），昨天摸了 4 个词的底、3 个答错；今天开始时这 3 道在等
  const log = genLog({items: SYN, cfg: cf, seed: 91, days: 7, start: D1, drills: 0.1})
    .concat(['w0', 'w1', 'w2', 'w3'].map((w, i) => rx(Core.addDays(D1, 6), `${w}-p`, i === 3, {t: 2e12 + i, place: 1})));
  const withPw = v => Object.assign({}, cf, {engine: Object.assign({}, cf.engine, {probeWait: v})});
  const out = (C, c) => ({plan: planIds(C.buildPlan(SYN, log, today, c, 0)), custom: C.buildDrill(SYN, log, today, c, {scope: 'all', size: Infinity}),
    drill: [0, 1].map(round => C.buildDrill(SYN, log, today, c, {round})), fc: C.forecast(SYN, log, today, 7, c.engine)});
  const a = out(Core, cf), b = out(Core, withPw(true)), c = out(Core, cf), d = out(Core, withPw(true)), e = out(Core, withPw('true'));
  assert.notDeepEqual(b.plan, a.plan, '打开以后今天的课表要变');
  assert.notDeepEqual(b.fc, a.fc, '打开以后 forecast 要变');
  // 加练：昨天摸底答错的题，关着时今天到期、开着时在等，两边都不进加练，所以这里一样（底子里的状态不一样，记住的键照样分开）
  assert.deepEqual(b.custom, a.custom);
  assert.deepEqual(c, a, '关掉以后变回来'); assert.deepEqual(d, b, '再打开又一样');
  assert.deepEqual(e, a, '写的不是 true 和不写是同一份');
  for (const [x, cc] of [[a, cf], [b, withPw(true)]]) assert.deepEqual(x, out(blankCore(), cc));
  // 今天当场摸底答错：关着时这道题明天才到期，自选「全部」里有它；开着时在等，没有它。来回换开关，加练的底子跟着换
  const lt = log.concat([rx(today, 'w4-p', false, {t: 3e12, place: 1})]);
  const cus = c => ids(Core.buildDrill(SYN, lt, today, c, {scope: 'all', size: Infinity}).phases.flatMap(p => p.items));
  const x1 = cus(cf), y1 = cus(withPw(true)), x2 = cus(cf), y2 = cus(withPw(true));
  assert.ok(x1.includes('w4-p') && !y1.includes('w4-p'), `${x1.includes('w4-p')} ${y1.includes('w4-p')}`);
  assert.deepEqual(x2, x1); assert.deepEqual(y2, y1);
});

/* ==================== 今天能做多少分钟（buildPlan 的 minutes，2026-11-24） ==================== */
// 一份到期复习多、新题也够的记录：前 15 天照全部的课表做（答对八成），今天还没做
const TB_POOL = [...many('a', 'pA', 80), ...many('b', 'pB', 80), ...many('c', 'pC', 80), ...Array.from({length: 120}, (_, i) => lis(`l${i}`, `pL${i % 3}`)),
  ...Array.from({length: 150}, (_, i) => wN(`語${i}`, `pV${i % 5}`, 2)).flat()];
const TB_CFG = {newPerDay: 30, reviewCap: 120, share: {vocab: 0.5, listening: 0.2}};
const tbLog = (cfg, days, seed) => genLog({items: TB_POOL, cfg, seed, days, start: D1, pOk: 0.8, drills: 0});
const tbSec = list => list.reduce((s, it) => s + Core.SEC[it.skill], 0);
const nwOk = p => p.phases.filter(x => x.key !== 'review').reduce((n, x) => n + x.items.length, 0) === TB_CFG.newPerDay;
const tbParts = p => {
  const rv = p.phases.filter(x => x.key === 'review').flatMap(x => x.items), nw = p.phases.filter(x => x.key !== 'review').flatMap(x => x.items);
  return {rv, nw, rvS: tbSec(rv), nwS: tbSec(nw)};
};

test('今天能做多少分钟：复习够多时，15、30、45、60 分钟，新题不超过三成时间、复习不超过剩下的；新题是目标和放得下的小的那个，技能照 share；复习照排好的先后从前往后取', () => {
  for (const [name, cfg] of [['普通', TB_CFG], ['开着弱项、oneWord、firstGap', Object.assign({}, TB_CFG, {engine: {weak: true, oneWord: true, firstGap: 3}})]]) {
    const log = tbLog(cfg, 15, 41), today = Core.addDays(D1, 15), full = Core.buildPlan(TB_POOL, log, today, cfg, 0), fullP = tbParts(full);
    assert.ok(fullP.rv.length >= 90 && nwOk(full), `${name}：全部的课表复习要够多、新题要满（复习 ${fullP.rv.length}）`);
    for (const m of [15, 30, 45, 60]) {
      const p = Core.buildPlan(TB_POOL, log, today, cfg, 0, m), {rv, nw, rvS, nwS} = tbParts(p), B = m * 60;
      assert.ok(nwS <= B * 0.3, `${name} ${m}：新题 ${nwS} 秒`); assert.ok(rvS <= B - nwS, `${name} ${m}：复习 ${rvS} 秒`); assert.ok(rvS + nwS <= B);
      // 新题数：目标和「三成时间放得下几道」里小的那个（再多一道就超）
      const nNew = nw.length;
      assert.ok(nNew <= cfg.newPerDay);
      if (nNew < cfg.newPerDay) assert.ok(tbSec(Core.buildPlan(TB_POOL, log, today, Object.assign({}, cfg, {newPerDay: nNew + 1}), 0).phases.filter(x => x.key !== 'review').flatMap(x => x.items)) > B * 0.3, `${name} ${m}：再多一道新题还放得下`);
      // 新题约三成：目标没卡住时，新题占的时间在 25% 到 30%
      if (nNew < cfg.newPerDay) assert.ok(nwS >= B * 0.25, `${name} ${m}：新题只占 ${nwS / B}`);
      // 技能分配和「全部」的课表里同样 nNew 道新题时一样
      const same = Core.buildPlan(TB_POOL, log, today, Object.assign({}, cfg, {newPerDay: nNew}), 0);
      for (const k of ['vocab', 'grammar', 'listening']) assert.equal(p.phases.filter(x => x.key === k).flatMap(x => x.items).length, same.phases.filter(x => x.key === k).flatMap(x => x.items).length, `${name} ${m} ${k}`);
      // 复习是全部的课表复习的前几道，下一道放不下
      assert.deepEqual(ids(rv), ids(fullP.rv.slice(0, rv.length)), `${name} ${m}：复习不是从前往后取的`);
      if (rv.length < fullP.rv.length) assert.ok(rvS + Core.SEC[fullP.rv[rv.length].skill] > B - nwS, `${name} ${m}：下一道复习还放得下`);
    }
    // 15 分钟约复习 50 道、新题 20 道（这份题库里单词、文法、听力都有，大致对得上就行）
    const q = tbParts(Core.buildPlan(TB_POOL, log, today, cfg, 0, 15));
    assert.ok(q.nw.length >= 18 && q.nw.length <= 22 && q.rv.length >= 40 && q.rv.length <= 55, `${name} 15 分钟：新题 ${q.nw.length}、复习 ${q.rv.length}`);
    // 越长越多，最多到全部
    const n = [15, 30, 45, 60].map(m => Core.buildPlan(TB_POOL, log, today, cfg, 0, m).total);
    assert.ok(n.every((x, i) => i === 0 || x >= n[i - 1]) && n[3] <= full.total, `${name}：${n.join()} / ${full.total}`);
  }
});

test('今天能做多少分钟：「全部」（不给、0、负数、不是数）和不给参数逐项一样；不给时和开工时（9f81bee）逐项一样（同一套比法）', () => {
  const log = tbLog(TB_CFG, 12, 7), today = Core.addDays(D1, 12);
  const ref = JSON.stringify(Core.buildPlan(TB_POOL, log, today, TB_CFG, 0));
  for (const m of [undefined, null, 0, -15, NaN, Infinity, '15', true]) assert.equal(JSON.stringify(Core.buildPlan(TB_POOL, log, today, TB_CFG, 0, m)), ref, String(m));
  assert.equal(JSON.stringify(coreFrom(PW_SRC).buildPlan(TB_POOL, log, today, TB_CFG, 0)), ref);
  let total = 0;
  for (let k = 0; k < 6; k++) {
    const base = SYN_CFGS[k % 3], days = 5 + k * 3, td = Core.addDays(D1, days - 1);
    const raw = genLog({items: SYN, cfg: base, seed: 4100 + k, days, start: D1, todayN: 3 + k, places: k % 2 ? 3 : 0, drills: 0.1});
    const r = compareCores({Old: coreFrom(PW_SRC), New: Core, items: SYN, points: SYN_PTS, cfg: base, raw, today: td});
    assert.deepEqual(r.diffs, [], `第 ${k} 份`); total += r.total;
  }
  console.log(`minutes 不给：和 9f81bee 比了 6 份记录、${total} 项`);
});

test('今天能做多少分钟：今天已经答过的题一律留着；中途改长，课表变大、答过的在；改短，答过的照样在；同一天同一个选择怎么重排都是同一份', () => {
  const cfg = Object.assign({}, TB_CFG, {engine: {oneWord: true}}), log = tbLog(cfg, 15, 43), today = Core.addDays(D1, 15);
  // 选 15 分钟，一题一题答完（答错的重做），每答一题重排都和早上一样
  const p15 = Core.buildPlan(TB_POOL, log, today, cfg, 0, 15), day = log.slice();
  let t = 5e12;
  for (let g = 0; g < 400; g++) {
    const s = Core.sessionState(p15, day, today);
    if (s.cur < 0) break;
    const it = s.phases[s.cur].queue[0];
    day.push(rx(today, it.id, g % 5 !== 2, {t: t++}));
    assert.deepEqual(planIds(Core.buildPlan(TB_POOL, day, today, cfg, 0, 15)), planIds(p15), `答了 ${it.id} 以后 15 分钟的课表变了`);
  }
  assert.ok(Core.sessionState(p15, day, today).done, '15 分钟的那一份做完了');
  const done = new Set(day.filter(r => r.d === today).map(r => r.item));
  const all = p => new Set(p.phases.flatMap(x => x.items.map(i => i.id)));
  // 改长：30 分钟的课表比 15 分钟的大，答过的都在；做到一半
  const p30 = Core.buildPlan(TB_POOL, day, today, cfg, 0, 30);
  assert.ok(p30.total > p15.total && [...done].every(id => all(p30).has(id)) && !Core.sessionState(p30, day, today).done);
  // 改成全部：和不给参数一样，答过的都在
  assert.deepEqual(planIds(Core.buildPlan(TB_POOL, day, today, cfg, 0, 0)), planIds(Core.buildPlan(TB_POOL, day, today, cfg, 0)));
  // 在 30 分钟里再多答几题，再改回 15：答过的一道不少，还是做完的
  const s30 = Core.sessionState(p30, day, today), more = day.slice();
  for (const it of s30.phases.flatMap(x => x.queue).slice(0, 12)) more.push(rx(today, it.id, true, {t: t++}));
  const back = Core.buildPlan(TB_POOL, more, today, cfg, 0, 15), did = new Set(more.filter(r => r.d === today).map(r => r.item));
  assert.ok([...did].every(id => all(back).has(id)), '改短以后答过的题不见了');
  assert.ok(Core.sessionState(back, more, today).done, '改短以后答过的都在，所以还是做完的');
  assert.ok(back.total > p15.total);
  // 同一天、同一个选择，重排还是同一份（换个新实例也一样）
  for (const m of [15, 30, 45, 60]) assert.deepEqual(planIds(Core.buildPlan(TB_POOL, more, today, cfg, 0, m)), planIds(blankCore().buildPlan(TB_POOL, more, today, cfg, 0, m)), String(m));
});

test('今天能做多少分钟：「再来一组」的 extra 算进新题目标；时间里放不下新题时 moreNew 是 0，放得下时是还能加几道', () => {
  const log = tbLog(TB_CFG, 15, 45), today = Core.addDays(D1, 15);
  const p15 = Core.buildPlan(TB_POOL, log, today, TB_CFG, 0, 15), p15x = Core.buildPlan(TB_POOL, log, today, TB_CFG, TB_CFG.newPerDay, 15);
  assert.equal(p15.moreNew, 0); assert.deepEqual(planIds(p15x), planIds(p15), '15 分钟里新题放不下，再来一组也加不进');
  // 时间很长、复习不多时：新题目标卡住，再来一组还能加
  const few = tbLog(TB_CFG, 3, 46), d3 = Core.addDays(D1, 3), p60 = Core.buildPlan(TB_POOL, few, d3, TB_CFG, 0, 60);
  assert.ok(p60.moreNew > 0, `${p60.moreNew}`);
  const p60x = Core.buildPlan(TB_POOL, few, d3, TB_CFG, TB_CFG.newPerDay, 60), nw = p => tbParts(p).nw.length;
  assert.ok(nw(p60x) > nw(p60) && nw(p60x) - nw(p60) <= p60.moreNew && tbParts(p60x).nwS <= 60 * 60 * 0.3, `${nw(p60)} → ${nw(p60x)}（${p60.moreNew}）`);
});

test('今天能做多少分钟：开着摸底、probeWait 时也一样守时间（真实题库编的记录）', () => {
  const items = realItems(), cfgR = realCfgOld(), cf = Object.assign({}, cfgR, {engine: Object.assign({}, cfgR.engine, {probeWait: true, firstGap: 3, oneWord: true})});
  const raw = genLog({items, cfg: cf, seed: 4999, days: 6, start: D1, places: 40, drills: 0.05}), today = Core.addDays(D1, 6);
  for (const m of [15, 30, 45, 60]) {
    const p = Core.buildPlan(items, raw, today, cf, 0, m), {rvS, nwS} = tbParts(p);
    assert.ok(nwS <= m * 18 && rvS + nwS <= m * 60, `${m}：新题 ${nwS}、复习 ${rvS}`);
  }
});

test('今天能做多少分钟：复习不够填满时，剩下的秒数也给新题（新题仍不超过目标，技能照 share）；复习够多时新题照旧只占三成', () => {
  const nwOf = p => p.phases.filter(x => x.key !== 'review').flatMap(x => x.items);
  const skillN = (p, k) => p.phases.filter(x => x.key === k).flatMap(x => x.items).length;
  for (const [name, log, today, cfg] of [
    ['没有记录、新题目标 90', [], D1, Object.assign({}, TB_CFG, {newPerDay: 90})],
    ['学了两天、复习很少', tbLog(TB_CFG, 2, 51), Core.addDays(D1, 2), Object.assign({}, TB_CFG, {newPerDay: 90})],
    ['学了两天、开着 oneWord', tbLog(TB_CFG, 2, 52), Core.addDays(D1, 2), Object.assign({}, TB_CFG, {newPerDay: 90, engine: {oneWord: true}})],
  ]) {
    const full = Core.buildPlan(TB_POOL, log, today, cfg, 0), fullRv = tbParts(full).rv;
    for (const m of [15, 30, 45, 60]) {
      const p = Core.buildPlan(TB_POOL, log, today, cfg, 0, m), {rv, nw, rvS, nwS} = tbParts(p), B = m * 60;
      assert.deepEqual(ids(rv), ids(fullRv), `${name} ${m}：复习不够，应当全部取完`);
      assert.ok(rvS + nwS <= B && nw.length <= cfg.newPerDay, `${name} ${m}：${rvS}+${nwS} / ${B}，新题 ${nw.length}`);
      // 新题是放得下的最大题数：没到目标时，再多一道就超出总时间
      if (nw.length < cfg.newPerDay) {
        const one = Core.buildPlan(TB_POOL, log, today, Object.assign({}, cfg, {newPerDay: nw.length + 1}), 0);
        assert.ok(rvS + tbSec(nwOf(one)) > B, `${name} ${m}：再多一道新题还放得下`);
      }
      const same = Core.buildPlan(TB_POOL, log, today, Object.assign({}, cfg, {newPerDay: nw.length}), 0);
      for (const k of ['vocab', 'grammar', 'listening']) assert.equal(skillN(p, k), skillN(same, k), `${name} ${m} ${k}`);
    }
    // 15 分钟接近 15 分钟（差不到一道题的时间）；60 分钟：新题到了目标，填不满
    const p15 = tbParts(Core.buildPlan(TB_POOL, log, today, cfg, 0, 15));
    assert.ok(p15.rvS + p15.nwS > 900 - 18 && p15.nw.length < cfg.newPerDay, `${name} 15 分钟：${p15.rvS + p15.nwS} 秒、新题 ${p15.nw.length}`);
    const p60 = tbParts(Core.buildPlan(TB_POOL, log, today, cfg, 0, 60));
    assert.ok(p60.nw.length === cfg.newPerDay && p60.rvS + p60.nwS < 3600, `${name} 60 分钟：新题 ${p60.nw.length}`);
  }
  // 复习够多（被时间截住）时：新题只占三成，和复习不够时的规矩无关
  const log = tbLog(TB_CFG, 15, 53), today = Core.addDays(D1, 15), cfg = Object.assign({}, TB_CFG, {newPerDay: 90});
  for (const m of [15, 30]) {
    const {rv, nwS} = tbParts(Core.buildPlan(TB_POOL, log, today, cfg, 0, m));
    assert.ok(rv.length < tbParts(Core.buildPlan(TB_POOL, log, today, cfg, 0)).rv.length && nwS <= m * 60 * 0.3, `${m}：复习 ${rv.length}、新题 ${nwS} 秒`);
  }
});

/* ==================== 先出新题，再复习，再出剩下的新题（engine.newFirst，2026-11-28） ==================== */
const NF_SRC = srcAt('2792e3d371e9d6268177dc22e9f795960b5b9e2d');   // 开工时 main 上的 core.js（还没有 newFirst）
const nfCfg = (base, n, more) => Object.assign({}, base, {engine: Object.assign({}, base.engine || {}, {newFirst: n}, more || {})});
// 从课表里按技能拼回全部新题（first 里的这一类 + 剩下的这一类）
const newSkillIds = (plan, skill) => plan.phases.filter(p => p.key !== 'review').flatMap(p => p.items).filter(i => i.skill === skill).map(i => i.id);
const flatPlan = plan => plan.phases.flatMap(p => p.items.map(it => ({key: p.key, name: p.name, id: it.id, skill: it.skill})));

test('newFirstOf 规整：只有 1 以上的整数算开，其余都当没开返回 0', () => {
  for (const eng of [undefined, null, {}, {newFirst: undefined}, {newFirst: null}, {newFirst: 0}, {newFirst: -1}, {newFirst: -100},
    {newFirst: 0.5}, {newFirst: 2.5}, {newFirst: '1'}, {newFirst: '10'}, {newFirst: true}, {newFirst: false}, {newFirst: NaN},
    {newFirst: Infinity}, {newFirst: -Infinity}, {newFirst: []}, {newFirst: {}}]) {
    assert.equal(Core.newFirstOf(eng), 0, JSON.stringify(eng));
  }
  assert.equal(Core.newFirstOf({newFirst: 1}), 1);
  assert.equal(Core.newFirstOf({newFirst: 10}), 10);
  assert.equal(Core.newFirstOf({newFirst: 999}), 999);
});

test('newFirst 关着（不写或写成无效值）时，和改之前（2792e3d）逐项一样（编出来的记录、真实题库、选分钟数）', () => {
  let n = 0, total = 0;
  const bad = [undefined, 0, -3, 2.5, '10', true, false, null];
  for (let k = 0; k < 24; k++) {
    const base = SYN_CFGS[k % 3], days = 4 + (k * 5) % 18, today = Core.addDays(D1, days - 1);
    const v = bad[k % bad.length], cf = v === undefined ? base : nfCfg(base, v);
    const raw = genLog({items: SYN, cfg: base, seed: 5100 + k, days, start: D1, todayN: 2 + k % 7, places: k % 2 ? 3 : 0, drills: 0.15});
    const r = compareCores({Old: coreFrom(NF_SRC), New: Core, items: SYN, points: SYN_PTS, cfg: cf, raw, today});
    assert.deepEqual(r.diffs, [], `第 ${k} 份（newFirst ${JSON.stringify(v)}）`);
    total += r.total; n++;
  }
  const items = realItems(), cfgR = realCfgOld(), pts = [...new Set(items.flatMap(i => i.points))].map(id => ({id, name: id, group: 'G'}));
  const raw = genLog({items, cfg: cfgR, seed: 5199, days: 5, start: D1, todayN: 15, places: 20});
  const td = Core.addDays(D1, 4);
  const r = compareCores({Old: coreFrom(NF_SRC), New: Core, items, points: pts, cfg: nfCfg(cfgR, 0), raw, today: td});
  assert.deepEqual(r.diffs, [], '真实题库');
  total += r.total; n++;
  // 给了 minutes 时关着也和改之前逐题相同
  const Old = coreFrom(NF_SRC), logT = tbLog(TB_CFG, 12, 61), dT = Core.addDays(D1, 12);
  for (const m of [0, 15, 30, 45, 60]) for (const v of [undefined, 0, '10', 1.5]) {
    const cf = v === undefined ? TB_CFG : nfCfg(TB_CFG, v);
    assert.deepEqual(Core.buildPlan(TB_POOL, logT, dT, cf, 0, m), Old.buildPlan(TB_POOL, logT, dT, TB_CFG, 0, m), `m=${m} v=${v}`);
  }
  console.log(`newFirst 没开：和 2792e3d 比了 ${n} 份记录、${total} 项`);
});

test('newFirst 开着：有复习时合成 first「新的」（轮着取顺序），每个 key 最多出现一次；没有复习时不拆；集合、各技能先后、total、moreNew 不变', () => {
  const pool = [
    mk('r1', 'pR'), mk('r2', 'pR'), mk('r3', 'pR'),
    ...many('v', 'pV', 5, 'vocab'), ...many('g', 'pG', 4, 'grammar'), lis('l1', 'pL'), lis('l2', 'pL'),
  ];
  const base = {newPerDay: 7, reviewCap: 40, share: {vocab: 4 / 7, listening: 1 / 7}};
  // 没有复习题时不拆：和关着时完全一致（不出 first）
  assert.deepEqual(Core.buildPlan(pool, [], D1, nfCfg(base, 4), 0), Core.buildPlan(pool, [], D1, base, 0));
  assert.deepEqual(Core.buildPlan(pool, [], D1, nfCfg(base, 10), 0), Core.buildPlan(pool, [], D1, base, 0));
  // 有复习题：D1 答了 3 道，D2 到期
  const log = [rec(D1, 'r1', true), rec(D1, 'r2', true), rec(D1, 'r3', true)];
  const off = Core.buildPlan(pool, log, D2, base, 0);
  assert.deepEqual(off.phases.map(p => [p.key, ids(p.items)]), [
    ['review', ['r1', 'r2', 'r3']], ['vocab', ['v1', 'v2', 'v3', 'v4']], ['grammar', ['g1', 'g2']], ['listening', ['l1']],
  ]);
  // N = 4：轮着取 v1, g1, l1, v2 合成 first「新的」；剩下 vocab:[v3,v4], grammar:[g2]
  const p4 = Core.buildPlan(pool, log, D2, nfCfg(base, 4), 0);
  assert.deepEqual(p4.phases.map(p => [p.key, p.name, ids(p.items)]), [
    ['first', '新的', ['v1', 'g1', 'l1', 'v2']],
    ['review', '热身', ['r1', 'r2', 'r3']],
    ['vocab', '单词', ['v3', 'v4']], ['grammar', '文法', ['g2']],
  ]);
  assert.equal(p4.total, off.total); assert.equal(p4.moreNew, off.moreNew);
  // N = 6：R1 v1,g1,l1；R2 v2,g2；R3 v3 → 剩 v4
  const p6 = Core.buildPlan(pool, log, D2, nfCfg(base, 6), 0);
  assert.deepEqual(p6.phases.map(p => [p.key, ids(p.items)]), [
    ['first', ['v1', 'g1', 'l1', 'v2', 'g2', 'v3']], ['review', ['r1', 'r2', 'r3']], ['vocab', ['v4']],
  ]);
  // N = 20（大于新题总数 7）：全部新题都在 first 里、排在复习前面，后面没有剩余新题
  const p20 = Core.buildPlan(pool, log, D2, nfCfg(base, 20), 0);
  assert.deepEqual(p20.phases.map(p => [p.key, ids(p.items)]), [
    ['first', ['v1', 'g1', 'l1', 'v2', 'g2', 'v3', 'v4']], ['review', ['r1', 'r2', 'r3']],
  ]);
  assert.equal(p20.total, off.total); assert.equal(p20.moreNew, off.moreNew);
  // N = 1：只先出一道单词 v1
  const p1 = Core.buildPlan(pool, log, D2, nfCfg(base, 1), 0);
  assert.deepEqual(p1.phases.map(p => [p.key, ids(p.items)]), [
    ['first', ['v1']], ['review', ['r1', 'r2', 'r3']],
    ['vocab', ['v2', 'v3', 'v4']], ['grammar', ['g1', 'g2']], ['listening', ['l1']],
  ]);
  // 缺少单词新题时，轮着取文法、听力
  const noVocabPool = pool.filter(i => i.skill !== 'vocab');
  const pNV = Core.buildPlan(noVocabPool, log, D2, nfCfg(Object.assign({}, base, {newPerDay: 6, share: {vocab: 0, listening: 1 / 3}}), 3), 0);
  assert.deepEqual(pNV.phases.map(p => [p.key, ids(p.items)]), [
    ['first', ['g1', 'l1', 'g2']], ['review', ['r1', 'r2', 'r3']], ['grammar', ['g3', 'g4']], ['listening', ['l2']],
  ]);
  // 各种 N、多种配置和分钟数：检查不变量
  const logT = tbLog(TB_CFG, 15, 62), dT = Core.addDays(D1, 15);
  for (const cf0 of [TB_CFG, Object.assign({}, TB_CFG, {engine: {weak: true, oneWord: true, firstGap: 3}})]) {
    for (const m of [0, 15, 30, 60]) {
      const offP = Core.buildPlan(TB_POOL, logT, dT, cf0, 0, m);
      const totalNew = offP.phases.filter(p => p.key !== 'review').reduce((s, p) => s + p.items.length, 0);
      for (const N of [1, 4, 10, 25, 100]) {
        const onP = Core.buildPlan(TB_POOL, logT, dT, nfCfg(cf0, N), 0, m);
        assert.equal(onP.total, offP.total, `m=${m} N=${N}`);
        assert.equal(onP.moreNew, offP.moreNew, `m=${m} N=${N}`);
        // 每个 key 最多出现一次
        const ks = onP.phases.map(p => p.key);
        assert.equal(new Set(ks).size, ks.length, `m=${m} N=${N} key 重复：${ks.join()}`);
        // 复习不变；每个技能在 first + 剩下里的先后与关着时完全相同
        assert.deepEqual(ids((onP.phases.find(p => p.key === 'review') || {items: []}).items), ids((offP.phases.find(p => p.key === 'review') || {items: []}).items));
        for (const k of ['vocab', 'grammar', 'listening']) assert.deepEqual(newSkillIds(onP, k), newSkillIds(offP, k), `m=${m} N=${N} ${k}`);
        const flat = flatPlan(onP), frontN = Math.min(N, totalNew);
        assert.ok(flat.slice(0, frontN).every(x => x.key === 'first'), `m=${m} N=${N} 前 ${frontN} 题都要在 first 里`);
        if (N >= totalNew) {
          assert.deepEqual(ks, ['first', 'review'], `m=${m} N=${N} 新题应全在 first、排在复习前面`);
        }
      }
    }
  }
});

test('newFirst 开着：小名额点「再来一组」时，已在 first 里的题不挪到复习后面，first 可因新题变多而变长', () => {
  const pool = [
    mk('r1', 'pR'), mk('r2', 'pR'),
    ...many('v', 'pV', 12, 'vocab'), ...many('g', 'pG', 10, 'grammar'), ...Array.from({length: 6}, (_, i) => lis(`l${i + 1}`, 'pL')),
  ];
  const log = [rec(D1, 'r1', true), rec(D1, 'r2', true)];
  // 场景 A：newPerDay=6, share={vocab:0.5, listening:0.2} -> v:3, g:2, l:1；N=6 时 first=[v1,g1,l1,v2,g2,v3]
  // 点「再来一组」（extra=6 -> v:6, g:4, l:2）：v3 必须留在 first，不能被 l2 挤到复习后面
  const cfgA = {newPerDay: 6, reviewCap: 40, share: {vocab: 0.5, listening: 0.2}, engine: {newFirst: 6}};
  const a0 = Core.buildPlan(pool, log, D2, cfgA, 0);
  const a1 = Core.buildPlan(pool, log, D2, cfgA, 6);
  assert.deepEqual(ids(a0.phases[0].items), ['v1', 'g1', 'l1', 'v2', 'g2', 'v3']);
  assert.deepEqual(ids(a1.phases[0].items), ids(a0.phases[0].items), '已在 first 里的 v3 不得被挪到复习后面');
  assert.deepEqual(a1.phases.map(p => [p.key, ids(p.items)]), [
    ['first', ['v1', 'g1', 'l1', 'v2', 'g2', 'v3']],
    ['review', ['r1', 'r2']],
    ['vocab', ['v4', 'v5', 'v6']], ['grammar', ['g3', 'g4']], ['listening', ['l2']],
  ]);
  // 场景 B：N=10 大于 newPerDay=6；extra=0 时 first 6 道，extra=6 时保留前 6 道原位并补长到 10 道，extra=12 时不再变
  const cfgB = {newPerDay: 6, reviewCap: 40, share: {vocab: 0.5, listening: 0.2}, engine: {newFirst: 10}};
  const b0 = Core.buildPlan(pool, log, D2, cfgB, 0);
  const b1 = Core.buildPlan(pool, log, D2, cfgB, 6);
  const b2 = Core.buildPlan(pool, log, D2, cfgB, 12);
  assert.deepEqual(ids(b0.phases[0].items), ['v1', 'g1', 'l1', 'v2', 'g2', 'v3']);
  assert.deepEqual(ids(b1.phases[0].items).slice(0, 6), ids(b0.phases[0].items), '原有 6 道保持在最前不变');
  assert.equal(b1.phases[0].items.length, 10, 'first 可因新题变多而补长到 N');
  assert.deepEqual(ids(b1.phases[0].items), ['v1', 'g1', 'l1', 'v2', 'g2', 'v3', 'v4', 'g3', 'l2', 'v5']);
  assert.deepEqual(ids(b2.phases[0].items), ids(b1.phases[0].items), '补满 N 后再点再来一组 first 不变');
  // 无论 extra 多少，每个技能拼起来仍和关着时一样
  for (const ex of [0, 6, 12]) {
    const on = Core.buildPlan(pool, log, D2, cfgB, ex), off = Core.buildPlan(pool, log, D2, Object.assign({}, cfgB, {engine: {}}), ex);
    assert.equal(on.total, off.total); assert.equal(on.moreNew, off.moreNew);
    for (const k of ['vocab', 'grammar', 'listening']) assert.deepEqual(newSkillIds(on, k), newSkillIds(off, k));
  }
});

test('newFirst 开着：不改重放和到期日；换开关时记住的结果跟着重算', () => {
  const cf = SYN_CFGS[2], today = Core.addDays(D1, 7);
  const log = genLog({items: SYN, cfg: cf, seed: 63, days: 7, start: D1, places: 3, drills: 0.1});
  const on = nfCfg(cf, 5);
  assert.deepEqual(sorted(Core.replay(log, undefined, on.engine, SYN)), sorted(Core.replay(log, undefined, cf.engine, SYN)));
  assert.deepEqual(Core.forecast(SYN, log, today, 14, on.engine), Core.forecast(SYN, log, today, 14, cf.engine));
  const out = (C, c) => planIds(C.buildPlan(SYN, log, today, c, 0));
  const a = out(Core, cf), b = out(Core, nfCfg(cf, 4)), c = out(Core, cf), d = out(Core, nfCfg(cf, 8)), e = out(Core, nfCfg(cf, '4'));
  assert.notDeepEqual(b, a); assert.deepEqual(c, a); assert.notDeepEqual(d, b); assert.deepEqual(e, a);
  for (const [x, cc] of [[a, cf], [b, nfCfg(cf, 4)], [d, nfCfg(cf, 8)]]) assert.deepEqual(x, out(blankCore(), cc));
});

test('newFirst 开着：逐题作答（含答错重来）、再来一组、选分钟数、开 oneWord 和 probeWait，first 不换位置，sessionState 逐阶段正确', () => {
  const base = Object.assign({}, TB_CFG, {engine: {weak: true, oneWord: true, firstGap: 3, newFirst: 10}});
  const log0 = tbLog(TB_CFG, 15, 64), today = Core.addDays(D1, 15);
  const firstIds = p => ids((p.phases.find(x => x.key === 'first') || {items: []}).items);
  for (const m of [30, 0]) {
    const p0 = Core.buildPlan(TB_POOL, log0, today, base, 0, m), log = log0.slice();
    assert.deepEqual(p0.phases.map(x => x.key), ['first', 'review', 'vocab', 'grammar', 'listening'], `m=${m} 应当 5 个阶段`);
    assert.equal(p0.phases[0].items.length, 10);
    let t = 6e12, prevCur = 0, wrongOnce = new Set();
    for (let g = 0; g < 600; g++) {
      const s = Core.sessionState(p0, log, today, base.engine);
      if (s.cur < 0) {
        assert.equal(s.done, true);
        assert.equal(s.cleared, p0.total);
        assert.ok(s.phases.every(ph => ph.cleared === ph.total && ph.queue.length === 0));
        break;
      }
      assert.ok(s.cur >= prevCur, `m=${m} cur 只能往前走：${prevCur} -> ${s.cur}`);
      prevCur = s.cur;
      for (let i = 0; i < s.cur; i++) assert.ok(s.phases[i].cleared === s.phases[i].total && s.phases[i].queue.length === 0);
      for (let i = s.cur + 1; i < s.phases.length; i++) assert.equal(s.phases[i].cleared, 0, `m=${m} 阶段 ${i} 还没做到不应有 cleared`);
      const ph = s.phases[s.cur], it = ph.queue[0];
      const fail = !wrongOnce.has(s.cur);
      if (fail) wrongOnce.add(s.cur);
      log.push(rx(today, it.id, !fail, {t: t++}));
      const again = Core.buildPlan(TB_POOL, log, today, base, 0, m);
      assert.deepEqual(planIds(again), planIds(p0), `m=${m} 答了 ${it.id} 以后课表变了`);
      assert.deepEqual(firstIds(again), firstIds(p0), `m=${m} 答了 ${it.id} 以后 first 变了`);
      if (fail) {
        const s2 = Core.sessionState(again, log, today, base.engine);
        assert.equal(s2.cur, s.cur);
        assert.equal(s2.phases[s.cur].queue[s2.phases[s.cur].queue.length - 1].id, it.id, '答错的题排到本阶段末尾');
        assert.equal(s2.phases[s.cur].cleared, ph.cleared);
      }
    }
    assert.ok(Core.sessionState(p0, log, today, base.engine).done, `m=${m} 应当全部答完`);
    if (m === 0) {
      const more = Core.buildPlan(TB_POOL, log, today, base, base.newPerDay, 0);
      assert.ok(more.total > p0.total);
      assert.deepEqual(firstIds(more), firstIds(p0), '点了再来一组以后 first 不能换位置');
      const sm = Core.sessionState(more, log, today, base.engine);
      assert.equal(sm.done, false);
      assert.equal(sm.cur, 2, '再来一组后 cur 应在 review(1) 之后指向 vocab(2)');
      assert.equal(sm.phases[0].queue.length, 0); assert.equal(sm.phases[1].queue.length, 0);
    }
  }
  // 真实题库 + 摸底 + probeWait + oneWord + firstGap + newFirst + minutes
  const items = realItems(), cfgR = realCfgOld();
  const cfAll = Object.assign({}, cfgR, {engine: Object.assign({}, cfgR.engine, {probeWait: true, firstGap: 3, oneWord: true, newFirst: 10})});
  const raw = genLog({items, cfg: cfAll, seed: 65, days: 6, start: D1, places: 40, drills: 0.05}), d6 = Core.addDays(D1, 6);
  for (const m of [0, 30]) {
    const p0 = Core.buildPlan(items, raw, d6, cfAll, 0, m), f0 = firstIds(p0);
    assert.equal(f0.length, 10);
    let lg = raw.slice(), t = 7e12;
    for (let k = 0; k < 15; k++) {
      const s = Core.sessionState(p0, lg, d6, cfAll.engine);
      if (s.cur < 0) break;
      lg.push(rx(d6, s.phases[s.cur].queue[0].id, k % 3 !== 0, {t: t++}));
      const p1 = Core.buildPlan(items, lg, d6, cfAll, 0, m);
      assert.deepEqual(firstIds(p1), f0, `真实题库 m=${m} 第 ${k + 1} 题后 first 变了`);
      assert.deepEqual(planIds(p1), planIds(p0), `真实题库 m=${m} 第 ${k + 1} 题后课表变了`);
    }
    if (m === 0 && p0.moreNew > 0) {
      const px = Core.buildPlan(items, lg, d6, cfAll, cfAll.newPerDay, 0);
      assert.deepEqual(firstIds(px), f0, '真实题库点了再来一组以后 first 变了');
    }
  }
});

/* ==================== 摸底并进每天的课表（engine.placePerDay，2026-11-28） ==================== */
const PPD_SRC = srcAt('24e3d1034ba4ea7ebe8748996879c738526e6cb8');   // 改之前合并好 main 的 core.js（还没有 placePerDay）
const ppdCfg = (base, k, more) => Object.assign({}, base, {engine: Object.assign({placement: true}, base.engine || {}, {placePerDay: k}, more || {})});

test('placePerDayOf 规整：只有摸底开着而且是 1 以上的整数才算开，其余一律当没开返回 0', () => {
  assert.equal(typeof Core.placePerDayOf, 'function');
  for (const eng of [
    undefined, null, {}, {placePerDay: 15}, {placement: false, placePerDay: 15}, {placement: 0, placePerDay: 15},
    {placement: '', placePerDay: 15}, {placement: null, placePerDay: 15},
    {placement: true}, {placement: true, placePerDay: undefined}, {placement: true, placePerDay: null},
    {placement: true, placePerDay: 0}, {placement: true, placePerDay: -1}, {placement: true, placePerDay: -15},
    {placement: true, placePerDay: 0.5}, {placement: true, placePerDay: 15.2}, {placement: true, placePerDay: '15'},
    {placement: true, placePerDay: true}, {placement: true, placePerDay: false}, {placement: true, placePerDay: NaN},
    {placement: true, placePerDay: Infinity}, {placement: true, placePerDay: -Infinity},
    {placement: true, placePerDay: []}, {placement: true, placePerDay: {}},
  ]) {
    assert.equal(Core.placePerDayOf(eng), 0, JSON.stringify(eng));
  }
  assert.equal(Core.placePerDayOf({placement: true, placePerDay: 1}), 1);
  assert.equal(Core.placePerDayOf({placement: true, placePerDay: 15}), 15);
  assert.equal(Core.placePerDayOf({placement: true, placePerDay: 999}), 999);
});

test('placePerDay 关着（不写、无效值、或 placement 关着）时，buildPlan 与 sessionState 等和改之前（24e3d10）逐题逐项相同', () => {
  const Old = coreFrom(PPD_SRC);
  let n = 0, total = 0;
  const bad = [undefined, 0, -5, 1.5, '15', true, false, null];
  for (let k = 0; k < 24; k++) {
    const base = SYN_CFGS[k % 3], days = 4 + (k * 5) % 18, today = Core.addDays(D1, days - 1);
    const pon = !!(base.engine && base.engine.placement);
    const v = pon ? bad[k % bad.length] : 15;   // placement 关着时就算写 15 也当没开
    const cf = v === undefined ? base : Object.assign({}, base, {engine: Object.assign({}, base.engine || {}, {placePerDay: v})});
    const raw = genLog({items: SYN, cfg: base, seed: 7100 + k, days, start: D1, todayN: 2 + k % 7, places: k % 2 ? 3 : 0, drills: 0.15});
    const r = compareCores({Old, New: Core, items: SYN, points: SYN_PTS, cfg: cf, raw, today});
    assert.deepEqual(r.diffs, [], `第 ${k} 份（placePerDay ${JSON.stringify(v)}）`);
    total += r.total; n++;
  }
  const itemsR = realItems(), cfgR = realCfgPre79(), pts = [...new Set(itemsR.flatMap(i => i.points))].map(id => ({id, name: id, group: 'G'}));
  const rawR = genLog({items: itemsR, cfg: cfgR, seed: 7199, days: 5, start: D1, todayN: 15, places: 20});
  const td = Core.addDays(D1, 4);
  for (const v of [undefined, 0, '15']) {
    const cf = v === undefined ? cfgR : Object.assign({}, cfgR, {engine: Object.assign({}, cfgR.engine, {placePerDay: v})});
    const r = compareCores({Old, New: Core, items: itemsR, points: pts, cfg: cf, raw: rawR, today: td});
    assert.deepEqual(r.diffs, [], `真实题库 v=${JSON.stringify(v)}`);
    total += r.total; n++;
  }
  // 给了 minutes、extra 时，buildPlan 和 sessionState 返回对象连键名都和改之前一模一样（不挂多余的 probes / placeKnown）
  for (const m of [0, 15, 30, 45, 60]) for (const ex of [0, 30]) {
    const pNew = Core.buildPlan(itemsR, rawR, td, cfgR, ex, m), pOld = Old.buildPlan(itemsR, rawR, td, cfgR, ex, m);
    assert.deepEqual(pNew, pOld, `m=${m} ex=${ex} buildPlan`);
    assert.equal('probes' in pNew, false);
    const sNew = Core.sessionState(pNew, rawR, td, cfgR.engine), sOld = Old.sessionState(pOld, rawR, td, cfgR.engine);
    assert.deepEqual(sNew, sOld, `m=${m} ex=${ex} sessionState`);
    assert.equal('placeKnown' in sNew, false);
  }
  console.log(`placePerDay 没开：和 24e3d10 比了 ${n} 份记录、${total} 项`);
});

test('placePerDay 重放不改：打开开关前后，合成记录与公开题库生成的确定性记录上每道题的到期日、每个词认不认得完全不变；缓存跟着开关变', () => {
  const cf = SYN_CFGS[2], on = ppdCfg(cf, 15), today = Core.addDays(D1, 8);
  const log = genLog({items: SYN, cfg: cf, seed: 7201, days: 8, start: D1, places: 4, drills: 0.1});
  assert.deepEqual(sorted(Core.replay(log, undefined, on.engine, SYN)), sorted(Core.replay(log, undefined, cf.engine, SYN)));
  assert.deepEqual(Core.placementStats(SYN, log, on.engine), Core.placementStats(SYN, log, cf.engine));
  assert.deepEqual(Core.forecast(SYN, log, today, 14, on.engine), Core.forecast(SYN, log, today, 14, cf.engine));

  // 公开题库真实题号 + 固定种子合成记录：开关打开前后状态必须逐项相同。
  const itemsR = realItems(), cfgOff = realCfg();
  cfgOff.engine = Object.assign({}, cfgOff.engine || {}, {placement: true});
  delete cfgOff.engine.placePerDay;
  const cfgOn15 = ppdCfg(cfgOff, 15);
  const raw = genLog({items: itemsR, cfg: cfgOff, seed: 902813, days: 12, start: D1, places: 4, drills: 0});
  assert.ok(raw.length > 0, '固定种子必须生成公开题库记录');
  assert.ok(raw.some(r => r.place), '记录必须实际包含摸底作答');
  assert.ok(raw.every(r => itemsR.some(i => i.id === r.item)), '合成记录只引用公开题库题号');
  const tidy = Core.tidyLog(raw, {today: Core.addDays(D1, 11)});
  const stOff = Core.replay(tidy.log, undefined, cfgOff.engine, itemsR);
  const stOn = Core.replay(tidy.log, undefined, cfgOn15.engine, itemsR);
  assert.deepEqual(sorted(stOn), sorted(stOff), '公开题库合成记录每道题状态与到期日不变');
  assert.ok(stOff.place.words.size > 0, '合成记录必须摸过至少一个公开题库词');
  assert.ok(stOff.place.hidden.size > 0, '合成记录必须产生 covered 隐藏题');
  assert.deepEqual([...stOn.place.words], [...stOff.place.words], '每个摸过的词记录不变');
  assert.deepEqual([...stOn.place.hidden], [...stOff.place.hidden], 'covered 隐藏题不变');
  assert.ok(stOff.place.pc.probe.size > 0, '合成记录必须覆盖可查询认得状态的词');
  for (const w of stOff.place.pc.probe.keys()) assert.equal(stOn.place.known(w), stOff.place.known(w), `词 ${w} 认得与否不变`);
  assert.deepEqual(Core.placementStats(itemsR, tidy.log, cfgOn15.engine), Core.placementStats(itemsR, tidy.log, cfgOff.engine));

  // memoKey / sameKey：同一份记录来回切 placePerDay，每次都和新建的空白核心一致
  const sparsePool = [...many('g', 'pG', 6), ...Array.from({length: 8}, (_, i) => word3(`词${i}`, 'pW')).flat()];
  const baseC = {newPerDay: 10, reviewCap: 40, share: {vocab: 0.6, listening: 0}, engine: {placement: true, newFirst: 4}};
  const lg = [rec(D1, 'g1', true)];
  const out = (C, c) => Core.planIds ? C.buildPlan(sparsePool, lg, D2, c, 0) : C.buildPlan(sparsePool, lg, D2, c, 0);
  const a = out(Core, baseC), b = out(Core, ppdCfg(baseC, 4)), c = out(Core, baseC), d = out(Core, ppdCfg(baseC, 8)), e = out(Core, ppdCfg(baseC, '4'));
  assert.equal(b.probes.length, 4); assert.equal(d.probes.length, 6);
  assert.deepEqual(c, a); assert.deepEqual(e, a);
  for (const [x, cc] of [[a, baseC], [b, ppdCfg(baseC, 4)], [d, ppdCfg(baseC, 8)]]) assert.deepEqual(x, out(blankCore(), cc));
});

test('placePerDay 补位与阶段：只补新单词自身名额、别的技能让出的名额绝不补摸底、总数封顶、排在 first 后 review 前（无 first 排最前）、计入 minutes 预算', () => {
  // 题库：15 个带摸底题的词（語0..語14，每词 3 题），6 道无摸底普通单词（v1..v6），20 道文法（g1..g20），2 道复习题（r1,r2）
  const probeWords = Array.from({length: 15}, (_, i) => word3(`語${i}`, 'pW')).flat();
  const pool = [mk('r1', 'pR'), mk('r2', 'pR'), ...many('v', 'pV', 6, 'vocab'), ...many('g', 'pG', 20, 'grammar'), ...probeWords];
  const base = {newPerDay: 20, reviewCap: 40, share: {vocab: 0.5, listening: 0.2}, engine: {placement: true, newFirst: 4, placePerDay: 15}};
  const logRev = [rec(D1, 'r1', true), rec(D1, 'r2', true)];

  // 1) 新单词自身名额够填（newPerDay=10 -> want.vocab=5，普通单词有 6 道）：补 0 道摸底，不出 place 阶段，但挂空 probes
  const enoughCfg = Object.assign({}, base, {newPerDay: 10});
  const pEnough = Core.buildPlan(pool, logRev, D2, enoughCfg, 0);
  assert.deepEqual(pEnough.probes, []);
  assert.ok(!pEnough.phases.some(p => p.key === 'place'));

  // 2) 新单词自身名额 10，普通单词只有 6 道 -> 缺口 4 道：只补前 4 个未摸词的摸底题；听力 0 道让出的 4 个名额给文法（6+4=10），不给摸底
  const pGap4 = Core.buildPlan(pool, logRev, D2, base, 0);
  assert.deepEqual(pGap4.probes, ['語0-p', '語1-p', '語2-p', '語3-p']);
  assert.deepEqual(pGap4.phases.map(p => [p.key, p.name, p.items.length]), [
    ['first', '新的', 4],
    ['place', '摸底', 4],
    ['review', '热身', 2],
    ['vocab', '单词', 4],
    ['grammar', '文法', 8],
  ]);
  // first 里只含普通新题（v1,g1,v2,g2），不含摸底题
  assert.deepEqual(ids(pGap4.phases[0].items), ['v1', 'g1', 'v2', 'g2']);
  assert.deepEqual(ids(pGap4.phases[1].items), pGap4.probes);

  // 3) 文法和听力全都 0 道（别的技能让出 10 个空名额）：普通单词 6 道，自身名额 10 道 -> 摸底仍然只补 4 道，绝不吃文法/听力的 10 个空名额！
  const noGramPool = pool.filter(i => !i.id.startsWith('g'));
  const pNoGram = Core.buildPlan(noGramPool, logRev, D2, base, 0);
  assert.deepEqual(pNoGram.probes, ['語0-p', '語1-p', '語2-p', '語3-p'], '别的技能空出来的名额不许拿去补摸底');
  assert.equal(pNoGram.total, 6 + 4 + 2);

  // 4) 缺口大于 placePerDay（普通单词 0 道，want.vocab=10，placePerDay=5）：最多补 5 道，单词没补满的 5 个名额照常让给文法
  const noRegVocab = pool.filter(i => !i.id.startsWith('v'));
  const pCap5 = Core.buildPlan(noRegVocab, logRev, D2, ppdCfg(base, 5), 0);
  assert.deepEqual(pCap5.probes, ['語0-p', '語1-p', '語2-p', '語3-p', '語4-p']);
  assert.equal(newSkillIds(pCap5, 'grammar').length, 15, '单词扣掉 5 道摸底后剩 5 个空位，连同听力的 4 个一起让给文法（6+5+4=15）');

  // 5) 没有 first 时排在最前：① 没有复习题；② newFirst 关着；③ 有复习且开着 newFirst 但普通新题为 0 道
  const pNoRev = Core.buildPlan(pool, [], D1, base, 0);
  assert.deepEqual(pNoRev.phases.map(p => p.key), ['place', 'vocab', 'grammar']);
  const pNfOff = Core.buildPlan(pool, logRev, D2, ppdCfg(base, 15, {newFirst: 0}), 0);
  assert.deepEqual(pNfOff.phases.map(p => p.key), ['place', 'review', 'vocab', 'grammar']);
  const onlyProbesAndRev = [mk('r1', 'pR'), ...probeWords];
  const pOnlyPR = Core.buildPlan(onlyProbesAndRev, [rec(D1, 'r1', true)], D2, base, 0);
  assert.deepEqual(pOnlyPR.phases.map(p => p.key), ['place', 'review'], '普通新题为 0 道时不出空的 first，place 排在最前');

  // 6) 给了 minutes 时，摸底题的秒数算在预算里（复习多时新题+摸底 <= 三成预算；总秒数 <= 总预算）
  const bigPool = [
    ...Array.from({length: 120}, (_, i) => mk(`rv${i}`, 'pR')),
    ...many('g', 'pG', 40, 'grammar'),
    ...Array.from({length: 30}, (_, i) => word3(`探${i}`, 'pW')).flat(),
  ];
  const bigLog = Array.from({length: 120}, (_, i) => rec(D1, `rv${i}`, true));
  const bigCfg = {newPerDay: 60, reviewCap: 250, share: {vocab: 0.5, listening: 0.2}, engine: {placement: true, newFirst: 10, placePerDay: 15}};
  for (const m of [15, 30, 45, 60]) {
    const pm = Core.buildPlan(bigPool, bigLog, D2, bigCfg, 0, m), B = m * 60;
    const nonRevSec = pm.phases.filter(p => p.key !== 'review').flatMap(p => p.items).reduce((s, it) => s + Core.SEC[it.skill], 0);
    const allSec = pm.phases.flatMap(p => p.items).reduce((s, it) => s + Core.SEC[it.skill], 0);
    assert.ok(pm.probes.length > 0 && pm.probes.length <= 15, `m=${m} probes=${pm.probes.length}`);
    assert.ok(nonRevSec <= B * 0.3, `m=${m} 新题加摸底 ${nonRevSec}s 超过三成 ${B * 0.3}s`);
    assert.ok(allSec <= B, `m=${m} 总秒数 ${allSec}s 超过预算 ${B}s`);
  }
});

test('sessionState：课表里的摸底题只问一次（答错或点不知道都不重问），带 place:1 照认，不进 wrongItems/firstOk/distinct，另算 placeKnown/placeUnknown', () => {
  const probeWords = Array.from({length: 6}, (_, i) => word3(`語${i}`, 'pW')).flat();
  const pool = [mk('r1', 'pR'), mk('v1', 'pV', 'vocab'), mk('g1', 'pG', 'grammar'), ...probeWords];
  const cf = {newPerDay: 6, reviewCap: 40, share: {vocab: 0.5, listening: 0}, engine: {placement: true, newFirst: 2, placePerDay: 10}};
  const baseLog = [rec(D1, 'r1', true)];
  const plan = Core.buildPlan(pool, baseLog, D2, cf, 0);
  // want.vocab=3，普通单词只有 v1（1道） -> 补 2 道摸底（語0-p, 語1-p）；阶段：first[v1,g1] -> place[語0-p,語1-p] -> review[r1]
  assert.deepEqual(plan.probes, ['語0-p', '語1-p']);
  assert.deepEqual(plan.phases.map(p => [p.key, ids(p.items)]), [
    ['first', ['v1', 'g1']], ['place', ['語0-p', '語1-p']], ['review', ['r1']],
  ]);

  let log = baseLog.slice(), t = 1000;
  let s = Core.sessionState(plan, log, D2, cf.engine);
  assert.equal(s.placeKnown, 0); assert.equal(s.placeUnknown, 0); assert.equal(s.cur, 0);

  // 先答 first：v1 答对，g1 答错（普通题答错要排到 first 队尾重问）
  log.push(rx(D2, 'v1', true, {t: t++}), rx(D2, 'g1', false, {t: t++}));
  s = Core.sessionState(plan, log, D2, cf.engine);
  assert.equal(s.cur, 0); assert.deepEqual(ids(s.phases[0].queue), ['g1']);
  assert.equal(s.distinct, 2); assert.equal(s.firstOk, 1); assert.deepEqual(s.wrongItems, ['g1']);

  // g1 重问答对 -> 进 place 阶段（cur=1）
  log.push(rx(D2, 'g1', true, {t: t++}));
  s = Core.sessionState(plan, log, D2, cf.engine);
  assert.equal(s.cur, 1); assert.deepEqual(ids(s.phases[1].queue), ['語0-p', '語1-p']);

  // 课表外的独立摸底记录（語5-p）和加练记录（r1 drill:1）不混入今天课表进度
  log.push(rx(D2, '語5-p', false, {t: t++, place: 1}), rx(D2, 'r1', false, {t: t++, drill: 1}));
  s = Core.sessionState(plan, log, D2, cf.engine);
  assert.equal(s.cur, 1); assert.equal(s.placeKnown, 0); assert.equal(s.placeUnknown, 0); assert.equal(s.answered, 3);

  // 語0-p 点「不知道」（ok:false, dk:1, place:1）：只问一次直接算过，不进队尾重问，也不进 wrongItems/distinct/firstOk！
  log.push(rx(D2, '語0-p', false, {t: t++, place: 1, dk: 1, ans: '不知道'}));
  s = Core.sessionState(plan, log, D2, cf.engine);
  assert.equal(s.cur, 1);
  assert.deepEqual(ids(s.phases[1].queue), ['語1-p'], '答错的摸底题不排进队尾重问');
  assert.equal(s.phases[1].cleared, 1);
  assert.equal(s.placeKnown, 0); assert.equal(s.placeUnknown, 1);
  assert.equal(s.distinct, 2, '摸底题不进 distinct');
  assert.equal(s.firstOk, 1, '摸底题不进 firstOk');
  assert.deepEqual(s.wrongItems, ['g1'], '摸底题不进 wrongItems');

  // 語1-p 答对（ok:true, place:1） -> place 阶段清空，切到 review（cur=2）
  log.push(rx(D2, '語1-p', true, {t: t++, place: 1}));
  s = Core.sessionState(plan, log, D2, cf.engine);
  assert.equal(s.cur, 2);
  assert.equal(s.placeKnown, 1); assert.equal(s.placeUnknown, 1);
  assert.equal(s.distinct, 2); assert.equal(s.firstOk, 1);

  // r1 答对 -> 整份课表做完
  log.push(rx(D2, 'r1', true, {t: t++}));
  s = Core.sessionState(plan, log, D2, cf.engine);
  assert.equal(s.done, true); assert.equal(s.cur, -1); assert.equal(s.cleared, plan.total);
  assert.equal(s.distinct, 3); assert.equal(s.firstOk, 2);
  assert.equal(s.placeKnown, 1); assert.equal(s.placeUnknown, 1);

  // 纯摸底日（0 复习、0 普通新题、2 道摸底全点不知道）：答完一次也正常 done
  const onlyProbes = Array.from({length: 3}, (_, i) => word3(`独${i}`, 'pW')).flat();
  const pOnly = Core.buildPlan(onlyProbes, [], D1, {newPerDay: 4, reviewCap: 40, share: {vocab: 0.5, listening: 0}, engine: {placement: true, placePerDay: 5}}, 0);
  assert.deepEqual(pOnly.probes, ['独0-p', '独1-p']);
  const sOnly = Core.sessionState(pOnly, [rx(D1, '独0-p', false, {t: 1, place: 1, dk: 1}), rx(D1, '独1-p', false, {t: 2, place: 1})], D1, {placement: true, placePerDay: 5});
  assert.equal(sOnly.done, true); assert.equal(sOnly.cleared, 2);
  assert.equal(sOnly.distinct, 0); assert.equal(sOnly.firstOk, 0); assert.deepEqual(sOnly.wrongItems, []);
  assert.equal(sOnly.placeKnown, 0); assert.equal(sOnly.placeUnknown, 2);
});

test('placePerDay 稳定性与全开关联动：答过几题、点再来一组、改分钟数后已排进摸底阶段的题不换不变多；与 newFirst、oneWord、probeWait 连跑 14 天自洽', () => {
  // 构造：猫-m 在 D1 当普通题做过（D2 到期排在复习靠后位置），猫-p 未做过；开启 oneWord 时 猫-p 在任何分钟数下都不应混进摸底，避免改分钟数时换题
  const probeWords = [word3('猫', 'pW0'), ...Array.from({length: 25}, (_, i) => word3(`詞${i}`, `pW${(i % 3) + 1}`))].flat();
  const revPool = Array.from({length: 120}, (_, i) => mk(`rv${i}`, 'pR'));
  const regVocab4 = Array.from({length: 4}, (_, i) => wq(`v${i + 1}`, `普${i}`, 'pV'));
  const pool = [...revPool, ...regVocab4, ...many('g', 'pG', 40, 'grammar'), ...probeWords];
  const initLog = [...revPool.map((it, i) => rx(D1, it.id, true, {t: i + 1})), rx(D1, '猫-m', false, {t: 500})];
  const cf = {newPerDay: 20, reviewCap: 200, share: {vocab: 0.5, listening: 0.2},
    engine: {weak: true, drill: 'schedule', placement: true, firstGap: 3, oneWord: true, probeWait: true, newFirst: 6, placePerDay: 15}};

  // 全部（minutes=0）：want.vocab=10，普通单词 4 道 -> 补 6 道摸底（跳过已在到期复习里的 猫，取 詞0-p..詞5-p）
  const p0 = Core.buildPlan(pool, initLog, D2, cf, 0, 0);
  assert.deepEqual(p0.probes, ['詞0-p', '詞1-p', '詞2-p', '詞3-p', '詞4-p', '詞5-p']);
  assert.ok(!p0.probes.includes('猫-p'), 'oneWord 开着时，今天到期复习里已有的词不进摸底');

  // 点「再来一组」（extra=20, 40）：摸底题不换、不变多（保持 6 道，不会涨到 15 道）
  for (const ex of [20, 40]) {
    const px = Core.buildPlan(pool, initLog, D2, cf, ex, 0);
    assert.deepEqual(px.probes, p0.probes, `extra=${ex} 摸底阶段不能变多或换题`);
  }

  // 不同分钟数（15/30/45/60）：摸底题始终是 p0.probes 的前缀（不换词、不超出 p0 也不超出 placePerDay）
  for (const m of [15, 30, 45, 60]) {
    const pm = Core.buildPlan(pool, initLog, D2, cf, 0, m);
    assert.deepEqual(pm.probes, p0.probes.slice(0, pm.probes.length), `m=${m} 摸底题顺序或选词变了`);
    assert.ok(pm.probes.length <= p0.probes.length && pm.probes.length <= 15);
    const pmEx = Core.buildPlan(pool, initLog, D2, cf, 20, m);
    assert.deepEqual(pmEx.probes, pm.probes, `m=${m} 点再来一组摸底不变`);
  }

  // 在「全部」里答完 first 和全部 6 道摸底，再中途改短到 15 分钟、改长到 30 / 60 分钟：已答的 6 道摸底一道不丢、不换、不变多
  let log = initLog.slice(), t = 5000;
  for (const it of p0.phases[0].items) log.push(rx(D2, it.id, true, {t: t++}));
  for (let i = 0; i < p0.probes.length; i++) log.push(rx(D2, p0.probes[i], i % 2 === 0, {t: t++, place: 1}));
  for (const m of [0, 15, 30, 45, 60]) {
    const pm = Core.buildPlan(pool, log, D2, cf, 0, m);
    assert.deepEqual(pm.probes, p0.probes, `答完摸底后改 m=${m}，摸底题应当原样保留`);
  }

  // 连跑 14 天（仓库配置全开：newFirst:10 + oneWord + probeWait + firstGap:3 + placePerDay:4）
  const simPool = [...many('g', 'pG', 10, 'grammar'), ...Array.from({length: 30}, (_, i) => word3(`連${i}`, `pW${i % 3}`)).flat()];
  const simCfg = {newPerDay: 8, reviewCap: 100, share: {vocab: 0.5, listening: 0.2},
    engine: {weak: true, drill: 'schedule', placement: true, firstGap: 3, oneWord: true, probeWait: true, newFirst: 4, placePerDay: 4}};
  const R = rng(20261128), simLog = [];
  let ts = 1e12, totalProbed = 0, totalReturned = 0;
  for (let dayIdx = 0; dayIdx < 14; dayIdx++) {
    const d = Core.addDays(D1, dayIdx);
    const morning = Core.buildPlan(simPool, simLog, d, simCfg, 0);
    assert.ok(morning.probes.length <= 4);
    // oneWord 检查：整份课表所有阶段里，同一个词最多出现一次
    const vocabItems = morning.phases.flatMap(p => p.items).filter(i => i.skill === 'vocab');
    const wordsToday = vocabItems.map(Core.wordKey);
    assert.equal(new Set(wordsToday).size, wordsToday.length, `${d} 同一个词一天出了多道`);
    // probeWait 检查：还在等的摸底题绝不进复习；等兄弟题学过到期的回到复习
    const waitMap = pwOracle(simPool, simLog, d);
    const rvIds = ids((morning.phases.find(p => p.key === 'review') || {items: []}).items);
    for (const [pid, due] of waitMap) {
      if (due === null) assert.ok(!rvIds.includes(pid), `${d} 等着的 ${pid} 进了复习`);
      else if (due <= d && rvIds.includes(pid)) totalReturned++;
    }
    const pSet = new Set(morning.probes);
    for (let guard = 0; guard < 200; guard++) {
      const s = Core.sessionState(morning, simLog, d, simCfg.engine);
      if (s.cur < 0) break;
      const it = s.phases[s.cur].queue[0];
      if (pSet.has(it.id)) {
        simLog.push(rx(d, it.id, R() < 0.5, {t: ts += 1000, place: 1}));
        totalProbed++;
      } else {
        const ok = R() < 0.8;
        simLog.push(rx(d, it.id, ok, {t: ts += 1000}));
      }
      const checkP = Core.buildPlan(simPool, simLog, d, simCfg, 0);
      assert.deepEqual(planIds(checkP), planIds(morning), `${d} 作答中途课表变了`);
      assert.deepEqual(checkP.probes, morning.probes, `${d} 作答中途 probes 变了`);
    }
    assert.equal(Core.sessionState(morning, simLog, d, simCfg.engine).done, true, `${d} 课表应当顺利做完`);
  }
  assert.ok(totalProbed >= 20 && totalReturned > 0, `摸底了 ${totalProbed} 题，学过词后回到复习 ${totalReturned} 题`);
});

/* ---------- 进步读数（Core.progress）：给「看得见的进步」那一页用的数 ---------- */
const pRec = (d, item, ok, more) => Object.assign({t: 0, d, item, ok}, more || {});
const pVocab = (id, word) => ({id, points: ['pV'], skill: 'vocab', mode: 'recog', type: 'choice', q: word, word, options: ['a', 'b'], answer: 'a', why: 'w', src: 's'});
const pGram = id => ({id, points: ['pG'], skill: 'grammar', mode: 'recog', type: 'choice', q: '文' + id, options: ['a', 'b'], answer: 'a', why: 'w', src: 's'});
// progress 收的是整理过的记录：t 各不相同、按 (日期, 时间) 排好
const tidyP = (log, today) => Core.tidyLog(log.map((r, i) => Object.assign({}, r, {t: i + 1})), {today}).log;

test('进步读数：没来的天也有一格；空记录、只有一天、今天没作答都不出错，数是 0', () => {
  const items = [pGram('g1')];
  const empty = Core.progress(items, [], D1);
  assert.equal(empty.meta.today, D1);
  assert.equal(empty.meta.firstDay, D1);
  assert.equal(empty.meta.totalRecords, 0);
  assert.equal(empty.meta.activeDays, 0);
  assert.deepEqual(empty.days, [{d: D1, came: false, answers: 0, fresh: 0, review: 0, distinct: 0, firstOk: 0, firstOkRate: null, ms: 0, minutes: 0}]);
  assert.equal(empty.current.streak, 0);
  assert.equal(empty.comebacks.total, 0);
  assert.deepEqual(empty.longestRecall, []);
  assert.equal(empty.words.seen, 0);
  assert.equal(empty.words.retained1d, 0);
  assert.equal(empty.weeks.length, 1);
  assert.equal(empty.thisWeek.comebacks, 0);

  // 只有一天
  const one = Core.progress(items, tidyP([pRec(D1, 'g1', true)], D1), D1);
  assert.equal(one.days.length, 1);
  assert.equal(one.days[0].came, true);
  assert.equal(one.days[0].answers, 1);
  assert.equal(one.days[0].fresh, 1);
  assert.equal(one.weeks.length, 1);

  // D1 有记录、今天（D4）没作答：中间两天和今天都有一格，came 是 false
  const p = Core.progress(items, tidyP([pRec(D1, 'g1', true)], '2026-11-15'), '2026-11-15');
  assert.deepEqual(p.days.map(x => x.d), ['2026-11-12', '2026-11-13', '2026-11-14', '2026-11-15']);
  assert.deepEqual(p.days.map(x => x.came), [true, false, false, false]);
  assert.equal(p.days[3].answers, 0);
  assert.equal(p.thisWeek.todayFresh, 0);
  assert.equal(p.meta.activeDays, 1);
});

test('进步读数：摸底的记录不算新学，也不当第一次见；摸底关着时照普通记录算', () => {
  const items = [pVocab('v1', 'ねこ')];
  const log = tidyP([pRec(D1, 'v1', true, {place: 1}), pRec(D2, 'v1', true)], D2);
  const on = Core.progress(items, log, D2, {engine: {placement: true}});
  assert.equal(on.days[0].answers, 1);
  assert.equal(on.days[0].fresh, 0);   // 摸底不算新学
  assert.equal(on.days[1].fresh, 0);
  assert.equal(on.days[1].review, 1);  // 摸底那天算见过了，隔天算复习
  const off = Core.progress(items, log, D2);
  assert.equal(off.days[0].fresh, 1);
  assert.equal(off.days[1].review, 1);
});

test('进步读数：翻盘要第一次作答答错、隔至少一天再出现时第一次就答对；同一天答对、先答对的都不算', () => {
  const D4 = '2026-11-15';
  const items = [pGram('g1'), pGram('g2'), pGram('g3'), pGram('g4'), pGram('g5')];
  const log = tidyP([
    pRec(D1, 'g1', false), pRec(D2, 'g1', true),                                  // 隔 1 天翻盘
    pRec(D1, 'g2', false), pRec(D2, 'g2', false), pRec(D3, 'g2', true),           // 隔 2 天翻盘
    pRec(D1, 'g3', false), pRec(D1, 'g3', true),                                  // 同一天答对：不算
    pRec(D1, 'g4', true), pRec(D2, 'g4', true),                                   // 第一次就答对：不算
    pRec(D1, 'g5', false), pRec(D2, 'g5', true), pRec(D3, 'g5', false), pRec(D4, 'g5', true),  // 只算最早那次
  ], D4);
  const p = Core.progress(items, log, D4);
  assert.equal(p.comebacks.total, 3);
  assert.deepEqual(p.comebacks.recent.map(x => [x.item, x.wrongDay, x.rightDay, x.gap]),
    [['g2', D1, D3, 2], ['g5', D1, D2, 1], ['g1', D1, D2, 1]]);
  assert.equal(p.comebacks.byWeek.reduce((n, w) => n + w.count, 0), 3);
  assert.equal(p.thisWeek.comebacks, 3);
});

test('进步读数：词的四步一个套一个（见过 ⊇ 隔天 ⊇ 隔三天 ⊇ 隔一周），按实际隔了几天还答对算', () => {
  const items = [pVocab('a1', 'いぬ'), pVocab('a2', 'いぬ'), pVocab('b1', 'ねこ'), pVocab('c1', 'とり')];
  const log = tidyP([
    pRec(D1, 'a1', true), pRec(D2, 'a2', true),                       // いぬ：隔 1 天
    pRec('2026-11-16', 'a2', true),                                   // いぬ：隔 3 天
    pRec('2026-11-23', 'a1', true),                                   // いぬ：隔 7 天
    pRec(D1, 'b1', true), pRec(D3, 'b1', true),                       // ねこ：隔 2 天，只到隔天
    pRec(D1, 'c1', true),                                             // とり：只见过
  ], '2026-11-23');
  const p = Core.progress(items, log, '2026-11-23');
  assert.equal(p.words.collected, 3);
  assert.equal(p.words.seen, 3);
  assert.equal(p.words.retained1d, 2);
  assert.equal(p.words.retained3d, 1);
  assert.equal(p.words.retained7d, 1);
  assert.ok(p.words.retained7d <= p.words.retained3d && p.words.retained3d <= p.words.retained1d && p.words.retained1d <= p.words.seen);
  // 隔得最久还记得的：いぬ 的 a1 隔了 11 天排第一
  assert.equal(p.longestRecall[0].item, 'a1');
  assert.equal(p.longestRecall[0].gap, 11);
});

test('进步读数：同样的输入两次结果一样；传进去的 items、log 没被改动；opts.dropped 原样带出来', () => {
  const items = [pVocab('v1', 'ねこ'), pGram('g1')];
  const log = tidyP([pRec(D1, 'v1', false), pRec(D2, 'v1', true), pRec(D1, 'g1', true), pRec(D3, 'g1', false)], D3);
  const itemsBefore = JSON.stringify(items), logBefore = JSON.stringify(log);
  const opts = {engine: {placement: true, firstGap: 3}, dropped: {bad: 2, dup: 1, future: 3}};
  const a = Core.progress(items, log, D3, opts), b = Core.progress(items, log, D3, opts);
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(items), itemsBefore);
  assert.equal(JSON.stringify(log), logBefore);
  assert.deepEqual(a.meta.dropped, {bad: 2, dup: 1, future: 3});
  assert.deepEqual(Core.progress(items, log, D3).meta.dropped, {bad: 0, dup: 0, future: 0});
  assert.doesNotThrow(() => Core.progress(Object.freeze(items), Object.freeze(log), D3));
});

/* ==================== 一天三段（engine.rescueFirst）与文法同点限量（engine.pointCap） ==================== */
const RP_SRC = srcAt('31963157859fcf2a7ae002e942fff3f125c0d6bb');   // 改之前 main 的 core.js（还没有 rescueFirst 和 pointCap）

test('rescueFirstOf / pointCapOf 规整：只有正整数算开，其余一律当没开返回 0', () => {
  assert.equal(typeof Core.rescueFirstOf, 'function');
  assert.equal(typeof Core.pointCapOf, 'function');
  const bad = [undefined, null, 0, -1, -20, 0.5, 2.5, '20', '3', true, false, NaN, Infinity, -Infinity, [], {}];
  for (const v of bad) {
    assert.equal(Core.rescueFirstOf({rescueFirst: v}), 0, `rescueFirst=${JSON.stringify(v)}`);
    assert.equal(Core.pointCapOf({pointCap: v}), 0, `pointCap=${JSON.stringify(v)}`);
  }
  assert.equal(Core.rescueFirstOf(undefined), 0);
  assert.equal(Core.rescueFirstOf(null), 0);
  assert.equal(Core.pointCapOf(undefined), 0);
  assert.equal(Core.pointCapOf(null), 0);
  assert.equal(Core.rescueFirstOf({rescueFirst: 1}), 1);
  assert.equal(Core.rescueFirstOf({rescueFirst: 20}), 20);
  assert.equal(Core.pointCapOf({pointCap: 1}), 1);
  assert.equal(Core.pointCapOf({pointCap: 3}), 3);
});

test('rescueFirst 和 pointCap 都关着（不写或无效值）时，和改之前（3196315）逐项一样', () => {
  const Old = coreFrom(RP_SRC);
  let n = 0, total = 0;
  const bad = [undefined, 0, -3, 1.5, '20', false, true, null];
  for (let k = 0; k < 24; k++) {
    const base = SYN_CFGS[k % 3], days = 4 + (k * 5) % 18, today = Core.addDays(D1, days - 1);
    const rf = bad[k % bad.length], pc = bad[(k + 3) % bad.length];
    const eng = Object.assign({}, base.engine || {});
    if (rf !== undefined) eng.rescueFirst = rf;
    if (pc !== undefined) eng.pointCap = pc;
    const cf = rf === undefined && pc === undefined ? base : Object.assign({}, base, {engine: eng});
    const raw = genLog({items: SYN, cfg: base, seed: 8100 + k, days, start: D1, todayN: 2 + k % 7, places: k % 2 ? 3 : 0, drills: 0.15});
    const r = compareCores({Old, New: Core, items: SYN, points: SYN_PTS, cfg: cf, raw, today});
    assert.deepEqual(r.diffs, [], `第 ${k} 份（rf=${JSON.stringify(rf)} pc=${JSON.stringify(pc)}）`);
    total += r.total; n++;
  }
  const itemsR = realItems(), cfgR = realCfgPre79(), pts = [...new Set(itemsR.flatMap(i => i.points))].map(id => ({id, name: id, group: 'G'}));
  const rawR = genLog({items: itemsR, cfg: cfgR, seed: 8199, days: 5, start: D1, todayN: 15, places: 20});
  const td = Core.addDays(D1, 4);
  for (const over of [{}, {rescueFirst: 0, pointCap: 0}, {rescueFirst: '20', pointCap: -1}]) {
    const cf = Object.assign({}, cfgR, {engine: Object.assign({}, cfgR.engine, over)});
    const r = compareCores({Old, New: Core, items: itemsR, points: pts, cfg: cf, raw: rawR, today: td});
    assert.deepEqual(r.diffs, [], `真实题库 ${JSON.stringify(over)}`);
    total += r.total; n++;
  }
  for (const m of [0, 15, 30, 60]) for (const ex of [0, 30]) {
    assert.deepEqual(Core.buildPlan(itemsR, rawR, td, cfgR, ex, m), Old.buildPlan(itemsR, rawR, td, cfgR, ex, m), `m=${m} ex=${ex}`);
  }
  console.log(`rescueFirst/pointCap 没开：和 3196315 比了 ${n} 份记录、${total} 项`);
});

test('rescueFirst 排序：比值从大到小，间隔 0 当 1；并列先比到期日早，再比题号（字符串比较）', () => {
  // today = 2026-11-20
  const T = '2026-11-20';
  const pool = [
    mk('g-int3', 'pA'),    // 11-10 对(int=1, due=11-11), 11-11 对(int=3, due=11-14) -> overdue=6, int=3 -> ratio = 2.0, due=11-14
    mk('g-int1', 'pB'),    // 11-17 对(int=1, due=11-18) -> overdue=2, int=1 -> ratio = 2.0, due=11-18
    mk('g-int0-b', 'pC'),  // 11-17 错(int=0->当1, due=11-18) -> overdue=2, gap=1 -> ratio = 2.0, due=11-18
    mk('g-int0-a', 'pD'),  // 11-17 错(int=0->当1, due=11-18) -> overdue=2, gap=1 -> ratio = 2.0, due=11-18
    mk('g-int0-10', 'pE'), // 字符串比较：'g-int0-10' < 'g-int0-a' < 'g-int0-b' < 'g-int1'
    mk('g-top0', 'pF'),    // 11-14 错(int=0->当1, due=11-15) -> overdue=5, gap=1 -> ratio = 5.0 (第一)
    mk('g-old7', 'pG'),    // int=7, due=11-12 -> overdue=8, gap=7 -> ratio = 8/7 ≈ 1.14 (比值最小，但到期最早)
  ];
  const log = [
    // g-old7: 11-01 对(1), 11-02 对(3, due 11-05), 11-05 对(7, due 11-12) -> overdue=8, gap=7 -> 8/7 ≈ 1.14
    rx('2026-11-01', 'g-old7', true, {t: 1}), rx('2026-11-02', 'g-old7', true, {t: 2}), rx('2026-11-05', 'g-old7', true, {t: 3}),
    // g-int3: 11-10 对(1), 11-11 对(3, due 11-14) -> overdue=6, gap=3 -> ratio=2.0, due=11-14
    rx('2026-11-10', 'g-int3', true, {t: 4}), rx('2026-11-11', 'g-int3', true, {t: 5}),
    // g-top0: 11-14 错(int=0, due 11-15) -> overdue=5, gap=1 -> ratio=5.0
    rx('2026-11-14', 'g-top0', false, {t: 6}),
    // 并列 ratio=2.0, due=11-18：g-int1 (int=1), g-int0-b/a/10 (int=0 当 1)
    rx('2026-11-17', 'g-int1', true, {t: 7}),
    rx('2026-11-17', 'g-int0-b', false, {t: 8}),
    rx('2026-11-17', 'g-int0-a', false, {t: 9}),
    rx('2026-11-17', 'g-int0-10', false, {t: 10}),
  ];
  // 校验重放状态确实是预期
  const st = Core.replay(log);
  assert.equal(st.get('g-top0').interval, 0); assert.equal(st.get('g-top0').due, '2026-11-15');
  assert.equal(st.get('g-int3').interval, 3); assert.equal(st.get('g-int3').due, '2026-11-14');
  assert.equal(st.get('g-int1').interval, 1); assert.equal(st.get('g-int1').due, '2026-11-18');
  assert.equal(st.get('g-old7').interval, 7); assert.equal(st.get('g-old7').due, '2026-11-12');

  // K=6：前 6 道全部进 rescue，最后 1 道（g-old7，到期最早 11-12 但比值最低）进 review
  const plan = Core.buildPlan(pool, log, T, {newPerDay: 0, reviewCap: 40, engine: {rescueFirst: 6}}, 0);
  assert.deepEqual(plan.phases.map(p => [p.key, p.name]), [['rescue', '快忘的'], ['review', '拖久的']]);
  assert.deepEqual(ids(plan.phases[0].items), ['g-top0', 'g-int3', 'g-int0-10', 'g-int0-a', 'g-int0-b', 'g-int1']);
  assert.deepEqual(ids(plan.phases[1].items), ['g-old7']);
});

test('rescueFirst：弱项和本周课堂提前不影响第一段，只影响第三段', () => {
  const T = '2026-11-25';
  const pool = [
    mk('a1', 'pA'), mk('a2', 'pA'),   // pA 设为本周课堂（shift 提前）
    mk('b1', 'pB'), mk('b2', 'pB'),   // pB 不提前
    mk('c1', 'pC'), mk('c2', 'pC'),   // pC 高比值
  ];
  const log = [
    // c1, c2：11-20 错 -> due=11-21, int=0 -> overdue=4, ratio=4.0（第一段）
    rx('2026-11-20', 'c1', false, {t: 1}), rx('2026-11-20', 'c2', false, {t: 2}),
    // b1, b2：11-10 对(1), 11-11 对(3, due 11-14), 11-14 对(7, due 11-21) -> due=11-21, int=7 -> ratio=4/7≈0.57
    rx('2026-11-10', 'b1', true, {t: 3}), rx('2026-11-11', 'b1', true, {t: 4}), rx('2026-11-14', 'b1', true, {t: 5}),
    rx('2026-11-10', 'b2', true, {t: 6}), rx('2026-11-11', 'b2', true, {t: 7}), rx('2026-11-14', 'b2', true, {t: 8}),
    // a1, a2：11-12 对(1), 11-13 对(3, due 11-16), 11-16 对(7, due 11-23) -> due=11-23(比 b 晚), int=7 -> ratio=2/7≈0.29
    rx('2026-11-12', 'a1', true, {t: 9}), rx('2026-11-13', 'a1', true, {t: 10}), rx('2026-11-16', 'a1', true, {t: 11}),
    rx('2026-11-12', 'a2', true, {t: 12}), rx('2026-11-13', 'a2', true, {t: 13}), rx('2026-11-16', 'a2', true, {t: 14}),
  ];
  const noShift = Core.buildPlan(pool, log, T, {newPerDay: 0, reviewCap: 40, engine: {rescueFirst: 2}}, 0);
  const withLesson = Core.buildPlan(pool, log, T, {newPerDay: 0, reviewCap: 40, engine: {rescueFirst: 2, lessons: [{points: ['pA'], from: '2026-11-20', until: '2026-11-30'}]}}, 0);
  // 第一段完全不受本周课堂提前影响
  assert.deepEqual(ids(noShift.phases[0].items), ['c1', 'c2']);
  assert.deepEqual(ids(withLesson.phases[0].items), ['c1', 'c2']);
  // 第三段：没提前时 due=11-21 的 b 在前；开了本周课堂以后 pA 提前到 b 前面
  assert.deepEqual(ids(noShift.phases[1].items), ['b1', 'b2', 'a1', 'a2']);
  assert.deepEqual(ids(withLesson.phases[1].items), ['a1', 'a2', 'b1', 'b2']);

  // 再测 engine.weak：用 MONTH 构造真实弱项 pA，开 weak 不影响第一段，但改变第三段
  const X = Core.addDays(M_END, 2), td = Core.addDays(X, 3);
  const logW = MONTH.concat(POOL.filter(i => i.points[0] === 'pA').map(it => rx(X, it.id, true)));
  const pWOff = Core.buildPlan(POOL, logW, td, {newPerDay: 0, reviewCap: 40, engine: {rescueFirst: 3}}, 0);
  const pWOn = Core.buildPlan(POOL, logW, td, {newPerDay: 0, reviewCap: 40, engine: {rescueFirst: 3, weak: true}}, 0);
  assert.deepEqual(ids(pWOn.phases[0].items), ids(pWOff.phases[0].items), 'weak 不影响第一段');
  assert.notDeepEqual(ids(pWOn.phases[1].items), ids(pWOff.phases[1].items), 'weak 改变第三段顺序');
});

test('rescueFirst 阶段顺序与名字：有复习时 快忘的→(摸底)→新题→拖久的 且压过 newFirst；无复习时和关着一样；答过第一段后整天不变', () => {
  const probeWords = Array.from({length: 6}, (_, i) => word3(`探${i}`, 'pW')).flat();
  const pool = [
    ...many('r', 'pR', 5), ...many('v', 'pV', 2, 'vocab'), ...many('g', 'pG', 6),
    lis('l1', 'pL'), lis('l2', 'pL'), ...probeWords,
  ];
  const cfBase = {newPerDay: 8, reviewCap: 40, share: {vocab: 0.5, listening: 0.25}, engine: {placement: true, newFirst: 4, placePerDay: 3}};
  const cfOn = Object.assign({}, cfBase, {engine: Object.assign({}, cfBase.engine, {rescueFirst: 3})});

  // 1) 无复习题的日子：和关着时完全一样（没有 rescue，也没有 review）
  assert.deepEqual(Core.buildPlan(pool, [], D1, cfOn, 0), Core.buildPlan(pool, [], D1, cfBase, 0));

  // 2) 有 5 道到期复习，K=3 -> rescue(3) → place(2) → vocab(2) → grammar(2) → listening(2) → review(2)，没有 first
  const log = ['r1', 'r2', 'r3', 'r4', 'r5'].map((id, i) => rx(D1, id, false, {t: i + 1}));
  const morning = Core.buildPlan(pool, log, D2, cfOn, 0);
  assert.deepEqual(morning.phases.map(p => [p.key, p.name]), [
    ['rescue', '快忘的'], ['place', '摸底'], ['vocab', '单词'], ['grammar', '文法'], ['listening', '听力'], ['review', '拖久的'],
  ]);
  assert.equal(morning.phases[0].items.length, 3);
  assert.equal(morning.phases[morning.phases.length - 1].items.length, 2);
  assert.ok(!morning.phases.some(p => p.key === 'first'), '开着 rescueFirst 时不出 first');

  // 3) 复习数 <= K：只有 rescue，没有空的 review
  const fewLog = [rx(D1, 'r1', false, {t: 1}), rx(D1, 'r2', false, {t: 2})];
  const pFew = Core.buildPlan(pool, fewLog, D2, cfOn, 0);
  assert.equal(pFew.phases[0].key, 'rescue');
  assert.equal(pFew.phases[0].items.length, 2);
  assert.ok(!pFew.phases.some(p => p.key === 'review'), '复习不够 K 时不出空的拖久的');

  // 4) 一天里答了第一段的几道（含答错重做）、再答新题，再重算：第一段和第三段的成员与先后一字不变
  const r0 = morning.phases[0].items, rTail = morning.phases[morning.phases.length - 1].items;
  let mid = log.concat([
    rx(D2, r0[0].id, false, {t: 100}),
    rx(D2, r0[0].id, true, {t: 101}),
    rx(D2, r0[1].id, true, {t: 102}),
  ]);
  const midPlan1 = Core.buildPlan(pool, mid, D2, cfOn, 0);
  assert.deepEqual(ids(midPlan1.phases[0].items), ids(r0));
  assert.deepEqual(ids(midPlan1.phases[midPlan1.phases.length - 1].items), ids(rTail));
  // 接着答完第一段和新文法题，第一、三段仍然不变
  mid = mid.concat([
    rx(D2, r0[2].id, true, {t: 103}),
    rx(D2, morning.phases.find(p => p.key === 'grammar').items[0].id, true, {t: 104}),
  ]);
  const midPlan2 = Core.buildPlan(pool, mid, D2, cfOn, 0);
  assert.deepEqual(ids(midPlan2.phases[0].items), ids(r0));
  assert.deepEqual(ids(midPlan2.phases[midPlan2.phases.length - 1].items), ids(rTail));
});

test('rescueFirst 给了 minutes 预算：预算从总顺序前面取，第一段先吃预算；答过的第三段题改短时间后仍留在第三段', () => {
  const T = '2026-11-25';
  // 40 道复习：前 10 道高比值（int=0, overdue=4, ratio=4），后 30 道低比值（int=7, overdue=10, ratio=1.43）
  const hi = Array.from({length: 10}, (_, i) => mk(`hi${String(i).padStart(2, '0')}`, `pH${i}`));
  const lo = Array.from({length: 30}, (_, i) => mk(`lo${String(i).padStart(2, '0')}`, `pL${i}`));
  const nw = Array.from({length: 20}, (_, i) => mk(`nw${i}`, `pN${i}`));
  const pool = [...hi, ...lo, ...nw];
  const log = [];
  let t = 1;
  for (const it of hi) log.push(rx('2026-11-20', it.id, false, {t: t++}));
  for (const it of lo) {
    log.push(rx('2026-11-01', it.id, true, {t: t++}), rx('2026-11-02', it.id, true, {t: t++}), rx('2026-11-05', it.id, true, {t: t++}));
  }
  const cf = {newPerDay: 10, reviewCap: 40, engine: {rescueFirst: 10}};
  // 4 分钟 = 240 秒；grammar 每题 13 秒 -> 三成 72s 放 5 道新题(65s)，余 175s 放 13 道复习：先吃满 10 道第一段，再吃 3 道第三段
  const p4 = Core.buildPlan(pool, log, T, cf, 0, 4);
  const p4Rescue = p4.phases.find(p => p.key === 'rescue'), p4Rev = p4.phases.find(p => p.key === 'review');
  assert.deepEqual(ids(p4Rescue.items), hi.map(i => i.id));
  assert.equal(p4Rev.items.length, 3);
  // 2 分钟 = 120 秒 -> 三成 36s 放 2 道新题(26s)，余 94s 放 7 道复习 -> 全进第一段，无第三段
  const p2 = Core.buildPlan(pool, log, T, cf, 0, 2);
  assert.deepEqual(ids(p2.phases.find(p => p.key === 'rescue').items), hi.slice(0, 7).map(i => i.id));
  assert.ok(!p2.phases.some(p => p.key === 'review'));
  // 若今天已经答过 1 道第三段的题（lo00），再改短到 2 分钟：lo00 照样留着且留在第三段 review，不跑进 rescue
  const p2Tried = Core.buildPlan(pool, log.concat(rx(T, 'lo00', true, {t: 9999})), T, cf, 0, 2);
  assert.deepEqual(ids(p2Tried.phases.find(p => p.key === 'rescue').items), hi.slice(0, 7).map(i => i.id));
  assert.deepEqual(ids(p2Tried.phases.find(p => p.key === 'review').items), ['lo00']);
});

test('pointCap：同知识点超 N 让出、双知识点按任一满了算、今天答过留着且算数、单词听力新题不受影响', () => {
  const gDual = (id, pts) => ({id, points: pts, skill: 'grammar', mode: 'recog', type: 'choice', q: 'q', options: ['a', 'b'], answer: 'a', why: 'w', src: 's'});
  const pool = [
    // 文法复习：pA 4 道，双知识点 [pA, pB] 1 道，pB 3 道
    mk('a1', 'pA'), mk('a2', 'pA'), mk('a3', 'pA'), mk('a4', 'pA'),
    gDual('ab1', ['pA', 'pB']),
    mk('b1', 'pB'), mk('b2', 'pB'), mk('b3', 'pB'),
    // 单词复习：同一个知识点 pV 下 5 个不同的词 -> pointCap 不管单词
    wq('v1', '猫', 'pV'), wq('v2', '犬', 'pV'), wq('v3', '鳥', 'pV'), wq('v4', '魚', 'pV'), wq('v5', '馬', 'pV'),
    // 听力复习：同一个知识点 pL 下 4 道 -> pointCap 不管听力
    lis('l1', 'pL'), lis('l2', 'pL'), lis('l3', 'pL'), lis('l4', 'pL'),
    // 新文法题：同一个知识点 pA 下 5 道 -> pointCap 不管新题
    mk('na1', 'pA'), mk('na2', 'pA'), mk('na3', 'pA'), mk('na4', 'pA'), mk('na5', 'pA'),
  ];
  // 昨天全部做过（除 na1..na5）：到期顺序按题库先后
  const dueIds = ['a1', 'a2', 'ab1', 'a3', 'a4', 'b1', 'b2', 'b3', 'v1', 'v2', 'v3', 'v4', 'v5', 'l1', 'l2', 'l3', 'l4'];
  const log = dueIds.map((id, i) => rx(D1, id, false, {t: i + 1}));
  const cf = {newPerDay: 5, reviewCap: 40, share: {vocab: 0, listening: 0}, engine: {pointCap: 2}};

  // pointCap=2，顺序 a1(pA:1), a2(pA:2), ab1([pA,pB]因pA已满2跳过!), a3(跳), a4(跳), b1(pB:1), b2(pB:2), b3(跳)
  const p1 = Core.buildPlan(pool, log, D2, cf, 0);
  const rvIds1 = ids(p1.phases.find(p => p.key === 'review').items);
  assert.deepEqual(rvIds1.filter(id => !id.startsWith('v') && !id.startsWith('l')), ['a1', 'a2', 'b1', 'b2']);
  assert.equal(rvIds1.filter(id => id.startsWith('v')).length, 5, '单词不受 pointCap 影响');
  assert.equal(rvIds1.filter(id => id.startsWith('l')).length, 4, '听力不受 pointCap 影响');
  assert.equal(p1.phases.find(p => p.key === 'grammar').items.length, 5, '新文法题不受 pointCap 影响');

  // 双知识点在未满时每个都算数：把 ab1 排在最前（早一天到期）-> ab1(pA:1,pB:1), a1(pA:2), a2(跳), b1(pB:2), b2(跳)
  const logDualFirst = log.map(r => (r.item === 'ab1' ? Object.assign({}, r, {d: '2026-11-11'}) : r));
  const pDual = Core.buildPlan(pool, logDualFirst, D2, cf, 0);
  const gDualOut = ids(pDual.phases.find(p => p.key === 'review').items).filter(id => !id.startsWith('v') && !id.startsWith('l'));
  assert.deepEqual(gDualOut, ['ab1', 'a1', 'b1']);

  // 今天已经正式答过的题一律留着，且算进它各个知识点的数：今天答了 a3 和 a4（2 道 pA，把 pA 占满），再答一道新文法题 na1（不占 pA 的复习名额！）
  const logTried = log.concat([rx(D2, 'a3', true, {t: 100}), rx(D2, 'a4', true, {t: 101}), rx(D2, 'na1', true, {t: 102})]);
  const pTried = Core.buildPlan(pool, logTried, D2, cf, 0);
  const gTried = ids(pTried.phases.find(p => p.key === 'review').items).filter(id => !id.startsWith('v') && !id.startsWith('l'));
  assert.deepEqual(gTried, ['a3', 'a4', 'b1', 'b2']);
  // 今天正式答过超过 N 道（a1,a2,a3 全答了）：3 道全留着，a4 和 ab1 照样跳过
  const logOver = log.concat([rx(D2, 'a1', true, {t: 100}), rx(D2, 'a2', true, {t: 101}), rx(D2, 'a3', true, {t: 102})]);
  const gOver = ids(Core.buildPlan(pool, logOver, D2, cf, 0).phases.find(p => p.key === 'review').items).filter(id => !id.startsWith('v') && !id.startsWith('l'));
  assert.deepEqual(gOver, ['a1', 'a2', 'a3', 'b1', 'b2']);
});

test('rescueFirst + pointCap 两个都开：先截知识点再分段，第一段仍取满 K 道高比值题且不受第三段弱项提前干扰', () => {
  const T = '2026-11-25';
  const pool = [
    // pA 4 道全高比值（overdue=5, int=0 -> ratio=5）
    mk('a1', 'pA'), mk('a2', 'pA'), mk('a3', 'pA'), mk('a4', 'pA'),
    // pB 1 道次高比值（overdue=4, int=0 -> ratio=4）
    mk('b1', 'pB'),
    // pC 1 道低比值但到期更早且有本周课堂提前（overdue=10, int=7 -> ratio=1.43）
    mk('c1', 'pC'),
    // pD 1 道更低比值（overdue=1, int=1 -> ratio=1）
    mk('d1', 'pD'),
  ];
  const log = [
    rx('2026-11-19', 'a1', false, {t: 1}), rx('2026-11-19', 'a2', false, {t: 2}),
    rx('2026-11-19', 'a3', false, {t: 3}), rx('2026-11-19', 'a4', false, {t: 4}),
    rx('2026-11-20', 'b1', false, {t: 5}),
    rx('2026-11-01', 'c1', true, {t: 6}), rx('2026-11-02', 'c1', true, {t: 7}), rx('2026-11-05', 'c1', true, {t: 8}),
    rx('2026-11-23', 'd1', true, {t: 9}),
  ];
  const cf = {newPerDay: 0, reviewCap: 40, engine: {rescueFirst: 3, pointCap: 2, lessons: [{points: ['pC'], from: '2026-11-20', until: '2026-11-30'}]}};
  const plan = Core.buildPlan(pool, log, T, cf, 0);
  // a3、a4 被 pointCap=2 截掉；第一段取满 K=3 道高比值题：a1, a2, b1（绝不能让低比值的 c1 溜进第一段）
  assert.deepEqual(plan.phases.map(p => [p.key, ids(p.items)]), [
    ['rescue', ['a1', 'a2', 'b1']],
    ['review', ['c1', 'd1']],
  ]);
  // 答完第一段第 1 题和第 3 题后重算，分段和先后完全不变
  const mid = log.concat([rx(T, 'a1', true, {t: 100}), rx(T, 'b1', false, {t: 101})]);
  assert.deepEqual(Core.buildPlan(pool, mid, T, cf, 0).phases.map(p => [p.key, ids(p.items)]), [
    ['rescue', ['a1', 'a2', 'b1']],
    ['review', ['c1', 'd1']],
  ]);
});

test('rescueFirst + oneWord：高比值区同词去重后第一段仍取满 K，被跳过的同词题不漏进第三段', () => {
  const T = '2026-11-25';
  const pool = [
    // 同一个词「猫」有两道高比值到期题（due=11-20, overdue=5, int=0 -> ratio=5）
    wq('cat1', '猫', 'pV'), wq('cat2', '猫', 'pV'),
    // 另外两个词的高比值到期题（ratio=4、ratio=3）
    wq('dog1', '犬', 'pV'), wq('bird1', '鳥', 'pV'),
    // 低比值题：到期更早（due=11-12, int=7 -> overdue=13, ratio=13/7≈1.86），含一道同词「猫」
    wq('fish1', '魚', 'pV'),
    wq('cat3', '猫', 'pV'),
  ];
  const log = [
    rx('2026-11-19', 'cat1', false, {t: 1}), rx('2026-11-19', 'cat2', false, {t: 2}),
    rx('2026-11-20', 'dog1', false, {t: 3}),
    rx('2026-11-21', 'bird1', false, {t: 4}),
    rx('2026-11-01', 'fish1', true, {t: 5}), rx('2026-11-02', 'fish1', true, {t: 6}), rx('2026-11-05', 'fish1', true, {t: 7}),
    rx('2026-11-01', 'cat3', true, {t: 8}), rx('2026-11-02', 'cat3', true, {t: 9}), rx('2026-11-05', 'cat3', true, {t: 10}),
  ];
  const cf = {newPerDay: 0, reviewCap: 40, engine: {rescueFirst: 3, oneWord: true}};
  const plan = Core.buildPlan(pool, log, T, cf, 0);
  // cat2 在高比值区因同词被跳过，第一段仍取满 K=3（cat1, dog1, bird1）；cat2 和 cat3 都不漏进第三段
  assert.deepEqual(plan.phases.map(p => [p.key, ids(p.items)]), [
    ['rescue', ['cat1', 'dog1', 'bird1']],
    ['review', ['fish1']],
  ]);
  // 答完第一段第 1 题后重算，分段与成员不变，被跳过的同词题仍不漏进第三段
  const mid = log.concat([rx(T, 'cat1', true, {t: 100})]);
  assert.deepEqual(Core.buildPlan(pool, mid, T, cf, 0).phases.map(p => [p.key, ids(p.items)]), [
    ['rescue', ['cat1', 'dog1', 'bird1']],
    ['review', ['fish1']],
  ]);
  // 对照：关掉 oneWord 时 cat2 进第一段挤掉 bird1，cat3 和 bird1 进第三段
  const planOff = Core.buildPlan(pool, log, T, {newPerDay: 0, reviewCap: 40, engine: {rescueFirst: 3, oneWord: false}}, 0);
  assert.deepEqual(planOff.phases.map(p => [p.key, ids(p.items)]), [
    ['rescue', ['cat1', 'cat2', 'dog1']],
    ['review', ['fish1', 'cat3', 'bird1']],
  ]);
});

test('rescueFirst / pointCap 不改重放和到期日；缓存（memoKey）跟着两个开关切', () => {
  const base = SYN_CFGS[2], today = Core.addDays(D1, 10);
  const log = genLog({items: SYN, cfg: base, seed: 8201, days: 10, start: D1, places: 4, drills: 0.1});
  const onEng = Object.assign({}, base.engine, {rescueFirst: 5, pointCap: 2});
  const stOff = Core.replay(log, undefined, base.engine, SYN);
  const stOn = Core.replay(log, undefined, onEng, SYN);
  assert.deepEqual(sorted(stOn), sorted(stOff), '每道题状态和到期日完全一致');
  assert.deepEqual(Core.forecast(SYN, log, today, 14, onEng), Core.forecast(SYN, log, today, 14, base.engine));
  // 同一份记录、同一个 Core 实例来回切开关，每次都和新建空白核心的结果一模一样
  const cOff = base;
  const cRf = Object.assign({}, base, {engine: Object.assign({}, base.engine, {rescueFirst: 5})});
  const cPc = Object.assign({}, base, {engine: Object.assign({}, base.engine, {pointCap: 2})});
  const cBoth = Object.assign({}, base, {engine: onEng});
  const p0 = Core.buildPlan(SYN, log, today, cOff, 0);
  const p1 = Core.buildPlan(SYN, log, today, cRf, 0);
  const p2 = Core.buildPlan(SYN, log, today, cPc, 0);
  const p3 = Core.buildPlan(SYN, log, today, cBoth, 0);
  const p0b = Core.buildPlan(SYN, log, today, cOff, 0);
  assert.deepEqual(p0b, p0);
  for (const [got, cc] of [[p0, cOff], [p1, cRf], [p2, cPc], [p3, cBoth]]) {
    assert.deepEqual(got, blankCore().buildPlan(SYN, log, today, cc, 0));
  }
});

/* ==================== 错题诊所，隐藏关卡（engine.clinic） ==================== */
const CL_SRC = srcAt('c3cf906');   // 改之前 main 的 core.js（含段一，还没有 clinic）

test('clinicOf 规整：只有正整数算开，其余一律当关返回 0', () => {
  assert.equal(typeof Core.clinicOf, 'function');
  assert.equal(typeof Core.clinicState, 'function');
  const bad = [undefined, null, 0, -1, -15, 0.5, 3.2, '15', true, false, NaN, Infinity, -Infinity, [], {}];
  for (const v of bad) assert.equal(Core.clinicOf({clinic: v}), 0, `clinic=${JSON.stringify(v)}`);
  assert.equal(Core.clinicOf(undefined), 0);
  assert.equal(Core.clinicOf(null), 0);
  assert.equal(Core.clinicOf({clinic: 1}), 1);
  assert.equal(Core.clinicOf({clinic: 15}), 15);
});

test('clinicState：第 N-1 次不开、第 N 次开；加练与摸底答错不算；同一题错两次算两次；按 tidyLog 先后取 openedAt', () => {
  const T = '2026-11-25';
  const pool = [mk('l1', 'pA'), mk('l2', 'pB'), mk('x1', 'pC'), mk('x2', 'pC'), mk('x3', 'pC')];
  // 种一道顽固题 l1（连错 3 天，今天到期）
  const base = [
    rx('2026-11-20', 'l1', false, {t: 10}),
    rx('2026-11-21', 'l1', false, {t: 20}),
    rx('2026-11-22', 'l1', false, {t: 30}),
  ];
  const cf = {newPerDay: 6, reviewCap: 40, engine: {clinic: 3}};

  // 开关关着：wrongs 照数，open 为假，openedAt 为 null，items 为空
  const offSt = Core.clinicState(pool, base.concat([
    rx(T, 'x1', false, {t: 100}), rx(T, 'x2', false, {t: 200}), rx(T, 'x3', false, {t: 300}),
  ]), T, {newPerDay: 6, reviewCap: 40});
  assert.equal(offSt.n, 0);
  assert.equal(offSt.wrongs, 3);
  assert.equal(offSt.open, false);
  assert.equal(offSt.openedAt, null);
  assert.deepEqual(offSt.items, []);
  assert.deepEqual(offSt.kinds, {});

  // 加练和摸底的答错不算；正式只错 2 次（含同一题 x1 错两次）-> 第 N-1 次不开
  const log2 = base.concat([
    rx(T, 'x1', false, {t: 100}),
    rx(T, 'x2', false, {t: 110, drill: 1}),
    rx(T, 'x3', false, {t: 120, place: 1}),
    rx(T, 'x1', false, {t: 130}),   // 同一题第二次正式答错：算第 2 次
    rx(T, 'x1', true, {t: 140}),    // 答对不算
  ]);
  const st2 = Core.clinicState(pool, log2, T, cf);
  assert.equal(st2.n, 3);
  assert.equal(st2.wrongs, 2);
  assert.equal(st2.open, false);
  assert.equal(st2.openedAt, null);
  // 正好第 3 次正式答错 -> 开，openedAt 就是这一条
  const st3exact = Core.clinicState(pool, log2.concat([rx(T, 'x2', false, {t: 150})]), T, cf);
  assert.equal(st3exact.wrongs, 3);
  assert.equal(st3exact.open, true);
  assert.equal(st3exact.openedAt, 150);
  assert.deepEqual(ids(st3exact.items), ['l1']);

  // 第 3 次正式答错 -> 开；故意把顺序打乱传入，确认按 tidyLog 排好后的第 3 条取 openedAt
  const log3Unsorted = [
    rx(T, 'x3', false, {t: 500}),   // 按 t 排第 4 条
    rx(T, 'x2', false, {t: 250}),   // 按 t 排第 3 条 -> openedAt 应是 250
    ...log2,
  ];
  const st3 = Core.clinicState(pool, log3Unsorted, T, cf);
  assert.equal(st3.wrongs, 4);
  assert.equal(st3.open, true);
  assert.equal(st3.openedAt, 250);
  assert.deepEqual(ids(st3.items), ['l1']);
  assert.deepEqual(st3.kinds, {l1: 'normal'});
});

test('clinicState：没有顽固题（或已记住）时不开；openedAt 当时及以后做过的题不在 items 里', () => {
  const T = '2026-11-25';
  const pool = [mk('l1', 'pA'), mk('l2', 'pB'), mk('lRec', 'pC'), mk('x1', 'pD'), mk('x2', 'pD')];
  const cf = {newPerDay: 6, reviewCap: 40, engine: {clinic: 2}};

  // 1) 没有任何顽固题：答错再多也不开
  const noLeechLog = [rx(T, 'x1', false, {t: 100}), rx(T, 'x2', false, {t: 200}), rx(T, 'x1', false, {t: 300})];
  const stNone = Core.clinicState(pool, noLeechLog, T, cf);
  assert.equal(stNone.wrongs, 3);
  assert.equal(stNone.openedAt, 200);
  assert.equal(stNone.open, false);
  assert.deepEqual(stNone.items, []);

  // 2) 种两道顽固题 l1、l2，外加一道已记住（连续 3 天首次答对）的 lRec
  const seed = [
    // l1：3 次 lapse，排第一
    rx('2026-11-10', 'l1', true, {t: 1}), rx('2026-11-11', 'l1', false, {t: 2}),
    rx('2026-11-12', 'l1', true, {t: 3}), rx('2026-11-13', 'l1', false, {t: 4}),
    rx('2026-11-14', 'l1', true, {t: 5}), rx('2026-11-15', 'l1', false, {t: 6}),
    // l2：连错 3 天，排第二
    rx('2026-11-18', 'l2', false, {t: 7}), rx('2026-11-19', 'l2', false, {t: 8}), rx('2026-11-20', 'l2', false, {t: 9}),
    // lRec：连错 3 天后连续 3 天首次答对 -> recovered，不该进 items
    rx('2026-11-10', 'lRec', false, {t: 10}), rx('2026-11-11', 'lRec', false, {t: 11}), rx('2026-11-12', 'lRec', false, {t: 12}),
    rx('2026-11-13', 'lRec', true, {t: 13}), rx('2026-11-14', 'lRec', true, {t: 14}), rx('2026-11-17', 'lRec', true, {t: 15}),
  ];
  // 刚好开的时候：l1、l2 在列（按 leeches 先后），lRec 不在
  const opened = seed.concat([rx(T, 'x1', false, {t: 100}), rx(T, 'x2', false, {t: 200})]);
  const stOpen = Core.clinicState(pool, opened, T, cf);
  assert.equal(stOpen.open, true);
  assert.equal(stOpen.openedAt, 200);
  assert.deepEqual(ids(stOpen.items), ['l1', 'l2']);

  // 在 openedAt 之后做过 l1（无论对错、无论带不带 drill）-> l1 消失，只剩 l2
  const afterL1 = opened.concat([rx(T, 'l1', false, {t: 201, drill: 1})]);
  const stAfter1 = Core.clinicState(pool, afterL1, T, cf);
  assert.equal(stAfter1.open, true);
  assert.deepEqual(ids(stAfter1.items), ['l2']);

  // 第 N 条本身就是顽固题 l2（t === openedAt，「当时及以后」）-> l2 当场被排除，只剩 l1
  const triggerByL2 = seed.concat([rx(T, 'x1', false, {t: 100}), rx(T, 'l2', false, {t: 200})]);
  const stTrig = Core.clinicState(pool, triggerByL2, T, cf);
  assert.equal(stTrig.openedAt, 200);
  assert.deepEqual(ids(stTrig.items), ['l1']);

  // 全部在 openedAt 之后做完 -> items 空、open 变假
  const allDone = afterL1.concat([rx(T, 'l2', true, {t: 300})]);
  const stDone = Core.clinicState(pool, allDone, T, cf);
  assert.equal(stDone.open, false);
  assert.deepEqual(stDone.items, []);
  assert.deepEqual(stDone.kinds, {});
});

test('clinicState：kinds 到期且未答记 normal、未到期记 drill、今天开了之前已答过记 drill，且永不出 place', () => {
  const T = '2026-11-25';
  const pool = [mk('lDue', 'pA'), mk('lNotDue', 'pB'), mk('lEarly', 'pC'), mk('x1', 'pD'), mk('x2', 'pD')];
  const seed = [
    // lDue：连错 3 天，最后在 11-20 -> due=11-21 <= T，今天没答过 -> 'normal'
    rx('2026-11-18', 'lDue', false, {t: 1}), rx('2026-11-19', 'lDue', false, {t: 2}), rx('2026-11-20', 'lDue', false, {t: 3}),
    // lNotDue：连错 3 天后 11-23 对(int=1)、11-24 对(int=3, due=11-27 > T)，未恢复(run=2<3)且今天未到期 -> 'drill'
    rx('2026-11-18', 'lNotDue', false, {t: 4}), rx('2026-11-19', 'lNotDue', false, {t: 5}), rx('2026-11-20', 'lNotDue', false, {t: 6}),
    rx('2026-11-23', 'lNotDue', true, {t: 7}), rx('2026-11-24', 'lNotDue', true, {t: 8}),
    // lEarly：本来今天到期，但今天在 openedAt 之前用 drill: 1（stats 模式下 due 仍 <= T）答过 -> 今天已答过 -> 'drill'
    rx('2026-11-18', 'lEarly', false, {t: 9}), rx('2026-11-19', 'lEarly', false, {t: 10}), rx('2026-11-20', 'lEarly', false, {t: 11}),
    rx(T, 'lEarly', true, {t: 50, drill: 1}),
    // 今天正式答错 2 次开启（openedAt = 200 > 50）
    rx(T, 'x1', false, {t: 100}),
    rx(T, 'x2', false, {t: 200}),
  ];
  const cf = {newPerDay: 6, reviewCap: 40, engine: {clinic: 2, drill: 'stats'}};
  const st = Core.clinicState(pool, seed, T, cf);
  assert.equal(st.open, true);
  assert.deepEqual(new Set(ids(st.items)), new Set(['lDue', 'lNotDue', 'lEarly']));
  assert.equal(st.kinds.lDue, 'normal');
  assert.equal(st.kinds.lNotDue, 'drill');
  assert.equal(st.kinds.lEarly, 'drill');
  assert.ok(Object.values(st.kinds).every(k => k === 'normal' || k === 'drill'));
});

test('clinicBanner：只在今天正式答错数刚到 N 的那一下为真；已经到了 N 以后再开（并进来的旧记录、到 N 时没有顽固题）不再出横幅', () => {
  const T = '2026-11-25';
  const pool = [mk('l1', 'pA'), mk('lx', 'pB'), mk('x1', 'pC'), mk('x2', 'pC'), mk('x3', 'pC')];
  const cf = {newPerDay: 6, reviewCap: 40, engine: {clinic: 2}};
  const seedL1 = [rx('2026-11-20', 'l1', false, {t: 1}), rx('2026-11-21', 'l1', false, {t: 2}), rx('2026-11-22', 'l1', false, {t: 3})];
  // 正常：第 1 次错 -> 第 2 次错，这一下开、出横幅
  const b1 = seedL1.concat([rx(T, 'x1', false, {t: 100})]);
  const a1 = b1.concat([rx(T, 'x2', false, {t: 200})]);
  assert.equal(Core.clinicBanner(Core.clinicState(pool, b1, T, cf), Core.clinicState(pool, a1, T, cf)), true);
  // 再错一次（已经开着）：不出
  const a2 = a1.concat([rx(T, 'x3', false, {t: 300})]);
  assert.equal(Core.clinicBanner(Core.clinicState(pool, a1, T, cf), Core.clinicState(pool, a2, T, cf)), false);
  // 诊所做完（l1 在 openedAt 之后答了）-> 关。再答错一题的同时，并进来手机上前几天的记录，让 lx 成了顽固题（今天没碰过它），诊所又开：只出入口，不出横幅
  const done = a1.concat([rx(T, 'l1', true, {t: 250})]);
  const sDone = Core.clinicState(pool, done, T, cf);
  assert.equal(sDone.open, false);
  const lateLx = [rx('2026-11-20', 'lx', false, {t: 4}), rx('2026-11-21', 'lx', false, {t: 5}), rx('2026-11-22', 'lx', false, {t: 6})];
  const after2 = done.concat(lateLx, [rx(T, 'x3', false, {t: 300})]);
  const sA2 = Core.clinicState(pool, after2, T, cf);
  assert.equal(sA2.open, true);
  assert.deepEqual(ids(sA2.items), ['lx']);
  assert.equal(Core.clinicBanner(sDone, sA2), false);
  // 到 N 时还没有顽固题（开不了），之后才有（同样是并进来的旧记录）：也不出横幅
  const noLeech = [rx(T, 'x1', false, {t: 100}), rx(T, 'x2', false, {t: 200})];
  const sNo = Core.clinicState(pool, noLeech, T, cf);
  assert.equal(sNo.wrongs, 2);
  assert.equal(sNo.open, false);
  const sLate = Core.clinicState(pool, lateLx.concat(noLeech, [rx(T, 'x3', false, {t: 300})]), T, cf);
  assert.equal(sLate.open, true);
  assert.equal(Core.clinicBanner(sNo, sLate), false);
  // 关着：永远不出
  const off = {newPerDay: 6, reviewCap: 40};
  assert.equal(Core.clinicBanner(Core.clinicState(pool, b1, T, off), Core.clinicState(pool, a1, T, off)), false);
});

test('clinic 开关关着、以及开关开着但诊所没答时，课表和重放与改之前（c3cf906）逐项一样', () => {
  const Old = coreFrom(CL_SRC);
  let n = 0, total = 0;
  const variants = [undefined, 0, -5, 1.5, '15', false, 1, 3, 15];
  for (let k = 0; k < 18; k++) {
    const base = SYN_CFGS[k % 3], days = 5 + (k * 3) % 15, today = Core.addDays(D1, days - 1);
    const v = variants[k % variants.length];
    const eng = Object.assign({}, base.engine || {});
    if (v !== undefined) eng.clinic = v;
    const cf = v === undefined ? base : Object.assign({}, base, {engine: eng});
    const raw = genLog({items: SYN, cfg: base, seed: 9100 + k, days, start: D1, todayN: 4 + k % 6, places: k % 2 ? 3 : 0, drills: 0.15});
    const r = compareCores({Old, New: Core, items: SYN, points: SYN_PTS, cfg: cf, raw, today});
    assert.deepEqual(r.diffs, [], `第 ${k} 份（clinic=${JSON.stringify(v)}）`);
    total += r.total; n++;
  }
  const itemsR = realItems(), cfgR = realCfgPre79(), pts = [...new Set(itemsR.flatMap(i => i.points))].map(id => ({id, name: id, group: 'G'}));
  const rawR = genLog({items: itemsR, cfg: cfgR, seed: 9199, days: 5, start: D1, todayN: 15, places: 20});
  const td = Core.addDays(D1, 4);
  for (const over of [{}, {clinic: 0}, {clinic: 3}, {clinic: 15}]) {
    const cf = Object.assign({}, cfgR, {engine: Object.assign({}, cfgR.engine, over)});
    const r = compareCores({Old, New: Core, items: itemsR, points: pts, cfg: cf, raw: rawR, today: td});
    assert.deepEqual(r.diffs, [], `真实题库 ${JSON.stringify(over)}`);
    total += r.total; n++;
  }
  for (const m of [0, 15, 30, 60]) for (const ex of [0, 30]) {
    const cfOn = Object.assign({}, cfgR, {engine: Object.assign({}, cfgR.engine, {clinic: 3})});
    assert.deepEqual(Core.buildPlan(itemsR, rawR, td, cfOn, ex, m), Old.buildPlan(itemsR, rawR, td, cfgR, ex, m), `m=${m} ex=${ex}`);
  }
  // 不改传入的 items / log
  const frozenItems = Object.freeze(itemsR.slice(0, 20));
  const frozenLog = Object.freeze(rawR.slice(0, 50));
  assert.doesNotThrow(() => Core.clinicState(frozenItems, frozenLog, td, Object.assign({}, cfgR, {engine: Object.assign({}, cfgR.engine, {clinic: 3})})));
  console.log(`clinic 开关关着与开着未答：和 c3cf906 比了 ${n} 份记录、${total} 项`);
});

/* ==================== 重问的上限（2026-12-07，CYR-59）：同一道题在这一批记录里答错满 RETRY_MAX 条就离开队列 ==================== */
// 起因：一个阶段只剩最后一道时，「答错排到本阶段队尾」等于马上又是它；答不对就一直锁在这一道上。
const REASK_BASE = '158b247d1ca44c9be9583a96f82b8588616ca77e';   // 改之前 main 的 core.js（答对一次才算过，没有上限）
const OldRA = coreFrom(srcAt(REASK_BASE));
const raPlan = phases => ({phases: phases.map(([key, list]) => ({key, name: key, items: list.map(id => mk(id, 'pR'))})), total: phases.reduce((n, [, l]) => n + l.length, 0)});
const raQueue = s => s.phases.map(p => p.queue.map(i => i.id));

test('重问的上限：RETRY_MAX 是 3，从 Core 导出', () => {
  assert.equal(Core.RETRY_MAX, 3);
  assert.equal(OldRA.RETRY_MAX, undefined, '参照的旧版没有这个常数（确认钉对了提交）');
});

test('重问的上限：一个阶段只剩最后一道，连着答错 7 次（其中一次是「不知道」）也出得去；仍算答错的题', () => {
  // 整组只有一个阶段
  const one = raPlan([['grammar', ['g1', 'g2']]]);
  let t = 1, log = [rx(D1, 'g1', true, {t: t++})];
  const wrong = (item, more) => rx(D1, item, false, Object.assign({t: t++, ans: 'x'}, more));
  log.push(wrong('g2'));
  let s = Core.sessionState(one, log, D1);
  assert.deepEqual(raQueue(s), [['g2']], '答错 1 次：还在，下一道又是它');
  log.push(wrong('g2', {ans: '不知道', dk: 1}));
  s = Core.sessionState(one, log, D1);
  assert.deepEqual(raQueue(s), [['g2']], '答错 2 次（这次点的是「不知道」）：还在');
  log.push(wrong('g2'));
  s = Core.sessionState(one, log, D1);
  assert.deepEqual(raQueue(s), [[]], '答错 3 次：离开队列');
  assert.equal(s.cur, -1); assert.equal(s.done, true); assert.equal(s.cleared, 2);
  for (let k = 0; k < 4; k++) log.push(wrong('g2'));   // 一共 7 次（旧版里这 4 条是被锁住时多答的）
  assert.equal(log.filter(r => r.item === 'g2' && !r.ok).length, 7);
  s = Core.sessionState(one, log, D1);
  assert.deepEqual(raQueue(s), [[]]); assert.equal(s.cur, -1); assert.equal(s.done, true);
  assert.equal(s.cleared, 2); assert.equal(s.total, 2);
  assert.deepEqual(s.wrongItems, ['g2'], '离开了，但仍是答错的题，结算不算全对');
  assert.equal(s.firstOk, 1); assert.equal(s.distinct, 2); assert.equal(s.answered, 8); assert.equal(s.combo, 0);
  // 同一份记录，旧版一直锁在 g2 上
  const o = OldRA.sessionState(one, log, D1);
  assert.deepEqual(raQueue(o), [['g2']]); assert.equal(o.done, false);
  // 后面还有阶段：cur 到了下一阶段
  const two = raPlan([['vocab', ['v1']], ['grammar', ['g1', 'g2']]]);
  t = 1; log = [];
  for (let k = 0; k < 7; k++) log.push(rx(D1, 'v1', false, {t: t++, ans: k === 4 ? '不知道' : 'x'}));
  s = Core.sessionState(two, log, D1);
  assert.deepEqual(raQueue(s), [[], ['g1', 'g2']]);
  assert.equal(s.cur, 1); assert.equal(s.done, false); assert.equal(s.cleared, 1);
  assert.equal(s.phases[0].cleared, 1); assert.equal(s.phases[0].total, 1);
  assert.deepEqual(s.wrongItems, ['v1']);
});

test('重问的上限：错 2 次还在队尾；错 2 次再答对算过；错 3 次离开', () => {
  const plan = raPlan([['grammar', ['a', 'b', 'c']]]);
  let t = 1;
  const r = (item, ok) => rx(D1, item, ok, {t: t++});
  let log = [r('a', false), r('a', false)];
  let s = Core.sessionState(plan, log, D1);
  assert.deepEqual(raQueue(s), [['b', 'c', 'a']], '错 2 次：没答过的在前，它在队尾');
  assert.equal(s.cleared, 0);
  log.push(r('a', true));
  s = Core.sessionState(plan, log, D1);
  assert.deepEqual(raQueue(s), [['b', 'c']]); assert.equal(s.cleared, 1, '错 2 次再答对：算过');
  assert.deepEqual(s.wrongItems, ['a']);
  log = [r('a', false), r('a', false), r('b', true), r('a', false)];
  s = Core.sessionState(plan, log, D1);
  assert.deepEqual(raQueue(s), [['c']]); assert.equal(s.cleared, 2, '错 3 次（中间隔了别的题也一样）：离开');
  // 错满 3 次以后又答对（比如旧版留下的记录）：照样是过了，只算一次
  log.push(r('a', true));
  s = Core.sessionState(plan, log, D1);
  assert.deepEqual(raQueue(s), [['c']]); assert.equal(s.cleared, 2);
  // 只数今天的：昨天错的 2 条不算
  log = [rx(D2, 'a', false, {t: 1}), rx(D2, 'a', false, {t: 2}), rx(D1, 'a', false, {t: 3})];
  s = Core.sessionState(plan, log, D1);
  assert.deepEqual(raQueue(s), [['b', 'c', 'a']]);
});

test('重问的上限：两道都答错过，队尾的先后照旧（按最后一次作答的先后）', () => {
  const plan = raPlan([['grammar', ['a', 'b', 'c', 'd']]]);
  let t = 1;
  const r = (item, ok) => rx(D1, item, ok, {t: t++});
  const log = [r('a', false), r('b', false)];
  const both = (lg, want, msg) => {
    assert.deepEqual(raQueue(Core.sessionState(plan, lg, D1)), want, msg);
    if (want.flat().length === raQueue(OldRA.sessionState(plan, lg, D1)).flat().length) assert.deepEqual(raQueue(OldRA.sessionState(plan, lg, D1)), want, `${msg}（旧版也一样）`);
  };
  both(log, [['c', 'd', 'a', 'b']], 'a 先错、b 后错');
  log.push(r('a', false));
  both(log, [['c', 'd', 'b', 'a']], 'a 又错了一次：排到 b 后面');
  log.push(r('c', true), r('d', true), r('b', false));
  both(log, [['a', 'b']], '只剩两道：a、b 轮着来');
  log.push(r('a', false));
  both(log, [['b']], 'a 错满 3 次离开，b 还在');
  log.push(r('b', false));
  both(log, [[]], 'b 也错满 3 次');
  const s = Core.sessionState(plan, log, D1);
  assert.equal(s.done, true); assert.equal(s.cleared, 4); assert.deepEqual(s.wrongItems, ['a', 'b']);
});

test('重问的上限：drillState、focusState 同一条规矩；按各自那一批记录数；摸底题照旧答过一次就算过', () => {
  const plan = raPlan([['grammar', ['a', 'b']]]);
  let t = 1;
  // 加练：只数加练的记录
  let log = [rx(D1, 'a', false, {t: t++}), rx(D1, 'a', false, {t: t++}), rx(D1, 'a', false, {t: t++, drill: 1}), rx(D1, 'a', false, {t: t++, drill: 1})];
  let d = Core.drillState(plan, log, D1);
  assert.deepEqual(raQueue(d), [['b', 'a']], '加练里只错了 2 次（课表里那 2 次不算）');
  let s = Core.sessionState(plan, log, D1);
  assert.deepEqual(raQueue(s), [['b', 'a']], '课表里也只错了 2 次（加练那 2 次不算）');
  log.push(rx(D1, 'a', false, {t: t++, drill: 1}));
  d = Core.drillState(plan, log, D1);
  assert.deepEqual(raQueue(d), [['b']]); assert.equal(d.cleared, 1); assert.deepEqual(d.wrongItems, ['a']);
  s = Core.sessionState(plan, log, D1);
  assert.deepEqual(raQueue(s), [['b', 'a']], '加练错满了，课表这边不受影响');
  log.push(rx(D1, 'b', false, {t: t++, drill: 1}), rx(D1, 'b', false, {t: t++, drill: 1}), rx(D1, 'b', false, {t: t++, drill: 1, ans: '不知道'}));
  d = Core.drillState(plan, log, D1);
  assert.deepEqual(raQueue(d), [[]]); assert.equal(d.cur, -1); assert.equal(d.done, true); assert.equal(d.cleared, 2);

  // 专注：普通、加练、摸底三种记录混着数；摸底题答错一次就算过
  const g = {phases: [{key: 'vocab', name: 'vocab', items: [mk('p1', 'pR', 'vocab')]}, {key: 'grammar', name: 'grammar', items: [mk('x', 'pR'), mk('y', 'pR')]}], total: 3, probes: ['p1']};
  t = 1;
  log = [rx(D1, 'p1', false, {t: t++, place: 1})];
  let f = Core.focusState(g, log, D1);
  assert.deepEqual(raQueue(f), [[], ['x', 'y']], '摸底题答错一次：过了，不重问');
  assert.equal(f.cleared, 1); assert.equal(f.placeUnknown, 1);
  log.push(rx(D1, 'x', false, {t: t++}), rx(D1, 'x', false, {t: t++, drill: 1}));
  f = Core.focusState(g, log, D1);
  assert.deepEqual(raQueue(f), [[], ['y', 'x']], 'x 错 2 次（一条普通、一条加练）：还在队尾');
  log.push(rx(D1, 'x', false, {t: t++, place: 1}));
  f = Core.focusState(g, log, D1);
  assert.deepEqual(raQueue(f), [[], ['y']], 'x 错满 3 次：离开');
  assert.equal(f.cleared, 2); assert.deepEqual(f.wrongItems, ['p1', 'x']);
  log.push(rx(D1, 'y', true, {t: t++}));
  f = Core.focusState(g, log, D1);
  assert.equal(f.done, true); assert.equal(f.cleared, 3); assert.equal(f.firstOk, 1);

  // 课表里的摸底题（plan.probes）：答错一次就过，和上限无关
  const pp = Object.assign(raPlan([['vocab', ['q1']], ['grammar', ['a']]]), {probes: ['q1']});
  const eng = {placement: true, placePerDay: 2};
  log = [rx(D1, 'q1', false, {t: 1, place: 1})];
  s = Core.sessionState(pp, log, D1, eng);
  assert.deepEqual(raQueue(s), [[], ['a']]); assert.equal(s.cleared, 1); assert.equal(s.placeUnknown, 1);
  assert.deepEqual(s.wrongItems, [], '课表里的摸底题照旧不进 wrongItems');
  assert.deepEqual(s, OldRA.sessionState(pp, log, D1, eng), '摸底题这一条和旧版一样');
  // 摸底这一组（placeState）不走 sessionOf，答过就算过，照旧
  const pg = {phases: [{key: 'place', name: '摸底', items: [mk('q1', 'pR', 'vocab')]}], total: 1};
  assert.deepEqual(Core.placeState(pg, log, D1), OldRA.placeState(pg, log, D1));
});

// 没有哪道题在一批记录里错满 3 次时，新旧两版逐项一样；有的话，只差那几道离开了队列（cleared 多 1、cur 和 done 跟着变）。
// cap 是期待离开的题：在这一批记录里、在这一组里、不是摸底题、没答对过、答错满 3 条。
function raExpect(old, cap) {
  const e = JSON.parse(JSON.stringify(old));
  for (const ph of e.phases) {
    const before = ph.queue.length;
    ph.queue = ph.queue.filter(i => !cap.has(i.id));
    ph.cleared += before - ph.queue.length;
  }
  e.cleared = e.phases.reduce((n, p) => n + p.cleared, 0);
  e.cur = e.phases.findIndex(p => p.queue.length);
  e.done = e.total > 0 && e.cur === -1;
  return e;
}
function raCapped(batch, planIds, probes) {
  const ok = new Set(), wrong = new Map();
  for (const r of batch) {
    if (!planIds.has(r.item) || probes.has(r.item)) continue;
    if (r.ok) ok.add(r.item); else wrong.set(r.item, (wrong.get(r.item) || 0) + 1);
  }
  return new Set([...wrong].filter(([id, n]) => n >= 3 && !ok.has(id)).map(([id]) => id));
}

test('重问的上限：和改之前（158b247）比，sessionState、drillState、focusState 除了错满 3 次的题离开队列，其余逐项一样', () => {
  const R = rng(20261207);
  let compared = 0, cappedRuns = 0, cleanRuns = 0, cappedItems = 0;
  for (let run = 0; run < 120; run++) {
    const maxWrong = run % 2 ? 2 : 8;   // 一半的记录每道题一天最多错 2 次（一定逐项一样），一半放开
    const nPh = 1 + Math.floor(R() * 3), phases = [];
    let n = 0;
    for (let k = 0; k < nPh; k++) {
      const len = 1 + Math.floor(R() * 4), list = [];
      for (let j = 0; j < len; j++) list.push(`i${n++}`);
      phases.push([['vocab', 'grammar', 'listening'][k], list]);
    }
    const plan = raPlan(phases), all = plan.phases.flatMap(p => p.items.map(i => i.id));
    const probeIds = run % 3 === 0 ? all.filter((_, j) => j % 4 === 1) : [];
    if (probeIds.length) plan.probes = probeIds;
    const eng = run % 3 === 0 ? {placement: true, placePerDay: 3} : (run % 3 === 1 ? {placement: true} : undefined);
    const pool = all.concat(['out1', 'out2']);
    const log = [], wrongs = new Map();
    let t = 1;
    const len = 5 + Math.floor(R() * 40);
    for (let j = 0; j < len; j++) {
      const item = pool[Math.floor(R() * pool.length)], d = R() < 0.85 ? D1 : D2;
      const x = R(), flags = x < 0.2 ? {drill: 1} : (x < 0.3 || probeIds.includes(item) ? {place: 1} : {});
      const key = `${d}|${item}`;
      let ok = R() < 0.4;
      if (!ok && (wrongs.get(key) || 0) >= maxWrong) ok = true;
      if (!ok) wrongs.set(key, (wrongs.get(key) || 0) + 1);
      log.push(rx(d, item, ok, Object.assign({t: t++, ans: ok ? 'a' : (R() < 0.3 ? '不知道' : 'x')}, flags)));
    }
    const inPlan = new Set(all), probes = new Set(probeIds), group = Object.assign({}, plan, {probes: probeIds});
    // 每一段前缀都比（页面每答一题就重算一次）
    for (let m = 0; m <= log.length; m++) {
      const part = log.slice(0, m);
      const today = part.filter(r => r.d === D1);
      const pon = !!(eng && eng.placement);
      const cases = [
        ['sessionState', Core.sessionState(plan, part, D1, eng), OldRA.sessionState(plan, part, D1, eng),
          today.filter(r => !r.drill && (!(pon && r.place) || probes.has(r.item))), probes],
        ['drillState', Core.drillState(plan, part, D1), OldRA.drillState(plan, part, D1), today.filter(r => r.drill), new Set()],
        ['focusState', Core.focusState(group, part, D1), OldRA.focusState(group, part, D1), today.filter(r => inPlan.has(r.item)), probes],
      ];
      for (const [name, now, old, batch, pr] of cases) {
        const cap = raCapped(batch, inPlan, name === 'drillState' ? new Set() : pr);
        if (!cap.size) assert.deepEqual(now, old, `run ${run} 前 ${m} 条 ${name}：没有错满 3 次的题，应当逐项一样`);
        else { assert.deepEqual(now, raExpect(old, cap), `run ${run} 前 ${m} 条 ${name}：${[...cap]} 离开`); cappedItems += cap.size; }
        if (maxWrong <= 2) assert.equal(cap.size, 0);
        compared++;
      }
    }
    if (maxWrong <= 2) cleanRuns++; else cappedRuns++;
  }
  assert.ok(cappedItems > 100, `离开队列的情况要真的碰到（碰到 ${cappedItems} 次）`);
  console.log(`重问的上限：和 158b247 比了 ${compared} 次（${cleanRuns} 份记录每题一天最多错 2 次、${cappedRuns} 份放开），离开队列的情况碰到 ${cappedItems} 次`);
});

test('重问的上限：照页面的做法一题一题答（每道题都答不对），每个阶段都走得完，没有一道题被问到第 4 次', () => {
  const plan = raPlan([['vocab', ['v1', 'v2']], ['grammar', ['g1']], ['listening', ['l1', 'l2', 'l3']]]);
  const log = [];
  let t = 1;
  for (let guard = 0; guard < 100; guard++) {
    const s = Core.sessionState(plan, log, D1);
    if (s.cur < 0) break;
    log.push(rx(D1, s.phases[s.cur].queue[0].id, false, {t: t++}));
  }
  const s = Core.sessionState(plan, log, D1);
  assert.equal(s.done, true);
  assert.equal(log.length, 6 * Core.RETRY_MAX);
  for (const id of ['v1', 'v2', 'g1', 'l1', 'l2', 'l3']) assert.equal(log.filter(r => r.item === id).length, Core.RETRY_MAX, id);
  assert.equal(s.wrongItems.length, 6); assert.equal(s.firstOk, 0);
  // 同一阶段里两道轮着问：v1、v2、v1、v2、v1、v2，不是 v1 连问三次
  assert.deepEqual(log.slice(0, 6).map(r => r.item), ['v1', 'v2', 'v1', 'v2', 'v1', 'v2']);
  // 只剩一道的阶段（g1）就是连着三次，然后出去
  assert.deepEqual(log.slice(6, 9).map(r => r.item), ['g1', 'g1', 'g1']);
});

/* ==================== 会的词不再连着几天问（CYR-79）：engine.lateCredit、engine.wordGap、engine.knownLast ==================== */
const KW_SRC = srcAt('99734eb89f6aa98161cb8a3d00e20fc3d8538170');   // 开工时 main 上的 core.js（还没有这三个开关）
const AD = n => Core.addDays(D1, n);
// 一道题按时答对一路升到 target 间隔：返回 {log, day: 最后一条的日子}
function climb(item, target, start = 0) {
  const log = []; let d = start, i = 0;
  while (i < target) { log.push(rec(AD(d), item, true)); i = Core.nextInterval(i); if (i < target) d += i; }
  return {log, day: d};
}

test('lateCreditOn 规整：只有 true 算开', () => {
  for (const v of [undefined, null, false, 0, 1, 'true', {}, []]) assert.equal(Core.lateCreditOn({lateCredit: v}), false, JSON.stringify(v));
  assert.equal(Core.lateCreditOn(undefined), false);
  assert.equal(Core.lateCreditOn(null), false);
  assert.equal(Core.lateCreditOn({lateCredit: true}), true);
});

// 第二轮（他 12-09 的回答）：只管单词题、给足（g > i 时 nextInterval(g)）。VP 里 v1 是单词，g1 文法、l1 听力
const VP = [mk('v1', 'pV', 'vocab'), mk('g1', 'pA'), lis('l1', 'pL')];
test('lateCredit：说明里的三个例子（给足）、g == i、边界、封顶 180；文法、听力不受影响；没给题库当不是单词', () => {
  const on = {lateCredit: true};
  const late = (i, g, id = 'v1') => {
    const c = climb(id, i);
    assert.equal(Core.replay(c.log, undefined, {}, VP).get(id).interval, i, `先升到 ${i}`);
    const log = c.log.concat([rec(AD(c.day + g), id, true)]);
    return {on: Core.replay(log, undefined, on, VP).get(id), off: Core.replay(log, undefined, {}, VP).get(id), d: AD(c.day + g), log};
  };
  let x = late(7, 25); assert.equal(x.on.interval, 35); assert.equal(x.on.due, Core.addDays(x.d, 35)); assert.equal(x.off.interval, 16);
  x = late(3, 4); assert.equal(x.on.interval, 7); assert.equal(x.off.interval, 7);
  x = late(1, 22); assert.equal(x.on.interval, 35); assert.equal(x.off.interval, 3);
  for (const i of [1, 3, 7, 16, 35, 80]) { x = late(i, i); assert.equal(x.on.interval, Core.nextInterval(i), `g == i == ${i}`); assert.deepEqual(x.on, x.off); }
  x = late(1, 2); assert.equal(x.on.interval, 3);               // nextInterval(2) = 3，和不开一样
  x = late(1, 3); assert.equal(x.on.interval, 7);               // nextInterval(3) = 7
  x = late(3, 5); assert.equal(x.on.interval, 7);               // nextInterval(5) = 7
  x = late(3, 7); assert.equal(x.on.interval, 16);              // nextInterval(7) = 16
  x = late(3, 9); assert.equal(x.on.interval, 16);              // 3 天档隔 9 天：nextInterval(9) = 16（第一轮的门槛没有了）
  x = late(7, 8); assert.equal(x.on.interval, 16);
  x = late(7, 16); assert.equal(x.on.interval, 35);
  x = late(80, 400); assert.equal(x.on.interval, 180);          // 封顶 180
  x = late(180, 500); assert.equal(x.on.interval, 180); assert.equal(x.off.interval, 180);
  // 提前答（g < i）：照旧
  x = late(16, 5); assert.deepEqual(x.on, x.off);
  // 文法、听力：开着也照旧 nextInterval(i)
  for (const id of ['g1', 'l1']) { x = late(7, 25, id); assert.equal(x.on.interval, 16, id); assert.deepEqual(x.on, x.off, id); }
  // 没给题库：当作不是单词（照旧）
  x = late(7, 25);
  assert.equal(Core.replay(x.log, undefined, on).get('v1').interval, 16);
  assert.equal(Core.replay(x.log, undefined, on, []).get('v1').interval, 16);
});

test('lateCredit：不适用的情况（上一次答错、第一次见、摸底给的天数、firstGap、等着的摸底题），旁边各有一个生效的正例', () => {
  const on = {lateCredit: true};
  // 上一次答错（间隔 0），隔了 20 天答对：照旧升到 1；同样的日子不答错那一次：生效
  let log = [...climb('v1', 7).log, rec(AD(30), 'v1', false), rec(AD(50), 'v1', true)];
  assert.equal(Core.replay(log, undefined, on, VP).get('v1').interval, 1);
  assert.deepEqual(Core.replay(log, undefined, on, VP).get('v1'), Core.replay(log, undefined, {}, VP).get('v1'));
  assert.equal(Core.replay([...climb('v1', 7).log, rec(AD(50), 'v1', true)], undefined, on, VP).get('v1').interval, 80);   // 正例：隔 40 天 → nextInterval(40) = 80
  // 第一次见就答对：照旧 1；开着 firstGap 照旧 firstGap
  assert.equal(Core.replay([rec(D1, 'v1', true)], undefined, on, VP).get('v1').interval, 1);
  assert.equal(Core.replay([rec(D1, 'v1', true)], undefined, {lateCredit: true, firstGap: 3}, VP).get('v1').interval, 3);
  // 第一次答对用了 firstGap（间隔 3），隔 13 天、20 天再答对：这一次算晚来（nextInterval(13) = 16、nextInterval(20) = 35）
  assert.equal(Core.replay([rec(D1, 'v1', true), rec(AD(13), 'v1', true)], undefined, {lateCredit: true, firstGap: 3}, VP).get('v1').interval, 16);
  assert.equal(Core.replay([rec(D1, 'v1', true), rec(AD(20), 'v1', true)], undefined, {lateCredit: true, firstGap: 3}, VP).get('v1').interval, 35);
  // 摸底：摸底题答对给 16 到 30 天，和不开一样；认得的词其余的题第一次答对同上
  const pool = [...word3('猫', 'pW'), ...word3('犬', 'pW')];
  const pOn = Object.assign({}, ON, on), pl = [place(D1, '猫-p', true), place(D1, '犬-p', false), rec(AD(60), '猫-m', true), rec(AD(70), '犬-m', true)];
  const a = Core.replay(pl, undefined, pOn, pool), b = Core.replay(pl, undefined, ON, pool);
  for (const id of ['猫-p', '猫-m', '犬-p', '犬-m']) assert.deepEqual(a.get(id), b.get(id), id);
  // 摸底题自己之后隔很久答对：间隔是摸底给的天数 G，隔 G + 20 天答对，照 G + 20 升（正例）
  const G = Core.placeGap('猫-p'), pl2 = [place(D1, '猫-p', true), rec(AD(G + 20), '猫-p', true)];
  assert.equal(Core.replay(pl2, undefined, pOn, pool).get('猫-p').interval, Core.nextInterval(G + 20));
  // 等着的摸底题（probeWait）：正式记录全部答错，间隔 0，开不开一样
  const pw = Object.assign({}, ON, {probeWait: true}), pwOn = Object.assign({}, pw, on);
  const wl = [place(D1, '猫-p', false), rec(AD(5), '猫-m', true), rec(AD(30), '猫-m', true), rec(AD(40), '猫-p', true)];
  const c = Core.replay(wl, undefined, pwOn, pool), dOff = Core.replay(wl, undefined, pw, pool);
  assert.deepEqual(c.get('猫-p'), dOff.get('猫-p'));
  assert.equal(c.get('猫-m').interval, Core.nextInterval(25));   // 别的题照常算晚来（正例）：隔 25 天 → 35
  assert.equal(dOff.get('猫-m').interval, 3);
});

test('lateCredit：加练只在会升级时（drill: schedule、到期了）照这条算；stats、没到期、同一天都不动', () => {
  const dr = (d, item, ok) => rx(d, item, ok, {drill: 1});
  const c = climb('v1', 7), base = c.log;   // 间隔 7，到期 c.day + 7
  for (const drill of ['stats', 'schedule']) {
    const on = {lateCredit: true, drill}, off = {drill};
    const log = base.concat([dr(AD(c.day + 25), 'v1', true)]);
    const a = Core.replay(log, undefined, on, VP).get('v1'), b = Core.replay(log, undefined, off, VP).get('v1');
    if (drill === 'stats') assert.deepEqual(a, b);
    else { assert.equal(a.interval, 35); assert.equal(b.interval, 16); }
    // 没到期的加练：不升级，开不开一样
    const early = base.concat([dr(AD(c.day + 3), 'v1', true)]);
    assert.deepEqual(Core.replay(early, undefined, on, VP).get('v1'), Core.replay(early, undefined, off, VP).get('v1'));
    // 同一天先正式答、再加练：加练不改排程
    const same = base.concat([rec(AD(c.day + 25), 'v1', true), dr(AD(c.day + 25), 'v1', true)]);
    assert.equal(Core.replay(same, undefined, on, VP).get('v1').interval, 35);
  }
});

test('lateCredit：所有从记录重算的地方同一个口径（课表、未来到期、留存用 scan 的 peng；弱项和难题照旧）', () => {
  const pool = [mk('g1', 'pA', 'vocab'), mk('g2', 'pA'), mk('g3', 'pB')];
  const c = climb('g1', 7), T = AD(c.day + 25);
  const log = c.log.concat([rec(T, 'g1', true), rec(D1, 'g2', true), rec(AD(1), 'g2', true)]);
  const on = {lateCredit: true}, after = AD(c.day + 25 + 20);
  // 20 天后：不开时 g1 到期（16 天），开着时不到期（35 天）
  const pOff = Core.buildPlan(pool, log, after, {newPerDay: 0, reviewCap: 40}, 0), pOn = Core.buildPlan(pool, log, after, {newPerDay: 0, reviewCap: 40, engine: on}, 0);
  assert.ok(ids(pOff.phases.flatMap(p => p.items)).includes('g1'));
  assert.ok(!ids(pOn.phases.flatMap(p => p.items)).includes('g1'));
  const f = Core.forecast(pool, log, T, 40, on), fo = Core.forecast(pool, log, T, 40, {});
  assert.equal(f.days[34].n, 1); assert.equal(fo.days[15].n, 1);
  // 留存：再隔 20 天答一次，不开时是到期复习（算），开着时没到期（不算）
  const l2 = log.concat([rec(after, 'g1', true)]);
  assert.equal(Core.retention(pool, l2, after, {}).all.d7.n - Core.retention(pool, l2, after, on).all.d7.n, 1);
  assert.deepEqual(Core.weakness(pool, l2, after, on), Core.weakness(pool, l2, after, {}));
  assert.deepEqual(Core.leeches(pool, l2, after, {all: true}, on), Core.leeches(pool, l2, after, {all: true}, {}));
  // 同样的记录换成文法题：课表、未来到期、留存开不开都一样
  const gpool = [mk('g1', 'pA'), mk('g2', 'pA'), mk('g3', 'pB')];
  assert.deepEqual(Core.buildPlan(gpool, log, after, {newPerDay: 0, reviewCap: 40, engine: on}, 0), Core.buildPlan(gpool, log, after, {newPerDay: 0, reviewCap: 40}, 0));
  assert.deepEqual(Core.forecast(gpool, log, T, 40, on), Core.forecast(gpool, log, T, 40, {}));
  assert.deepEqual(Core.retention(gpool, l2, after, on), Core.retention(gpool, l2, after, {}));
});

test('lateCredit 关着（不写或写的不是 true）时，和开工时（99734eb）逐项一样', () => {
  const Old = coreFrom(KW_SRC);
  let n = 0, total = 0;
  const bad = [undefined, false, 'true', 1, null];
  for (let k = 0; k < 20; k++) {
    const base = SYN_CFGS[k % 3], days = 4 + (k * 7) % 30, today = Core.addDays(D1, days - 1);
    const v = bad[k % bad.length];
    const cf = v === undefined ? base : Object.assign({}, base, {engine: Object.assign({}, base.engine || {}, {lateCredit: v})});
    const raw = genLog({items: SYN, cfg: base, seed: 7900 + k, days, start: D1, todayN: 2 + k % 7, places: k % 2 ? 3 : 0, drills: 0.15, pOk: 0.85});
    const r = compareCores({Old, New: Core, items: SYN, points: SYN_PTS, cfg: cf, raw, today});
    assert.deepEqual(r.diffs, [], `第 ${k} 份（lateCredit ${JSON.stringify(v)}）`);
    total += r.total; n++;
  }
  console.log(`lateCredit 没开：和 99734eb 比了 ${n} 份记录、${total} 项`);
});

test('记住的跟着 lateCredit 走：打开课表和加练跟着变，关掉变回来，都和什么都没记住时一样', () => {
  const cf = SYN_CFGS[1];
  // 隔三差五才练：照课表做几天，空十几天，再做
  const log = genLog({items: SYN, cfg: cf, seed: 79, days: 8, start: D1, todayN: Infinity, drills: 0.1, pOk: 0.95});
  let t = 2e12;
  for (const it of Core.buildPlan(SYN, log, AD(25), cf, 0).phases.flatMap(p => p.items)) log.push({t: t += 9000, d: AD(25), item: it.id, ok: true, ans: 'a', ms: 3000});
  const today = AD(40);
  const withLc = v => Object.assign({}, cf, {engine: Object.assign({}, cf.engine, {lateCredit: v})});
  const out = (C, c) => ({plan: C.buildPlan(SYN, log, today, c, 0), drill: [0, 1].map(round => C.buildDrill(SYN, log, today, c, {round})),
    custom: C.buildDrill(SYN, log, today, c, {scope: 'all', size: Infinity}), fc: C.forecast(SYN, log, today, 60, c.engine)});
  const a = out(Core, cf), b = out(Core, withLc(true)), c = out(Core, cf);
  assert.notDeepEqual(b.fc, a.fc, '打开以后到期日要变');
  assert.deepEqual(c, a, '关掉以后变回来');
  for (const [x, cc] of [[a, cf], [b, withLc(true)]]) assert.deepEqual(x, out(blankCore(), cc));
  assert.deepEqual(out(Core, withLc('true')), a, '写错的值和不写是同一份');
});

/* ---------- skipStep（第二轮）---------- */
// 按到期日答：days 是每条记录离 D1 的天数，oks 是对错（不给就全对）
const seq = (id, days, oks) => days.map((k, j) => rec(AD(k), id, oks ? oks[j] : true));
const ivAt = (log, eng, items = VP, id = 'v1') => Core.replay(log, undefined, eng, items).get(id);

test('skipStepOn 规整：只有 true 算开', () => {
  for (const v of [undefined, null, false, 0, 1, 'true', {}, []]) assert.equal(Core.skipStepOn({skipStep: v}), false, JSON.stringify(v));
  assert.equal(Core.skipStepOn(undefined), false);
  assert.equal(Core.skipStepOn(null), false);
  assert.equal(Core.skipStepOn({skipStep: true}), true);
});

test('skipStep：说明里的四个例子（1→7、3→16、7→35、16→35 不跳）；35 以上照旧；第一次见不受影响', () => {
  const on = {skipStep: true}, on3 = {skipStep: true, firstGap: 3};
  // 第一次见就答对：照旧（1；firstGap 3 时 3）
  assert.equal(ivAt(seq('v1', [0]), on).interval, 1);
  assert.equal(ivAt(seq('v1', [0]), on3).interval, 3);
  // i=1 → 3 → 跳到 7
  assert.equal(ivAt(seq('v1', [0, 1]), on).interval, 7);
  assert.equal(ivAt(seq('v1', [0, 1]), {}).interval, 3);
  // i=3 → 7 → 跳到 16（firstGap 3 造出间隔 3）
  assert.equal(ivAt(seq('v1', [0, 3]), on3).interval, 16);
  assert.equal(ivAt(seq('v1', [0, 3]), {firstGap: 3}).interval, 7);
  // i=7 → 16 → 跳到 35
  const s7 = ivAt(seq('v1', [0, 1, 8]), on);
  assert.equal(s7.interval, 35); assert.equal(s7.due, AD(8 + 35));
  // i=16 → 35 → 下一档 80 超过 35，不跳
  assert.equal(ivAt(seq('v1', [0, 3, 19]), on3).interval, 35);
  // i=35 → 80（跳的话是 180，超过 35，不跳）；80 → 180
  assert.equal(ivAt(seq('v1', [0, 3, 19, 54]), on3).interval, 80);
  assert.equal(ivAt(seq('v1', [0, 3, 19, 54, 134]), on3).interval, 180);
  // 一路按时答对：开着时 1 → 7 → 35 → 80，不开时 1 → 3 → 7 → 16
  assert.deepEqual([1, 2, 3, 4].map(n => ivAt(seq('v1', [0, 1, 8, 43].slice(0, n)), on).interval), [1, 7, 35, 80]);
});

test('skipStep：答错过一次（lapses >= 1）的不跳；答错以后一直不跳；间隔 0 不跳；文法、听力、没给题库不受影响', () => {
  const on = {skipStep: true};
  // 第一次答错：lapses 1，之后一档一档来，和不开一样
  const w = seq('v1', [0, 1, 2, 5, 12], [false, true, true, true, true]);
  assert.deepEqual(ivAt(w, on), ivAt(w, {}));
  assert.equal(ivAt(w, on).interval, 16);
  assert.equal(ivAt(w, on).lapses, 1);
  // 正例：同样的日子、第一次答对
  assert.equal(ivAt(seq('v1', [1, 2]), on).interval, 7);
  // 跳过几次以后答错：之后不再跳
  const w2 = seq('v1', [0, 1, 8, 9, 10], [true, true, false, true, true]);
  assert.equal(ivAt(w2.slice(0, 3), on).lapses, 1);
  assert.equal(ivAt(w2, on).interval, 3);              // 0 → 1 → 3，不跳
  // 文法、听力：开着也照旧
  for (const id of ['g1', 'l1']) {
    const l = seq(id, [0, 1, 4]);
    assert.deepEqual(ivAt(l, on, VP, id), ivAt(l, {}, VP, id), id);
    assert.equal(ivAt(l, on, VP, id).interval, 7, id);
  }
  // 没给题库：当作不是单词
  assert.equal(Core.replay(seq('v1', [0, 1]), undefined, on).get('v1').interval, 3);
});

test('skipStep：和 lateCredit 一起开（先算 lateCredit 的 n 再跳）；加练只在会升级时跳；摸底给的天数不受影响', () => {
  const both = {skipStep: true, lateCredit: true};
  // i=1，隔 5 天答对：lateCredit 得 7，再跳到 16；只开 lateCredit 是 7；只开 skipStep 是 3 → 7
  const l = seq('v1', [0, 5]);
  assert.equal(ivAt(l, both).interval, 16);
  assert.equal(ivAt(l, {lateCredit: true}).interval, 7);
  assert.equal(ivAt(l, {skipStep: true}).interval, 7);
  // firstGap 3，隔 12 天答对：lateCredit 16 → 跳到 35
  assert.equal(ivAt(seq('v1', [0, 12]), Object.assign({firstGap: 3}, both)).interval, 35);
  // i=7（1 → 7 跳过一次），隔 29 天答对：lateCredit 35 → 80 超过 35，不跳，35
  assert.equal(ivAt(seq('v1', [0, 1, 30]), both).interval, 35);
  // 加练：schedule、到期了才跳；stats 不动；没到期不动
  const dr = (d, ok) => rx(AD(d), 'v1', ok, {drill: 1});
  const base = seq('v1', [0]);
  assert.equal(ivAt(base.concat([dr(1, true)]), {skipStep: true, drill: 'schedule'}).interval, 7);
  assert.deepEqual(ivAt(base.concat([dr(1, true)]), {skipStep: true, drill: 'stats'}), ivAt(base.concat([dr(1, true)]), {drill: 'stats'}));
  const early = seq('v1', [0, 1]).concat([dr(3, true)]);   // 间隔 7，第 3 天加练没到期
  assert.equal(ivAt(early, {skipStep: true, drill: 'schedule'}).interval, 7);
  // 摸底：摸底题答对给的天数、认得的词其余的题第一次答对，开不开一样
  const pool = [...word3('猫', 'pW'), ...word3('犬', 'pW')];
  const pl = [place(D1, '猫-p', true), place(D1, '犬-p', false), rec(AD(60), '猫-m', true), rec(AD(70), '犬-m', true)];
  const a = Core.replay(pl, undefined, Object.assign({skipStep: true}, ON), pool), b = Core.replay(pl, undefined, ON, pool);
  for (const id of ['猫-p', '猫-m', '犬-p', '犬-m']) assert.deepEqual(a.get(id), b.get(id), id);
});

test('skipStep：课表、未来到期跟着变；弱项、难题不变', () => {
  const pool = [mk('v1', 'pV', 'vocab'), mk('g1', 'pA')];
  const log = seq('v1', [0, 1]).concat(seq('g1', [0, 1]));
  const on = {skipStep: true};
  // 第 5 天：不开时 v1 到期（3 天），开着时不到期（7 天）；g1 两边都到期
  const pOff = Core.buildPlan(pool, log, AD(5), {newPerDay: 0, reviewCap: 40}, 0), pOn = Core.buildPlan(pool, log, AD(5), {newPerDay: 0, reviewCap: 40, engine: on}, 0);
  assert.deepEqual(ids(pOff.phases.flatMap(p => p.items)).sort(), ['g1', 'v1']);
  assert.deepEqual(ids(pOn.phases.flatMap(p => p.items)), ['g1']);
  assert.notDeepEqual(Core.forecast(pool, log, AD(2), 20, on), Core.forecast(pool, log, AD(2), 20, {}));
  assert.deepEqual(Core.weakness(pool, log, AD(5), on), Core.weakness(pool, log, AD(5), {}));
  assert.deepEqual(Core.leeches(pool, log, AD(5), {all: true}, on), Core.leeches(pool, log, AD(5), {all: true}, {}));
});

test('skipStep 关着（不写或写的不是 true）时，和开工时（99734eb）逐项一样', () => {
  const Old = coreFrom(KW_SRC);
  let n = 0, total = 0;
  const bad = [undefined, false, 'true', 1, null];
  for (let k = 0; k < 20; k++) {
    const base = SYN_CFGS[k % 3], days = 4 + (k * 7) % 30, today = Core.addDays(D1, days - 1);
    const v = bad[k % bad.length];
    const cf = v === undefined ? base : Object.assign({}, base, {engine: Object.assign({}, base.engine || {}, {skipStep: v})});
    const raw = genLog({items: SYN, cfg: base, seed: 8100 + k, days, start: D1, todayN: 2 + k % 7, places: k % 2 ? 3 : 0, drills: 0.15, pOk: 0.85});
    const r = compareCores({Old, New: Core, items: SYN, points: SYN_PTS, cfg: cf, raw, today});
    assert.deepEqual(r.diffs, [], `第 ${k} 份（skipStep ${JSON.stringify(v)}）`);
    total += r.total; n++;
  }
  console.log(`skipStep 没开：和 99734eb 比了 ${n} 份记录、${total} 项`);
});

test('记住的跟着 skipStep 走：打开课表和未来到期跟着变，关掉变回来，都和什么都没记住时一样', () => {
  const cf = SYN_CFGS[1];
  const log = genLog({items: SYN, cfg: cf, seed: 81, days: 12, start: D1, todayN: Infinity, drills: 0.1, pOk: 0.95});
  const today = AD(16);
  const withSs = v => Object.assign({}, cf, {engine: Object.assign({}, cf.engine, {skipStep: v})});
  const out = (C, c) => ({plan: C.buildPlan(SYN, log, today, c, 0), drill: C.buildDrill(SYN, log, today, c, {round: 0}), fc: C.forecast(SYN, log, today, 60, c.engine)});
  const a = out(Core, cf), b = out(Core, withSs(true)), c = out(Core, cf);
  assert.notDeepEqual(b.fc, a.fc, '打开以后到期日要变');
  assert.deepEqual(c, a, '关掉以后变回来');
  for (const [x, cc] of [[a, cf], [b, withSs(true)]]) assert.deepEqual(x, out(blankCore(), cc));
  assert.deepEqual(out(Core, withSs('true')), a, '写错的值和不写是同一份');
});

/* ---------- wordGap ---------- */
const planAll = p => ids(p.phases.flatMap(ph => ph.items));
// 一个词 W 三道题 W-0、W-1、W-2；另一个词 U 两道。X = W-0 按时答对升到间隔 iv，今天正好到期；Y = W-1 在今天往前 k 天有一条 extra 记录
function wgCase(iv, k, ys, eng0) {
  const pool = [...wN('W', 'pV', 3), ...wN('U', 'pV', 2), mk('g1', 'pA'), mk('g2', 'pA')];
  const c = climb('W-0', iv, 0), T = c.day + iv;
  const log = c.log.slice();
  for (const y of ys || [rec(AD(T - k), 'W-1', true)]) log.push(y);
  log.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
  return {pool, log, today: AD(T)};
}
const WG = (n, more) => ({newPerDay: 0, reviewCap: 40, engine: Object.assign({wordGap: n}, more || {})});

test('wordGapOf 规整：只有 1 以上的整数算开', () => {
  for (const v of [undefined, null, 0, -7, 2.5, '7', true, NaN]) assert.equal(Core.wordGapOf({wordGap: v}), 0, JSON.stringify(v));
  assert.equal(Core.wordGapOf(undefined), 0); assert.equal(Core.wordGapOf(null), 0);
  assert.equal(Core.wordGapOf({wordGap: 1}), 1); assert.equal(Core.wordGapOf({wordGap: 7}), 7);
});

test('wordGap：同一个词的别的题前几天第一次就答对，间隔 3 以上的单词复习今天不出；不算进总数；到期日不变', () => {
  const {pool, log, today} = wgCase(7, 2);
  const off = Core.buildPlan(pool, log, today, WG(0), 0), on = Core.buildPlan(pool, log, today, WG(7), 0);
  assert.ok(planAll(off).includes('W-0'));
  assert.ok(!planAll(on).includes('W-0'));
  assert.equal(off.total - on.total, 1);
  // 到期日、状态不变：第二天它照样到期（Y 隔了 3 天，还 < 7，仍不出；隔到第 7 天就回来）
  const st = Core.replay(log, undefined, WG(7).engine).get('W-0');
  assert.equal(st.due, today); assert.equal(st.interval, 7);
  // forecast 不看 wordGap
  assert.deepEqual(Core.forecast(pool, log, today, 10, WG(7).engine), Core.forecast(pool, log, today, 10, {}));
});

test('wordGap 边界：间隔 2 照出、3 不出；正好第 N 天出、N-1 天不出；也要隔不到 X 自己的间隔', () => {
  // 间隔 2（firstGap 2 得到）：照出
  const pool = [...wN('W', 'pV', 3)];
  const l2 = [rec(D1, 'W-0', true), rec(AD(1), 'W-1', true)];
  assert.equal(Core.replay(l2, undefined, {firstGap: 2}).get('W-0').interval, 2);
  assert.ok(planAll(Core.buildPlan(pool, l2, AD(2), WG(7, {firstGap: 2}), 0)).includes('W-0'));
  // 间隔 3：不出
  const c3 = wgCase(3, 1);
  assert.ok(!planAll(Core.buildPlan(c3.pool, c3.log, c3.today, WG(7), 0)).includes('W-0'));
  assert.ok(planAll(Core.buildPlan(c3.pool, c3.log, c3.today, WG(0), 0)).includes('W-0'));
  // N = 3、X 间隔 7：隔 2 天不出，正好 3 天出
  for (const [k, show] of [[1, false], [2, false], [3, true], [4, true]]) {
    const c = wgCase(7, k);
    assert.equal(planAll(Core.buildPlan(c.pool, c.log, c.today, WG(3), 0)).includes('W-0'), show, `N=3 k=${k}`);
  }
  // N = 7、X 间隔 3：上限是 min(7, 3) = 3，隔 2 天不出、3 天出
  for (const [k, show] of [[2, false], [3, true]]) {
    const c = wgCase(3, k);
    assert.equal(planAll(Core.buildPlan(c.pool, c.log, c.today, WG(7), 0)).includes('W-0'), show, `N=7 iv=3 k=${k}`);
  }
  // N = 7、X 间隔 16：隔 6 天不出、正好 7 天出
  for (const [k, show] of [[6, false], [7, true]]) {
    const c = wgCase(16, k);
    assert.equal(planAll(Core.buildPlan(c.pool, c.log, c.today, WG(7), 0)).includes('W-0'), show, `N=7 iv=16 k=${k}`);
  }
  // N = 1：dayDiff >= 1 且 < 1 不可能，等于没有效果
  const c1 = wgCase(7, 1);
  assert.deepEqual(Core.buildPlan(c1.pool, c1.log, c1.today, WG(1), 0), Core.buildPlan(c1.pool, c1.log, c1.today, WG(0), 0));
});

test('wordGap：只算「那道题那天的第一条正式记录答对」；加练不算；同一道题自己不算；别的词不算；文法、听力不受影响', () => {
  const at = (ys, n = 7) => { const c = wgCase(7, 0, ys.map(f => f)); return planAll(Core.buildPlan(c.pool, c.log, c.today, WG(n), 0)).includes('W-0'); };
  const c0 = wgCase(7, 2), T = c0.today, back = k => Core.addDays(T, -k);
  const dr = (d, item, ok) => rx(d, item, ok, {drill: 1});
  assert.equal(at([rec(back(2), 'W-1', true)]), false);                                   // 正式、第一条、答对
  assert.equal(at([rec(back(2), 'W-1', false), rec(back(2), 'W-1', true)]), true);        // 第一条答错，重做答对：不算
  assert.equal(at([dr(back(2), 'W-1', true)]), true);                                     // 只有加练：不算
  assert.equal(at([dr(back(2), 'W-1', false), rec(back(2), 'W-1', true)]), false);       // 先加练、再正式答对：第一条正式记录答对，算
  assert.equal(at([rec(back(3), 'W-1', true), rec(back(2), 'W-1', false)]), false);       // 最近一次是答错，但前一天第一条答对，仍在 N 天内：算
  assert.equal(at([rec(back(2), 'U-0', true)]), true);                                    // 别的词：不算
  assert.equal(at([rec(back(2), 'W-2', true), rec(back(2), 'W-1', false)]), false);       // 一个词里有一道算就不出
  // 只有它自己一道题的词：自己最近答对也不会把自己藏起来（自己的记录已经定了到期日）
  const one = [...wN('S', 'pV', 1)], cs = climb('S-0', 7, 0), Ts = AD(cs.day + 7);
  assert.ok(planAll(Core.buildPlan(one, cs.log, Ts, WG(30), 0)).includes('S-0'));
  // 文法：两道文法题的 q 一样（mk 的 q 都是 'q'），也不受影响
  const gp = [mk('g1', 'pA'), mk('g2', 'pA')], cg = climb('g1', 7, 0), Tg = cg.day + 7;
  const lg = cg.log.concat([rec(AD(Tg - 2), 'g2', true)]);
  assert.ok(planAll(Core.buildPlan(gp, lg, AD(Tg), WG(7), 0)).includes('g1'));
  // 听力
  const lp = [Object.assign(lis('l1', 'pL'), {word: 'L'}), Object.assign(lis('l2', 'pL'), {word: 'L'})], cl = climb('l1', 7, 0), Tl = cl.day + 7;
  assert.ok(planAll(Core.buildPlan(lp, cl.log.concat([rec(AD(Tl - 2), 'l2', true)]), AD(Tl), WG(7), 0)).includes('l1'));
});

test('wordGap：今天已经正式答过的照旧留在原位；一天里一题一题答，课表不变', () => {
  const {pool, log, today} = wgCase(7, 2);
  const cf = WG(7);
  const morning = Core.buildPlan(pool, log, today, cf, 0);
  assert.ok(!planAll(morning).includes('W-0'));
  // 他今天从别处（比如自选）正式答了 W-0：留在课表里
  const withX = log.concat([rx(today, 'W-0', true, {t: 5})]);
  assert.ok(planAll(Core.buildPlan(pool, withX, today, cf, 0)).includes('W-0'));
  // 照课表一题一题答，每答一题重排，课表和早上一样
  const day = log.slice(); let t = 10;
  for (const id of planAll(morning)) {
    day.push(rx(today, id, true, {t: t++}));
    assert.deepEqual(planIds(Core.buildPlan(pool, day, today, cf, 0)), planIds(morning), id);
  }
});

test('wordGap：rescueFirst 的两段、按分钟排都照这条取舍', () => {
  const {pool, log, today} = wgCase(7, 2);
  for (const more of [{rescueFirst: 1}, {rescueFirst: 5}, {oneWord: true}, {pointCap: 1}, {weak: true}]) {
    for (const m of [undefined, 1, 5, 30]) {
      const on = Core.buildPlan(pool, log, today, WG(7, more), 0, m), off = Core.buildPlan(pool, log, today, WG(0, more), 0, m);
      assert.ok(!planAll(on).includes('W-0'), `${JSON.stringify(more)} m=${m}`);
      // oneWord 开着时，不开 wordGap 也只出 W 的一道（W-1 到期更早，排在前面），所以只比开着时
      if ((!m || m >= 5) && !more.oneWord) assert.ok(planAll(off).includes('W-0'), `off ${JSON.stringify(more)} m=${m}`);
    }
  }
});

test('wordGap 关着（不写或写错）时，和开工时（99734eb）逐项一样', () => {
  const Old = coreFrom(KW_SRC);
  let n = 0, total = 0;
  const bad = [undefined, 0, -1, 2.5, '7', true, null];
  for (let k = 0; k < 21; k++) {
    const base = SYN_CFGS[k % 3], days = 4 + (k * 5) % 22, today = Core.addDays(D1, days - 1);
    const v = bad[k % bad.length];
    const cf = v === undefined ? base : Object.assign({}, base, {engine: Object.assign({}, base.engine || {}, {wordGap: v})});
    const raw = genLog({items: SYN, cfg: base, seed: 7950 + k, days, start: D1, todayN: 2 + k % 7, places: k % 2 ? 3 : 0, drills: 0.15});
    const r = compareCores({Old, New: Core, items: SYN, points: SYN_PTS, cfg: cf, raw, today});
    assert.deepEqual(r.diffs, [], `第 ${k} 份（wordGap ${JSON.stringify(v)}）`);
    total += r.total; n++;
  }
  console.log(`wordGap 没开：和 99734eb 比了 ${n} 份记录、${total} 项`);
});

/* ---------- knownLast ---------- */
// 让 item 按时答对升到间隔 iv，到期日正好是 AD(due)。wrongFirst：第一条先答错（lapses 1）
function atDue(item, iv, due, wrongFirst) {
  const c = climb(item, iv, 0), shift = due - (c.day + iv) - (wrongFirst ? 1 : 0);
  return (wrongFirst ? [rec(AD(shift), item, false)] : []).concat(climb(item, iv, shift + (wrongFirst ? 1 : 0)).log);
}
const KL = more => ({newPerDay: 0, reviewCap: 40, engine: Object.assign({knownLast: true}, more || {})});
const sortD = log => log.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));

test('knownLastOn 规整：只有 true 算开', () => {
  for (const v of [undefined, null, false, 0, 1, 'true', {}]) assert.equal(Core.knownLastOn({knownLast: v}), false, JSON.stringify(v));
  assert.equal(Core.knownLastOn(undefined), false);
  assert.equal(Core.knownLastOn({knownLast: true}), true);
});

test('knownLast：不熟的在前、熟的在后，各自先后不变；lapses 1 的不算熟；间隔 6 不算、7 算', () => {
  const pool = many('k', 'pK', 8);
  const T = 80;
  // 到期日从早到晚：k1 熟(16) k2 不熟(3) k3 熟(7) k4 lapses 1、间隔 7 k5 不熟(1) k6 熟(35)
  const log = sortD([...atDue('k1', 16, T - 9), ...atDue('k2', 3, T - 8), ...atDue('k3', 7, T - 7), ...atDue('k4', 7, T - 6, true),
    ...atDue('k5', 1, T - 5), ...atDue('k6', 35, T - 4)]);
  const today = AD(T);
  const off = Core.buildPlan(pool, log, today, {newPerDay: 0, reviewCap: 40}, 0), on = Core.buildPlan(pool, log, today, KL(), 0);
  assert.deepEqual(planAll(off), ['k1', 'k2', 'k3', 'k4', 'k5', 'k6']);
  assert.deepEqual(planAll(on), ['k2', 'k4', 'k5', 'k1', 'k3', 'k6']);
  assert.deepEqual(on.phases.map(p => [p.key, ids(p.items)]), [['rescue', ['k2', 'k4', 'k5']], ['review', ['k1', 'k3', 'k6']]]);
  const st = Core.replay(log).get('k4'); assert.equal(st.lapses, 1); assert.equal(st.interval, 7);
  // 间隔 6 和 7（只有 firstGap 6 造得出间隔 6）：k1 第一次答对 6 天、再答对升到 7，熟；k7 只答过一次，间隔 6，不熟。k1 先到期
  const fg6 = {firstGap: 6}, lf = sortD([rec(AD(T - 15), 'k1', true), rec(AD(T - 9), 'k1', true), rec(AD(T - 7), 'k7', true)]);
  const s6 = Core.replay(lf, undefined, fg6);
  assert.equal(s6.get('k1').interval, 7); assert.equal(s6.get('k1').due, AD(T - 2));
  assert.equal(s6.get('k7').interval, 6); assert.equal(s6.get('k7').due, AD(T - 1));
  assert.deepEqual(planAll(Core.buildPlan(pool, lf, today, {newPerDay: 0, reviewCap: 40, engine: fg6}, 0)), ['k1', 'k7']);
  assert.deepEqual(planAll(Core.buildPlan(pool, lf, today, KL(fg6), 0)), ['k7', 'k1']);
});

test('knownLast：到期超过 reviewCap 时，留到明天的先是熟的（分组在截断之前）；按分钟排也一样', () => {
  const pool = many('k', 'pK', 8), T = 80, today = AD(T);
  const log = sortD([...atDue('k1', 16, T - 9), ...atDue('k2', 3, T - 8), ...atDue('k3', 7, T - 7), ...atDue('k4', 7, T - 6, true),
    ...atDue('k5', 1, T - 5), ...atDue('k6', 35, T - 4)]);
  assert.deepEqual(planAll(Core.buildPlan(pool, log, today, {newPerDay: 0, reviewCap: 3}, 0)), ['k1', 'k2', 'k3']);
  assert.deepEqual(planAll(Core.buildPlan(pool, log, today, Object.assign(KL(), {reviewCap: 3}), 0)), ['k2', 'k4', 'k5']);
  // 按分钟：放得下 3 道文法复习的时间
  const sec = Core.SEC.grammar, m = (3 * sec + 1) / 60;
  assert.deepEqual(planAll(Core.buildPlan(pool, log, today, KL(), 0, m)), ['k2', 'k4', 'k5']);
  assert.deepEqual(planAll(Core.buildPlan(pool, log, today, {newPerDay: 0, reviewCap: 40}, 0, m)), ['k1', 'k2', 'k3']);
  // 今天答过的熟题（被截在外面的）照现在的规矩留在课表里，排在截下来的后面
  const withK6 = log.concat([rx(today, 'k6', true, {t: 1})]);
  assert.deepEqual(planAll(Core.buildPlan(pool, withK6, today, Object.assign(KL(), {reviewCap: 3}), 0)), ['k2', 'k4', 'k5', 'k6']);
});

test('knownLast：rescueFirst 也开着时以 knownLast 为准（和只开 knownLast 逐项一样）；一天里一题一题答，课表不变', () => {
  const pool = many('k', 'pK', 8), T = 80, today = AD(T);
  const log = sortD([...atDue('k1', 16, T - 9), ...atDue('k2', 3, T - 8), ...atDue('k3', 7, T - 7), ...atDue('k4', 7, T - 6, true),
    ...atDue('k5', 1, T - 5), ...atDue('k6', 35, T - 4)]);
  for (const rf of [1, 2, 5, 20]) for (const m of [undefined, 1, 30]) {
    assert.deepEqual(Core.buildPlan(pool, log, today, KL({rescueFirst: rf}), 0, m), Core.buildPlan(pool, log, today, KL(), 0, m), `rescueFirst ${rf} m=${m}`);
    assert.deepEqual(Core.buildPlan(pool, log, today, Object.assign(KL({rescueFirst: rf, newFirst: 3}), {newPerDay: 5}), 0, m),
      Core.buildPlan(pool, log, today, Object.assign(KL(), {newPerDay: 5}), 0, m), `rescueFirst ${rf} newFirst m=${m}`);
  }
  for (const cf of [KL(), KL({rescueFirst: 2}), Object.assign(KL(), {reviewCap: 3}), Object.assign(KL({newFirst: 2}), {newPerDay: 2})]) {
    const morning = Core.buildPlan(pool, log, today, cf, 0), day = log.slice();
    let t = 10;
    for (const id of planAll(morning)) {
      day.push(rx(today, id, id !== 'k2', {t: t++}));
      assert.deepEqual(planIds(Core.buildPlan(pool, day, today, cf, 0)), planIds(morning), id);
    }
  }
});

test('knownLast 三段：快忘的（不熟的复习）→ 新题各阶段 → 拖久的（熟的复习）；newFirst 让位；只有一种复习时只出那一段；没有复习时和关着一样', () => {
  const pool = [...many('k', 'pK', 6), ...many('n', 'pN', 4), mk('v1', 'pV', 'vocab'), mk('v2', 'pV2', 'vocab'), lis('l1', 'pL')];
  const T = 80, today = AD(T);
  const log = sortD([...atDue('k1', 16, T - 9), ...atDue('k2', 3, T - 8), ...atDue('k3', 7, T - 7), ...atDue('k4', 7, T - 6, true),
    ...atDue('k5', 1, T - 5), ...atDue('k6', 35, T - 4)]);
  const cf = more => ({newPerDay: 6, reviewCap: 40, engine: Object.assign({knownLast: true}, more || {})});
  const shape = p => p.phases.map(ph => [ph.key, ph.name, ids(ph.items)]);
  for (const more of [{}, {newFirst: 3}, {rescueFirst: 2}, {newFirst: 3, rescueFirst: 2}]) {
    const on = Core.buildPlan(pool, log, today, cf(more), 0), off = Core.buildPlan(pool, log, today, {newPerDay: 6, reviewCap: 40}, 0);
    const keys = on.phases.map(p => p.key);
    assert.equal(keys[0], 'rescue', JSON.stringify(more)); assert.equal(on.phases[0].name, '快忘的');
    assert.deepEqual(ids(on.phases[0].items), ['k2', 'k4', 'k5']);
    assert.equal(keys[keys.length - 1], 'review'); assert.equal(on.phases[keys.length - 1].name, '拖久的');
    assert.deepEqual(ids(on.phases[keys.length - 1].items), ['k1', 'k3', 'k6']);
    assert.ok(!keys.includes('first'), 'newFirst 让位');
    assert.deepEqual(keys.slice(1, -1), off.phases.filter(p => p.key !== 'review').map(p => p.key), '中间是原来的各个新题阶段，先后照旧');
    for (const k of keys.slice(1, -1)) assert.deepEqual(ids(on.phases.find(p => p.key === k).items), ids(off.phases.find(p => p.key === k).items), k);
    assert.equal(on.total, off.total); assert.equal(on.moreNew, off.moreNew);
  }
  // 只有不熟的复习：快忘的 → 新题，没有拖久的
  const onlyWeak = sortD([...atDue('k2', 3, T - 8), ...atDue('k4', 7, T - 6, true)]);
  assert.deepEqual(Core.buildPlan(pool, onlyWeak, today, cf(), 0).phases.map(p => p.key)[0], 'rescue');
  assert.ok(!Core.buildPlan(pool, onlyWeak, today, cf(), 0).phases.some(p => p.key === 'review'));
  // 只有熟的复习：新题 → 拖久的，没有快忘的
  const onlyKnown = sortD([...atDue('k1', 16, T - 9), ...atDue('k3', 7, T - 7)]);
  const pk = Core.buildPlan(pool, onlyKnown, today, cf(), 0);
  assert.ok(!pk.phases.some(p => p.key === 'rescue'));
  assert.deepEqual(pk.phases[pk.phases.length - 1].key, 'review');
  assert.deepEqual(ids(pk.phases[pk.phases.length - 1].items), ['k1', 'k3']);
  // 没有复习：和关着一样（开着 newFirst 时也一样）
  for (const more of [{}, {newFirst: 3}]) {
    const none = [rec(AD(T - 2), 'k1', true), rec(AD(T - 1), 'k1', true)];   // 间隔 3，过几天才到期
    assert.deepEqual(shape(Core.buildPlan(pool, none, today, cf(more), 0)), shape(Core.buildPlan(pool, none, today, {newPerDay: 6, reviewCap: 40, engine: more}, 0)));
  }
  // 今天已经答过的题：按今天开始时的状态留在它那一段（答过的熟题 k6 被 reviewCap 截在外面时接在拖久的最后）
  const withK = log.concat([rx(today, 'k2', false, {t: 1}), rx(today, 'k6', true, {t: 2})]);
  const capped = Core.buildPlan(pool, withK, today, Object.assign(cf(), {reviewCap: 4}), 0);
  assert.deepEqual(ids(capped.phases[0].items), ['k2', 'k4', 'k5']);
  assert.deepEqual(ids(capped.phases[capped.phases.length - 1].items), ['k1', 'k6']);
});

test('knownLast 关着（不写或写的不是 true）时，和开工时（99734eb）逐项一样', () => {
  const Old = coreFrom(KW_SRC);
  let n = 0, total = 0;
  const bad = [undefined, false, 'true', 1, null];
  for (let k = 0; k < 20; k++) {
    const base = SYN_CFGS[k % 3], days = 4 + (k * 5) % 22, today = Core.addDays(D1, days - 1);
    const v = bad[k % bad.length];
    const cf = v === undefined ? base : Object.assign({}, base, {engine: Object.assign({}, base.engine || {}, {knownLast: v})});
    const raw = genLog({items: SYN, cfg: base, seed: 7990 + k, days, start: D1, todayN: 2 + k % 7, places: k % 2 ? 3 : 0, drills: 0.15});
    const r = compareCores({Old, New: Core, items: SYN, points: SYN_PTS, cfg: cf, raw, today});
    assert.deepEqual(r.diffs, [], `第 ${k} 份（knownLast ${JSON.stringify(v)}）`);
    total += r.total; n++;
  }
  console.log(`knownLast 没开：和 99734eb 比了 ${n} 份记录、${total} 项`);
});

/* ---------- 三个一起开 ---------- */
const KW3 = {lateCredit: true, wordGap: 3, knownLast: true, skipStep: true};   // 第二轮：主导开 wordGap 3，加 skipStep
// 隔三差五才练：每天照页面的做法一题一题答，每答一题重排，课表要和早上一样；早上的课表里核对 wordGap 和 knownLast 的规则（另照规则原文从记录算，不用核心的中间结果）
function kwRun({items, cfg, days, seed, pOk = 0.85, pDay = 0.5, minutes}) {
  const R = rng(seed), log = [], wg = cfg.engine.wordGap, kl = cfg.engine.knownLast === true;
  const groups = Core.wordGroups(items), byId = new Map(items.map(i => [i.id, i]));
  let t = 1e12, checked = 0, hidden = 0, moved = 0, practiced = 0;
  for (let i = 0; i < days; i++) {
    const d = Core.addDays(D1, i);
    if (i > 2 && R() > pDay) continue;
    practiced++;
    const before = Core.replay(log, undefined, cfg.engine, items);
    const morning = Core.buildPlan(items, log, d, cfg, 0, minutes);
    // 规则原文：同一个词另一道题某天第一条正式记录答对，1 <= 隔的天数 < min(N, 间隔)
    const okDays = new Map(), first = new Map();
    for (const r of log) { if (r.drill || first.get(r.item) === r.d) continue; first.set(r.item, r.d); if (r.ok) { if (!okDays.has(r.item)) okDays.set(r.item, []); okDays.get(r.item).push(r.d); } }
    const blocked = it => {
      const s = before.get(it.id);
      if (!wg || it.skill !== 'vocab' || !s || !(s.interval >= 3)) return false;
      return groups.get(Core.wordKey(it)).some(y => y.id !== it.id && (okDays.get(y.id) || []).some(x => { const k = Core.dayDiff(x, d); return k >= 1 && k < Math.min(wg, s.interval); }));
    };
    const due = items.filter(it => { const s = before.get(it.id); return s && s.due <= d; });
    const inPlan = new Set(morning.phases.flatMap(p => p.items.map(x => x.id)));
    for (const it of due) if (blocked(it)) { assert.ok(!inPlan.has(it.id), `${d}：${it.id} 该隔开`); hidden++; }
    if (kl) {
      // 三段：rescue 全是不熟的、review 全是熟的（今天开始时的状态）；有 rescue 就在最前、有 review 就在最后；不出 first
      const known = x => { const s = before.get(x.id); return s.lapses === 0 && s.interval >= 7; };
      const keys = morning.phases.map(p => p.key), resc = morning.phases.find(p => p.key === 'rescue'), rev = morning.phases.find(p => p.key === 'review');
      assert.ok(!keys.includes('first'), `${d}：开着 knownLast 不该有 first`);
      if (resc) { assert.equal(keys[0], 'rescue', d); assert.ok(resc.items.every(x => !known(x)), `${d}：快忘的里有熟的`); }
      if (rev) { assert.equal(keys[keys.length - 1], 'review', d); assert.ok(rev.items.every(known), `${d}：拖久的里有不熟的`); moved += rev.items.length; }
    }
    checked++;
    for (let guard = 0; guard < 2000; guard++) {
      const s = Core.sessionState(morning, log, d, cfg.engine);
      if (s.cur < 0) break;
      const it = s.phases[s.cur].queue[0];
      log.push(rx(d, it.id, R() < pOk, {t: t += 1000}));
      if (guard % 3 === 0 || s.phases[s.cur].queue.length < 3) assert.deepEqual(planIds(Core.buildPlan(items, log, d, cfg, 0, minutes)), planIds(morning), `${d}：答了 ${it.id} 以后课表变了`);
    }
    if (R() < 0.3) for (const it of morning.phases.flatMap(p => p.items).slice(0, 3)) log.push(rx(d, it.id, R() < 0.6, {t: t += 1000, drill: 1}));
  }
  return {log, checked, hidden, moved, practiced, byId};
}

test('三个一起开：隔三差五地练 60 天，每天课表照两条规则、一题一题答课表不变（几种配置、按分钟）', () => {
  const cfgs = [
    ['只开三个', {newPerDay: 8, reviewCap: 40, engine: Object.assign({}, KW3)}],
    ['加 oneWord、firstGap', {newPerDay: 8, reviewCap: 25, engine: Object.assign({oneWord: true, firstGap: 3}, KW3)}],
    ['加 rescueFirst、weak、drill schedule', {newPerDay: 8, reviewCap: 30, engine: Object.assign({rescueFirst: 5, weak: true, drill: 'schedule', oneWord: true}, KW3)}],
    ['wordGap 7', {newPerDay: 8, reviewCap: 25, engine: Object.assign({oneWord: true, firstGap: 3}, KW3, {wordGap: 7})}],
    ['加 newFirst、pointCap', {newPerDay: 10, reviewCap: 20, engine: Object.assign({newFirst: 4, pointCap: 2, oneWord: true}, KW3)}],
  ];
  let hidden = 0, moved = 0;
  for (const [name, cf] of cfgs) for (const minutes of [undefined, 12]) {
    const r = kwRun({items: OW_POOL, cfg: cf, days: 60, seed: name.length * 7 + (minutes || 0), minutes});
    assert.ok(r.checked >= 20, `${name}：只练了 ${r.checked} 天`);   // 来不来是随机的；第二轮 lateCredit 改了以后随机数用到的次数变了
    hidden += r.hidden; moved += r.moved;
  }
  assert.ok(hidden > 20, `被 wordGap 隔开的情况要真的碰到（碰到 ${hidden} 次）`);
  assert.ok(moved > 20, `knownLast 的熟的那一段要真的碰到（碰到 ${moved} 次）`);
  console.log(`四个一起开：wordGap 隔开 ${hidden} 次，knownLast 排到最后的熟题 ${moved} 次`);
});

test('三个一起开：真实题库上一题一题答课表不变；三个都写错的值时和 99734eb 逐项一样（含按分钟、再来一组）', () => {
  const itemsR = realItems(), cfgR = realCfgOld(), pts = [...new Set(itemsR.flatMap(i => i.points))].map(id => ({id, name: id, group: 'G'}));
  const on = Object.assign({}, cfgR, {engine: Object.assign({}, cfgR.engine, KW3, {oneWord: true, firstGap: 3})});
  const r = kwRun({items: itemsR, cfg: on, days: 12, seed: 5, pDay: 0.6});
  assert.ok(r.checked >= 6);
  const Old = coreFrom(KW_SRC);
  const rawR = genLog({items: itemsR, cfg: cfgR, seed: 8299, days: 5, start: D1, todayN: 15, places: 20});
  const td = Core.addDays(D1, 4);
  const badEng = Object.assign({}, cfgR.engine, {lateCredit: 'true', wordGap: '7', knownLast: 1, skipStep: 'true'});
  const cfBad = Object.assign({}, cfgR, {engine: badEng});
  const cmp = compareCores({Old, New: Core, items: itemsR, points: pts, cfg: cfBad, raw: rawR, today: td});
  assert.deepEqual(cmp.diffs, []);
  for (const m of [0, 15, 30, 60]) for (const ex of [0, 30]) {
    assert.deepEqual(Core.buildPlan(itemsR, rawR, td, cfBad, ex, m), Old.buildPlan(itemsR, rawR, td, cfgR, ex, m), `m=${m} ex=${ex}`);
  }
});

test('三个一起开：记住的跟着每个开关走，换哪一个都重算', () => {
  const cf = {newPerDay: 8, reviewCap: 20, engine: {oneWord: true}};
  const r = kwRun({items: OW_POOL, cfg: {newPerDay: 8, reviewCap: 20, engine: Object.assign({oneWord: true}, KW3)}, days: 30, seed: 11});
  const today = Core.addDays(D1, 30);
  const variants = [{}, KW3, {lateCredit: true}, {wordGap: 7}, {wordGap: 3}, {knownLast: true}, {skipStep: true}, {knownLast: true, rescueFirst: 3}, KW3, {}];
  const plans = variants.map(v => Core.buildPlan(OW_POOL, r.log, today, Object.assign({}, cf, {engine: Object.assign({}, cf.engine, v)}), 0));
  variants.forEach((v, k) => assert.deepEqual(plans[k], blankCore().buildPlan(OW_POOL, r.log, today, Object.assign({}, cf, {engine: Object.assign({}, cf.engine, v)}), 0), JSON.stringify(v)));
  assert.deepEqual(plans[0], plans[9]); assert.deepEqual(plans[1], plans[8]); assert.deepEqual(plans[5], plans[7], 'rescueFirst 让位');
  assert.notDeepEqual(plans[0], plans[1], '三个都开以后今天的课表要变');
});

/* ---------- CYR-81：打字题「差一点给第二次」和「打出汉字也算对」 ---------- */
const nin = (accept, extra = {}) => Object.assign({id: 'n1', type: 'input', accept, points: ['p'], skill: 'vocab'}, extra);

test('差一点：清浊音、促音、长音各自的正反例', () => {
  // 清浊音
  assert.equal(Core.nearMiss(nin(['がっこう']), 'かっこう'), true);
  assert.equal(Core.nearMiss(nin(['ほん']), 'ぽん'), true);
  assert.equal(Core.nearMiss(nin(['ぶどう']), 'ふとう'), true);
  assert.equal(Core.nearMiss(nin(['ばら']), 'まら'), false);   // は行和ま行不同，不是清浊
  // 长音
  assert.equal(Core.nearMiss(nin(['おかあさん']), 'おかさん'), true);
  assert.equal(Core.nearMiss(nin(['とうきょう']), 'ときょ'), true);   // 拗音看小假名的段：きょ 后面的 う
  assert.equal(Core.nearMiss(nin(['せんせい']), 'せんせ'), true);
  assert.equal(Core.nearMiss(nin(['おねえさん']), 'おねさん'), true);
  assert.equal(Core.nearMiss(nin(['おおきい']), 'おきい'), true);
  assert.equal(Core.nearMiss(nin(['かい']), 'か'), false);          // あ段后面的 い 不是长音
  assert.equal(Core.nearMiss(nin(['かお']), 'か'), false);          // あ段后面的 お 不是长音
  // 促音
  assert.equal(Core.nearMiss(nin(['きって']), 'きて'), true);
  assert.equal(Core.nearMiss(nin(['きて']), 'きって'), true);       // 多打一个 っ 也算
  assert.equal(Core.nearMiss(nin(['きって']), 'きつて'), false);    // 大的 つ 不是促音
});

test('差一点：片假名、ー、两样同时差', () => {
  assert.equal(Core.nearMiss(nin(['コーヒー']), 'コヒ'), true);
  assert.equal(Core.nearMiss(nin(['コーヒー']), 'こひい'), true);
  assert.equal(Core.nearMiss(nin(['コーヒー']), 'コーヒー'), false);   // 本来就对，不算差一点
  assert.equal(Core.nearMiss(nin(['ベッド']), 'へと'), true);           // 浊音和促音一起差
  assert.equal(Core.nearMiss(nin(['がっこう']), 'かこ'), true);        // 三样一起差
  assert.equal(Core.nearMiss(nin(['ちょっと']), 'ちょと'), true);
});

test('差一点：多一个不相干的字、少字、别的假名不同，都不算', () => {
  assert.equal(Core.nearMiss(nin(['がっこう']), 'がっこうえ'), false);
  assert.equal(Core.nearMiss(nin(['がっこう']), 'がっこうx'), false);
  assert.equal(Core.nearMiss(nin(['がっこう']), 'がっく'), false);
  assert.equal(Core.nearMiss(nin(['がっこう']), 'がこ'), true);
  assert.equal(Core.nearMiss(nin(['たべる']), 'たべ'), false);
  assert.equal(Core.nearMiss(nin(['たべる']), 'たべれ'), false);
  assert.equal(Core.nearMiss(nin(['たべる']), '食べる'), false);       // 有汉字的输入不折
  assert.equal(Core.nearMiss(nin(['がっこう']), ''), false);
  assert.equal(Core.nearMiss(nin(['がっこう']), '　。'), false);
});

test('差一点：accept 有多个写法，只拿纯假名的那几个比；不是输入题不算', () => {
  const it = nin(['書いて', 'かいて']);
  assert.equal(Core.nearMiss(it, 'がいて'), true);
  assert.equal(Core.nearMiss(it, 'かいって'), true);
  assert.equal(Core.nearMiss(it, '書いて'), false);
  const it2 = nin(['だいじ', 'おおごと']);
  assert.equal(Core.nearMiss(it2, 'たいじ'), true);
  assert.equal(Core.nearMiss(it2, 'おごと'), true);
  assert.equal(Core.nearMiss(nin(['シート・ベルト']), 'しとべると'), false);   // ・ 不是假名，这个写法不折
  assert.equal(Core.nearMiss(nin(['シートベルト', 'シート・ベルト']), 'しとべると'), true);
  assert.equal(Core.nearMiss({id: 'c', type: 'choice', options: ['がっこう', 'x'], answer: 'がっこう'}, 'かっこう'), false);
  assert.equal(Core.nearMiss(null, 'かっこう'), false);
});

test('差一点、汉字也算对：两个开关只认 true，不写就是关', () => {
  for (const [v, on] of [[undefined, false], [false, false], [1, false], ['true', false], [true, true]]) {
    assert.equal(Core.nearRetryOn({nearRetry: v}), on);
    assert.equal(Core.kanjiOkOn({kanjiOk: v}), on);
  }
  assert.equal(Core.nearRetryOn(undefined), false);
  assert.equal(Core.kanjiOkOn(null), false);
  const real = realCfg();
  assert.equal(Core.nearRetryOn(real.engine), false);   // 仓库里的 config.json 没写这两个键
  assert.equal(Core.kanjiOkOn(real.engine), false);
});

test('汉字也算对：kanjiOk 的正反例；不给参数时和原来一样', () => {
  const it = nin(['あさい'], {q: '浅い', word: '浅い'});
  assert.equal(Core.checkAnswer(it, '浅い'), false);                       // 不给参数：照旧
  assert.equal(Core.checkAnswer(it, '浅い', {kanjiOk: false}), false);
  assert.equal(Core.checkAnswer(it, '浅い', {kanjiOk: true}), true);
  assert.equal(Core.checkAnswer(it, ' 浅い。', {kanjiOk: true}), true);      // 先统一写法
  assert.equal(Core.checkAnswer(it, 'あさい', {kanjiOk: true}), true);
  assert.equal(Core.checkAnswer(it, '浅', {kanjiOk: true}), false);
  assert.equal(Core.checkAnswer(it, '深い', {kanjiOk: true}), false);
  assert.equal(Core.checkAnswer(it, '', {kanjiOk: true}), false);
  assert.equal(Core.checkAnswer(nin(['カード'], {word: 'カード'}), 'かーど', {kanjiOk: true}), true);   // 纯假名的 word：只照 accept
  assert.equal(Core.checkAnswer(nin(['カード'], {word: 'カード'}), 'カド', {kanjiOk: true}), false);
  assert.equal(Core.checkAnswer(nin(['あさい']), '浅い', {kanjiOk: true}), false);                     // 没有 word
  assert.equal(Core.nearMiss(it, '浅い', {kanjiOk: true}), false);   // 已经算对，不是差一点
  assert.equal(Core.nearMiss(it, 'あざい', {kanjiOk: true}), true);
  // 选择题不受影响
  assert.equal(Core.checkAnswer(items[0], 'a', {kanjiOk: true}), true);
  assert.equal(Core.checkAnswer(items[0], 'b', {kanjiOk: true}), false);
  // 真实题库：不给参数时，每道输入题对 accept、word、空串的判定和给 {kanjiOk:false} 一样
  for (const r of realItems().filter(i => i.type === 'input')) {
    for (const g of [...r.accept, r.word || '', '']) assert.equal(Core.checkAnswer(r, g), Core.checkAnswer(r, g, {kanjiOk: false}), r.id);
  }
});

test('记录上多一个 near：重放、课表、统计都不变', () => {
  const its = realItems(), cfgR = realCfgOld(), pts = [...new Set(its.flatMap(i => i.points))].map(id => ({id, name: id, group: 'G'}));
  const inputs = its.filter(i => i.type === 'input').slice(0, 30);
  const base = [];
  let t = Date.UTC(2026, 10, 1);
  for (let d = 0; d < 8; d++) {
    const day = Core.addDays('2026-11-01', d);
    inputs.forEach((it, i) => { if ((i + d) % 3) base.push({t: t += 60000, d: day, item: it.id, ok: (i * 7 + d) % 4 !== 0, ans: 'x', ms: 3000}); });
  }
  const withNear = base.map((r, i) => (i % 2 ? Object.assign({}, r, {near: 1}) : r));
  const today = '2026-11-10';
  const a = Core.tidyLog(base, {today}), b = Core.tidyLog(withNear, {today});
  const sa = Core.replay(a.log, undefined, cfgR.engine, its), sb = Core.replay(b.log, undefined, cfgR.engine, its);
  assert.deepEqual([...sb.entries()], [...sa.entries()]);
  assert.equal(JSON.stringify(Core.buildPlan(its, b.pick, today, cfgR)), JSON.stringify(Core.buildPlan(its, a.pick, today, cfgR)));
  assert.equal(JSON.stringify([...Core.pointStats(pts, its, sb, today).entries()]), JSON.stringify([...Core.pointStats(pts, its, sa, today).entries()]));
});
