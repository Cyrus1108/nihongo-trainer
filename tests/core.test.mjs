// 核心逻辑测试：node --test tests/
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
