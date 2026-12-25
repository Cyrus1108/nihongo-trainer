// CYR-80 摸底不认得的词重新教：node --test tests/placement-relearn.test.mjs
// 开关 cfg.engine.placeRelearn（写 true 才算开，只在 placement 开着时起作用），只改今天的课表 buildPlan。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const Core = createRequire(import.meta.url)('../app/core.js');

const wq = (id, word, point, more) => Object.assign({id, points: [point], skill: 'vocab', mode: 'recog', type: 'choice', q: word, word,
  options: ['a', 'b'], answer: 'a', why: 'w', src: 's'}, more || {});
const gq = (id, point) => ({id, points: [point], skill: 'grammar', mode: 'recog', type: 'choice', q: 'q', options: ['a', 'b'], answer: 'a', why: 'w', src: 's'});
// 一个词三道题：摸底题、被盖住的题、意思题
const word3 = w => [wq(`${w}-p`, w, 'pW', {probe: 1, type: 'input', accept: ['a'], mode: 'prod'}), wq(`${w}-c`, w, 'pW', {covered: 1}), wq(`${w}-m`, w, 'pW')];
const rx = (d, item, ok, more) => Object.assign({t: 0, d, item, ok}, more || {});
const place = (d, item, ok) => rx(d, item, ok, {place: 1});
const drill = (d, item, ok) => rx(d, item, ok, {drill: 1});
const D1 = '2026-11-12', D2 = '2026-11-13', D3 = '2026-11-14', D4 = '2026-11-15';
const W = ['一', '二', '三', '四', '五', '六'];
const ITEMS = [...W.flatMap(word3), wq('x1', 'x1', 'pX'), wq('x2', 'x2', 'pX'), wq('x3', 'x3', 'pX'), gq('g1', 'pA'), gq('g2', 'pA'), gq('g3', 'pB')];
// 没有摸底题的单词 x1..x3 当普通新单词
const cfgOf = (more, base) => Object.assign({newPerDay: 10, reviewCap: 40, share: {vocab: 0.6, listening: 0}}, base || {},
  {engine: Object.assign({placement: true, placeSize: 6}, more || {})});
const ON = {placeRelearn: true};
const phaseIds = (plan, key) => (plan.phases.find(p => p.key === key) || {items: []}).items.map(i => i.id);
const allIds = plan => plan.phases.flatMap(p => p.items.map(i => i.id));
const strip = plan => JSON.parse(JSON.stringify(plan));

// D1 摸底：一、二 答错，三 答对；四五六还没摸
const LOG1 = [place(D1, '一-p', false), place(D1, '二-p', false), place(D1, '三-p', true)];

test('开关关着（不写、false、非 true、摸底关着）时课表和不写一模一样；摸底答错的照旧明天直接复习', () => {
  const base = strip(Core.buildPlan(ITEMS, LOG1, D2, cfgOf()));
  for (const v of [false, 'true', 1, null]) assert.deepEqual(strip(Core.buildPlan(ITEMS, LOG1, D2, cfgOf({placeRelearn: v}))), base, String(v));
  assert.ok(phaseIds(base, 'review').includes('一-p'), '关着时照旧复习');
  const offPlace = cfgOf({placeRelearn: true}); offPlace.engine.placement = false;
  const offBase = cfgOf(); offBase.engine.placement = false;
  assert.deepEqual(strip(Core.buildPlan(ITEMS, LOG1, D2, offPlace)), strip(Core.buildPlan(ITEMS, LOG1, D2, offBase)));
  assert.equal(base.relearn, undefined);
});

test('开着：摸底答错的摸底题不进复习，作新单词排在最前（按摸底的先后），out.relearn 列出', () => {
  const plan = Core.buildPlan(ITEMS, LOG1, D2, cfgOf(ON));
  assert.ok(!phaseIds(plan, 'review').includes('一-p') && !phaseIds(plan, 'review').includes('二-p'));
  const v = phaseIds(plan, 'vocab');
  assert.deepEqual(v.slice(0, 2), ['一-p', '二-p']);
  assert.deepEqual(plan.relearn, ['一-p', '二-p']);
  // 摸底答对的词（三）不受影响：不在复习里、不重新教
  assert.ok(!allIds(plan).includes('三-p'));
  // 还没摸底的词照旧不出
  for (const w of ['四', '五', '六']) assert.ok(!allIds(plan).some(id => id.startsWith(w)));
});

test('一天里每个题只出一次；按分钟、再来一组都不会把重新教的题放进复习', () => {
  for (const minutes of [undefined, 5, 20]) for (const extra of [0, 10]) {
    const plan = Core.buildPlan(ITEMS, LOG1, D2, cfgOf(ON), extra, minutes);
    const ids = allIds(plan);
    assert.equal(new Set(ids).size, ids.length, `${minutes}/${extra} 有重复`);
    assert.ok(!phaseIds(plan, 'review').includes('一-p'));
  }
});

test('限量：用单词新题名额，最多占一半（向上取整）；别的新单词不够时补满', () => {
  // 六个词都摸底答错
  const log = W.map(w => place(D1, `${w}-p`, false));
  const cfg = cfgOf(ON, {newPerDay: 5, share: {vocab: 0.8, listening: 0}});   // 单词名额 4
  const plan = Core.buildPlan(ITEMS, log, D2, cfg);
  const v = phaseIds(plan, 'vocab');
  assert.equal(plan.relearn.length, 2, '4 个单词名额，重新教最多 2 个');
  assert.equal(v.length, 4);
  assert.deepEqual(plan.relearn, ['一-p', '二-p'], '按摸底先后，先摸的先教');
  // 没有别的新单词时，重新教的补满名额
  const only = W.flatMap(word3).filter(i => i.probe);
  const p2 = Core.buildPlan(only, log, D2, cfg);
  assert.equal(p2.relearn.length, 5, '没有文法题时名额照旧让给单词，5 个全是重新教的');
});

test('防饿死：名额很少（newPerDay 1）时单词至少给 1 个名额；名额 0 时不出也不回复习', () => {
  const p1 = Core.buildPlan(ITEMS, LOG1, D2, cfgOf(ON, {newPerDay: 1, share: {vocab: 0.3, listening: 0.25}}));
  assert.deepEqual(p1.relearn, ['一-p']);
  const p0 = Core.buildPlan(ITEMS, LOG1, D2, cfgOf(ON, {newPerDay: 0}));
  assert.deepEqual(p0.relearn, []);
  assert.ok(!allIds(p0).includes('一-p'));
  assert.ok(p0.moreNew >= 2, '再来一组时能加进来');
});

test('先来先教：连着几天每天教一个，最早答错的先轮到，后面的不会一直轮不到', () => {
  const log = W.map(w => place(D1, `${w}-p`, false));
  const cfg = cfgOf(ON, {newPerDay: 1});
  const only = W.flatMap(word3).filter(i => i.probe);
  const got = [];
  let d = D2;
  for (let k = 0; k < 6; k++) {
    const plan = Core.buildPlan(only, log, d, cfg);
    assert.equal(plan.relearn.length, 1);
    got.push(plan.relearn[0]);
    log.push(rx(d, plan.relearn[0], true));
    d = Core.addDays(d, 1);
  }
  assert.deepEqual(got, W.map(w => `${w}-p`));
});

test('重新教过一次（不带 place 的正式记录，对错都算）就是普通的题，照常复习', () => {
  for (const ok of [true, false]) {
    const log = LOG1.concat([rx(D2, '一-p', ok)]);
    const plan = Core.buildPlan(ITEMS, log, D3, cfgOf(ON));
    assert.ok(!(plan.relearn || []).includes('一-p'));
    const due = Core.replay(log, undefined, cfgOf(ON).engine, ITEMS).get('一-p').due;
    if (due <= D3) assert.ok(phaseIds(plan, 'review').includes('一-p'));
    else assert.ok(!allIds(plan).includes('一-p'));
  }
});

test('加练（drill）的记录不算重新教过，也不让它变回复习；摸底题后来答对过的也是普通的题', () => {
  const log = LOG1.concat([drill(D2, '一-p', true), drill(D2, '一-p', false)]);
  assert.ok(Core.buildPlan(ITEMS, log, D3, cfgOf(ON)).relearn.includes('一-p'));
  // 摸底题当普通题做的（没有 place）：不重新教
  const plain = [rx(D1, '一-p', false)];
  const p = Core.buildPlan(ITEMS, plain, D2, cfgOf(ON));
  assert.ok(!(p.relearn || []).includes('一-p'));
  assert.ok(phaseIds(p, 'review').includes('一-p'));
});

test('今天答过的重新教的题留在课表里，题数不跳', () => {
  const cfg = cfgOf(ON);
  const before = Core.buildPlan(ITEMS, LOG1, D2, cfg);
  const after = Core.buildPlan(ITEMS, LOG1.concat([rx(D2, '一-p', true)]), D2, cfg);
  assert.deepEqual(allIds(after), allIds(before));
});

test('别的复习、重放、到期预测、加练都不变（只改今天的课表）', () => {
  const log = LOG1.concat([rx(D1, 'g1', true), rx(D1, 'x1', false)]);
  const off = cfgOf(), on = cfgOf(ON);
  const pOff = Core.buildPlan(ITEMS, log, D2, off), pOn = Core.buildPlan(ITEMS, log, D2, on);
  assert.deepEqual(phaseIds(pOn, 'review'), phaseIds(pOff, 'review').filter(id => id !== '一-p' && id !== '二-p'));
  const ser = m => JSON.stringify([...m]);
  assert.equal(ser(Core.replay(log, undefined, on.engine, ITEMS)), ser(Core.replay(log, undefined, off.engine, ITEMS)));
  assert.deepEqual(Core.forecast(ITEMS, log, D2, 7, on.engine), Core.forecast(ITEMS, log, D2, 7, off.engine));
  assert.deepEqual(strip(Core.buildDrill(ITEMS, log, D2, on)), strip(Core.buildDrill(ITEMS, log, D2, off)));
});

test('和 probeWait、oneWord 一起开：等着的摸底题照样拿来重新教；同一个词当天只出这一道', () => {
  const cfg = cfgOf({placeRelearn: true, probeWait: true, oneWord: true});
  const plan = Core.buildPlan(ITEMS, LOG1, D2, cfg);
  assert.deepEqual(plan.relearn, ['一-p', '二-p']);
  const ids = allIds(plan);
  assert.ok(!ids.includes('一-m') && !ids.includes('二-m'), 'oneWord：同一个词的别的题今天让路');
});
